import {
  IntegrationError,
  httpRequest,
  safeJsonParse,
  upstreamDetail,
  type HttpResult,
  type SerializedError,
} from './errors.ts';

export interface GeminiConfig {
  apiKey: string | null;
  model: string;
  baseUrl: string;
}

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash';
export const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com';

export function readGeminiConfig(env: Record<string, string | undefined>): GeminiConfig {
  const apiKey = (env.LLM_API_KEY ?? env.GEMINI_API_KEY ?? '').trim();
  const model = (env.GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
  const baseUrl = (env.GEMINI_API_BASE_URL ?? DEFAULT_GEMINI_BASE_URL).trim().replace(/\/+$/, '');
  return { apiKey: apiKey || null, model, baseUrl };
}

function classifyGemini(result: HttpResult, model: string): IntegrationError {
  const detail = upstreamDetail(result.text);
  const suffix = detail ? ` (${detail})` : '';
  if (result.timedOut) {
    return new IntegrationError('timeout', 'The AI model request timed out. Try again.');
  }
  if (result.networkError || result.status === 0) {
    return new IntegrationError('unavailable', 'CONNECT AI could not reach the AI model service. Try again.');
  }
  const { status } = result;
  if (status === 401 || status === 403) {
    return new IntegrationError('auth_error', `The AI model service rejected the API key. Check LLM_API_KEY.${suffix}`, { status, details: detail });
  }
  if (status === 404) {
    return new IntegrationError('invalid_request', `Gemini model "${model}" was not found or is not available for this key. Set GEMINI_MODEL to an available model.${suffix}`, { status, details: detail });
  }
  if (status === 429) {
    return new IntegrationError('rate_limited', `Gemini rate limit or quota reached (HTTP 429).${suffix}`, { status, details: detail });
  }
  if (status >= 400 && status < 500) {
    return new IntegrationError('invalid_request', `Gemini rejected the request (HTTP ${status}).${suffix}`, { status, details: detail });
  }
  return new IntegrationError('unavailable', `Gemini is unavailable (HTTP ${status}).${suffix}`, { status, details: detail });
}

export interface GenerateJsonInput {
  systemInstruction: string;
  prompt: string;
  /** JSON Schema for Gemini structured output (lowercase JSON Schema types). */
  schema: Record<string, unknown>;
  temperature?: number;
}

/**
 * Calls Gemini generateContent with structured JSON output.
 * Uses responseMimeType + responseJsonSchema (current documented format).
 */
export async function generateJson(cfg: GeminiConfig, input: GenerateJsonInput, opts: { timeoutMs?: number; retries?: number } = {}): Promise<unknown> {
  if (!cfg.apiKey) {
    throw new IntegrationError('not_configured', 'Gemini is not configured. Set LLM_API_KEY as a server secret.');
  }
  const url = `${cfg.baseUrl}/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`;
  const body = {
    systemInstruction: { parts: [{ text: input.systemInstruction }] },
    contents: [{ role: 'user', parts: [{ text: input.prompt }] }],
    generationConfig: {
      temperature: input.temperature ?? 0.2,
      responseMimeType: 'application/json',
      responseJsonSchema: input.schema,
    },
  };
  const result = await httpRequest(
    url,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'x-goog-api-key': cfg.apiKey,
      },
      body: JSON.stringify(body),
    },
    { timeoutMs: opts.timeoutMs ?? 90_000, retries: opts.retries ?? 2 },
  );
  if (!result.ok) throw classifyGemini(result, cfg.model);
  const parsed = safeJsonParse<{
    promptFeedback?: { blockReason?: string };
    candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string }> } }>;
  }>(result.text);
  if (!parsed) {
    throw new IntegrationError('invalid_response', 'Gemini returned a response that was not valid JSON.');
  }
  if (parsed.promptFeedback?.blockReason) {
    throw new IntegrationError('llm_blocked', `Gemini blocked the prompt (${parsed.promptFeedback.blockReason}).`);
  }
  const candidate = parsed.candidates?.[0];
  const text = candidate?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  if (!text.trim()) {
    throw new IntegrationError('invalid_response', `Gemini returned no content${candidate?.finishReason ? ` (finish reason: ${candidate.finishReason})` : ''}.`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new IntegrationError('invalid_response', 'Gemini returned text that could not be parsed as JSON.');
  }
}

