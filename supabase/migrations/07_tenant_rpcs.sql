-- =============================================================================
-- 0700 Tenant-side RPCs. Every state change in the identity, access and
-- configuration domain goes through one of these SECURITY DEFINER functions.
-- Each one: authenticates, resolves the tenant from the JWT, checks
-- permission and access mode, validates, writes, audits.
-- =============================================================================

-- ------------------------------------------------------------ token helpers
create or replace function private.new_token() returns text
language sql volatile set search_path = '' as $$
  select encode(extensions.gen_random_bytes(32), 'hex')
$$;

create or replace function private.hash_token(p_token text) returns text
language sql immutable set search_path = '' as $$
  select encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
$$;

-- Permissions granted by a set of roles in a tenant.
create or replace function private.role_permission_keys(p_tenant uuid, p_role_ids uuid[]) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct rp.permission_key), '{}')
    from public.role_permissions rp
   where rp.tenant_id = p_tenant and rp.role_id = any (p_role_ids)
$$;

create or replace function private.caller_permission_keys(p_tenant uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(e.permission_key), '{}')
    from public.effective_permissions e
   where e.tenant_id = p_tenant and e.user_id = auth.uid()
$$;

-- Grant ceiling: nobody can hand out (or take away) permissions they do not hold.
create or replace function private.require_grant_ceiling(p_tenant uuid, p_role_ids uuid[]) returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  v_missing text[];
begin
  select coalesce(array_agg(k), '{}') into v_missing
    from unnest(private.role_permission_keys(p_tenant, p_role_ids)) k
   where k <> all (private.caller_permission_keys(p_tenant));
  if cardinality(v_missing) > 0 then
    raise exception 'cannot grant or remove roles with permissions you do not hold: %',
      array_to_string(v_missing[1:5], ', ') using errcode = '42501';
  end if;
end;
$$;

