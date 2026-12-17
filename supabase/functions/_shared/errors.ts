export type IntegrationErrorCode =
  | 'not_configured'
  | 'auth_error'
  | 'insufficient_credits'
  | 'rate_limited'
  | 'invalid_request'
  | 'bank_not_found'
  | 'unavailable'
  | 'timeout'
  | 'invalid_response'
  | 'llm_blocked'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'validation_error'
  | 'conflict'
  | 'db_error'
  | 'unknown';

export interface SerializedError {
  code: IntegrationErrorCode;
  message: string;
  status?: number;
  details?: string;
}

export class IntegrationError extends Error {
  code: IntegrationErrorCode;
  status?: number;
  details?: string;

  constructor(code: IntegrationErrorCode, message: string, opts: { status?: number; details?: string } = {}) {
    super(message);
    this.name = 'IntegrationError';
    this.code = code;
    this.status = opts.status;
    this.details = opts.details;
  }

  toJSON(): SerializedError {
    const out: SerializedError = { code: this.code, message: this.message };
    if (this.status !== undefined) out.status = this.status;
    if (this.details) out.details = this.details;
    return out;
  }
}

/**
 * Remove anything that looks like a credential and trim long upstream text.
 * Safe to store in error_message and return to the browser.
 */
export function sanitizeErrorMessage(input: unknown, maxLength = 280): string {
  let text = input instanceof Error ? input.message : typeof input === 'string' ? input : String(input ?? '');
  text = text
    .replace(/hsk_[A-Za-z0-9_\-]+/g, '[redacted]')
    .replace(/AIza[0-9A-Za-z_\-]{16,}/g, '[redacted]')
    .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer [redacted]')
    .replace(/(api[_-]?key|authorization|x-goog-api-key)\s*[:=]\s*["']?[^\s"',}]+/gi, '$1=[redacted]')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length > maxLength) text = `${text.slice(0, maxLength - 1)}…`;
  return text;
}

export function errorToJSON(err: unknown): SerializedError {
  if (err instanceof IntegrationError) return err.toJSON();
  return { code: 'unknown', message: sanitizeErrorMessage(err) || 'Unexpected error.' };
}

export interface HttpResult {
  ok: boolean;
  status: number;
  text: string;
  headers: Headers | null;
  networkError?: boolean;
  timedOut?: boolean;
}

export interface HttpRequestOptions {
  timeoutMs: number;
  retries?: number;
  retryStatuses?: number[];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Per-request HTTP with its own timeout and bounded retries.
 * Retries only on network errors, timeouts, and the given retryable statuses.
 */
export async function httpRequest(url: string, init: RequestInit, opts: HttpRequestOptions): Promise<HttpResult> {
  const retries = Math.max(0, opts.retries ?? 0);
  const retryStatuses = opts.retryStatuses ?? [408, 425, 429, 500, 502, 503, 504];
  let last: HttpResult = { ok: false, status: 0, text: '', headers: null, networkError: true };

  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timer);
      const text = await response.text().catch(() => '');
      last = { ok: response.ok, status: response.status, text, headers: response.headers };
      if (response.ok) return last;
      if (!retryStatuses.includes(response.status) || attempt === retries) return last;
      const retryAfter = Number(response.headers.get('retry-after'));
      const waitMs = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 3000) : Math.min(400 * 2 ** attempt, 2000);
      await sleep(waitMs);
    } catch (err) {
      clearTimeout(timer);
      const timedOut = err instanceof Error && err.name === 'AbortError';
      last = { ok: false, status: 0, text: '', headers: null, networkError: !timedOut, timedOut };
      if (attempt === retries) return last;
      await sleep(Math.min(400 * 2 ** attempt, 2000));
    }
  }
  return last;
}

export function safeJsonParse<T = unknown>(text: string): T | null {
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export function upstreamDetail(text: string): string | undefined {
  if (!text) return undefined;
  const parsed = safeJsonParse<Record<string, unknown>>(text);
  let detail: unknown = text;
  if (parsed) {
    detail = parsed.detail ?? parsed.error ?? parsed.message ?? text;
    if (typeof detail !== 'string') {
      try {
        detail = JSON.stringify(detail);
      } catch {
        detail = text;
      }
    }
  }
  const clean = sanitizeErrorMessage(detail, 200);
  return clean || undefined;
}
