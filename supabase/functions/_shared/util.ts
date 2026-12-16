// Shared helpers for BTCCI Edge Functions (Deno). Secrets come from Supabase function secrets only.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

const ALLOWED = (Deno.env.get('ALLOWED_ORIGINS') ?? '*').split(',').map((s) => s.trim());
export function cors(req: Request) {
  const origin = req.headers.get('origin') ?? '';
  const allow = ALLOWED.includes('*') ? '*' : ALLOWED.includes(origin) ? origin : ALLOWED[0];
  return { 'Access-Control-Allow-Origin': allow, 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' };
}
export const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } });

export function adminClient(): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
}

/** Resolves the calling user from their JWT and checks a permission via the database (server-side). */
export async function requirePermission(req: Request, perm: string) {
  const auth = req.headers.get('Authorization') ?? '';
  const userClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: u } = await userClient.auth.getUser();
  if (!u.user) throw new HttpError(401, 'Not signed in');
  const { data: ok, error } = await userClient.rpc('has_permission', { perm });
  if (error || !ok) throw new HttpError(403, `Permission denied: ${perm}`);
  return { user: u.user, userClient };
}

/** Scheduler access: x-cron-secret header must equal CRON_SECRET. */
export function isCron(req: Request) {
  const s = Deno.env.get('CRON_SECRET');
  return !!s && req.headers.get('x-cron-secret') === s;
}

export class HttpError extends Error { constructor(public status: number, msg: string) { super(msg); } }

export function handler(fn: (req: Request) => Promise<Response>) {
  return async (req: Request) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
    if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405);
    try { return await fn(req); } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      console.error(e);
      return json(req, { error: status === 500 ? 'Internal error' : (e as Error).message }, status);
    }
  };
}

export const siteUrl = () => (Deno.env.get('SITE_URL') ?? 'http://localhost:5173').replace(/\/$/, '');
