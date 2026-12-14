-- =============================================================================
-- 0400 Security helpers used by every RLS policy and RPC, and the Supabase
-- custom access token hook that places the active tenant in the JWT.
--
-- Rule: the JWT says which tenant the session is acting for; the tables say
-- whether the user may. Every helper re-checks the tables.
-- =============================================================================

-- Active tenant from the verified JWT (set by the access token hook).
create or replace function app.current_tenant_id() returns uuid
language plpgsql stable set search_path = '' as $$
declare
  v text := auth.jwt() ->> 'active_tenant_id';
begin
  if v is null or v !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;
  return v::uuid;
end;
$$;

-- Authentication assurance level of the session ('aal1' or 'aal2').
create or replace function app.current_aal() returns text
language sql stable set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1')
$$;

-- full | read_only | none, derived from the tenant lifecycle state (decision D-16).
create or replace function app.tenant_access_mode(p_tenant uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case t.status
             when 'trial' then 'full'
             when 'active' then 'full'
             when 'grace' then 'full'
             when 'past_due' then 'full'
             when 'suspended' then 'read_only'
             else 'none'
           end
      from platform.tenants t where t.id = p_tenant), 'none')
$$;

create or replace function app.is_member(p_tenant uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tenant_memberships m
     where m.tenant_id = p_tenant and m.user_id = auth.uid() and m.status = 'active'
  ) and app.tenant_access_mode(p_tenant) <> 'none'
$$;

create or replace function app.has_permission(p_tenant uuid, p_permission text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.effective_permissions e
     where e.tenant_id = p_tenant and e.user_id = auth.uid() and e.permission_key = p_permission
  ) and app.tenant_access_mode(p_tenant) <> 'none'
$$;

-- Scope of a held permission: 'all' | 'assigned' | 'own' | null.
create or replace function app.permission_scope(p_tenant uuid, p_permission text) returns text
language sql stable security definer set search_path = '' as $$
  select e.scope from public.effective_permissions e
   where e.tenant_id = p_tenant and e.user_id = auth.uid() and e.permission_key = p_permission
     and app.tenant_access_mode(p_tenant) <> 'none'
$$;

create or replace function app.is_platform_user() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from platform.platform_admins a where a.user_id = auth.uid() and a.active)
$$;

-- Platform permission check. Platform admins with mfa_required need an aal2 session (D-18).
create or replace function app.is_platform_admin(p_permission text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
      from platform.platform_admins a
      join platform.platform_role_permissions rp on rp.role_key = a.role_key
     where a.user_id = auth.uid() and a.active and rp.permission_key = p_permission
       and (not a.mfa_required or app.current_aal() = 'aal2')
  )
$$;

-- 'none' | 'read' | 'write'. Write sessions need tenant approval (D-17).
create or replace function app.support_access(p_tenant uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case when bool_or(s.access_level = 'write' and s.approved_at is not null) then 'write' else 'read' end
      from platform.support_sessions s
      join platform.platform_admins a on a.user_id = s.platform_user_id and a.active
                                     and (not a.mfa_required or app.current_aal() = 'aal2')
     where s.tenant_id = p_tenant
       and s.platform_user_id = auth.uid()
       and s.ended_at is null
       and now() >= s.starts_at and now() < s.expires_at
       and (s.access_level = 'read' or s.approved_at is not null)
     having count(*) > 0
  ), 'none')
$$;

