// Edge Function: hindsight-retain
// Authenticates the caller, verifies the record belongs to their organization,
// calls the documented Hindsight Retain endpoint, and updates sync status truthfully.
import { authenticate, EdgeAuthError, jsonResponse, preflight, readBody, envObject, logSafe } from '../_shared/edge/auth.ts';
import { errorToJSON, IntegrationError, sanitizeErrorMessage } from '../_shared/errors.ts';
import { readHindsightConfig, retainForOrganization } from '../_shared/hindsight.ts';
import type { MemoryEntityType } from '../_shared/memory.ts';
import { buildMemoryForEntity, edgeLogActivity } from '../_shared/edge/memoryData.ts';

const ENTITY_TYPES: MemoryEntityType[] = ['feedback', 'incident', 'resolution'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return preflight();
  if (req.method !== 'POST') return jsonResponse({ ok: false, error: { code: 'invalid_request', message: 'Use POST.' } }, 405);

  try {
    const ctx = await authenticate(req);
    const { profile, admin } = ctx;
    if (profile.role === 'viewer') {
      return jsonResponse({ ok: false, error: { code: 'forbidden', message: 'Viewers cannot retain memories.' } });
    }
    const body = await readBody(req);
    const cfg = readHindsightConfig(envObject());
    let ref: Record<string, any> | null = null;

    if (typeof body.memoryReferenceId === 'string' && body.memoryReferenceId) {
      const { data } = await admin.from('memory_references').select('*').eq('id', body.memoryReferenceId).eq('organization_id', profile.organization_id).maybeSingle();
      if (!data) return jsonResponse({ ok: false, error: { code: 'not_found', message: 'Memory reference was not found.' } });
      ref = data;
    } else {
      const entityType = String(body.entityType ?? '') as MemoryEntityType;
      const entityId = String(body.entityId ?? '');
      if (!ENTITY_TYPES.includes(entityType) || !entityId) {
        throw new IntegrationError('validation_error', 'entityType (feedback, incident or resolution) and entityId are required.');
      }
      const built = await buildMemoryForEntity(admin, profile.organization_id, entityType, entityId);
      if (!built) return jsonResponse({ ok: false, error: { code: 'not_found', message: 'The record was not found in your organization.' } });
      const idem = `${entityType}:${entityId}`;
      const { data: existing } = await admin.from('memory_references').select('*').eq('organization_id', profile.organization_id).eq('idempotency_key', idem).maybeSingle();
      if (existing) {
        ref = existing;
      } else {
        const { data: created, error: insertError } = await admin
          .from('memory_references')
          .insert({
            organization_id: profile.organization_id,
            entity_type: entityType,
            entity_id: entityId,
            hindsight_bank_id: cfg.bankId,
            sync_status: 'pending',
            idempotency_key: idem,
          })
          .select()
          .single();
        if (insertError || !created) {
          // Unique constraint race: fetch the row created by the other request.
          const { data: raced } = await admin.from('memory_references').select('*').eq('organization_id', profile.organization_id).eq('idempotency_key', idem).maybeSingle();
          if (!raced) throw new IntegrationError('db_error', 'Could not create the memory reference.');
          ref = raced;
        } else {
          ref = created;
        }
      }
    }

    const entityType = ref!.entity_type as MemoryEntityType;
    const entityId = String(ref!.entity_id);
    const built = await buildMemoryForEntity(admin, profile.organization_id, entityType, entityId);
    if (!built) {
      const message = 'The linked record no longer exists. Memory was not retained.';
      await admin.from('memory_references').update({ sync_status: 'failed', error_message: message }).eq('id', ref!.id);
      return jsonResponse({ ok: false, sync_status: 'failed', error: { code: 'not_found', message } });
    }

    try {
      // retainForOrganization adds metadata.organization_id for the caller's tenant.
      const response = await retainForOrganization(cfg, profile.organization_id, [built.item]);
      const now = new Date().toISOString();
      const { data: updated } = await admin
        .from('memory_references')
        .update({ sync_status: 'synced', last_synced_at: now, error_message: null, hindsight_bank_id: cfg.bankId })
        .eq('id', ref!.id)
        .eq('organization_id', profile.organization_id)
        .select()
        .single();
      await edgeLogActivity(admin, profile, 'memory.synced', entityType, entityId, {
        bank_id: cfg.bankId, reference_id: ref!.id, label: built.entityLabel, items_count: response.items_count,
      });
      return jsonResponse({
        ok: true,
        sync_status: 'synced',
        memory_reference: updated,
        hindsight_bank_id: cfg.bankId,
        message: `Retained in Hindsight bank ${cfg.bankId}.`,
      });
    } catch (err) {
      const serialized = errorToJSON(err);
      const safe = sanitizeErrorMessage(serialized.details ? `${serialized.message} — ${serialized.details}` : serialized.message, 280);
      const { data: updated } = await admin
        .from('memory_references')
        .update({ sync_status: 'failed', error_message: safe })
        .eq('id', ref!.id)
        .eq('organization_id', profile.organization_id)
        .select()
        .single();
      await edgeLogActivity(admin, profile, 'memory.sync_failed', entityType, entityId, {
        bank_id: cfg.bankId, reference_id: ref!.id, error_code: serialized.code,
      });
      logSafe('retain failed', { code: serialized.code, status: serialized.status ?? null, bank: cfg.bankId });
      return jsonResponse({ ok: false, sync_status: 'failed', memory_reference: updated, error: serialized });
    }
  } catch (err) {
    logSafe('hindsight-retain error', { code: err instanceof EdgeAuthError ? err.code : err instanceof IntegrationError ? err.code : 'unknown' });
    return jsonResponse({ ok: false, error: errorToJSON(err) }, err instanceof EdgeAuthError ? err.status : 200);
  }
});
