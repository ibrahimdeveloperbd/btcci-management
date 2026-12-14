-- =============================================================================
-- 0950 Function privileges. PostgreSQL grants EXECUTE to PUBLIC on every new
-- function; per-schema default privileges cannot remove that. So this final
-- migration revokes everything and grants back an explicit allow-list.
-- Add every new API function here; 01_conventions checks nothing internal leaks.
-- =============================================================================

revoke execute on all functions in schema private, platform, public, audit from public, anon, authenticated;
revoke execute on all functions in schema app from public, anon;

-- Tenant RPCs (signed-in users; each function does its own checks).
grant execute on function
  public.my_tenants(), public.my_context(), public.my_config(), public.my_entitlements(), public.my_subscription(),
  public.switch_active_tenant(uuid),
  public.create_invitation(text, text[]), public.revoke_invitation(uuid), public.accept_invitation(text),
  public.invitation_preview(text),
  public.assign_roles(uuid, text[]), public.set_membership_status(uuid, public.membership_status, text),
  public.set_config_value(text, jsonb, text, text), public.reset_config_value(text, text, text),
  public.set_tenant_module(text, boolean),
  public.update_tenant_profile(text, text, text, text, text),
  public.approve_support_session(uuid), public.deny_support_session(uuid)
  to authenticated;

-- Public (pre-sign-in) RPCs: return fixed, non-sensitive fields only.
grant execute on function public.resolve_tenant_branding(text), public.invitation_preview(text) to anon, authenticated;

-- Platform RPCs (each requires a platform permission inside).
grant execute on function
  platform.provision_tenant(text, text, text, text, text, text, text, text, text, text, text),
  platform.reissue_owner_invitation(uuid, text),
  platform.transition_tenant(uuid, platform.tenant_status, text),
  platform.start_support_session(uuid, text, text, int),
  platform.end_support_session(uuid),
  platform.list_tenants(text, text, int, int),
  platform.overview()
  to authenticated;

-- Supabase Auth hook.
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;

-- Edge Functions use the service role.
grant execute on all functions in schema public, platform, app to service_role;