export interface GeminiHealth {
  status: 'Connected' | 'Degraded' | 'Unavailable' | 'Not Configured';
  detail: string;
  model: string;
  configured: boolean;
  latencyMs?: number;
}

/**
 * Lists model ids available to this key that support generateContent.
 * Used by the health probe when GEMINI_MODEL is not found, so the operator gets the exact
 * names their key can use instead of guessing. Returns an empty list on any failure.
 */
export async function listGeminiModels(cfg: GeminiConfig): Promise<string[]> {
  if (!cfg.apiKey) return [];
  const names: string[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < 3; page++) {
    const url = `${cfg.baseUrl}/v1beta/models?pageSize=100${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
    const result = await httpRequest(url, { method: 'GET', headers: { Accept: 'application/json', 'x-goog-api-key': cfg.apiKey } }, { timeoutMs: 8_000, retries: 0 });
    if (!result.ok) break;
    const parsed = safeJsonParse<{ models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>; nextPageToken?: string }>(result.text);
    for (const m of parsed?.models ?? []) {
      if (typeof m.name !== 'string') continue;
      const methods = Array.isArray(m.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
      if (methods.length === 0 || methods.includes('generateContent')) names.push(m.name.replace(/^models\//, ''));
    }
    pageToken = parsed?.nextPageToken;
    if (!pageToken) break;
  }
  return names;
}

/** Health probe: GET /v1beta/models/{model} to verify the key and model without spending tokens. */
export async function checkGemini(cfg: GeminiConfig): Promise<GeminiHealth> {
  if (!cfg.apiKey) {
    return {
      status: 'Not Configured',
      detail: 'LLM_API_KEY is not set. AI investigations are disabled until the secret is added.',
      model: cfg.model,
      configured: false,
    };
  }
  const started = Date.now();
  const result = await httpRequest(
    `${cfg.baseUrl}/v1beta/models/${encodeURIComponent(cfg.model)}`,
    { method: 'GET', headers: { Accept: 'application/json', 'x-goog-api-key': cfg.apiKey } },
    { timeoutMs: 8_000, retries: 0 },
  );
  const latencyMs = Date.now() - started;
  if (result.ok) {
    return { status: 'Connected', detail: `Gemini model "${cfg.model}" is available for this API key.`, model: cfg.model, configured: true, latencyMs };
  }
  const err = classifyGemini(result, cfg.model);
  if (err.code === 'auth_error') {
    return { status: 'Degraded', detail: 'The Gemini API key was rejected. Check LLM_API_KEY.', model: cfg.model, configured: true, latencyMs };
  }
  if (err.code === 'invalid_request') {
    const available = await listGeminiModels(cfg);
    const hint = available.length
      ? ` Set GEMINI_MODEL to one of the models available for this key: ${available.slice(0, 6).join(', ')}.`
      : ' Check GEMINI_MODEL against the models available in Google AI Studio for this key.';
    return {
      status: 'Degraded',
      detail: `Gemini model "${cfg.model}" is not available for this API key.${hint}`,
      model: cfg.model,
      configured: true,
      latencyMs,
    };
  }
  if (err.code === 'rate_limited') {
    return { status: 'Degraded', detail: 'Gemini rate limit or quota reached (HTTP 429).', model: cfg.model, configured: true, latencyMs };
  }
  return { status: 'Unavailable', detail: 'Gemini did not respond correctly. Try again later.', model: cfg.model, configured: true, latencyMs };
}

export type { SerializedError };
