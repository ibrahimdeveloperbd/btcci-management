// POST /functions/v1/provision-tenant
// Platform admins create a tenant from a template and plan, then the owner
// invitation is emailed. Authorisation, validation and the whole provisioning
// transaction happen in platform.provision_tenant (as the caller).
import { fromPostgresError, json, readJson, serve } from "../_shared/http.ts";
import { adminClient, publicAppUrl, userClient } from "../_shared/supabase.ts";
import { parse, provisionTenantSchema } from "../_shared/validation.ts";
import { emailProviderFromEnv } from "../_shared/email/provider.ts";
import { deliverInvitation, supabaseDeliveryDeps } from "../_shared/invitations.ts";

Deno.serve(serve(async (req, { requestId }) => {
  const input = parse(provisionTenantSchema, await readJson(req));
  const caller = userClient(req);

  const { data, error } = await caller.schema("platform").rpc("provision_tenant", {
    p_slug: input.slug,
    p_name: input.name,
    p_owner_email: input.owner_email,
    p_plan_key: input.plan_key,
    p_template_key: input.template_key,
    p_initial_status: input.initial_status,
    p_legal_name: input.legal_name ?? null,
    p_default_locale: input.default_locale,
    p_timezone: input.timezone,
    p_currency: input.currency,
    p_idempotency_key: input.idempotency_key,
  });
  if (error) throw fromPostgresError(error);

  const result = data as {
    tenant_id: string; slug: string; hostname?: string; replayed: boolean;
    invitation_id?: string; invitation_token?: string; invitation_expires_at?: string;
  };

  // A replayed request already sent its email; never re-send from a replay.
  let delivery: unknown = { email_sent: false, reason: "replayed_request" };
  if (!result.replayed && result.invitation_token && result.invitation_id && result.invitation_expires_at) {
    delivery = await deliverInvitation({
      invitationId: result.invitation_id,
      tenantId: result.tenant_id,
      email: input.owner_email,
      token: result.invitation_token,
      expiresAt: result.invitation_expires_at,
      roleKeys: ["owner"],
    }, supabaseDeliveryDeps(adminClient(), emailProviderFromEnv(), publicAppUrl()));
  }

  // The raw token is never returned to the browser.
  return json(result.replayed ? 200 : 201, {
    tenant_id: result.tenant_id,
    slug: result.slug,
    hostname: result.hostname ?? null,
    replayed: result.replayed,
    owner_invitation: delivery,
  }, req.headers.get("Origin"), requestId);
}));
