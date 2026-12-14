-- =============================================================================
-- 0750 Platform (control plane) RPCs: provisioning, lifecycle, support access.
-- =============================================================================

create or replace function private.apply_tenant_template(p_tenant uuid, p_payload jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_role  jsonb;
  v_rid   uuid;
  v_perm  text;
  v_key   text;
  v_value jsonb;
  v_err   text;
begin
  for v_role in select value from jsonb_array_elements(coalesce(p_payload -> 'roles', '[]'::jsonb)) loop
    insert into public.roles (tenant_id, key, name, description, is_system, is_protected)
    values (p_tenant, v_role ->> 'key', v_role -> 'name', v_role ->> 'description', true,
            coalesce((v_role ->> 'is_protected')::boolean, false))
    returning id into v_rid;
    for v_perm in select jsonb_array_elements_text(coalesce(v_role -> 'permissions', '[]'::jsonb)) loop
      if v_perm = '*' then
        insert into public.role_permissions (tenant_id, role_id, permission_key)
        select p_tenant, v_rid, p.key from public.permissions p where not p.is_platform;
      else
        if not exists (select 1 from public.permissions p where p.key = v_perm) then
          raise exception 'template role % references unknown permission %', v_role ->> 'key', v_perm;
        end if;
        insert into public.role_permissions (tenant_id, role_id, permission_key)
        values (p_tenant, v_rid, v_perm) on conflict do nothing;
      end if;
    end loop;
  end loop;

  insert into public.tenant_modules (tenant_id, module_key, enabled)
  select p_tenant, m.key,
         m.key in (select jsonb_array_elements_text(coalesce(p_payload -> 'modules', '[]'::jsonb)))
         and app.has_entitlement(p_tenant, 'module.' || m.key)
    from public.modules m where not m.is_core and m.scope = 'tenant';

  for v_key, v_value in select key, value from jsonb_each(coalesce(p_payload -> 'config', '{}'::jsonb)) loop
    select private.json_validate(v_value, d.json_schema) into v_err from public.config_definitions d where d.key = v_key;
    if not found then
      raise exception 'template references unknown configuration key %', v_key;
    end if;
    if v_err is not null then
      raise exception 'template value for % is invalid: %', v_key, v_err;
    end if;
    insert into public.config_values (tenant_id, definition_key, scope_type, scope_key, value)
    values (p_tenant, v_key, 'tenant', '', v_value);
  end loop;
end;
$$;

create or replace function private.issue_invitation(p_tenant uuid, p_email text, p_role_keys text[])
returns table (invitation_id uuid, token text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_token text := private.new_token();
  v_id uuid;
  v_exp timestamptz := now() + interval '7 days';
begin
  update public.invitations i set revoked_at = now()
   where i.tenant_id = p_tenant and i.email = lower(p_email) and i.accepted_at is null and i.revoked_at is null;
  insert into public.invitations (tenant_id, email, role_keys, token_hash, expires_at)
  values (p_tenant, lower(btrim(p_email)), p_role_keys, private.hash_token(v_token), v_exp)
  returning id into v_id;
  return query select v_id, v_token, v_exp;
end;
$$;

-- Creates a working tenant from a template and a plan, and an owner invitation.
-- Idempotent on p_idempotency_key: a retry returns the same tenant (no token).
create or replace function platform.provision_tenant(
  p_slug text, p_name text, p_owner_email text, p_plan_key text,
  p_template_key text default 'chamber_of_commerce',
  p_initial_status text default 'trial',
  p_legal_name text default null, p_default_locale text default 'en',
  p_timezone text default 'Asia/Dhaka', p_currency text default 'BDT',
  p_idempotency_key text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_existing platform.tenants;
  v_tenant   uuid;
  v_plan     platform.plan_versions;
  v_template platform.tenant_templates;
  v_base     text;
  v_host     text;
  v_inv      record;
  v_trial_end date;
begin
  perform app.require_platform_permission('platform.tenant.create');

  if p_idempotency_key is not null then
    select * into v_existing from platform.tenants where idempotency_key = p_idempotency_key;
    if found then
      return jsonb_build_object('tenant_id', v_existing.id, 'slug', v_existing.slug, 'replayed', true);
    end if;
  end if;

  if p_initial_status not in ('trial', 'active') then
    raise exception 'initial status must be trial or active' using errcode = '22023';
  end if;
  if lower(btrim(coalesce(p_owner_email, ''))) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'a valid owner email is required' using errcode = '22023';
  end if;
  if exists (select 1 from platform.tenants where slug = lower(btrim(p_slug))) then
    raise exception 'the address "%" is already taken', lower(btrim(p_slug)) using errcode = '23505';
  end if;

  select pv.* into v_plan
    from platform.plan_versions pv join platform.subscription_plans sp on sp.id = pv.plan_id
   where sp.key = p_plan_key and sp.status = 'active' and pv.status = 'published'
   order by pv.version desc limit 1;
  if not found then
    raise exception 'plan % has no published version', p_plan_key using errcode = '22023';
  end if;

  select * into v_template from platform.tenant_templates
   where key = p_template_key and is_active order by version desc limit 1;
  if not found then
    raise exception 'template % not found', p_template_key using errcode = '22023';
  end if;

  insert into platform.tenants (slug, name, legal_name, status, template_key, default_locale, timezone, currency, idempotency_key)
  values (lower(btrim(p_slug)), btrim(p_name), nullif(btrim(coalesce(p_legal_name, '')), ''), 'provisioning',
          v_template.key || '@' || v_template.version, p_default_locale, p_timezone, upper(p_currency), p_idempotency_key)
  returning id into v_tenant;
  insert into platform.tenant_lifecycle_events (tenant_id, from_status, to_status, reason, actor_user_id)
  values (v_tenant, null, 'provisioning', 'tenant created', auth.uid());

  select (value #>> '{}') into v_base from platform.settings where key = 'base_domain';
  v_host := lower(btrim(p_slug)) || '.' || coalesce(v_base, 'localhost');
  insert into platform.tenant_domains (tenant_id, hostname, kind, is_primary, ssl_status, verified_at)
  values (v_tenant, v_host, 'platform_subdomain', true, 'not_required', now());

  v_trial_end := case when p_initial_status = 'trial' then current_date + greatest(v_plan.trial_days, 1) end;
  insert into platform.subscriptions (tenant_id, plan_version_id, status, current_period_start, current_period_end, trial_end)
  values (v_tenant, v_plan.id, p_initial_status, current_date,
          current_date + case v_plan.billing_interval when 'year' then interval '1 year' else interval '1 month' end,
          v_trial_end);

  perform private.apply_tenant_template(v_tenant, v_template.payload);

  update platform.tenants set status = p_initial_status::platform.tenant_status, trial_ends_at = v_trial_end
   where id = v_tenant;
  insert into platform.tenant_lifecycle_events (tenant_id, from_status, to_status, reason, actor_user_id)
  values (v_tenant, 'provisioning', p_initial_status::platform.tenant_status, 'provisioning completed', auth.uid());

  select * into v_inv from private.issue_invitation(v_tenant, p_owner_email, array['owner']);

  perform private.platform_audit('tenant.provisioned', 'tenant', v_tenant::text, v_tenant, null,
    jsonb_build_object('slug', lower(btrim(p_slug)), 'plan', p_plan_key, 'template', p_template_key,
                       'owner_email', lower(btrim(p_owner_email)), 'status', p_initial_status));

  return jsonb_build_object('tenant_id', v_tenant, 'slug', lower(btrim(p_slug)), 'hostname', v_host,
                            'invitation_id', v_inv.invitation_id, 'invitation_token', v_inv.token,
                            'invitation_expires_at', v_inv.expires_at, 'replayed', false);
end;
$$;

-- New owner invitation (for example when the first email failed or expired).
create or replace function platform.reissue_owner_invitation(p_tenant uuid, p_owner_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_inv record;
begin
  perform app.require_platform_permission('platform.tenant.create');
  if not exists (select 1 from platform.tenants where id = p_tenant) then
    raise exception 'tenant not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.tenant_memberships m join public.membership_roles mr on mr.membership_id = m.id
               join public.roles r on r.id = mr.role_id
              where m.tenant_id = p_tenant and m.status = 'active' and r.key = 'owner') then
    raise exception 'this organization already has an active owner; they can invite others' using errcode = '42501';
  end if;
  select * into v_inv from private.issue_invitation(p_tenant, p_owner_email, array['owner']);
  perform private.platform_audit('tenant.owner_invitation_reissued', 'tenant', p_tenant::text, p_tenant, null,
                                 jsonb_build_object('owner_email', lower(btrim(p_owner_email))));
  return jsonb_build_object('invitation_id', v_inv.invitation_id, 'invitation_token', v_inv.token,
                            'invitation_expires_at', v_inv.expires_at);
end;
$$;

create or replace function platform.transition_tenant(p_tenant uuid, p_to platform.tenant_status, p_reason text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_from platform.tenant_status;
  v_allowed platform.tenant_status[];
begin
  perform app.require_platform_permission('platform.tenant.lifecycle');
  if length(btrim(coalesce(p_reason, ''))) < 3 then
    raise exception 'a reason is required' using errcode = '22023';
  end if;
  select status into v_from from platform.tenants where id = p_tenant for update;
  if not found then
    raise exception 'tenant not found' using errcode = 'P0002';
  end if;
  v_allowed := case v_from
    when 'draft'        then array['provisioning']
    when 'provisioning' then array['trial', 'active']
    when 'trial'        then array['active', 'grace', 'suspended', 'cancelled']
    when 'active'       then array['grace', 'past_due', 'suspended', 'cancelled']
    when 'grace'        then array['active', 'past_due', 'suspended', 'cancelled']
    when 'past_due'     then array['active', 'suspended', 'cancelled']
    when 'suspended'    then array['active', 'cancelled']
    when 'cancelled'    then array['active', 'archived']
    else array[]::text[]
  end::platform.tenant_status[];
  if not (p_to = any (v_allowed)) then
    raise exception 'cannot move a % organization to %', v_from, p_to using errcode = '22023';
  end if;

  update platform.tenants set status = p_to where id = p_tenant;
  insert into platform.tenant_lifecycle_events (tenant_id, from_status, to_status, reason, actor_user_id)
  values (p_tenant, v_from, p_to, btrim(p_reason), auth.uid());
  perform private.platform_audit('tenant.lifecycle', 'tenant', p_tenant::text, p_tenant,
                                 jsonb_build_object('status', v_from),
                                 jsonb_build_object('status', p_to, 'reason', btrim(p_reason)));
end;
$$;

create or replace function platform.start_support_session(p_tenant uuid, p_access_level text, p_reason text,
                                                          p_minutes int default 60)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform app.require_platform_permission(
    case p_access_level when 'write' then 'platform.support.session.write' else 'platform.support.session.read' end);
  if p_access_level not in ('read', 'write') then
    raise exception 'access level must be read or write' using errcode = '22023';
  end if;
  if p_minutes not between 5 and 240 then
    raise exception 'support sessions last between 5 and 240 minutes' using errcode = '22023';
  end if;
  if not exists (select 1 from platform.tenants where id = p_tenant and status not in ('draft', 'archived')) then
    raise exception 'tenant not found' using errcode = 'P0002';
  end if;

  insert into platform.support_sessions (tenant_id, platform_user_id, access_level, reason, expires_at)
  values (p_tenant, auth.uid(), p_access_level, btrim(p_reason), now() + make_interval(mins => p_minutes))
  returning id into v_id;

  perform private.platform_audit('support.session_started', 'support_session', v_id::text, p_tenant, null,
    jsonb_build_object('access_level', p_access_level, 'reason', btrim(p_reason), 'minutes', p_minutes));
  perform private.audit(p_tenant, 'support.session_started', 'support_session', v_id::text, null,
    jsonb_build_object('access_level', p_access_level, 'reason', btrim(p_reason), 'minutes', p_minutes,
                       'requires_approval', p_access_level = 'write'));
  return v_id;
end;
$$;

create or replace function platform.end_support_session(p_session uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid;
begin
  update platform.support_sessions set ended_at = now()
   where id = p_session and platform_user_id = auth.uid() and ended_at is null
  returning tenant_id into v_tenant;
  if v_tenant is null then
    raise exception 'support session not found or already ended' using errcode = 'P0002';
  end if;
  delete from public.user_active_tenant uat
   where uat.user_id = auth.uid() and uat.tenant_id = v_tenant
     and not exists (select 1 from public.tenant_memberships m
                      where m.user_id = auth.uid() and m.tenant_id = v_tenant and m.status = 'active');
  perform private.platform_audit('support.session_ended', 'support_session', p_session::text, v_tenant);
  perform private.audit(v_tenant, 'support.session_ended', 'support_session', p_session::text);
end;
$$;

-- Tenant list for the console. Returns counts only, never member data.
create or replace function platform.list_tenants(p_search text default null, p_status text default null,
                                                 p_limit int default 25, p_offset int default 0)
returns table (id uuid, slug text, name text, status platform.tenant_status, plan_name text,
               active_users bigint, primary_hostname text, created_at timestamptz, total_count bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_platform_permission('platform.tenant.read');
  return query
  select t.id, t.slug, t.name, t.status,
         (select sp.name from platform.subscriptions s
            join platform.plan_versions pv on pv.id = s.plan_version_id
            join platform.subscription_plans sp on sp.id = pv.plan_id
           where s.tenant_id = t.id and s.status <> 'cancelled' limit 1),
         (select count(*) from public.tenant_memberships m where m.tenant_id = t.id and m.status = 'active'),
         (select d.hostname from platform.tenant_domains d where d.tenant_id = t.id and d.is_primary),
         t.created_at,
         count(*) over ()
    from platform.tenants t
   where (p_search is null or t.name ilike '%' || p_search || '%' or t.slug ilike '%' || p_search || '%')
     and (p_status is null or t.status::text = p_status)
   order by t.created_at desc
   limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0);
end;
$$;

create or replace function platform.overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_platform_permission('platform.tenant.read');
  return jsonb_build_object(
    'tenants_by_status', coalesce((select jsonb_object_agg(status, n) from
        (select status, count(*) n from platform.tenants group by status) s), '{}'::jsonb),
    'trials_ending_14d', (select count(*) from platform.tenants
                           where status = 'trial' and trial_ends_at < now() + interval '14 days'),
    'active_support_sessions', (select count(*) from platform.support_sessions
                                 where ended_at is null and expires_at > now()),
    'recent_lifecycle', coalesce((select jsonb_agg(x order by x.occurred_at desc) from (
        select e.occurred_at, e.tenant_id, t.name as tenant_name, e.from_status, e.to_status, e.reason
          from platform.tenant_lifecycle_events e join platform.tenants t on t.id = e.tenant_id
         order by e.occurred_at desc limit 10) x), '[]'::jsonb)
  );
end;
$$;

-- Execute grants: see 20261214000950_function_privileges.sql
