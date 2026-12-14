// POST /functions/v1/invite-user
// Invites a staff user into the caller's ACTIVE tenant (from the JWT; no
// tenant id is accepted from the browser). public.create_invitation checks
// permission, access mode and the grant ceiling, and stores only a token hash.
import { fromPostgresError, json, readJson, serve } from "../_shared/http.ts";
import { adminClient, publicAppUrl, userClient } from "../_shared/supabase.ts";
import { inviteUserSchema, parse } from "../_shared/validation.ts";
import { emailProviderFromEnv } from "../_shared/email/provider.ts";
import { deliverInvitation, supabaseDeliveryDeps } from "../_shared/invitations.ts";

Deno.serve(serve(async (req, { requestId }) => {
  const input = parse(inviteUserSchema, await readJson(req));
  const caller = userClient(req);

  const { data, error } = await caller.rpc("create_invitation", {
    p_email: input.email,
    p_role_keys: input.role_keys,
  });
  if (error) throw fromPostgresError(error);
  const row = (Array.isArray(data) ? data[0] : data) as
    { invitation_id: string; token: string; expires_at: string; tenant_id: string };

  const delivery = await deliverInvitation({
    invitationId: row.invitation_id,
    tenantId: row.tenant_id,
    email: input.email,
    token: row.token,
    expiresAt: row.expires_at,
    roleKeys: input.role_keys,
  }, supabaseDeliveryDeps(adminClient(), emailProviderFromEnv(), publicAppUrl()));

  return json(201, {
    invitation_id: row.invitation_id,
    expires_at: row.expires_at,
    delivery,
  }, req.headers.get("Origin"), requestId);
}));
