/**
 * Production Hindsight ingestion script (server-side only).
 * Retains every pending/failed memory reference in the Supabase database through the
 * documented Hindsight Retain endpoint. Safe to re-run: document_id upsert + unique
 * idempotency keys prevent duplicate memories.
 *
 * Usage:
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... HINDSIGHT_API_KEY=... \
 *     npx tsx scripts/ingest-supabase.ts
 */
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { errorToJSON, sanitizeErrorMessage } from '../supabase/functions/_shared/errors.ts';
import { readHindsightConfig, retainForOrganization } from '../supabase/functions/_shared/hindsight.ts';
import { buildMemoryForEntity, edgeLogActivity } from '../supabase/functions/_shared/edge/memoryData.ts';

async function main() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !serviceKey) {
    console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Set them in your shell or .env (never in VITE_ variables).');
    process.exit(1);
  }
  const cfg = readHindsightConfig(process.env);
  if (!cfg.apiKey) {
    console.error('Missing HINDSIGHT_API_KEY. Nothing was retained and no memory was simulated.');
    process.exit(1);
  }
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: refs, error } = await admin
    .from('memory_references')
    .select('*')
    .in('sync_status', ['pending', 'failed'])
    .order('created_at', { ascending: true });
  if (error) {
    console.error(`Could not read memory_references: ${sanitizeErrorMessage(error.message)}`);
    process.exit(1);
  }
  if (!refs?.length) {
    console.log('No pending or failed memory references to ingest.');
    return;
  }

  console.log(`Retaining ${refs.length} records in Hindsight bank "${cfg.bankId}"...`);
  let synced = 0;
  let failed = 0;

  // Activity logs need a real profile in the same organization (or null). Cache one per org.
  const actorByOrg = new Map<string, string | null>();
  async function actorFor(orgId: string): Promise<string | null> {
    if (actorByOrg.has(orgId)) return actorByOrg.get(orgId) ?? null;
    const { data } = await admin
      .from('profiles')
      .select('id')
      .eq('organization_id', orgId)
      .in('role', ['admin', 'investigator'])
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();
    const id = (data as { id?: string } | null)?.id ?? null;
    actorByOrg.set(orgId, id);
    return id;
  }

  for (const ref of refs) {
    const built = await buildMemoryForEntity(admin, ref.organization_id, ref.entity_type, ref.entity_id);
    if (!built) {
      await admin.from('memory_references').update({ sync_status: 'failed', error_message: 'The linked record no longer exists.' }).eq('id', ref.id);
      failed += 1;
      console.log(`[${synced + failed}/${refs.length}] ${ref.entity_type} ${ref.entity_id} — record missing`);
      continue;
    }
    try {
      // retainForOrganization adds metadata.organization_id (the tenant tag Recall requires).
      const response = await retainForOrganization(cfg, ref.organization_id, [built.item]);
      const now = new Date().toISOString();
      await admin.from('memory_references').update({ sync_status: 'synced', last_synced_at: now, error_message: null, hindsight_bank_id: cfg.bankId }).eq('id', ref.id);
      await edgeLogActivity(admin, { id: await actorFor(ref.organization_id), organization_id: ref.organization_id }, 'memory.synced', ref.entity_type, ref.entity_id, {
        bank_id: cfg.bankId, reference_id: ref.id, label: built.entityLabel, items_count: response.items_count, via: 'ingest-supabase script',
      });
      synced += 1;
      console.log(`[${synced + failed}/${refs.length}] synced ${built.entityLabel}`);
    } catch (err) {
      const serialized = errorToJSON(err);
      const safe = sanitizeErrorMessage(serialized.details ? `${serialized.message} — ${serialized.details}` : serialized.message, 280);
      await admin.from('memory_references').update({ sync_status: 'failed', error_message: safe }).eq('id', ref.id);
      failed += 1;
      console.log(`[${synced + failed}/${refs.length}] FAILED ${built.entityLabel}: ${serialized.code} — ${safe}`);
      if (serialized.code === 'auth_error' || serialized.code === 'insufficient_credits') {
        console.log('Stopping after a credential/credit error. Fix HINDSIGHT_API_KEY or credits, then run again.');
        break;
      }
    }
  }
  console.log(`Done: ${synced} synced, ${failed} failed.`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(`Ingestion failed: ${sanitizeErrorMessage(err)}`);
  process.exit(1);
});
