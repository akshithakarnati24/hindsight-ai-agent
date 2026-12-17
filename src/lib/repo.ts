import { getSupabase, supabaseEnv } from './supabase';
import type { Profile, RpcEnvelope } from './types';

/**
 * Three data modes:
 *  - "supabase":      production. Supabase Auth + PostgreSQL + RLS + Edge Functions.
 *  - "local":         PREVIEW ONLY. Local Node server with SQLite. Every screen labels this mode.
 *  - "misconfigured": a production build without Supabase variables. Nothing is demoed; the app
 *                     shows a configuration screen instead of silently falling back to preview.
 * The frontend never uses a service role key and never sees HINDSIGHT_API_KEY or LLM_API_KEY.
 */
export type DataMode = 'local' | 'supabase' | 'misconfigured';

export const CONFIG_ERROR_MESSAGE =
  'This production build is missing its Supabase configuration (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY). ' +
  'Set the build environment variables described in DEPLOYMENT.md and redeploy.';

function resolveMode(): DataMode {
  const explicit = import.meta.env.VITE_DATA_MODE;
  // Preview mode is only allowed in development, or when explicitly opted in (local static demo builds).
  const previewAllowed = !import.meta.env.PROD || import.meta.env.VITE_ALLOW_PREVIEW === 'true';
  if (explicit === 'supabase') return 'supabase';
  if (explicit === 'local') return previewAllowed ? 'local' : 'misconfigured';
  // No explicit mode: use Supabase when both public client variables exist.
  if (supabaseEnv()) return 'supabase';
  return previewAllowed ? 'local' : 'misconfigured';
}

export const DATA_MODE: DataMode = resolveMode();
export const IS_PREVIEW = DATA_MODE === 'local';
export const IS_MISCONFIGURED = DATA_MODE === 'misconfigured';

const TOKEN_KEY = 'connectai_preview_token';

export class RepoError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.name = 'RepoError';
    this.code = code;
  }
}

async function localFetch<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  if (IS_MISCONFIGURED) throw new RepoError(CONFIG_ERROR_MESSAGE, 'config_error');
  const token = typeof window !== 'undefined' ? window.localStorage.getItem(TOKEN_KEY) : null;
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new RepoError('The preview server is not reachable. Start it with "npm start".', 'network_error');
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string } } | null)?.error;
    // A static host answers /api/* with its HTML 404 page: make that unmistakable.
    if (!err && res.status === 404) {
      throw new RepoError('The application is running without its API backend (HTTP 404). This build is not connected to Supabase.', 'backend_missing');
    }
    throw new RepoError(err?.message ?? `Request failed (HTTP ${res.status}).`, err?.code ?? 'request_failed');
  }
  return data as T;
}

function cleanError(error: { message?: string; code?: string } | null | undefined, fallback: string): RepoError {
  const message = error?.message && error.message.length < 240 ? error.message : fallback;
  return new RepoError(message);
}

async function supabaseRpc(name: string, body: Record<string, unknown>): Promise<RpcEnvelope> {
  const supabase = getSupabase();
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    let message = 'The server function could not be reached. Check that the Edge Functions are deployed.';
    let code = 'function_error';
    const context = (error as { context?: { json?: () => Promise<unknown> } }).context;
    if (context && typeof context.json === 'function') {
      try {
        const parsed = (await context.json()) as { error?: { code?: string; message?: string } };
        if (parsed?.error?.message) {
          message = parsed.error.message;
          code = parsed.error.code ?? code;
        }
      } catch {
        // Keep the generic safe message.
      }
    }
    throw new RepoError(message, code);
  }
  if (!data || typeof data !== 'object') {
    throw new RepoError('The server function returned an empty response.', 'empty_response');
  }
  return data as RpcEnvelope;
}

