// Edge Function: hindsight-reflect
// Uses POST /v1/default/banks/{bank}/reflect with documented fields query + include.facts.
import { authenticate, EdgeAuthError, jsonResponse, preflight, readBody, envObject, logSafe } from '../_shared/edge/auth.ts';
import { errorToJSON, IntegrationError } from '../_shared/errors.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return preflight();
  if (req.method !== 'POST') return jsonResponse({ ok: false, error: { code: 'invalid_request', message: 'Use POST.' } }, 405);
  try {
    await authenticate(req);
    const body = await readBody(req);
    const query = typeof body.query === 'string' ? body.query.trim() : '';
    if (query.length < 2) throw new IntegrationError('validation_error', 'Enter a question with at least 2 characters.');
    if (query.length > 2000) throw new IntegrationError('validation_error', 'Keep the question under 2000 characters.');
    // The shared Hindsight bank cannot currently constrain Reflect to one tenant.
    // Refuse the operation rather than risk returning another organization's data.
    return jsonResponse({ ok: false, error: { code: 'tenant_isolation_required', message: 'Hindsight Reflect is temporarily unavailable until organization-isolated banks or provider-side tenant filters are configured. Use Hindsight Recall instead.' } }, 503);
  } catch (err) {
    if (err instanceof IntegrationError) logSafe('reflect failed', { code: err.code, status: err.status ?? null });
    return jsonResponse({ ok: false, error: errorToJSON(err) }, err instanceof EdgeAuthError ? err.status : 200);
  }
});
