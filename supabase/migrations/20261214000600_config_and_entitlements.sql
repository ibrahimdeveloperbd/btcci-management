-- =============================================================================
-- 0600 Configuration registry and module / entitlement framework.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- JSON Schema validation (documented subset: type, enum, const, minimum,
-- maximum, minLength, maxLength, pattern, required, properties,
-- additionalProperties=false, items, minItems, maxItems).
-- Returns null when valid, otherwise a message naming the failing path.
-- On Supabase this can be swapped for pg_jsonschema without changing callers.
-- ---------------------------------------------------------------------------
create or replace function private.json_validate(p_value jsonb, p_schema jsonb, p_path text default '$')
returns text
language plpgsql immutable set search_path = '' as $$
declare
  v_type   text := jsonb_typeof(p_value);
  v_types  text[];
  v_err    text;
  v_key    text;
  v_sub    jsonb;
  v_elem   jsonb;
  v_i      int := 0;
begin
  if p_schema ? 'type' then
    v_types := case jsonb_typeof(p_schema -> 'type')
                 when 'array' then array(select jsonb_array_elements_text(p_schema -> 'type'))
                 else array[p_schema ->> 'type'] end;
    if not (
         v_type = any (v_types)
      or (v_type = 'number' and 'integer' = any (v_types) and (p_value #>> '{}')::numeric = trunc((p_value #>> '{}')::numeric))
    ) then
      return format('%s: expected %s, got %s', p_path, array_to_string(v_types, ' or '), v_type);
    end if;
  end if;

  if p_schema ? 'const' and p_value is distinct from p_schema -> 'const' then
    return format('%s: must equal %s', p_path, p_schema -> 'const');
  end if;
  if p_schema ? 'enum' and not exists (select 1 from jsonb_array_elements(p_schema -> 'enum') e where e = p_value) then
    return format('%s: must be one of %s', p_path, p_schema -> 'enum');
  end if;

  if v_type = 'number' then
    if p_schema ? 'minimum' and (p_value #>> '{}')::numeric < (p_schema ->> 'minimum')::numeric then
      return format('%s: must be >= %s', p_path, p_schema ->> 'minimum');
    end if;
    if p_schema ? 'maximum' and (p_value #>> '{}')::numeric > (p_schema ->> 'maximum')::numeric then
      return format('%s: must be <= %s', p_path, p_schema ->> 'maximum');
    end if;
  elsif v_type = 'string' then
    if p_schema ? 'minLength' and char_length(p_value #>> '{}') < (p_schema ->> 'minLength')::int then
      return format('%s: shorter than %s characters', p_path, p_schema ->> 'minLength');
    end if;
    if p_schema ? 'maxLength' and char_length(p_value #>> '{}') > (p_schema ->> 'maxLength')::int then
      return format('%s: longer than %s characters', p_path, p_schema ->> 'maxLength');
    end if;
    if p_schema ? 'pattern' and (p_value #>> '{}') !~ (p_schema ->> 'pattern') then
      return format('%s: does not match the required format', p_path);
    end if;
  elsif v_type = 'array' then
    if p_schema ? 'minItems' and jsonb_array_length(p_value) < (p_schema ->> 'minItems')::int then
      return format('%s: needs at least %s items', p_path, p_schema ->> 'minItems');
    end if;
    if p_schema ? 'maxItems' and jsonb_array_length(p_value) > (p_schema ->> 'maxItems')::int then
      return format('%s: allows at most %s items', p_path, p_schema ->> 'maxItems');
    end if;
    if p_schema ? 'items' then
      for v_elem in select value from jsonb_array_elements(p_value) loop
        v_err := private.json_validate(v_elem, p_schema -> 'items', p_path || '[' || v_i || ']');
        if v_err is not null then return v_err; end if;
        v_i := v_i + 1;
      end loop;
    end if;
  elsif v_type = 'object' then
    if p_schema ? 'required' then
      for v_key in select jsonb_array_elements_text(p_schema -> 'required') loop
        if not p_value ? v_key then
          return format('%s.%s: is required', p_path, v_key);
        end if;
      end loop;
    end if;
    for v_key, v_sub in select key, value from jsonb_each(p_value) loop
      if p_schema -> 'properties' ? v_key then
        v_err := private.json_validate(v_sub, p_schema -> 'properties' -> v_key, p_path || '.' || v_key);
        if v_err is not null then return v_err; end if;
      elsif (p_schema -> 'additionalProperties') = 'false'::jsonb then
        return format('%s.%s: is not allowed', p_path, v_key);
      end if;
    end loop;
  end if;
  return null;
end;
$$;

-- Definitions must carry a schema and a default that satisfies it.
create or replace function private.check_config_definition() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_err text := private.json_validate(new.default_value, new.json_schema);
begin
  if v_err is not null then
    raise exception 'default for % is invalid: %', new.key, v_err using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger trg_check_config_definition before insert or update on public.config_definitions
  for each row execute function private.check_config_definition();

-- ---------------------------------------------------------------------------
-- Tenant configuration values
-- ---------------------------------------------------------------------------
create table public.config_values (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references platform.tenants(id),
  definition_key  text not null references public.config_definitions(key),
  scope_type      text not null check (scope_type in ('tenant', 'module', 'role')),
  scope_key       text not null default '',
  value           jsonb not null,
  version         int not null default 1,
  created_at      timestamptz not null default now(),
  created_by      uuid,
  updated_at      timestamptz not null default now(),
  updated_by      uuid,
  row_version     int not null default 1,
  unique (tenant_id, definition_key, scope_type, scope_key),
  unique (tenant_id, id),
  check ((scope_type = 'tenant') = (scope_key = ''))
);

-- Versioned drafts for critical configuration (forms, workflows, templates,
-- menus, dashboards). Published versions are immutable. Used from Phase 2.
create table public.config_versions (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references platform.tenants(id),
  target_type   text not null check (target_type in ('form', 'workflow', 'template', 'menu', 'dashboard', 'numbering', 'fees')),
  target_key    text not null,
  version       int not null check (version > 0),
  status        text not null default 'draft' check (status in ('draft', 'published', 'retired')),
  payload       jsonb not null,
  published_at  timestamptz,
  published_by  uuid,
  created_at    timestamptz not null default now(),
  created_by    uuid,
  updated_at    timestamptz not null default now(),
  updated_by    uuid,
  row_version   int not null default 1,
  unique (tenant_id, target_type, target_key, version),
  unique (tenant_id, id)
);
create unique index config_versions_one_published on public.config_versions (tenant_id, target_type, target_key)
  where status = 'published';

create or replace function private.protect_published_config() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status <> 'draft' and (new.payload is distinct from old.payload or new.version <> old.version
                                or new.target_key <> old.target_key or new.target_type <> old.target_type) then
    raise exception 'published configuration versions are immutable' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger trg_protect_published_config before update on public.config_versions
  for each row execute function private.protect_published_config();

create table public.tenant_modules (
  tenant_id    uuid not null references platform.tenants(id),
  module_key   text not null references public.modules(key),
  enabled      boolean not null default false,
  settings     jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now(),
  created_by   uuid,
  updated_at   timestamptz not null default now(),
  updated_by   uuid,
  row_version  int not null default 1,
  primary key (tenant_id, module_key)
);

select private.apply_table_standards('public.config_values', 'T');
select private.apply_table_standards('public.config_versions', 'T');
select private.apply_table_standards('public.tenant_modules', 'TP');

create trigger trg_audit after insert or update or delete on public.config_values
  for each row execute function private.audit_row_change();
create trigger trg_audit after insert or update or delete on public.tenant_modules
  for each row execute function private.audit_row_change();
create trigger trg_audit after insert or update or delete on public.config_versions
  for each row execute function private.audit_row_change();

-- ---------------------------------------------------------------------------
-- Entitlements: tenant override (unexpired) > current plan > not entitled.
-- ---------------------------------------------------------------------------
create or replace function app.entitlement(p_tenant uuid, p_feature text,
                                           out enabled boolean, out limit_value numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  select o.enabled, o.limit_value into enabled, limit_value
    from platform.tenant_entitlement_overrides o
   where o.tenant_id = p_tenant and o.feature_key = p_feature
     and (o.expires_at is null or o.expires_at > now());
  if found then return; end if;

  select pe.enabled, pe.limit_value into enabled, limit_value
    from platform.subscriptions s
    join platform.plan_entitlements pe on pe.plan_version_id = s.plan_version_id
   where s.tenant_id = p_tenant and s.status <> 'cancelled' and pe.feature_key = p_feature;
  if found then return; end if;

  enabled := false;
  limit_value := null;
end;
$$;

create or replace function app.has_entitlement(p_tenant uuid, p_feature text) returns boolean
language sql stable set search_path = '' as $$
  select coalesce((app.entitlement(p_tenant, p_feature)).enabled, false)
$$;

-- A module is usable when it is core, or entitled AND enabled by the tenant.
create or replace function app.module_enabled(p_tenant uuid, p_module text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select m.is_core from public.modules m where m.key = p_module), false)
      or (app.has_entitlement(p_tenant, 'module.' || p_module)
          and coalesce((select tm.enabled from public.tenant_modules tm
                         where tm.tenant_id = p_tenant and tm.module_key = p_module), false))
$$;

create or replace function app.require_module(p_tenant uuid, p_module text) returns void
language plpgsql stable set search_path = '' as $$
begin
  if not app.module_enabled(p_tenant, p_module) then
    raise exception 'module % is not enabled for this organization', p_module using errcode = '42501';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Configuration resolution: protected -> platform default only; otherwise
-- user preference > role > module > tenant > platform default.
-- ---------------------------------------------------------------------------
create or replace function app.get_config(p_tenant uuid, p_key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  d public.config_definitions;
  v jsonb;
begin
  select * into d from public.config_definitions where key = p_key;
  if not found then
    raise exception 'unknown configuration key %', p_key using errcode = '22023';
  end if;
  if d.is_protected or p_tenant is null then
    return d.default_value;
  end if;

  if 'user' = any (d.allowed_scopes) and auth.uid() is not null then
    select up.value into v from public.user_preferences up
     where up.user_id = auth.uid() and up.key = p_key
       and (up.tenant_id = p_tenant or up.tenant_id is null)
     order by up.tenant_id nulls last limit 1;
    if found and private.json_validate(v, d.json_schema) is null then return v; end if;
  end if;

  if 'role' = any (d.allowed_scopes) and auth.uid() is not null then
    select cv.value into v
      from public.config_values cv
      join public.roles r on r.tenant_id = cv.tenant_id and r.key = cv.scope_key
      join public.membership_roles mr on mr.tenant_id = r.tenant_id and mr.role_id = r.id
      join public.tenant_memberships m on m.tenant_id = mr.tenant_id and m.id = mr.membership_id
     where cv.tenant_id = p_tenant and cv.definition_key = p_key and cv.scope_type = 'role'
       and m.user_id = auth.uid() and m.status = 'active'
     order by r.key limit 1;
    if found then return v; end if;
  end if;

  select cv.value into v from public.config_values cv
   where cv.tenant_id = p_tenant and cv.definition_key = p_key
     and cv.scope_type = 'module' and cv.scope_key = d.module_key;
  if found then return v; end if;

  select cv.value into v from public.config_values cv
   where cv.tenant_id = p_tenant and cv.definition_key = p_key and cv.scope_type = 'tenant';
  if found then return v; end if;

  return d.default_value;
end;
$$;

grant execute on function app.entitlement(uuid, text), app.has_entitlement(uuid, text),
  app.module_enabled(uuid, text), app.require_module(uuid, text), app.get_config(uuid, text)
  to authenticated, service_role;