export const repo = {
  mode: DATA_MODE,
  previewOnly: IS_PREVIEW,

  auth: {
    async signIn(email: string, password: string): Promise<Profile> {
      if (DATA_MODE === 'misconfigured') throw new RepoError(CONFIG_ERROR_MESSAGE, 'config_error');
      if (DATA_MODE === 'supabase') {
        const supabase = getSupabase();
        const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error || !data.user) throw cleanError(error, 'Email or password is incorrect.');
        const { data: profile, error: profileError } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', data.user.id)
          .maybeSingle();
        if (profileError) {
          // The password was accepted, but the profile could not be read (database/RLS/network).
          // Keep the session: once an administrator fixes provisioning, a retry succeeds.
          throw new RepoError(
            'You signed in, but your CONNECT AI profile could not be loaded. This is a database configuration problem, not a wrong password. ' +
              `(${profileError.code ?? 'profile_read_failed'})`,
            'profile_read_failed',
          );
        }
        if (!profile) {
          await supabase.auth.signOut();
          throw new RepoError(
            'Your account has no CONNECT AI profile yet. An administrator must add you to an organization before you can sign in.',
            'profile_missing',
          );
        }
        return profile as Profile;
      }
      const res = await localFetch<{ token: string; user: Profile }>('/api/auth/login', {
        body: { email: email.trim(), password },
      });
      window.localStorage.setItem(TOKEN_KEY, res.token);
      return res.user;
    },

    async me(): Promise<Profile | null> {
      if (DATA_MODE === 'misconfigured') throw new RepoError(CONFIG_ERROR_MESSAGE, 'config_error');
      if (DATA_MODE === 'supabase') {
        const supabase = getSupabase();
        const { data } = await supabase.auth.getSession();
        if (!data.session?.user) return null;
        const { data: profile, error } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', data.session.user.id)
          .maybeSingle();
        if (error) {
          throw new RepoError(
            `Your session is valid, but your CONNECT AI profile could not be loaded (${error.code ?? 'profile_read_failed'}).`,
            'profile_read_failed',
          );
        }
        return (profile as Profile | null) ?? null;
      }
      if (!window.localStorage.getItem(TOKEN_KEY)) return null;
      try {
        const res = await localFetch<{ user: Profile }>('/api/auth/me', { method: 'GET' });
        return res.user;
      } catch (err) {
        // Only discard the token when the server rejected it; keep it on network hiccups.
        if (err instanceof RepoError && err.code !== 'network_error') window.localStorage.removeItem(TOKEN_KEY);
        return null;
      }
    },

    async signOut(): Promise<void> {
      if (DATA_MODE === 'supabase') {
        const supabase = getSupabase();
        await supabase.auth.signOut();
        return;
      }
      if (DATA_MODE === 'misconfigured') return;
      try {
        await localFetch('/api/auth/logout', { body: {} });
      } catch {
        // Local sign-out still clears the token.
      }
      window.localStorage.removeItem(TOKEN_KEY);
    },
  },

  async select<T = Record<string, unknown>>(table: string): Promise<T[]> {
    if (DATA_MODE === 'supabase') {
      const supabase = getSupabase();
      const { data, error } = await supabase.from(table).select('*');
      if (error) throw cleanError(error, `Could not load ${table}.`);
      return (data ?? []) as T[];
    }
    const res = await localFetch<{ rows: T[] }>('/api/db/select', { body: { table } });
    return res.rows;
  },

  async insert<T = Record<string, unknown>>(table: string, row: Record<string, unknown>): Promise<T> {
    if (DATA_MODE === 'supabase') {
      const supabase = getSupabase();
      const { data, error } = await supabase.from(table).insert(row).select('*').single();
      if (error) throw cleanError(error, `Could not save to ${table}.`);
      return data as T;
    }
    const res = await localFetch<{ row: T }>('/api/db/insert', { body: { table, row } });
    return res.row;
  },

  async update<T = Record<string, unknown>>(table: string, id: string, patch: Record<string, unknown>): Promise<T> {
    if (DATA_MODE === 'supabase') {
      const supabase = getSupabase();
      const { data, error } = await supabase.from(table).update(patch).eq('id', id).select('*').single();
      if (error) throw cleanError(error, `Could not update ${table}.`);
      return data as T;
    }
    const res = await localFetch<{ row: T }>('/api/db/update', { body: { table, id, patch } });
    return res.row;
  },

  async remove(table: string, match: Record<string, string>): Promise<void> {
    if (DATA_MODE === 'supabase') {
      const supabase = getSupabase();
      const { error } = await supabase.from(table).delete().match(match);
      if (error) throw cleanError(error, `Could not remove from ${table}.`);
      return;
    }
    await localFetch('/api/db/delete', { body: { table, match } });
  },

  /** Calls a server function. Always server-side: Edge Function (Supabase) or preview API. */
  async rpc<T = RpcEnvelope>(name: string, body: Record<string, unknown> = {}): Promise<T> {
    if (DATA_MODE === 'supabase') {
      const data = await supabaseRpc(name, body);
      return data as T;
    }
    const data = await localFetch<T>(`/api/rpc/${name}`, { body });
    return data;
  },
};

export { supabaseRpc };
