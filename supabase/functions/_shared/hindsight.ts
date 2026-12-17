import {
  IntegrationError,
  httpRequest,
  safeJsonParse,
  sanitizeErrorMessage,
  upstreamDetail,
  type HttpResult,
} from './errors.ts';
import { withOrganization } from './memory.ts';

export type HealthStatus = 'Connected' | 'Degraded' | 'Unavailable' | 'Not Configured';

export interface HindsightConfig {
  apiKey: string | null;
  baseUrl: string;
  bankId: string;
}

export const DEFAULT_HINDSIGHT_BASE_URL = 'https://api.hindsight.vectorize.io';
export const DEFAULT_HINDSIGHT_BANK_ID = 'connect-ai-memory';

export function readHindsightConfig(env: Record<string, string | undefined>): HindsightConfig {
  const apiKey = (env.HINDSIGHT_API_KEY ?? '').trim();
  const baseUrl = (env.HINDSIGHT_API_URL ?? DEFAULT_HINDSIGHT_BASE_URL).trim().replace(/\/+$/, '');
  const bankId = (env.HINDSIGHT_BANK_ID ?? DEFAULT_HINDSIGHT_BANK_ID).trim() || DEFAULT_HINDSIGHT_BANK_ID;
  return { apiKey: apiKey || null, baseUrl, bankId };
}

export interface RetainItem {
  content: string;
  timestamp?: string;
  context?: string;
  metadata?: Record<string, string>;
  document_id?: string;
  tags?: string[];
  update_mode?: 'replace' | 'append';
}

export interface RetainResponse {
  success: boolean;
  bank_id: string;
  items_count: number;
  async: boolean;
  operation_id?: string | null;
}

export interface RecallScores {
  final: number | null;
  reranker: number | null;
  semantic: number | null;
  keyword: number | null;
}

/** A memory exactly as returned by POST /memories/recall (only documented fields). */
export interface RecallMemory {
  id: string;
  text: string;
  type: string | null;
  context: string | null;
  entities: string[] | null;
  occurred_start: string | null;
  occurred_end: string | null;
  mentioned_at: string | null;
  document_id: string | null;
  metadata: Record<string, string> | null;
  tags: string[] | null;
  chunk_id: string | null;
  proof_count: number | null;
  scores: RecallScores | null;
}

export interface ReflectMemory {
  id: string | null;
  text: string;
  type: string | null;
}

export interface ReflectResult {
  text: string;
  memories: ReflectMemory[];
}

function bankUrl(cfg: HindsightConfig, suffix: string): string {
  return `${cfg.baseUrl}/v1/default/banks/${encodeURIComponent(cfg.bankId)}${suffix}`;
}

