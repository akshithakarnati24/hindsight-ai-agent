// Edge Function: admin-create-user
// Admins create a Supabase Auth user and a profile in their own organization.
import { authenticate, EdgeAuthError, jsonResponse, preflight, readBody, logSafe } from '../_shared/edge/auth.ts';
import { errorToJSON, IntegrationError, sanitizeErrorMessage } from '../_shared/errors.ts';
import { edgeLogActivity } from '../_shared/edge/memoryData.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return preflight();
  if (req.method !== 'POST') return jsonResponse({ ok: false, error: { code: 'invalid_request', message: 'Use POST.' } }, 405);
  try {
    const ctx = await authenticate(req);
    const { profile, admin } = ctx;
    if (profile.role !== 'admin') {
      return jsonResponse({ ok: false, error: { code: 'forbidden', message: 'Only administrators can create users.' } });
    }
    const body = await readBody(req);
    const fullName = String(body.full_name ?? '').trim();
    const email = String(body.email ?? '').trim().toLowerCase();
    const role = String(body.role ?? 'viewer');
    const department = body.department ? String(body.department).trim() : null;
    const password = String(body.password ?? '');
    if (fullName.length < 2) throw new IntegrationError('validation_error', 'Full name is required.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new IntegrationError('validation_error', 'Enter a valid email address.');
    if (!['admin', 'investigator', 'viewer'].includes(role)) throw new IntegrationError('validation_error', 'Role must be admin, investigator or viewer.');
    if (password.length < 8) throw new IntegrationError('validation_error', 'Password must be at least 8 characters.');

    // app_metadata is trusted server-side metadata. The signup trigger creates the profile
    // atomically with the admin's organization and the requested role; user_metadata is
    // used for display fields only.
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName, department },
      app_metadata: { organization_id: profile.organization_id, role, provisioned_by: profile.id },
    });
    if (createError || !created.user) {
      const lower = `${createError?.message ?? ''}`.toLowerCase();
      if (lower.includes('already') || lower.includes('exists') || lower.includes('registered')) {
        return jsonResponse({ ok: false, error: { code: 'conflict', message: 'A user with this email already exists.' } });
      }
      throw new IntegrationError('invalid_request', `The user could not be created: ${sanitizeErrorMessage(createError?.message ?? 'unknown error')}`);
    }

    const { data: updated, error: updateError } = await admin
      .from('profiles')
      .update({ full_name: fullName, role, department, organization_id: profile.organization_id })
      .eq('id', created.user.id)
      .select('id, organization_id, full_name, email, role, department, created_at')
      .single();

    if (updateError || !updated) {
      logSafe('profile update failed after user creation', { code: updateError?.code ?? 'unknown' });
      return jsonResponse({ ok: false, error: { code: 'db_error', message: 'The auth user was created, but the profile could not be updated. Fix the profile in the Supabase dashboard.' } });
    }

    await edgeLogActivity(admin, profile, 'user.created', 'profile', updated.id, { email, role });
    return jsonResponse({ ok: true, profile: updated });
  } catch (err) {
    return jsonResponse({ ok: false, error: errorToJSON(err) }, err instanceof EdgeAuthError ? err.status : 200);
  }
});
