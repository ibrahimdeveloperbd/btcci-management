-- =============================================================================
-- 0800 Row-level security policies and table privileges.
--
-- Pattern: the API roles get SELECT only where a policy allows it, and
-- (almost) no INSERT/UPDATE/DELETE: writes go through the RPCs in 0700/0750.
-- Exceptions: a user's own profile fields and own preferences.
-- RLS is ENABLED on every table (0100 apply_table_standards). It is not
-- FORCED, so SECURITY DEFINER RPCs (owned by the migration role) can write
-- after doing their own explicit checks.
-- =============================================================================

-- Start from zero for the API roles.
revoke all on all tables in schema public, platform, audit from anon, authenticated;
revoke all on all sequences in schema public, platform, audit from anon, authenticated;

-- ------------------------------------------------------------------ catalogs (G)
grant select on public.modules, public.features, public.permissions, public.config_definitions to authenticated;
create policy g_read on public.modules for select to authenticated using (true);
create policy g_read on public.features for select to authenticated using (true);
create policy g_read on public.permissions for select to authenticated using (true);
create policy g_read on public.config_definitions for select to authenticated using (true);

-- ------------------------------------------------------------------ platform (P / TP)
grant select on platform.tenants, platform.tenant_domains, platform.tenant_lifecycle_events,
                platform.platform_roles, platform.platform_role_permissions, platform.platform_admins,
                platform.tenant_templates, platform.subscription_plans, platform.plan_versions,
                platform.plan_entitlements, platform.subscriptions, platform.tenant_entitlement_overrides,
                platform.support_sessions, platform.settings
  to authenticated;

create policy p_read on platform.tenants for select to authenticated using (
  (select app.is_platform_admin('platform.tenant.read'))
  or app.is_member(id)
  or app.support_access(id) <> 'none'
);
create policy p_read on platform.tenant_domains for select to authenticated using (
  (select app.is_platform_admin('platform.tenant.read'))
  or (tenant_id = (select app.current_tenant_id()) and app.is_member(tenant_id))
);
create policy p_read on platform.tenant_lifecycle_events for select to authenticated using (
  (select app.is_platform_admin('platform.tenant.read'))
);
create policy p_read on platform.platform_roles for select to authenticated using (
  (select app.is_platform_user())
);
create policy p_read on platform.platform_role_permissions for select to authenticated using (
  (select app.is_platform_user())
);
create policy p_read on platform.platform_admins for select to authenticated using (
  user_id = (select auth.uid()) or (select app.is_platform_admin('platform.user.manage'))
);
create policy p_read on platform.tenant_templates for select to authenticated using (
  (select app.is_platform_admin('platform.tenant.create'))
);
create policy p_read on platform.subscription_plans for select to authenticated using (
  (select app.is_platform_admin('platform.tenant.read'))
);
create policy p_read on platform.plan_versions for select to authenticated using (
  (select app.is_platform_admin('platform.tenant.read'))
);
create policy p_read on platform.plan_entitlements for select to authenticated using (
  (select app.is_platform_admin('platform.tenant.read'))
);
create policy p_read on platform.subscriptions for select to authenticated using (
  (select app.is_platform_admin('platform.tenant.read'))
  or (tenant_id = (select app.current_tenant_id()) and app.has_permission(tenant_id, 'settings.billing.read'))
);
create policy p_read on platform.tenant_entitlement_overrides for select to authenticated using (
  (select app.is_platform_admin('platform.tenant.read'))
);
create policy p_read on platform.support_sessions for select to authenticated using (
  platform_user_id = (select auth.uid())
  or (select app.is_platform_admin('platform.support.session.read'))
  or (tenant_id = (select app.current_tenant_id())
      and (app.has_permission(tenant_id, 'audit.read') or app.has_permission(tenant_id, 'access.support.approve')))
);
create policy p_read on platform.settings for select to authenticated using (
  (select app.is_platform_user())
);

-- ------------------------------------------------------------------ identity (U / T)
grant select on public.profiles to authenticated;
grant update (full_name, phone, preferred_locale, timezone, avatar_path) on public.profiles to authenticated;
create policy u_read_own on public.profiles for select to authenticated using (user_id = (select auth.uid()));
create policy u_read_colleagues on public.profiles for select to authenticated using (
  exists (select 1 from public.tenant_memberships m
           where m.user_id = profiles.user_id
             and m.tenant_id = (select app.current_tenant_id())
             and app.can_read(m.tenant_id, 'access.users.read'))
);
create policy u_update_own on public.profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select on public.tenant_memberships to authenticated;
create policy t_read on public.tenant_memberships for select to authenticated using (
  user_id = (select auth.uid())
  or app.can_read(tenant_id, 'access.users.read')
);

grant select on public.roles, public.role_permissions, public.membership_roles to authenticated;
create policy t_read on public.roles for select to authenticated using (
  app.can_read(tenant_id, 'access.roles.read') or app.can_read(tenant_id, 'access.users.read')
);
create policy t_read on public.role_permissions for select to authenticated using (
  app.can_read(tenant_id, 'access.roles.read')
);
create policy t_read on public.membership_roles for select to authenticated using (
  app.can_read(tenant_id, 'access.users.read')
  or exists (select 1 from public.tenant_memberships m
              where m.tenant_id = membership_roles.tenant_id and m.id = membership_roles.membership_id
                and m.user_id = (select auth.uid()))
);

grant select on public.effective_permissions to authenticated;
create policy t_read on public.effective_permissions for select to authenticated using (
  user_id = (select auth.uid()) or app.can_read(tenant_id, 'access.users.read')
);

-- token_hash is never readable through the API.
grant select (id, tenant_id, email, role_keys, expires_at, accepted_at, accepted_by, revoked_at, created_at, created_by)
  on public.invitations to authenticated;
create policy t_read on public.invitations for select to authenticated using (
  app.can_read(tenant_id, 'access.users.invite')
);

grant select on public.user_active_tenant to authenticated;
create policy u_read_own on public.user_active_tenant for select to authenticated using (user_id = (select auth.uid()));

grant select, insert, update, delete on public.user_preferences to authenticated;
create policy u_own on public.user_preferences for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and (tenant_id is null or app.is_member(tenant_id)));

-- ------------------------------------------------------------------ configuration (T / TP)
grant select on public.config_values, public.config_versions, public.tenant_modules to authenticated;
create policy t_read on public.config_values for select to authenticated using (
  tenant_id = (select app.current_tenant_id())
  and (app.is_member(tenant_id) or app.support_access(tenant_id) <> 'none')
);
create policy t_read on public.config_versions for select to authenticated using (
  app.can_read(tenant_id, 'settings.config.edit')
);
create policy t_read on public.tenant_modules for select to authenticated using (
  tenant_id = (select app.current_tenant_id())
  and (app.is_member(tenant_id) or app.support_access(tenant_id) <> 'none')
);

-- ------------------------------------------------------------------ audit (TA / P)
grant select on audit.audit_logs, audit.platform_audit_logs to authenticated;
grant select on public.audit_log_entries, platform.audit_log_entries to authenticated;
create policy ta_read on audit.audit_logs for select to authenticated using (
  app.can_read(tenant_id, 'audit.read')
);
create policy p_read on audit.platform_audit_logs for select to authenticated using (
  (select app.is_platform_admin('platform.audit.read'))
);

grant select on public.tenant_member_directory to authenticated;

-- Service role (Edge Functions) keeps full access for privileged server work.
grant usage on schema public, platform, audit to service_role;
grant all on all tables in schema public, platform, audit to service_role;
grant all on all sequences in schema public, platform, audit to service_role;
