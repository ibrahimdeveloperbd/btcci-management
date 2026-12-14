// HTTP helpers shared by every Edge Function: CORS, JSON responses and a
// single error shape. Database errors are mapped to HTTP status codes without
// leaking internals.

export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export function allowedOrigins(): string[] {
  return (Deno.env.get("APP_ALLOWED_ORIGINS") ?? "http://localhost:5173")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
}

export function corsHeaders(origin: string | null): Record<string, string> {
  const list = allowedOrigins();
  const allow = origin && list.includes(origin) ? origin : list[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-request-id",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

export function json(status: number, body: unknown, origin: string | null, requestId?: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(origin),
      "Content-Type": "application/json",
      ...(requestId ? { "X-Request-Id": requestId } : {}),
    },
  });
}

/** Postgres SQLSTATE -> HTTP status. Messages from our RPCs are user-safe by design. */
export function fromPostgresError(err: { code?: string; message?: string } | null | undefined): AppError {
  const code = err?.code ?? "";
  const message = err?.message ?? "Request failed.";
  switch (code) {
    case "42501":
      return new AppError(403, "forbidden", message);
    case "22023":
    case "23514":
    case "22P02":
      return new AppError(400, "invalid_input", message);
    case "23505":
      return new AppError(409, "conflict", message);
    case "P0002":
      return new AppError(404, "not_found", message);
    case "PGRST301":
    case "PGRST302":
      return new AppError(401, "unauthenticated", "Your session is invalid or expired.");
    default:
      return new AppError(500, "server_error", "An unexpected error occurred.");
  }
}

type Handler = (req: Request, ctx: { requestId: string }) => Promise<Response>;

/** Wraps a handler with CORS, method and origin checks, and uniform errors. */
export function serve(handler: Handler): (req: Request) => Promise<Response> {
  return async (req: Request) => {
    const origin = req.headers.get("Origin");
    const requestId = req.headers.get("x-request-id") ?? crypto.randomUUID();
    if (req.method === "OPTIONS") {
      return new Response("ok", { headers: corsHeaders(origin) });
    }
    if (req.method !== "POST") {
      return json(405, { error: { code: "method_not_allowed", message: "Use POST." } }, origin, requestId);
    }
    if (origin && !allowedOrigins().includes(origin)) {
      return json(403, { error: { code: "origin_not_allowed", message: "Origin is not allowed." } }, origin, requestId);
    }
    try {
      return await handler(req, { requestId });
    } catch (e) {
      if (e instanceof AppError) {
        if (e.status >= 500) console.error(JSON.stringify({ requestId, code: e.code, message: e.message }));
        return json(e.status, { error: { code: e.code, message: e.message, details: e.details } }, origin, requestId);
      }
      console.error(JSON.stringify({ requestId, error: e instanceof Error ? e.message : String(e) }));
      return json(500, { error: { code: "server_error", message: "An unexpected error occurred." } }, origin, requestId);
    }
  };
}

export async function readJson(req: Request, maxBytes = 32_768): Promise<unknown> {
  const text = await req.text();
  if (text.length > maxBytes) throw new AppError(413, "payload_too_large", "Request body is too large.");
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new AppError(400, "invalid_json", "Request body must be JSON.");
  }
}
