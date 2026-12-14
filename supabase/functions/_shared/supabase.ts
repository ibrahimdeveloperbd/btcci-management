// Supabase clients for Edge Functions.
//
// userClient: carries the caller's JWT, so RLS and every RPC permission check
//             run as the caller. Use it for all business operations.
// adminClient: service role. Only for work RLS cannot express (Auth admin
//              API, reading data needed to send an email) and only AFTER the
//              caller has been authorised through userClient.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.49.4";
import { AppError } from "./http.ts";

function env(name: string): string {
  const v = Deno.env.get(name);
  if (!v) throw new AppError(500, "misconfigured", `Server configuration is incomplete (${name}).`);
  return v;
}

export function userClient(req: Request): SupabaseClient {
  const auth = req.headers.get("Authorization");
  if (!auth?.startsWith("Bearer ")) throw new AppError(401, "unauthenticated", "Sign-in is required.");
  return createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
    global: { headers: { Authorization: auth, "x-request-id": req.headers.get("x-request-id") ?? "" } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function adminClient(): SupabaseClient {
  return createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function publicAppUrl(): string {
  return env("PUBLIC_APP_URL").replace(/\/+$/, "");
}
