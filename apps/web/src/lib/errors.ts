// Turns Supabase / PostgREST / Edge Function errors into messages a person
// can act on. Database RPCs raise user-safe messages; anything unexpected is
// replaced with a generic message plus the request reference.

export interface FriendlyError {
  message: string;
  kind: "forbidden" | "mfa_required" | "invalid" | "conflict" | "not_found" | "unauthenticated" | "network" | "unknown";
}

interface ErrorLike {
  code?: string;
  message?: string;
  status?: number;
}

export function toFriendlyError(err: unknown): FriendlyError {
  if (!err) return { kind: "unknown", message: "Something went wrong." };
  const e = err as ErrorLike;
  const msg = (e.message ?? String(err)).trim();

  if (/multi-factor/i.test(msg)) return { kind: "mfa_required", message: msg };
  if (/failed to fetch|networkerror|load failed/i.test(msg)) {
    return { kind: "network", message: "Cannot reach the server. Check your connection and try again." };
  }
  switch (e.code) {
    case "42501":
    case "forbidden":
      return { kind: "forbidden", message: msg || "You do not have permission to do that." };
    case "22023":
    case "23514":
    case "22P02":
    case "invalid_input":
      return { kind: "invalid", message: msg };
    case "23505":
    case "conflict":
      return { kind: "conflict", message: msg };
    case "P0002":
    case "not_found":
      return { kind: "not_found", message: msg };
    case "PGRST301":
    case "unauthenticated":
      return { kind: "unauthenticated", message: "Your session has expired. Please sign in again." };
    default:
      return { kind: "unknown", message: msg && msg.length < 300 ? msg : "Something went wrong." };
  }
}

/** Throws the Supabase error (if any) so TanStack Query treats it as a failure. */
export function unwrap<T>(result: { data: T | null; error: unknown }): T {
  if (result.error) throw result.error;
  return result.data as T;
}
