// POST /functions/v1/reissue-owner-invitation
// Platform admins issue a fresh owner invitation for a tenant that has no
// active owner yet (first email failed, bounced or expired).
import { fromPostgresError, json, readJson, serve } from "../_shared/http.ts";
import { adminClient, publicAppUrl, userClient } from "../_shared/supabase.ts";
import { parse, reissueOwnerSchema } from "../_shared/validation.ts";
import { emailProviderFromEnv } from "../_shared/email/provider.ts";
import { deliverInvitation, supabaseDeliveryDeps } from "../_shared/invitations.ts";

Deno.serve(serve(async (req, { requestId }) => {
  const input = parse(reissueOwnerSchema, await readJson(req));
  const caller = userClient(req);

  const { data, error } = await caller.schema("platform").rpc("reissue_owner_invitation", {
    p_tenant: input.tenant_id,
    p_owner_email: input.owner_email,
  });
  if (error) throw fromPostgresError(error);
  const result = data as { invitation_id: string; invitation_token: string; invitation_expires_at: string };

  const delivery = await deliverInvitation({
    invitationId: result.invitation_id,
    tenantId: input.tenant_id,
    email: input.owner_email,
    token: result.invitation_token,
    expiresAt: result.invitation_expires_at,
    roleKeys: ["owner"],
  }, supabaseDeliveryDeps(adminClient(), emailProviderFromEnv(), publicAppUrl()));

  return json(201, { invitation_id: result.invitation_id, delivery }, req.headers.get("Origin"), requestId);
}));