create or replace function app.active_support_session_id(p_tenant uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select s.id from platform.support_sessions s
   where s.tenant_id = p_tenant and s.platform_user_id = auth.uid()
     and s.ended_at is null and now() >= s.starts_at and now() < s.expires_at
     and (s.access_level = 'read' or s.approved_at is not null)
   order by s.expires_at desc
   limit 1
$$;

-- Row-level read rule used by tenant tables: active tenant + (permission or support session).
create or replace function app.can_read(p_tenant uuid, p_permission text) returns boolean
language sql stable set search_path = '' as $$
  select p_tenant = app.current_tenant_id()
     and (app.has_permission(p_tenant, p_permission) or app.support_access(p_tenant) <> 'none')
$$;

-- ---------------------------------------------------------------------------
-- Guards for RPCs. Each raises 42501 (insufficient_privilege) on failure.
-- ---------------------------------------------------------------------------

create or replace function app.require_tenant() returns uuid
language plpgsql stable set search_path = '' as $$
declare
  v_tenant uuid := app.current_tenant_id();
begin
  if auth.uid() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if v_tenant is null then
    raise exception 'no active organization in this session' using errcode = '42501';
  end if;
  if not app.is_member(v_tenant) and app.support_access(v_tenant) = 'none' then
    raise exception 'not a member of the active organization' using errcode = '42501';
  end if;
  return v_tenant;
end;
$$;

create or replace function app.require_access_mode(p_tenant uuid, p_mode text default 'full') returns void
language plpgsql stable set search_path = '' as $$
declare
  v_mode text := app.tenant_access_mode(p_tenant);
begin
  if p_mode = 'full' and v_mode <> 'full' then
    raise exception 'organization is % and cannot be changed', replace(v_mode, '_', '-') using errcode = '42501';
  end if;
  if v_mode = 'none' then
    raise exception 'organization is not accessible' using errcode = '42501';
  end if;
end;
$$;

create or replace function app.require_permission(p_tenant uuid, p_permission text) returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  v_needs_mfa boolean;
begin
  if not app.has_permission(p_tenant, p_permission) then
    if app.support_access(p_tenant) = 'write' then
      return;  -- approved, time-limited, audited support write access
    end if;
    raise exception 'permission denied: %', p_permission using errcode = '42501';
  end if;
  select p.requires_mfa into v_needs_mfa from public.permissions p where p.key = p_permission;
  if coalesce(v_needs_mfa, false) and app.current_aal() <> 'aal2' then
    raise exception 'multi-factor authentication required for %', p_permission using errcode = '42501';
  end if;
end;
$$;

create or replace function app.require_platform_permission(p_permission text) returns void
language plpgsql stable set search_path = '' as $$
begin
  if not app.is_platform_admin(p_permission) then
    raise exception 'platform permission denied: %', p_permission using errcode = '42501';
  end if;
end;
$$;

grant execute on all functions in schema app to authenticated, service_role;
grant execute on function app.current_tenant_id(), app.tenant_access_mode(uuid) to anon;

-- ---------------------------------------------------------------------------
-- Custom access token hook (Supabase Auth -> Hooks -> Customize Access Token).
-- Adds active_tenant_id, is_platform_user and perm_version. Never adds
-- permissions: those are read from tables on every request.
-- ---------------------------------------------------------------------------
create or replace function public.custom_access_token_hook(event jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_user    uuid := (event ->> 'user_id')::uuid;
  v_claims  jsonb := coalesce(event -> 'claims', '{}'::jsonb);
  v_tenant  uuid;
  v_version int;
  v_platform boolean;
begin
  select uat.tenant_id into v_tenant from public.user_active_tenant uat where uat.user_id = v_user;

  -- Keep the stored choice only if it is still valid.
  if v_tenant is not null and not (
       exists (select 1 from public.tenant_memberships m
                where m.user_id = v_user and m.tenant_id = v_tenant and m.status = 'active')
       or exists (select 1 from platform.support_sessions s
                   where s.platform_user_id = v_user and s.tenant_id = v_tenant and s.ended_at is null
                     and now() >= s.starts_at and now() < s.expires_at
                     and (s.access_level = 'read' or s.approved_at is not null))
     ) then
    v_tenant := null;
  end if;
  if v_tenant is not null and app.tenant_access_mode(v_tenant) = 'none' then
    v_tenant := null;
  end if;

  -- Fall back to the user's earliest active, accessible membership.
  if v_tenant is null then
    select m.tenant_id into v_tenant
      from public.tenant_memberships m
      join platform.tenants t on t.id = m.tenant_id
     where m.user_id = v_user and m.status = 'active'
       and t.status in ('trial', 'active', 'grace', 'past_due', 'suspended')
     order by m.joined_at, m.tenant_id
     limit 1;
  end if;

  select m.perm_version into v_version
    from public.tenant_memberships m where m.user_id = v_user and m.tenant_id = v_tenant;

  select exists (select 1 from platform.platform_admins a where a.user_id = v_user and a.active)
    into v_platform;

  v_claims := v_claims
    || jsonb_build_object(
         'active_tenant_id', v_tenant,
         'is_platform_user', v_platform,
         'perm_version', coalesce(v_version, 0)
       );
  return jsonb_set(event, '{claims}', v_claims);
end;
$$;

revoke execute on function public.custom_access_token_hook(jsonb) from public, anon, authenticated;
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;
