/**
 * Provisioning audit and guided repair. Service-role script. READ-ONLY unless --apply is given.
 *
 * It NEVER assigns a user to a default or guessed organization. Missing profiles are created
 * only for emails you explicitly map on the command line, and existing profiles are never moved
 * or deleted.
 *
 * Usage:
 *   # 1. Audit only (default)
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npx tsx scripts/repair-profiles.ts
 *
 *   # 2. Create profiles for specific users, each mapped to an organization you name explicitly
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npx tsx scripts/repair-profiles.ts --apply \
 *     --assign alice@example.com=<organization-uuid>:viewer \
 *     --assign bob@example.com=<organization-uuid>:investigator
 *
 * Options:
 *   --assign email=org-uuid[:role]   role defaults to viewer; must be admin | investigator | viewer
 *   --apply                          actually insert the mapped profiles (otherwise dry run)
 *
 * After apply, the script also sets trusted app_metadata (organization_id, role) on the user so
 * future re-provisioning is consistent. Existing profiles are reported, not modified.
 */
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';

const ROLES = ['admin', 'investigator', 'viewer'] as const;
type Role = (typeof ROLES)[number];

interface Assignment {
  email: string;
  orgId: string;
  role: Role;
}

function parseAssignments(argv: string[]): Assignment[] {
  const out: Assignment[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg !== '--assign') continue;
    const raw = argv[i + 1] ?? '';
    const eq = raw.indexOf('=');
    if (eq < 1) throw new Error(`Invalid --assign "${raw}". Expected email=<organization-uuid>[:role].`);
    const email = raw.slice(0, eq).trim().toLowerCase();
    const rest = raw.slice(eq + 1).trim();
    const [orgId, roleRaw = 'viewer'] = rest.split(':');
    const role = roleRaw.trim() as Role;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error(`Invalid email in --assign: ${email}`);
    if (!/^[0-9a-f-]{36}$/i.test(orgId.trim())) throw new Error(`Invalid organization id in --assign for ${email}.`);
    if (!ROLES.includes(role)) throw new Error(`Invalid role "${roleRaw}" for ${email}. Use admin, investigator or viewer.`);
    out.push({ email, orgId: orgId.trim(), role });
  }
  return out;
}

async function main() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !serviceKey) {
    console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY (server-side only; never use VITE_ variables).');
    process.exit(1);
  }
  const apply = process.argv.includes('--apply');
  const assignments = parseAssignments(process.argv);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: orgs, error: orgError } = await admin.from('organizations').select('id, name, created_at').order('created_at', { ascending: true });
  if (orgError) throw new Error(`Could not read organizations: ${orgError.message}`);
  console.log('\nOrganizations:');
  for (const o of orgs ?? []) console.log(`  ${o.id}  ${o.name}`);
  if (!orgs?.length) {
    console.log('  (none) — create the organization first, then re-run.');
    process.exit(1);
  }

  // Profiles that exist and their organizations.
  const { data: profiles, error: profileError } = await admin.from('profiles').select('id, email, organization_id, role');
  if (profileError) throw new Error(`Could not read profiles: ${profileError.message}`);
  const profileByEmail = new Map((profiles ?? []).map((p) => [String(p.email).toLowerCase(), p]));

  // All auth users (paged).
  const authUsers: Array<{ id: string; email?: string | null; created_at?: string }> = [];
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`listUsers failed: ${error.message}`);
    authUsers.push(...data.users.map((u) => ({ id: u.id, email: u.email, created_at: u.created_at })));
    if (data.users.length < 200) break;
  }

  const missing = authUsers.filter((u) => u.email && !profileByEmail.has(u.email.toLowerCase()));
  console.log(`\nAuth users: ${authUsers.length} · profiles: ${profiles?.length ?? 0} · without profile: ${missing.length}`);
  for (const u of missing) console.log(`  NO PROFILE  ${u.email}  (${u.id})`);

  // Report orphan profiles (profile whose auth user no longer exists) — informative only.
  const authIds = new Set(authUsers.map((u) => u.id));
  const orphans = (profiles ?? []).filter((p) => !authIds.has(String(p.id)));
  if (orphans.length) {
    console.log('\nProfiles without an auth user (left untouched):');
    for (const p of orphans) console.log(`  ${p.email}  (${p.id})`);
  }

  if (assignments.length === 0) {
    console.log('\nDry run only. To create profiles, pass --assign email=<organization-uuid>[:role] for each user (and --apply to write).');
    console.log('Existing profiles are never moved automatically. Review any account assigned to the wrong organization by hand.');
    return;
  }

  const orgIds = new Set((orgs ?? []).map((o) => String(o.id)));
  const plan: Array<{ authId: string; email: string; orgId: string; role: Role; fullName: string }> = [];
  for (const a of assignments) {
    if (!orgIds.has(a.orgId)) throw new Error(`Organization ${a.orgId} does not exist.`);
    const authUser = authUsers.find((u) => u.email?.toLowerCase() === a.email);
    if (!authUser) throw new Error(`No auth user with email ${a.email}. Create the user in Supabase Authentication first.`);
    if (profileByEmail.has(a.email)) throw new Error(`${a.email} already has a profile. This script never overwrites existing profiles.`);
    plan.push({ authId: authUser.id, email: a.email, orgId: a.orgId, role: a.role, fullName: a.email.split('@')[0] });
  }

  console.log(`\nPlanned profile creations (${plan.length}):`);
  for (const p of plan) {
    const orgName = orgs?.find((o) => String(o.id) === p.orgId)?.name ?? p.orgId;
    console.log(`  ${p.email} -> ${orgName} (${p.orgId}) as ${p.role}`);
  }
  if (!apply) {
    console.log('\nDry run: nothing written. Re-run with --apply to create these profiles.');
    return;
  }

  for (const p of plan) {
    const { error } = await admin.from('profiles').insert({
      id: p.authId,
      organization_id: p.orgId,
      full_name: p.fullName,
      email: p.email,
      role: p.role,
      department: null,
    });
    if (error) throw new Error(`Profile insert failed for ${p.email}: ${error.message}`);
    const { error: metaError } = await admin.auth.admin.updateUserById(p.authId, {
      app_metadata: { organization_id: p.orgId, role: p.role, provisioned_by: 'repair-profiles' },
    });
    if (metaError) console.warn(`  Profile created for ${p.email}, but app_metadata update failed: ${metaError.message}`);
    console.log(`  Created profile for ${p.email}`);
  }
  console.log('\nDone. Ask the user to sign in again.');
}

main().catch((err) => {
  console.error(`Repair failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
