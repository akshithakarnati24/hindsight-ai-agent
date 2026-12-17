// Shared helpers for Supabase Edge Functions (Deno runtime).
// Excluded from the Node tsconfig. Never logs or returns secrets.
import { createClient, type SupabaseClient, type User } from 'npm:@supabase/supabase-js@2';
import { errorToJSON, IntegrationError } from '../errors.ts';

export const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

export function preflight(): Response {
  return new Response(null, { status: 204, headers: corsHeaders });
}

export class EdgeAuthError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface Profile {
  id: string;
  organization_id: string;
  full_name: string;
  email: string;
  role: 'admin' | 'investigator' | 'viewer';
  department: string | null;
  created_at?: string;
}

export interface EdgeContext {
  user: User;
  profile: Profile;
  /** Service-role client. Use only after authenticate() and after scoping queries to profile.organization_id. */
  admin: SupabaseClient;
}

export async function authenticate(req: Request): Promise<EdgeContext> {
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    throw new EdgeAuthError(401, 'unauthorized', 'Sign in is required.');
  }
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !anonKey || !serviceKey) {
    throw new EdgeAuthError(500, 'db_error', 'Supabase function environment variables are not configured.');
  }
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await userClient.auth.getUser();
  if (error || !data.user) {
    throw new EdgeAuthError(401, 'unauthorized', 'Your session is not valid. Sign in again.');
  }
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: profile, error: profileError } = await admin
    .from('profiles')
    .select('id, organization_id, full_name, email, role, department')
    .eq('id', data.user.id)
    .single();
  if (profileError || !profile) {
    throw new EdgeAuthError(403, 'forbidden', 'No profile is linked to this account.');
  }
  return { user: data.user, profile: profile as Profile, admin };
}

export async function readBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const parsed = await req.json();
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function rpcError(err: unknown): { ok: false; error: ReturnType<typeof errorToJSON> } {
  if (err instanceof EdgeAuthError) {
    return { ok: false, error: { code: err.code as never, message: err.message } };
  }
  return { ok: false, error: errorToJSON(err) };
}

export function envObject(): Record<string, string | undefined> {
  return Deno.env.toObject();
}

export function logSafe(message: string, meta: Record<string, string | number | boolean | null> = {}): void {
  // Metadata only: never pass tokens, bodies, API keys or headers.
  console.error(`[connect-ai] ${message}`, JSON.stringify(meta));
}

export { IntegrationError };
