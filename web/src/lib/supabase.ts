import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabaseConfigured = Boolean(url && anon);

// Only the public anon key is used in the browser. Privileged keys live in Edge Functions.
export const supabase = createClient(url ?? 'http://localhost:54321', anon ?? 'missing-anon-key', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

/** Throws a readable error for Supabase responses. */
export function unwrap<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(friendlyError(res.error.message));
  return res.data as T;
}

export function friendlyError(msg: string): string {
  if (/row-level security|permission denied|42501/i.test(msg)) return 'You do not have permission to perform this action.';
  if (/duplicate key/i.test(msg)) return 'This record already exists.';
  if (/JWT|session/i.test(msg)) return 'Your session has expired. Please sign in again.';
  return msg.replace(/^.*?ERROR:\s*/, '');
}

export async function rpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T> {
  return unwrap(await supabase.rpc(fn, args)) as T;
}

export async function invokeFn<T = unknown>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    let msg = error.message;
    try { const ctx = (error as { context?: Response }).context; if (ctx) msg = (await ctx.json()).error ?? msg; } catch { /* ignore */ }
    throw new Error(msg);
  }
  return data as T;
}

/** Public URL for a public bucket, signed URL (short expiry) for private buckets. */
export function publicUrl(bucket: string, path?: string | null) {
  if (!path) return '';
  if (/^https?:\/\//.test(path)) return path;
  return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
}
export async function signedUrl(bucket: string, path: string, seconds = 120) {
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, seconds);
  if (error) throw new Error(friendlyError(error.message));
  return data.signedUrl;
}
export async function uploadFile(bucket: string, folder: string, file: File) {
  if (file.size > 5 * 1024 * 1024 && bucket !== 'public-media') throw new Error('File must be 5 MB or smaller.');
  const ext = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
  const path = `${folder}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from(bucket).upload(path, file, { upsert: false, contentType: file.type });
  if (error) throw new Error(friendlyError(error.message));
  return path;
}

/** Safe PostgREST `or` filter for a free-text search across columns. */
export function orIlike(fields: string[], q: string) {
  const v = q.replace(/[",()\\%*]/g, ' ').trim();
  return fields.map((f) => `${f}.ilike."%${v}%"`).join(',');
}
