// Edge Function: hindsight-recall
// Returns the actual memories from POST /v1/default/banks/{bank}/memories/recall.
// Never fabricates memories or scores.
import { authenticate, EdgeAuthError, jsonResponse, preflight, readBody, envObject, logSafe } from '../_shared/edge/auth.ts';
import { errorToJSON, IntegrationError } from '../_shared/errors.ts';
import { readHindsightConfig, recallMemories } from '../_shared/hindsight.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return preflight();
  if (req.method !== 'POST') return jsonResponse({ ok: false, error: { code: 'invalid_request', message: 'Use POST.' } }, 405);
  try {
    const ctx = await authenticate(req);
    const body = await readBody(req);
    const query = typeof body.query === 'string' ? body.query.trim() : '';
    if (query.length < 2) throw new IntegrationError('validation_error', 'Enter a search query with at least 2 characters.');
    if (query.length > 2000) throw new IntegrationError('validation_error', 'Keep the search query under 2000 characters.');
    const cfg = readHindsightConfig(envObject());
    const results = await recallMemories(cfg, query, ctx.profile.organization_id);
    return jsonResponse({ ok: true, bank_id: cfg.bankId, query, results, count: results.length });
  } catch (err) {
    const out = { ok: false, error: errorToJSON(err) };
    if (err instanceof IntegrationError) logSafe('recall failed', { code: err.code, status: err.status ?? null });
    return jsonResponse(out, err instanceof EdgeAuthError ? err.status : 200);
  }
});