-- Every tenant keeps at least one active owner.
create or replace function private.require_an_owner(p_tenant uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (
    select 1
      from public.tenant_memberships m
      join public.membership_roles mr on mr.tenant_id = m.tenant_id and mr.membership_id = m.id
      join public.roles r on r.tenant_id = mr.tenant_id and r.id = mr.role_id
     where m.tenant_id = p_tenant and m.status = 'active' and r.key = 'owner'
  ) then
    raise exception 'the organization must keep at least one active Organization Owner' using errcode = '42501';
  end if;
end;
$$;

-- ------------------------------------------------------------ session context

-- Organizations the caller can switch to.
create or replace function public.my_tenants()
returns table (tenant_id uuid, slug text, name text, status platform.tenant_status,
               access_mode text, via_support boolean, is_active boolean)
language sql stable security definer set search_path = '' as $$
  select t.id, t.slug, t.name, t.status, app.tenant_access_mode(t.id), false,
         t.id = app.current_tenant_id()
    from public.tenant_memberships m
    join platform.tenants t on t.id = m.tenant_id
   where m.user_id = auth.uid() and m.status = 'active' and app.tenant_access_mode(t.id) <> 'none'
  union all
  select t.id, t.slug, t.name, t.status, app.tenant_access_mode(t.id), true,
         t.id = app.current_tenant_id()
    from platform.tenants t
   where app.support_access(t.id) <> 'none'
     and not exists (select 1 from public.tenant_memberships m
                      where m.user_id = auth.uid() and m.tenant_id = t.id and m.status = 'active')
   order by 3
$$;

-- One call that gives the SPA everything it needs to render the right shell.
create or replace function public.my_context() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid     uuid := auth.uid();
  v_tenant  uuid := app.current_tenant_id();
  v_member  boolean;
  v_support text;
  v_result  jsonb;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  v_member := v_tenant is not null and app.is_member(v_tenant);
  v_support := case when v_tenant is null then 'none' else app.support_access(v_tenant) end;
  if not v_member and v_support = 'none' then
    v_tenant := null;
  end if;

  select jsonb_build_object(
    'user_id', v_uid,
    'email', p.email,
    'full_name', p.full_name,
    'preferred_locale', p.preferred_locale,
    'aal', app.current_aal(),
    'is_platform_user', app.is_platform_user(),
    'platform_permissions', coalesce((
        select jsonb_agg(distinct rp.permission_key order by rp.permission_key)
          from platform.platform_admins a
          join platform.platform_role_permissions rp on rp.role_key = a.role_key
         where a.user_id = v_uid and a.active and (not a.mfa_required or app.current_aal() = 'aal2')
      ), '[]'::jsonb),
    'platform_mfa_required', coalesce((select a.mfa_required and app.current_aal() <> 'aal2'
                                         from platform.platform_admins a where a.user_id = v_uid and a.active), false)
  ) into v_result
  from public.profiles p where p.user_id = v_uid;

  v_result := coalesce(v_result, jsonb_build_object('user_id', v_uid));

  if v_tenant is not null then
    v_result := v_result || jsonb_build_object(
      'tenant', (select jsonb_build_object(
                   'id', t.id, 'slug', t.slug, 'name', t.name, 'legal_name', t.legal_name,
                   'status', t.status, 'default_locale', t.default_locale,
                   'timezone', t.timezone, 'currency', t.currency, 'trial_ends_at', t.trial_ends_at)
                   from platform.tenants t where t.id = v_tenant),
      'access_mode', app.tenant_access_mode(v_tenant),
      'is_member', v_member,
      'support', case when v_support = 'none' then null else jsonb_build_object(
                   'access', v_support,
                   'session_id', app.active_support_session_id(v_tenant),
                   'expires_at', (select s.expires_at from platform.support_sessions s
                                   where s.id = app.active_support_session_id(v_tenant))) end,
      'permissions', coalesce((select jsonb_agg(e.permission_key order by e.permission_key)
                                 from public.effective_permissions e
                                where e.tenant_id = v_tenant and e.user_id = v_uid), '[]'::jsonb),
      'modules', coalesce((select jsonb_agg(m.key order by m.sort_order)
                             from public.modules m where m.scope = 'tenant' and app.module_enabled(v_tenant, m.key)), '[]'::jsonb),
      'perm_version', coalesce((select tm.perm_version from public.tenant_memberships tm
                                 where tm.tenant_id = v_tenant and tm.user_id = v_uid), 0)
    );
  end if;
  return v_result;
end;
$$;

-- Resolved configuration for the active tenant (all non-user-private keys).
create or replace function public.my_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(d.key, app.get_config(app.current_tenant_id(), d.key)), '{}'::jsonb)
    from public.config_definitions d
   where app.current_tenant_id() is not null
     and (app.is_member(app.current_tenant_id()) or app.support_access(app.current_tenant_id()) <> 'none')
$$;

create or replace function public.my_entitlements()
returns table (feature_key text, kind text, enabled boolean, limit_value numeric)
language sql stable security definer set search_path = '' as $$
  select f.key, f.kind, e.enabled, e.limit_value
    from public.features f
   cross join lateral app.entitlement(app.current_tenant_id(), f.key) e
   where app.current_tenant_id() is not null
     and (app.is_member(app.current_tenant_id()) or app.support_access(app.current_tenant_id()) <> 'none')
   order by f.key
$$;

