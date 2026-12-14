// Unit tests for shared Edge Function modules. Run: deno test supabase/functions
import assert from "node:assert/strict";
import { AppError, fromPostgresError, serve } from "./http.ts";
import { ProviderError, ResendEmailProvider } from "./email/provider.ts";
import { escapeHtml, invitationEmail } from "./email/templates.ts";
import { acceptUrl, deliverInvitation, type DeliveryDeps } from "./invitations.ts";
import { inviteUserSchema, parse, provisionTenantSchema } from "./validation.ts";

Deno.env.set("APP_ALLOWED_ORIGINS", "https://app.example.com,http://localhost:5173");

// ------------------------------------------------------------------ http
Deno.test("fromPostgresError maps SQLSTATE to HTTP status without leaking internals", () => {
  assert.equal(fromPostgresError({ code: "42501", message: "permission denied: x" }).status, 403);
  assert.equal(fromPostgresError({ code: "22023", message: "bad" }).status, 400);
  assert.equal(fromPostgresError({ code: "23505", message: "dup" }).status, 409);
  assert.equal(fromPostgresError({ code: "P0002", message: "missing" }).status, 404);
  const unknown = fromPostgresError({ code: "XX000", message: "relation secret_table does not exist" });
  assert.equal(unknown.status, 500);
  assert.ok(!unknown.message.includes("secret_table"), "internal details are hidden");
});

Deno.test("serve answers CORS preflight, rejects other methods and foreign origins", async () => {
  const handler = serve(() => Promise.resolve(new Response("handled")));
  const pre = await handler(new Request("https://f/x", { method: "OPTIONS", headers: { Origin: "https://app.example.com" } }));
  assert.equal(pre.status, 200);
  assert.equal(pre.headers.get("Access-Control-Allow-Origin"), "https://app.example.com");

  const get = await handler(new Request("https://f/x", { method: "GET" }));
  assert.equal(get.status, 405);

  const evil = await handler(new Request("https://f/x", { method: "POST", headers: { Origin: "https://evil.example" } }));
  assert.equal(evil.status, 403);
  assert.notEqual(evil.headers.get("Access-Control-Allow-Origin"), "https://evil.example");
});

Deno.test("serve turns AppError into a JSON error and hides unexpected errors", async () => {
  const known = await serve(() => { throw new AppError(400, "invalid_input", "Bad field"); })(
    new Request("https://f/x", { method: "POST" }));
  assert.equal(known.status, 400);
  assert.equal((await known.json()).error.code, "invalid_input");
  assert.ok(known.headers.get("X-Request-Id"));

  const unknown = await serve(() => { throw new Error("db password is hunter2"); })(
    new Request("https://f/x", { method: "POST" }));
  assert.equal(unknown.status, 500);
  assert.ok(!(await unknown.text()).includes("hunter2"));
});

// ------------------------------------------------------------------ validation
Deno.test("provision schema normalises input and rejects unknown fields", () => {
  const v = parse(provisionTenantSchema, {
    slug: " BTCCI ", name: "BTCCI", owner_email: "Owner@Example.COM", plan_key: "pilot", idempotency_key: "req-12345678",
  });
  assert.equal(v.slug, "btcci");
  assert.equal(v.owner_email, "owner@example.com");
  assert.equal(v.initial_status, "trial");
  assert.throws(() => parse(provisionTenantSchema, { ...v, tenant_id: "x" }), (e: AppError) => e.status === 400);
  assert.throws(() => parse(provisionTenantSchema, { ...v, slug: "bad slug!" }), (e: AppError) => e.status === 400);
});

Deno.test("invite schema has no tenant field: the tenant comes from the JWT", () => {
  assert.throws(() => parse(inviteUserSchema, { email: "a@b.co", role_keys: ["maker"], tenant_id: "x" }));
  assert.throws(() => parse(inviteUserSchema, { email: "a@b.co", role_keys: [] }));
  assert.deepEqual(parse(inviteUserSchema, { email: "A@B.co", role_keys: ["maker"] }), { email: "a@b.co", role_keys: ["maker"] });
});

// ------------------------------------------------------------------ templates
Deno.test("escapeHtml neutralises markup", () => {
  assert.equal(escapeHtml(`<script>alert("x")</script>&'`), "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&amp;&#39;");
});

Deno.test("invitation email escapes the organization name and refuses non-https links", () => {
  const mail = invitationEmail({
    organizationName: `Evil <img src=x onerror=alert(1)>`,
    inviteUrl: "https://app.example.com/accept-invite?token=abc",
    roleLabels: ["Maker"], expiresAt: "2026-12-21T00:00:00Z", locale: "en", primaryColor: "#18263D",
  });
  assert.ok(!mail.html.includes("<img"));
  assert.ok(mail.html.includes("&lt;img"));
  assert.ok(mail.html.includes("#18263D"));
  assert.throws(() => invitationEmail({
    organizationName: "X", inviteUrl: "javascript:alert(1)", roleLabels: [], expiresAt: "2026-12-21T00:00:00Z", locale: "en",
  }));
});

