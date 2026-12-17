/**
 * Seeds the Supabase production database with the smartphone-manufacturing demo data.
 * Creates demo Auth users, profiles, products, feedback, incidents, links, resolutions,
 * activity logs, and PENDING memory references. Memory references become "synced" only
 * after a real Hindsight Retain call (run the app's Sync button or scripts/ingest-supabase.ts).
 *
 * Usage:
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npx tsx scripts/seed-supabase.ts
 */
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import {
  DEMO_ACTIVITY_LOGS,
  DEMO_FEEDBACK,
  DEMO_INCIDENT_FEEDBACK_LINKS,
  DEMO_INCIDENTS,
  DEMO_ORG,
  DEMO_PASSWORD,
  DEMO_PRODUCTS,
  DEMO_RESOLUTIONS,
  DEMO_USERS,
  buildSeedMemoryRefs,
} from './seed-data.ts';

async function main() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !serviceKey) {
    console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Add them to .env (never as VITE_ variables) and run again.');
    process.exit(1);
  }

  // Demo data is for evaluation only. It creates four accounts with a publicly known
  // password, so it refuses to run against a production environment unless explicitly allowed.
  const isProduction = process.env.NODE_ENV === 'production';
  if (isProduction && process.env.ALLOW_DEMO_SEED !== 'true') {
    console.error('Refusing to seed demo users in production. Demo accounts share a known password. For an isolated staging/demo project only, set ALLOW_DEMO_SEED=true.');
    process.exit(1);
  }
  if (process.env.DEMO_PASSWORD) {
    console.error('DEMO_PASSWORD override is not supported. Edit scripts/seed-data.ts in a local copy if you need different demo credentials.');
    process.exit(1);
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const bankId = process.env.HINDSIGHT_BANK_ID || 'connect-ai-memory';

  const { error: orgError } = await admin.from('organizations').upsert(DEMO_ORG, { onConflict: 'id' });
  if (orgError) throw new Error(`organizations upsert failed: ${orgError.message}`);
  console.log('Organization ready.');

  // Create Supabase Auth users and map the seed user ids to the real auth user ids.
  const userIdMap = new Map<string, string>();
  for (const user of DEMO_USERS) {
    let authUserId: string | null = null;
    // app_metadata is trusted server-side metadata: the signup trigger creates the profile
    // with the seeded organization and role from these values (never from user_metadata).
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email: user.email,
      password: DEMO_PASSWORD,
      email_confirm: true,
      user_metadata: { full_name: user.full_name, department: user.department },
      app_metadata: { organization_id: DEMO_ORG.id, role: user.role, provisioned_by: 'seed-supabase' },
    });
    if (created?.user) {
      authUserId = created.user.id;
    } else {
      // User may already exist (re-run). Find them by listing auth users.
      const message = `${createError?.message ?? ''}`.toLowerCase();
      if (!message.includes('already') && !message.includes('exists') && !message.includes('registered')) {
        throw new Error(`createUser(${user.email}) failed: ${createError?.message}`);
      }
      let page = 1;
      while (!authUserId && page <= 20) {
        const { data: list, error: listError } = await admin.auth.admin.listUsers({ page, perPage: 200 });
        if (listError) throw new Error(`listUsers failed: ${listError.message}`);
        const found = list.users.find((u) => u.email?.toLowerCase() === user.email.toLowerCase());
        if (found) authUserId = found.id;
        if (list.users.length < 200) break;
        page += 1;
      }
    }
    if (!authUserId) throw new Error(`Could not resolve auth user for ${user.email}`);
    userIdMap.set(user.id, authUserId);
    // Keep trusted app_metadata in sync for re-runs and for accounts created before the fix.
    const { error: metaError } = await admin.auth.admin.updateUserById(authUserId, {
      app_metadata: { organization_id: DEMO_ORG.id, role: user.role, provisioned_by: 'seed-supabase' },
    });
    if (metaError) throw new Error(`app_metadata update failed for ${user.email}: ${metaError.message}`);
    const { error: profileError } = await admin.from('profiles').upsert(
      {
        id: authUserId,
        organization_id: DEMO_ORG.id,
        full_name: user.full_name,
        email: user.email,
        role: user.role,
        department: user.department,
        created_at: user.created_at,
      },
      { onConflict: 'id' },
    );
    if (profileError) throw new Error(`profile upsert failed for ${user.email}: ${profileError.message}`);
    console.log(`User ready: ${user.email} (${user.role})`);
  }

  const uid = (id: string | null | undefined) => (id ? userIdMap.get(id) ?? id : null);
  const feedbackRows = DEMO_FEEDBACK.map((f) => ({ ...f, created_by: uid(f.created_by) }));
  const incidentRows = DEMO_INCIDENTS.map((i) => ({ ...i, assigned_to: uid(i.assigned_to), created_by: uid(i.created_by) }));
  const resolutionRows = DEMO_RESOLUTIONS.map((r) => ({ ...r, approved_by: uid(r.approved_by) }));
  const activityRows = DEMO_ACTIVITY_LOGS.map((l) => ({ ...l, actor_id: uid(l.actor_id) }));

  const upserts: Array<[string, Array<Record<string, unknown>>, string?]> = [
    ['products', DEMO_PRODUCTS],
    ['feedback', feedbackRows],
    ['incidents', incidentRows],
    ['incident_feedback_links', DEMO_INCIDENT_FEEDBACK_LINKS, 'incident_id,feedback_id'],
    ['resolutions', resolutionRows],
    ['activity_logs', activityRows],
    ['memory_references', buildSeedMemoryRefs(bankId) as unknown as Array<Record<string, unknown>>],
  ];
  for (const [table, rows, onConflict] of upserts) {
    const { error } = await admin.from(table).upsert(rows, onConflict ? { onConflict } : { onConflict: 'id' });
    if (error) throw new Error(`${table} upsert failed: ${error.message}`);
    console.log(`Seeded ${table}: ${rows.length} rows`);
  }

  console.log('');
  console.log('Structured demo records are stored in Supabase.');
  console.log('Memory references are PENDING. They are not in Hindsight yet.');
  console.log('Next step: open CONNECT AI → Memory Explorer → "Sync pending", or run:');
  console.log('  HINDSIGHT_API_KEY=... npx tsx scripts/ingest-supabase.ts');
  console.log('');
  console.log(`Demo login password for all users: ${DEMO_PASSWORD}`);
}

main().catch((err) => {
  console.error(`Seed failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