-- Changes the active organization. The client must refresh its session
-- afterwards so the access token hook issues a JWT for the new tenant.
create or replace function public.switch_active_tenant(p_tenant uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_member boolean;
begin
  if auth.uid() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  v_member := exists (select 1 from public.tenant_memberships m
                       where m.user_id = auth.uid() and m.tenant_id = p_tenant and m.status = 'active');
  if not v_member and app.support_access(p_tenant) = 'none' then
    raise exception 'you do not have access to that organization' using errcode = '42501';
  end if;
  if app.tenant_access_mode(p_tenant) = 'none' then
    raise exception 'that organization is not accessible' using errcode = '42501';
  end if;

  insert into public.user_active_tenant (user_id, tenant_id, updated_at)
  values (auth.uid(), p_tenant, now())
  on conflict (user_id) do update set tenant_id = excluded.tenant_id, updated_at = now();

  if v_member then
    perform private.audit(p_tenant, 'session.switch_tenant', 'tenant', p_tenant::text);
  else
    perform private.platform_audit('support.enter_tenant', 'tenant', p_tenant::text, p_tenant);
    perform private.audit(p_tenant, 'support.enter_tenant', 'tenant', p_tenant::text);
  end if;
  return p_tenant;
end;
$$;

-- Public, unauthenticated: branding needed to render a tenant's login page.
-- Returns only non-sensitive fields and only `is_public` configuration.
create or replace function public.resolve_tenant_branding(p_host_or_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_tenant platform.tenants;
  v_key text := lower(btrim(coalesce(p_host_or_slug, '')));
begin
  if v_key = '' or length(v_key) > 253 then
    return null;
  end if;
  select t.* into v_tenant
    from platform.tenant_domains d join platform.tenants t on t.id = d.tenant_id
   where d.hostname = v_key and (d.kind = 'platform_subdomain' or d.verified_at is not null);
  if not found then
    select t.* into v_tenant from platform.tenants t where t.slug = v_key;
  end if;
  if not found or v_tenant.status not in ('trial', 'active', 'grace', 'past_due', 'suspended') then
    return null;
  end if;
  return jsonb_build_object(
    'slug', v_tenant.slug,
    'name', v_tenant.name,
    'default_locale', v_tenant.default_locale,
    'branding', coalesce((
      select jsonb_object_agg(d.key, coalesce(cv.value, d.default_value))
        from public.config_definitions d
        left join public.config_values cv
          on cv.tenant_id = v_tenant.id and cv.definition_key = d.key and cv.scope_type = 'tenant'
       where d.is_public), '{}'::jsonb)
  );
end;
$$;

-- ------------------------------------------------------------ invitations

create or replace function public.create_invitation(p_email text, p_role_keys text[])
returns table (invitation_id uuid, token text, expires_at timestamptz, tenant_id uuid)
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant  uuid := app.require_tenant();
  v_email   text := lower(btrim(p_email));
  v_roles   uuid[];
  v_token   text := private.new_token();
  v_id      uuid;
  v_expires timestamptz := now() + interval '7 days';
begin
  perform app.require_permission(v_tenant, 'access.users.invite');
  perform app.require_access_mode(v_tenant, 'full');

  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'invalid email address' using errcode = '22023';
  end if;
  select array_agg(r.id) into v_roles from public.roles r
   where r.tenant_id = v_tenant and r.key = any (p_role_keys);
  if coalesce(cardinality(v_roles), 0) = 0 or cardinality(v_roles) <> cardinality(array(select distinct unnest(p_role_keys))) then
    raise exception 'one or more roles do not exist' using errcode = '22023';
  end if;
  perform private.require_grant_ceiling(v_tenant, v_roles);

  if exists (select 1 from public.tenant_memberships m join public.profiles p on p.user_id = m.user_id
              where m.tenant_id = v_tenant and p.email = v_email and m.status = 'active') then
    raise exception 'this person is already an active member' using errcode = '23505';
  end if;

  -- Replace any open invitation for the same address.
  update public.invitations i set revoked_at = now()
   where i.tenant_id = v_tenant and i.email = v_email and i.accepted_at is null and i.revoked_at is null;

  insert into public.invitations (tenant_id, email, role_keys, token_hash, expires_at)
  values (v_tenant, v_email, array(select distinct unnest(p_role_keys) order by 1), private.hash_token(v_token), v_expires)
  returning id into v_id;

  perform private.audit(v_tenant, 'invitation.created', 'invitation', v_id::text, null,
                        jsonb_build_object('email', v_email, 'role_keys', p_role_keys));
  return query select v_id, v_token, v_expires, v_tenant;
end;
$$;

create or replace function public.revoke_invitation(p_invitation_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid := app.require_tenant();
begin
  perform app.require_permission(v_tenant, 'access.users.invite');
  update public.invitations set revoked_at = now()
   where id = p_invitation_id and tenant_id = v_tenant and accepted_at is null and revoked_at is null;
  if not found then
    raise exception 'invitation not found or already closed' using errcode = 'P0002';
  end if;
  perform private.audit(v_tenant, 'invitation.revoked', 'invitation', p_invitation_id::text);
end;
$$;

-- Called by the signed-in invitee. The invitation's email must match the
-- account's verified email in auth.users (not a claim from the browser).
create or replace function public.accept_invitation(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := auth.uid();
  v_email  text;
  v_inv    public.invitations;
  v_mid    uuid;
  v_status public.membership_status;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  select lower(u.email) into v_email from auth.users u where u.id = v_uid;

  select * into v_inv from public.invitations i where i.token_hash = private.hash_token(p_token) for update;
  if not found or v_inv.revoked_at is not null then
    raise exception 'this invitation is not valid' using errcode = '42501';
  end if;
  if v_inv.accepted_at is not null then
    raise exception 'this invitation has already been used' using errcode = '42501';
  end if;
  if v_inv.expires_at < now() then
    raise exception 'this invitation has expired' using errcode = '42501';
  end if;
  if v_inv.email <> v_email then
    raise exception 'this invitation was sent to a different email address' using errcode = '42501';
  end if;
  if app.tenant_access_mode(v_inv.tenant_id) <> 'full' then
    raise exception 'this organization is not accepting new members right now' using errcode = '42501';
  end if;

  select m.id, m.status into v_mid, v_status from public.tenant_memberships m
   where m.tenant_id = v_inv.tenant_id and m.user_id = v_uid;
  if v_status = 'suspended' then
    raise exception 'your access to this organization is suspended' using errcode = '42501';
  end if;
  if v_mid is null then
    insert into public.tenant_memberships (tenant_id, user_id, status)
    values (v_inv.tenant_id, v_uid, 'active') returning id into v_mid;
  else
    update public.tenant_memberships set status = 'active', joined_at = coalesce(joined_at, now())
     where id = v_mid;
  end if;

  insert into public.membership_roles (tenant_id, membership_id, role_id)
  select v_inv.tenant_id, v_mid, r.id from public.roles r
   where r.tenant_id = v_inv.tenant_id and r.key = any (v_inv.role_keys)
  on conflict do nothing;

  update public.invitations set accepted_at = now(), accepted_by = v_uid where id = v_inv.id;

  insert into public.user_active_tenant (user_id, tenant_id) values (v_uid, v_inv.tenant_id)
  on conflict (user_id) do nothing;

  perform private.audit(v_inv.tenant_id, 'invitation.accepted', 'invitation', v_inv.id::text, null,
                        jsonb_build_object('membership_id', v_mid, 'role_keys', v_inv.role_keys));
  return v_inv.tenant_id;
end;
$$;

-- Lets the accept page show which organization an invitation is for.
create or replace function public.invitation_preview(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('organization', t.name, 'email', i.email, 'expires_at', i.expires_at,
                            'status', case when i.revoked_at is not null then 'revoked'
                                           when i.accepted_at is not null then 'accepted'
                                           when i.expires_at < now() then 'expired' else 'open' end)
    from public.invitations i join platform.tenants t on t.id = i.tenant_id
   where i.token_hash = private.hash_token(p_token)
$$;

-- ------------------------------------------------------------ members and roles

create or replace function public.assign_roles(p_membership_id uuid, p_role_keys text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant  uuid := app.require_tenant();
  v_target  public.tenant_memberships;
  v_new     uuid[];
  v_current uuid[];
  v_before  text[];
begin
  perform app.require_permission(v_tenant, 'access.roles.assign');
  perform app.require_access_mode(v_tenant, 'full');

  select * into v_target from public.tenant_memberships m where m.id = p_membership_id and m.tenant_id = v_tenant for update;
  if not found then
    raise exception 'member not found' using errcode = 'P0002';
  end if;
  if v_target.user_id = auth.uid() then
    raise exception 'you cannot change your own roles' using errcode = '42501';
  end if;

  select coalesce(array_agg(r.id), '{}') into v_new from public.roles r
   where r.tenant_id = v_tenant and r.key = any (coalesce(p_role_keys, '{}'));
  if cardinality(v_new) <> cardinality(array(select distinct unnest(coalesce(p_role_keys, '{}')))) then
    raise exception 'one or more roles do not exist' using errcode = '22023';
  end if;
  select coalesce(array_agg(mr.role_id), '{}') into v_current from public.membership_roles mr
   where mr.tenant_id = v_tenant and mr.membership_id = p_membership_id;
  select coalesce(array_agg(r.key order by r.key), '{}') into v_before from public.roles r where r.id = any (v_current);

  perform private.require_grant_ceiling(v_tenant, v_new || v_current);

  delete from public.membership_roles
   where tenant_id = v_tenant and membership_id = p_membership_id and role_id <> all (v_new);
  insert into public.membership_roles (tenant_id, membership_id, role_id)
  select v_tenant, p_membership_id, unnest(v_new)
  on conflict do nothing;

  perform private.require_an_owner(v_tenant);
  perform private.audit(v_tenant, 'membership.roles_changed', 'tenant_membership', p_membership_id::text,
                        jsonb_build_object('role_keys', v_before),
                        jsonb_build_object('role_keys', (select array_agg(k order by k) from unnest(p_role_keys) k)));
end;
$$;

create or replace function public.set_membership_status(p_membership_id uuid, p_status public.membership_status, p_reason text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid := app.require_tenant();
  v_target public.tenant_memberships;
  v_roles  uuid[];
begin
  perform app.require_permission(v_tenant, 'access.users.manage');
  perform app.require_access_mode(v_tenant, 'full');
  if p_status not in ('active', 'suspended', 'left') then
    raise exception 'unsupported status %', p_status using errcode = '22023';
  end if;
  if length(btrim(coalesce(p_reason, ''))) < 3 then
    raise exception 'a reason is required' using errcode = '22023';
  end if;

  select * into v_target from public.tenant_memberships m where m.id = p_membership_id and m.tenant_id = v_tenant for update;
  if not found then
    raise exception 'member not found' using errcode = 'P0002';
  end if;
  if v_target.user_id = auth.uid() then
    raise exception 'you cannot change your own access' using errcode = '42501';
  end if;
  select coalesce(array_agg(mr.role_id), '{}') into v_roles from public.membership_roles mr
   where mr.tenant_id = v_tenant and mr.membership_id = p_membership_id;
  perform private.require_grant_ceiling(v_tenant, v_roles);

  update public.tenant_memberships set status = p_status where id = p_membership_id;
  perform private.require_an_owner(v_tenant);
  perform private.audit(v_tenant, 'membership.status_changed', 'tenant_membership', p_membership_id::text,
                        jsonb_build_object('status', v_target.status),
                        jsonb_build_object('status', p_status, 'reason', p_reason));
end;
$$;

-- ------------------------------------------------------------ configuration

create or replace function public.set_config_value(p_key text, p_value jsonb,
                                                   p_scope_type text default 'tenant', p_scope_key text default '')
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid := app.require_tenant();
  d public.config_definitions;
  v_err text;
begin
  select * into d from public.config_definitions where key = p_key;
  if not found then
    raise exception 'unknown configuration key %', p_key using errcode = '22023';
  end if;
  perform app.require_permission(v_tenant, d.edit_permission);
  perform app.require_access_mode(v_tenant, 'full');
  if d.is_protected then
    raise exception '% is a protected platform policy and cannot be changed', p_key using errcode = '42501';
  end if;
  if p_scope_type not in ('tenant', 'module', 'role') or not (p_scope_type = any (d.allowed_scopes)) then
    raise exception 'scope % is not allowed for %', p_scope_type, p_key using errcode = '22023';
  end if;
  if p_scope_type = 'tenant' and coalesce(p_scope_key, '') <> '' then
    raise exception 'tenant scope takes no scope key' using errcode = '22023';
  end if;
  if p_scope_type = 'module' and p_scope_key <> d.module_key then
    raise exception 'module scope must be %', d.module_key using errcode = '22023';
  end if;
  if p_scope_type = 'role' and not exists (select 1 from public.roles r where r.tenant_id = v_tenant and r.key = p_scope_key) then
    raise exception 'role % does not exist', p_scope_key using errcode = '22023';
  end if;
  v_err := private.json_validate(p_value, d.json_schema);
  if v_err is not null then
    raise exception 'invalid value for %: %', p_key, v_err using errcode = '22023';
  end if;

  insert into public.config_values (tenant_id, definition_key, scope_type, scope_key, value)
  values (v_tenant, p_key, p_scope_type, coalesce(p_scope_key, ''), p_value)
  on conflict (tenant_id, definition_key, scope_type, scope_key)
  do update set value = excluded.value, version = public.config_values.version + 1
  where public.config_values.value is distinct from excluded.value;

  return app.get_config(v_tenant, p_key);
end;
$$;

create or replace function public.reset_config_value(p_key text, p_scope_type text default 'tenant', p_scope_key text default '')
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid := app.require_tenant();
  d public.config_definitions;
begin
  select * into d from public.config_definitions where key = p_key;
  if not found then
    raise exception 'unknown configuration key %', p_key using errcode = '22023';
  end if;
  perform app.require_permission(v_tenant, d.edit_permission);
  perform app.require_access_mode(v_tenant, 'full');
  delete from public.config_values
   where tenant_id = v_tenant and definition_key = p_key and scope_type = p_scope_type and scope_key = coalesce(p_scope_key, '');
  return app.get_config(v_tenant, p_key);
end;
$$;

create or replace function public.set_tenant_module(p_module text, p_enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid := app.require_tenant();
  m public.modules;
  v_dep text;
begin
  perform app.require_permission(v_tenant, 'settings.modules.manage');
  perform app.require_access_mode(v_tenant, 'full');
  select * into m from public.modules where key = p_module;
  if not found then
    raise exception 'unknown module %', p_module using errcode = '22023';
  end if;
  if m.is_core or m.scope <> 'tenant' then
    raise exception 'module % cannot be switched by an organization', p_module using errcode = '22023';
  end if;
  if p_enabled then
    if not app.has_entitlement(v_tenant, 'module.' || p_module) then
      raise exception 'your plan does not include the % module', p_module using errcode = '42501';
    end if;
    foreach v_dep in array m.depends_on loop
      if not app.module_enabled(v_tenant, v_dep) then
        raise exception 'enable % first; % depends on it', v_dep, p_module using errcode = '22023';
      end if;
    end loop;
  else
    select dm.key into v_dep from public.modules dm
     where p_module = any (dm.depends_on) and app.module_enabled(v_tenant, dm.key) limit 1;
    if v_dep is not null then
      raise exception 'disable % first; it depends on %', v_dep, p_module using errcode = '22023';
    end if;
  end if;

  insert into public.tenant_modules (tenant_id, module_key, enabled) values (v_tenant, p_module, p_enabled)
  on conflict (tenant_id, module_key) do update set enabled = excluded.enabled;
end;
$$;

create or replace function public.update_tenant_profile(p_name text, p_legal_name text, p_default_locale text,
                                                        p_timezone text, p_currency text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid := app.require_tenant();
  v_before jsonb;
begin
  perform app.require_permission(v_tenant, 'settings.organization.edit');
  perform app.require_access_mode(v_tenant, 'full');
  select to_jsonb(t) - array['idempotency_key'] into v_before from platform.tenants t where t.id = v_tenant;
  update platform.tenants
     set name = btrim(p_name),
         legal_name = nullif(btrim(coalesce(p_legal_name, '')), ''),
         default_locale = p_default_locale,
         timezone = p_timezone,
         currency = upper(p_currency)
   where id = v_tenant;
  perform private.audit(v_tenant, 'tenant.profile_updated', 'tenant', v_tenant::text, v_before,
    (select to_jsonb(t) - array['idempotency_key'] from platform.tenants t where t.id = v_tenant));
end;
$$;

-- Tenant owner approves a platform admin's request for write support access (D-17).
create or replace function public.approve_support_session(p_session_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid := app.require_tenant();
begin
  perform app.require_permission(v_tenant, 'access.support.approve');
  update platform.support_sessions
     set approved_at = now(), approved_by = auth.uid()
   where id = p_session_id and tenant_id = v_tenant and access_level = 'write'
     and approved_at is null and ended_at is null and expires_at > now();
  if not found then
    raise exception 'support request not found, already decided, or expired' using errcode = 'P0002';
  end if;
  perform private.audit(v_tenant, 'support.write_approved', 'support_session', p_session_id::text);
  perform private.platform_audit('support.write_approved', 'support_session', p_session_id::text, v_tenant);
end;
$$;

create or replace function public.deny_support_session(p_session_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid := app.require_tenant();
begin
  perform app.require_permission(v_tenant, 'access.support.approve');
  update platform.support_sessions set ended_at = now()
   where id = p_session_id and tenant_id = v_tenant and ended_at is null;
  if not found then
    raise exception 'support session not found or already ended' using errcode = 'P0002';
  end if;
  perform private.audit(v_tenant, 'support.ended_by_tenant', 'support_session', p_session_id::text);
  perform private.platform_audit('support.ended_by_tenant', 'support_session', p_session_id::text, v_tenant);
end;
$$;

-- The active organization's own plan, for owners and billing readers. Plan
-- tables stay platform-only; this returns only the organization's own summary.
create or replace function public.my_subscription() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_tenant uuid := app.require_tenant();
begin
  perform app.require_permission(v_tenant, 'settings.billing.read');
  return (
    select jsonb_build_object('plan_name', sp.name, 'status', s.status, 'billing_interval', pv.billing_interval,
                              'current_period_start', s.current_period_start, 'current_period_end', s.current_period_end,
                              'trial_end', s.trial_end)
      from platform.subscriptions s
      join platform.plan_versions pv on pv.id = s.plan_version_id
      join platform.subscription_plans sp on sp.id = pv.plan_id
     where s.tenant_id = v_tenant and s.status <> 'cancelled'
     limit 1);
end;
$$;

-- Member directory for the Users page (RLS of the caller applies).
create view public.tenant_member_directory with (security_invoker = true) as
  select m.id as membership_id, m.tenant_id, m.user_id, m.status, m.joined_at,
         p.email, p.full_name,
         coalesce((select array_agg(r.key order by r.key)
                     from public.membership_roles mr
                     join public.roles r on r.tenant_id = mr.tenant_id and r.id = mr.role_id
                    where mr.tenant_id = m.tenant_id and mr.membership_id = m.id), '{}') as role_keys
    from public.tenant_memberships m
    left join public.profiles p on p.user_id = m.user_id;

grant execute on function
  public.my_tenants(), public.my_context(), public.my_config(), public.my_entitlements(),
  public.switch_active_tenant(uuid), public.create_invitation(text, text[]), public.revoke_invitation(uuid),
  public.accept_invitation(text), public.invitation_preview(text), public.assign_roles(uuid, text[]),
  public.set_membership_status(uuid, public.membership_status, text),
  public.set_config_value(text, jsonb, text, text), public.reset_config_value(text, text, text),
  public.set_tenant_module(text, boolean),
  public.update_tenant_profile(text, text, text, text, text),
  public.approve_support_session(uuid), public.deny_support_session(uuid)
  to authenticated;
grant execute on function public.resolve_tenant_branding(text) to anon, authenticated;
-- Execute grants: see 20261214000950_function_privileges.sql