Deno.test("invitation email has a Bangla version and rejects unsafe colours", () => {
  const mail = invitationEmail({
    organizationName: "BTCCI", inviteUrl: "https://app.example.com/x", roleLabels: ["মেকার"],
    expiresAt: "2026-12-21T00:00:00Z", locale: "bn", primaryColor: "red;background:url(x)",
  });
  assert.ok(mail.subject.includes("আমন্ত্রণ"));
  assert.ok(!mail.html.includes("url(x)"));
});

// ------------------------------------------------------------------ Resend adapter
function fakeFetch(status: number, body: unknown, capture?: { init?: RequestInit; url?: string }) {
  return (url: string, init: RequestInit) => {
    if (capture) { capture.url = url; capture.init = init; }
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  };
}

Deno.test("Resend adapter sends an idempotency key and reports acceptance, not delivery", async () => {
  const cap: { init?: RequestInit; url?: string } = {};
  const p = new ResendEmailProvider("re_test", "BTCCI <no-reply@example.com>", fakeFetch(200, { id: "msg_1" }, cap));
  const r = await p.send({ to: "a@b.co", subject: "s", html: "<p>h</p>", text: "h" }, "invitation:1");
  assert.deepEqual(r, { provider: "resend", providerMessageId: "msg_1", status: "accepted" });
  const headers = cap.init!.headers as Record<string, string>;
  assert.equal(headers["Idempotency-Key"], "invitation:1");
  assert.equal(headers["Authorization"], "Bearer re_test");
  assert.equal(cap.url, "https://api.resend.com/emails");
});

Deno.test("Resend adapter classifies failures as retryable or not", async () => {
  const limited = new ResendEmailProvider("k", "f@x.co", fakeFetch(429, { message: "rate limited" }));
  await assert.rejects(limited.send({ to: "a@b.co", subject: "s", html: "h", text: "h" }, "k1"),
    (e: ProviderError) => e.retryable && e.httpStatus === 429);
  const invalid = new ResendEmailProvider("k", "f@x.co", fakeFetch(422, { message: "invalid to" }));
  await assert.rejects(invalid.send({ to: "a@b.co", subject: "s", html: "h", text: "h" }, "k2"),
    (e: ProviderError) => !e.retryable);
  const down = new ResendEmailProvider("k", "f@x.co", () => Promise.reject(new Error("ECONNRESET")));
  await assert.rejects(down.send({ to: "a@b.co", subject: "s", html: "h", text: "h" }, "k3"),
    (e: ProviderError) => e.retryable);
});

// ------------------------------------------------------------------ invitation delivery
const baseInvite = {
  invitationId: "inv-1", tenantId: "t-1", email: "new@btcci.test", token: "a".repeat(64),
  expiresAt: "2026-12-21T00:00:00Z", roleKeys: ["maker"],
};

function deps(overrides: Partial<DeliveryDeps> = {}): DeliveryDeps {
  return {
    appUrl: "https://app.example.com",
    provider: null,
    loadTenant: () => Promise.resolve({ name: "BTCCI", defaultLocale: "en", roleLabels: { maker: "Maker" } }),
    createAuthLink: (_email, redirect) => Promise.resolve(`https://auth.example.com/verify?redirect_to=${encodeURIComponent(redirect)}`),
    ...overrides,
  };
}

Deno.test("acceptUrl puts the token in the accept page URL", () => {
  assert.equal(acceptUrl("https://app.example.com/", "abc"), "https://app.example.com/accept-invite?token=abc");
});

Deno.test("without an email provider the invitation is kept and the reason is explicit", async () => {
  const r = await deliverInvitation(baseInvite, deps());
  assert.equal(r.email_sent, false);
  assert.equal(r.email_sent === false && r.reason, "email_not_configured");
});

Deno.test("delivery sends one email with the role label and an idempotency key per invitation", async () => {
  const sent: { to: string; subject: string; key: string }[] = [];
  const r = await deliverInvitation(baseInvite, deps({
    provider: {
      name: "fake",
      send: (m, key) => { sent.push({ to: m.to, subject: m.subject, key }); return Promise.resolve({ provider: "fake", providerMessageId: "m1", status: "accepted" }); },
    },
  }));
  assert.deepEqual(r, { email_sent: true, provider_message_id: "m1" });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].key, "invitation:inv-1");
  assert.ok(sent[0].subject.includes("BTCCI"));
});

Deno.test("provider failures are reported, not thrown, so the invitation can be resent", async () => {
  const r = await deliverInvitation(baseInvite, deps({
    provider: { name: "fake", send: () => Promise.reject(new ProviderError("down", true, 503)) },
  }));
  assert.equal(r.email_sent, false);
  assert.equal(r.email_sent === false && r.retryable, true);
});
