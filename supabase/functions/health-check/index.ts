// Edge Function: health-check
// Honest status only: Connected, Degraded, Unavailable or Not Configured.
// Never returns API keys or secret values.
import { authenticate, EdgeAuthError, jsonResponse, preflight, envObject } from '../_shared/edge/auth.ts';
import { errorToJSON } from '../_shared/errors.ts';
import { checkHindsight, readHindsightConfig } from '../_shared/hindsight.ts';
import { checkGemini, readGeminiConfig } from '../_shared/gemini.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return preflight();
  if (req.method !== 'POST') return jsonResponse({ ok: false, error: { code: 'invalid_request', message: 'Use POST.' } }, 405);
  try {
    const { admin } = await authenticate(req);
    const env = envObject();
    const hCfg = readHindsightConfig(env);
    const gCfg = readGeminiConfig(env);

    let database: { status: string; detail: string };
    try {
      const { error } = await admin.from('organizations').select('id').limit(1);
      database = error
        ? { status: 'Degraded', detail: `Supabase query failed: ${error.message}` }
        : { status: 'Connected', detail: 'Supabase PostgreSQL is reachable. Row Level Security protects organization data.' };
    } catch {
      database = { status: 'Unavailable', detail: 'Supabase PostgreSQL could not be reached.' };
    }

    const [hindsight, llm] = await Promise.all([checkHindsight(hCfg), checkGemini(gCfg)]);
    return jsonResponse({
      ok: true,
      mode: 'supabase',
      previewOnly: false,
      checkedAt: new Date().toISOString(),
      database,
      hindsight,
      llm,
      bank: { id: hCfg.bankId },
    });
  } catch (err) {
    return jsonResponse({ ok: false, error: errorToJSON(err) }, err instanceof EdgeAuthError ? err.status : 200);
  }
});