function authHeaders(cfg: HindsightConfig): Record<string, string> {
  return {
    Authorization: `Bearer ${cfg.apiKey}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
}

function requireKey(cfg: HindsightConfig): string {
  if (!cfg.apiKey) {
    throw new IntegrationError('not_configured', 'Hindsight is not configured. Set HINDSIGHT_API_KEY as a server secret.');
  }
  return cfg.apiKey;
}

function classify(cfg: HindsightConfig, result: HttpResult): IntegrationError {
  const detail = upstreamDetail(result.text);
  const suffix = detail ? ` (${detail})` : '';
  if (result.timedOut) {
    return new IntegrationError('timeout', 'The Hindsight request timed out. Try again.');
  }
  if (result.networkError || result.status === 0) {
    return new IntegrationError('unavailable', 'CONNECT AI could not reach Hindsight. Check the network and try again.');
  }
  const { status } = result;
  if (status === 401 || status === 403) {
    return new IntegrationError('auth_error', `Hindsight rejected the API key. Check the HINDSIGHT_API_KEY secret.${suffix}`, { status, details: detail });
  }
  if (status === 402) {
    return new IntegrationError('insufficient_credits', 'The Hindsight account has insufficient credits.', { status, details: detail });
  }
  if (status === 429) {
    return new IntegrationError('rate_limited', `Hindsight rate limit or quota reached (HTTP 429).${suffix}`, { status, details: detail });
  }
  if (status === 404) {
    return new IntegrationError('bank_not_found', `Hindsight returned 404 for bank "${cfg.bankId}". Check HINDSIGHT_BANK_ID.${suffix}`, { status, details: detail });
  }
  if (status >= 400 && status < 500) {
    return new IntegrationError('invalid_request', `Hindsight rejected the request (HTTP ${status}).${suffix}`, { status, details: detail });
  }
  return new IntegrationError('unavailable', `Hindsight is unavailable (HTTP ${status}).${suffix}`, { status, details: detail });
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function mapRecallMemory(raw: unknown): RecallMemory | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.text !== 'string') return null;
  const scoresRaw = r.scores && typeof r.scores === 'object' ? (r.scores as Record<string, unknown>) : null;
  const metadataRaw = r.metadata && typeof r.metadata === 'object' ? (r.metadata as Record<string, unknown>) : null;
  const metadata: Record<string, string> | null = metadataRaw
    ? Object.fromEntries(Object.entries(metadataRaw).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]))
    : null;
  return {
    id: r.id,
    text: r.text,
    type: typeof r.type === 'string' ? r.type : null,
    context: typeof r.context === 'string' ? r.context : null,
    entities: Array.isArray(r.entities) ? r.entities.filter((e): e is string => typeof e === 'string') : null,
    occurred_start: typeof r.occurred_start === 'string' ? r.occurred_start : null,
    occurred_end: typeof r.occurred_end === 'string' ? r.occurred_end : null,
    mentioned_at: typeof r.mentioned_at === 'string' ? r.mentioned_at : null,
    document_id: typeof r.document_id === 'string' ? r.document_id : null,
    metadata,
    tags: Array.isArray(r.tags) ? r.tags.filter((e): e is string => typeof e === 'string') : null,
    chunk_id: typeof r.chunk_id === 'string' ? r.chunk_id : null,
    proof_count: typeof r.proof_count === 'number' ? r.proof_count : null,
    scores: scoresRaw
      ? { final: num(scoresRaw.final), reranker: num(scoresRaw.reranker), semantic: num(scoresRaw.semantic), keyword: num(scoresRaw.keyword) }
      : null,
  };
}

/**
 * RETAIN — POST /v1/default/banks/{bank_id}/memories
 * Uses only documented request fields: items[] with content, timestamp, context,
 * metadata, document_id, tags, update_mode; and the documented `async` flag.
 */
export async function retainMemories(cfg: HindsightConfig, items: RetainItem[], opts: { timeoutMs?: number; retries?: number } = {}): Promise<RetainResponse> {
  requireKey(cfg);
  if (!items.length) throw new IntegrationError('validation_error', 'No memory content was provided.');
  const body: Record<string, unknown> = { items, async: false };
  const result = await httpRequest(
    bankUrl(cfg, '/memories'),
    { method: 'POST', headers: authHeaders(cfg), body: JSON.stringify(body) },
    { timeoutMs: opts.timeoutMs ?? 90_000, retries: opts.retries ?? 2 },
  );
  if (!result.ok) throw classify(cfg, result);
  const parsed = safeJsonParse<RetainResponse>(result.text);
  if (parsed && parsed.success === false) {
    throw new IntegrationError('invalid_request', 'Hindsight did not accept the memory.');
  }
  return {
    success: parsed?.success ?? true,
    bank_id: parsed?.bank_id ?? cfg.bankId,
    items_count: parsed?.items_count ?? items.length,
    async: parsed?.async ?? false,
  };
}

/**
 * RETAIN (tenant-safe) — the only retain entry point application code should use.
 * Forces `metadata.organization_id` onto every item before the request is sent, so a
 * caller can never forget the tag (the bug that made legacy memories invisible to Recall).
 */
export async function retainForOrganization(
  cfg: HindsightConfig,
  organizationId: string,
  items: RetainItem[],
  opts: { timeoutMs?: number; retries?: number } = {},
): Promise<RetainResponse> {
  const org = organizationId.trim();
  if (!org) throw new IntegrationError('validation_error', 'An organization scope is required for Hindsight retain.');
  if (!items.length) throw new IntegrationError('validation_error', 'No memory content was provided.');
  return retainMemories(cfg, items.map((item) => withOrganization(item, org)), opts);
}

/**
 * Tenant filter used by Recall. Exact match on metadata.organization_id. Memories without
 * the tag (legacy records retained before tenant tagging) are excluded (fail closed).
 * Exported so it is unit-tested directly.
 */
export function filterMemoriesForOrganization(memories: RecallMemory[], organizationId: string): RecallMemory[] {
  const tenant = organizationId.trim();
  if (!tenant) return [];
  return memories.filter((m) => typeof m.metadata?.organization_id === 'string' && m.metadata.organization_id.trim() === tenant);
}

/**
 * RECALL — POST /v1/default/banks/{bank_id}/memories/recall
 * Sends only the documented required field `query`. Returns the actual results.
 */
export async function recallMemories(cfg: HindsightConfig, query: string, organizationId: string, opts: { timeoutMs?: number; retries?: number } = {}): Promise<RecallMemory[]> {
  requireKey(cfg);
  const tenantId = organizationId.trim();
  if (!tenantId) throw new IntegrationError('validation_error', 'An organization scope is required for Hindsight recall.');
  const clean = query.trim();
  if (clean.length < 2) throw new IntegrationError('validation_error', 'Enter a search query with at least 2 characters.');
  if (clean.length > 4000) throw new IntegrationError('validation_error', 'The search query is too long. Keep it under 4000 characters.');
  const result = await httpRequest(
    bankUrl(cfg, '/memories/recall'),
    { method: 'POST', headers: authHeaders(cfg), body: JSON.stringify({ query: clean }) },
    { timeoutMs: opts.timeoutMs ?? 30_000, retries: opts.retries ?? 2 },
  );
  if (!result.ok) throw classify(cfg, result);
  const parsed = safeJsonParse<{ results?: unknown[] }>(result.text);
  if (!parsed || !Array.isArray(parsed.results)) {
    throw new IntegrationError('invalid_response', 'Hindsight returned an unexpected recall response.');
  }
  // Hindsight currently uses a shared bank. Fail closed: only return memories
  // explicitly tagged with the authenticated tenant's organization_id. Legacy
  // untagged memories are intentionally excluded until safely re-ingested.
  // NOTE: provider-side scoping is still required for full isolation (see DEPLOYMENT.md).
  const mapped = parsed.results.map(mapRecallMemory).filter((m): m is RecallMemory => m !== null);
  return filterMemoriesForOrganization(mapped, tenantId);
}

/**
 * REFLECT — POST /v1/default/banks/{bank_id}/reflect
 * Uses documented fields: query and include.facts.
 */
export async function reflectOnBank(cfg: HindsightConfig, query: string, opts: { timeoutMs?: number; retries?: number } = {}): Promise<ReflectResult> {
  requireKey(cfg);
  const clean = query.trim();
  if (clean.length < 2) throw new IntegrationError('validation_error', 'Enter a question with at least 2 characters.');
  const result = await httpRequest(
    bankUrl(cfg, '/reflect'),
    { method: 'POST', headers: authHeaders(cfg), body: JSON.stringify({ query: clean, include: { facts: {} } }) },
    { timeoutMs: opts.timeoutMs ?? 60_000, retries: opts.retries ?? 1 },
  );
  if (!result.ok) throw classify(cfg, result);
  const parsed = safeJsonParse<{ text?: unknown; based_on?: { memories?: unknown[] } }>(result.text);
  if (!parsed || typeof parsed.text !== 'string') {
    throw new IntegrationError('invalid_response', 'Hindsight returned an unexpected reflect response.');
  }
  const memoriesRaw = Array.isArray(parsed.based_on?.memories) ? parsed.based_on!.memories! : [];
  const memories: ReflectMemory[] = memoriesRaw
    .map((raw): ReflectMemory | null => {
      if (!raw || typeof raw !== 'object') return null;
      const r = raw as Record<string, unknown>;
      const text = typeof r.text === 'string' ? r.text : '';
      if (!text) return null;
      return { id: typeof r.id === 'string' ? r.id : null, text, type: typeof r.type === 'string' ? r.type : null };
    })
    .filter((m): m is ReflectMemory => m !== null);
  return { text: parsed.text, memories };
}

export interface HindsightHealth {
  status: HealthStatus;
  detail: string;
  bankId: string;
  bankFound?: boolean;
  factCount?: number | null;
  latencyMs?: number;
  configured: boolean;
}

/** Health probe: GET /v1/default/banks (documented list endpoint, q + limit params). */
export async function checkHindsight(cfg: HindsightConfig): Promise<HindsightHealth> {
  if (!cfg.apiKey) {
    return {
      status: 'Not Configured',
      detail: 'HINDSIGHT_API_KEY is not set. Retain and Recall are disabled until the secret is added.',
      bankId: cfg.bankId,
      configured: false,
    };
  }
  const started = Date.now();
  const headers = authHeaders(cfg);
  const listUrl = `${cfg.baseUrl}/v1/default/banks?q=${encodeURIComponent(cfg.bankId)}&limit=25`;
  const result = await httpRequest(listUrl, { method: 'GET', headers }, { timeoutMs: 8_000, retries: 0 });
  const latencyMs = Date.now() - started;
  if (!result.ok) {
    const err = classify(cfg, result);
    if (err.code === 'auth_error') {
      return { status: 'Degraded', detail: 'The Hindsight API key was rejected. Check HINDSIGHT_API_KEY.', bankId: cfg.bankId, configured: true, latencyMs };
    }
    if (err.code === 'insufficient_credits') {
      return { status: 'Degraded', detail: 'Hindsight credentials are valid, but the account has insufficient credits.', bankId: cfg.bankId, configured: true, latencyMs };
    }
    if (err.code === 'rate_limited') {
      return { status: 'Degraded', detail: 'Hindsight rate limit or quota reached. Try again later.', bankId: cfg.bankId, configured: true, latencyMs };
    }
    return { status: 'Unavailable', detail: `Hindsight API did not respond correctly (${err.code}).`, bankId: cfg.bankId, configured: true, latencyMs };
  }
  const parsed = safeJsonParse<{ banks?: Array<Record<string, unknown>> }>(result.text);
  const banks = Array.isArray(parsed?.banks) ? parsed!.banks! : [];
  let match = banks.find((b) => b.bank_id === cfg.bankId);
  if (!match) {
    // Fallback: look up the exact bank id with the q filter.
    const exact = await httpRequest(
      `${cfg.baseUrl}/v1/default/banks?q=${encodeURIComponent(cfg.bankId)}&limit=100`,
      { method: 'GET', headers },
      { timeoutMs: 8_000, retries: 0 },
    );
    if (exact.ok) {
      const exactParsed = safeJsonParse<{ banks?: Array<Record<string, unknown>> }>(exact.text);
      match = (exactParsed?.banks ?? []).find((b) => b.bank_id === cfg.bankId);
    }
  }
  if (!match) {
    return {
      status: 'Degraded',
      detail: `Hindsight is reachable, but memory bank "${cfg.bankId}" was not found for this API key.`,
      bankId: cfg.bankId,
      configured: true,
      bankFound: false,
      latencyMs,
    };
  }
  const factCount = typeof match.fact_count === 'number' ? match.fact_count : null;
  return {
    status: 'Connected',
    detail: `Memory bank "${cfg.bankId}" is active${factCount !== null ? ` with ${factCount} stored facts` : ''}.`,
    bankId: cfg.bankId,
    configured: true,
    bankFound: true,
    factCount,
    latencyMs,
  };
}

export { sanitizeErrorMessage };
