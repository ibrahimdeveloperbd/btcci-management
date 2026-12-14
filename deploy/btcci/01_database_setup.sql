-- MemberHub: all database migrations in order, for the Supabase SQL Editor.
-- Generated from supabase/migrations. Run ONCE on an EMPTY project (dsofylxkiitjhdgwjzdb).
-- Equivalent to: supabase db push
begin;

-- ===== 20261214000100_foundation.sql =====
-- =============================================================================
-- 0100 Foundation: schemas, privileges baseline, shared trigger functions.
-- Ownership classes and conventions: docs/architecture (section 6 and 7).
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;

create schema if not exists platform;   -- control plane (class P / TP)
create schema if not exists app;        -- helper functions used by RLS and RPCs
create schema if not exists private;    -- internal functions, never exposed
create schema if not exists audit;      -- append-only audit logs

comment on schema platform is 'SaaS control plane. Never joined with tenant finance tables.';
comment on schema app is 'Security helper functions used by RLS policies and RPCs.';
comment on schema private is 'Internal implementation. Not exposed through the API.';
comment on schema audit is 'Append-only audit logs (tenant and platform).';

revoke all on schema private from public, anon, authenticated;
revoke all on schema audit from public, anon;
grant usage on schema platform to authenticated, service_role;
grant usage on schema app to anon, authenticated, service_role, supabase_auth_admin;
grant usage on schema audit to authenticated, service_role;
grant usage on schema private to service_role;

-- Functions are not executable by default; each RPC grants explicitly.
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges in schema platform revoke execute on functions from public, anon, authenticated;
alter default privileges in schema private revoke execute on functions from public, anon, authenticated;
alter default privileges in schema audit revoke execute on functions from public, anon, authenticated;
alter default privileges in schema app revoke execute on functions from public;

-- Tables are not accessible by default; each table grants explicitly (see 0800).
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema platform revoke all on tables from anon, authenticated;
alter default privileges in schema audit revoke all on tables from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Shared trigger functions
-- ---------------------------------------------------------------------------

-- Maintains updated_at / updated_by / row_version on every mutable table.
create or replace function private.touch_row() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  new.row_version := coalesce(old.row_version, 0) + 1;
  new.created_at := old.created_at;
  new.created_by := old.created_by;
  return new;
end;
$$;

-- Stamps created_by on insert so the browser cannot claim another author.
create or replace function private.stamp_creator() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.created_by := coalesce(auth.uid(), new.created_by);
  new.created_at := now();
  return new;
end;
$$;

-- tenant_id never changes after insert (class T / TA / TP).
create or replace function private.forbid_tenant_change() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.tenant_id is distinct from old.tenant_id then
    raise exception 'tenant_id is immutable on %.%', tg_table_schema, tg_table_name
      using errcode = '42501';
  end if;
  return new;
end;
$$;

-- Append-only tables (class TA): rejects UPDATE and DELETE for every role,
-- including the table owner, so history cannot be rewritten by any code path.
create or replace function private.forbid_mutation() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception '% on %.% is not allowed: table is append-only', tg_op, tg_table_schema, tg_table_name
    using errcode = '42501';
end;
$$;

-- Applies the standard triggers to a table according to its ownership class.
-- p_class: 'P', 'TP', 'T', 'TA', 'G', 'U'
create or replace function private.apply_table_standards(p_table regclass, p_class text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_has_touch boolean;
  v_has_tenant boolean;
begin
  if p_class not in ('P', 'TP', 'T', 'TA', 'G', 'U') then
    raise exception 'unknown ownership class %', p_class;
  end if;

  execute format('comment on table %s is %L', p_table,
    coalesce(obj_description(p_table, 'pg_class'), '') || ' [class:' || p_class || ']');

  select count(*) = 3 into v_has_touch
    from pg_attribute
   where attrelid = p_table and attname in ('updated_at', 'updated_by', 'row_version') and not attisdropped;

  select exists (select 1 from pg_attribute where attrelid = p_table and attname = 'tenant_id' and not attisdropped)
    into v_has_tenant;

  if p_class = 'TA' then
    execute format('create trigger trg_append_only before update or delete on %s for each row execute function private.forbid_mutation()', p_table);
  elsif v_has_touch then
    execute format('create trigger trg_touch before update on %s for each row execute function private.touch_row()', p_table);
  end if;

  if exists (select 1 from pg_attribute where attrelid = p_table and attname = 'created_by' and not attisdropped) then
    execute format('create trigger trg_stamp before insert on %s for each row execute function private.stamp_creator()', p_table);
  end if;

  if v_has_tenant and p_class in ('T', 'TP') then
    execute format('create trigger trg_tenant_immutable before update on %s for each row execute function private.forbid_tenant_change()', p_table);
  end if;

  execute format('alter table %s enable row level security', p_table);
end;
$$;

-- Returns the ownership class recorded by apply_table_standards (used by tests).
create or replace function private.table_class(p_table regclass) returns text
language sql stable
set search_path = ''
as $$
  select substring(obj_description(p_table, 'pg_class') from '\[class:([A-Z]+)\]')
$$;

-- ===== 20261214000200_catalogs_and_platform.sql =====
-- =============================================================================
-- 0200 Global catalogs (class G) and platform control plane (class P / TP).
-- =============================================================================

-- ------------------------------------------------------------ global catalogs

create table public.modules (
  key          text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  name         jsonb not null check (name ? 'en'),
  description  text,
  is_core      boolean not null default false,   -- core modules are always on
  scope        text not null default 'tenant' check (scope in ('tenant', 'platform')),
  depends_on   text[] not null default '{}',
  sort_order   int not null default 100
);
comment on table public.modules is 'Module catalog, defined by migrations.';

create table public.features (
  key          text primary key check (key ~ '^[a-z][a-z0-9_.]{2,80}$'),
  module_key   text references public.modules(key),
  kind         text not null check (kind in ('module', 'boolean', 'limit')),
  name         jsonb not null check (name ? 'en'),
  unit         text
);
comment on table public.features is 'Entitlement catalog. kind=module gates a module; kind=limit carries a numeric cap.';

create table public.permissions (
  key          text primary key check (key ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){1,4}$'),
  module_key   text not null references public.modules(key),
  description  text not null,
  is_platform  boolean not null default false,
  risk_level   text not null default 'low' check (risk_level in ('low', 'medium', 'high')),
  requires_mfa boolean not null default false
);
comment on table public.permissions is 'Permission catalog (module.resource.action). Roles are configuration; permissions are code.';

create table public.config_definitions (
  key             text primary key check (key ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){1,4}$'),
  module_key      text not null references public.modules(key),
  description     text not null,
  json_schema     jsonb not null,
  allowed_scopes  text[] not null default '{tenant}'
                  check (allowed_scopes <@ array['tenant', 'module', 'role', 'user']::text[]),
  is_protected    boolean not null default false,   -- tenants can never override
  is_public       boolean not null default false,   -- readable before sign-in (branding)
  edit_permission text not null default 'settings.config.edit' references public.permissions(key),
  default_value   jsonb not null
);
comment on table public.config_definitions is 'Configuration registry. Values are validated against json_schema before they are stored.';

select private.apply_table_standards('public.modules', 'G');
select private.apply_table_standards('public.features', 'G');
select private.apply_table_standards('public.permissions', 'G');
select private.apply_table_standards('public.config_definitions', 'G');

-- ------------------------------------------------------------ platform tables

create type platform.tenant_status as enum (
  'draft', 'provisioning', 'trial', 'active', 'grace', 'past_due', 'suspended', 'cancelled', 'archived'
);

create table platform.settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);
comment on table platform.settings is 'Platform-wide settings such as the base domain.';

create table platform.tenants (
  id               uuid primary key default gen_random_uuid(),
  slug             text not null unique check (slug ~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$'),
  name             text not null check (length(btrim(name)) between 2 and 200),
  legal_name       text check (legal_name is null or length(legal_name) <= 300),
  status           platform.tenant_status not null default 'draft',
  deployment       text not null default 'shared' check (deployment in ('shared', 'dedicated')),
  deployment_ref   text,
  region           text not null default 'ap-southeast-1',
  template_key     text,
  default_locale   text not null default 'en' check (default_locale in ('en', 'bn')),
  timezone         text not null default 'Asia/Dhaka',
  currency         char(3) not null default 'BDT' check (currency ~ '^[A-Z]{3}$'),
  trial_ends_at    timestamptz,
  idempotency_key  text unique,
  created_at       timestamptz not null default now(),
  created_by       uuid,
  updated_at       timestamptz not null default now(),
  updated_by       uuid,
  row_version      int not null default 1,
  constraint tenants_dedicated_has_ref check (deployment = 'shared' or deployment_ref is not null)
);

create or replace function private.validate_timezone() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform now() at time zone new.timezone;
  return new;
exception when others then
  raise exception 'invalid timezone: %', new.timezone using errcode = '22023';
end;
$$;
create trigger trg_validate_timezone before insert or update of timezone on platform.tenants
  for each row execute function private.validate_timezone();

create table platform.tenant_domains (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references platform.tenants(id) on delete cascade,
  hostname            text not null check (hostname = lower(hostname) and hostname ~ '^[a-z0-9.-]{3,253}$'),
  kind                text not null check (kind in ('platform_subdomain', 'custom')),
  is_primary          boolean not null default false,
  verification_token  text not null default encode(extensions.gen_random_bytes(16), 'hex'),
  verified_at         timestamptz,
  ssl_status          text not null default 'pending' check (ssl_status in ('pending', 'active', 'failed', 'not_required')),
  created_at          timestamptz not null default now(),
  created_by          uuid,
  updated_at          timestamptz not null default now(),
  updated_by          uuid,
  row_version         int not null default 1,
  unique (hostname),
  unique (tenant_id, id)
);
create unique index tenant_domains_one_primary on platform.tenant_domains (tenant_id) where is_primary;

create table platform.tenant_lifecycle_events (
  id           bigint generated always as identity primary key,
  tenant_id    uuid not null references platform.tenants(id),
  from_status  platform.tenant_status,
  to_status    platform.tenant_status not null,
  reason       text not null check (length(btrim(reason)) >= 3),
  actor_user_id uuid,
  occurred_at  timestamptz not null default now()
);
create index on platform.tenant_lifecycle_events (tenant_id, occurred_at desc);

create table platform.platform_roles (
  key          text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  name         text not null,
  description  text
);

create table platform.platform_role_permissions (
  role_key        text not null references platform.platform_roles(key) on delete cascade,
  permission_key  text not null references public.permissions(key),
  primary key (role_key, permission_key)
);

create table platform.platform_admins (
  user_id       uuid primary key references auth.users(id) on delete cascade,
  role_key      text not null references platform.platform_roles(key),
  active        boolean not null default true,
  mfa_required  boolean not null default true,
  created_at    timestamptz not null default now(),
  created_by    uuid,
  updated_at    timestamptz not null default now(),
  updated_by    uuid,
  row_version   int not null default 1
);

create table platform.tenant_templates (
  key          text not null,
  version      int not null check (version > 0),
  name         text not null,
  description  text,
  payload      jsonb not null,
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  primary key (key, version)
);
comment on table platform.tenant_templates is 'Configuration copied into a new tenant at provisioning: roles, modules, settings.';

-- Plans are data-driven. Names and prices are open decision D-02.
create table platform.subscription_plans (
  id           uuid primary key default gen_random_uuid(),
  key          text not null unique check (key ~ '^[a-z][a-z0-9_-]{1,40}$'),
  name         text not null,
  status       text not null default 'draft' check (status in ('draft', 'active', 'retired')),
  is_public    boolean not null default false,
  created_at   timestamptz not null default now(),
  created_by   uuid,
  updated_at   timestamptz not null default now(),
  updated_by   uuid,
  row_version  int not null default 1
);

create table platform.plan_versions (
  id            uuid primary key default gen_random_uuid(),
  plan_id       uuid not null references platform.subscription_plans(id),
  version       int not null check (version > 0),
  price         numeric(14, 2) not null check (price >= 0),
  currency      char(3) not null check (currency ~ '^[A-Z]{3}$'),
  billing_interval text not null check (billing_interval in ('month', 'year')),
  trial_days    int not null default 0 check (trial_days between 0 and 365),
  status        text not null default 'draft' check (status in ('draft', 'published', 'retired')),
  published_at  timestamptz,
  created_at    timestamptz not null default now(),
  unique (plan_id, version)
);

create table platform.plan_entitlements (
  plan_version_id  uuid not null references platform.plan_versions(id) on delete cascade,
  feature_key      text not null references public.features(key),
  enabled          boolean not null default true,
  limit_value      numeric check (limit_value is null or limit_value >= 0),
  primary key (plan_version_id, feature_key)
);

-- Published plan versions and their entitlements are immutable.
create or replace function private.protect_published_plan() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_status text;
begin
  if tg_table_name = 'plan_versions' then
    if old.status <> 'draft' and (
         new.price is distinct from old.price or new.currency is distinct from old.currency
      or new.billing_interval is distinct from old.billing_interval or new.trial_days is distinct from old.trial_days
      or new.plan_id is distinct from old.plan_id or new.version is distinct from old.version
      or (old.status = 'retired' and new.status <> 'retired')) then
      raise exception 'published plan versions are immutable' using errcode = '42501';
    end if;
    if tg_op = 'DELETE' and old.status <> 'draft' then
      raise exception 'published plan versions cannot be deleted' using errcode = '42501';
    end if;
    return coalesce(new, old);
  end if;
  select status into v_status from platform.plan_versions
   where id = coalesce(new.plan_version_id, old.plan_version_id);
  if v_status is distinct from 'draft' then
    raise exception 'entitlements of a published plan version are immutable' using errcode = '42501';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger trg_protect_plan_version before update or delete on platform.plan_versions
  for each row execute function private.protect_published_plan();
create trigger trg_protect_plan_entitlements before insert or update or delete on platform.plan_entitlements
  for each row execute function private.protect_published_plan();

create table platform.subscriptions (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid not null references platform.tenants(id),
  plan_version_id       uuid not null references platform.plan_versions(id),
  status                text not null check (status in ('trial', 'active', 'grace', 'past_due', 'cancelled')),
  current_period_start  date not null,
  current_period_end    date not null,
  trial_end             date,
  created_at            timestamptz not null default now(),
  created_by            uuid,
  updated_at            timestamptz not null default now(),
  updated_by            uuid,
  row_version           int not null default 1,
  check (current_period_end > current_period_start),
  unique (tenant_id, id)
);
create unique index subscriptions_one_open on platform.subscriptions (tenant_id) where status <> 'cancelled';

create table platform.tenant_entitlement_overrides (
  tenant_id    uuid not null references platform.tenants(id),
  feature_key  text not null references public.features(key),
  enabled      boolean not null,
  limit_value  numeric check (limit_value is null or limit_value >= 0),
  reason       text not null check (length(btrim(reason)) >= 3),
  expires_at   timestamptz,
  created_at   timestamptz not null default now(),
  created_by   uuid,
  updated_at   timestamptz not null default now(),
  updated_by   uuid,
  row_version  int not null default 1,
  primary key (tenant_id, feature_key)
);

create table platform.support_sessions (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references platform.tenants(id),
  platform_user_id  uuid not null references auth.users(id),
  access_level      text not null check (access_level in ('read', 'write')),
  reason            text not null check (length(btrim(reason)) >= 10),
  requested_at      timestamptz not null default now(),
  starts_at         timestamptz not null default now(),
  expires_at        timestamptz not null,
  approved_at       timestamptz,
  approved_by       uuid references auth.users(id),
  ended_at          timestamptz,
  check (expires_at > starts_at and expires_at <= starts_at + interval '4 hours'),
  unique (tenant_id, id)
);
create index on platform.support_sessions (platform_user_id, tenant_id) where ended_at is null;

select private.apply_table_standards('platform.settings', 'P');
select private.apply_table_standards('platform.tenants', 'P');
select private.apply_table_standards('platform.tenant_domains', 'TP');
select private.apply_table_standards('platform.tenant_lifecycle_events', 'TA');
select private.apply_table_standards('platform.platform_roles', 'P');
select private.apply_table_standards('platform.platform_role_permissions', 'P');
select private.apply_table_standards('platform.platform_admins', 'P');
select private.apply_table_standards('platform.tenant_templates', 'P');
select private.apply_table_standards('platform.subscription_plans', 'P');
select private.apply_table_standards('platform.plan_versions', 'P');
select private.apply_table_standards('platform.plan_entitlements', 'P');
select private.apply_table_standards('platform.subscriptions', 'TP');
select private.apply_table_standards('platform.tenant_entitlement_overrides', 'TP');
select private.apply_table_standards('platform.support_sessions', 'TP');

-- Platform role permissions may only reference platform permissions.
create or replace function private.check_platform_permission() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.permissions p where p.key = new.permission_key and p.is_platform) then
    raise exception 'permission % is not a platform permission', new.permission_key using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger trg_platform_permission_only before insert or update on platform.platform_role_permissions
  for each row execute function private.check_platform_permission();

-- ===== 20261214000300_identity_and_access.sql =====
-- =============================================================================
-- 0300 Identity and access: profiles, tenant memberships, roles, permissions,
-- effective permissions, invitations, active tenant.
-- =============================================================================

create table public.profiles (
  user_id           uuid primary key references auth.users(id) on delete cascade,
  email             text,
  full_name         text check (full_name is null or length(full_name) <= 200),
  phone             text check (phone is null or phone ~ '^\+?[0-9 ()-]{6,20}$'),
  preferred_locale  text check (preferred_locale is null or preferred_locale in ('en', 'bn')),
  timezone          text,
  avatar_path       text,
  created_at        timestamptz not null default now(),
  created_by        uuid,
  updated_at        timestamptz not null default now(),
  updated_by        uuid,
  row_version       int not null default 1
);

-- A profile is created for every auth user.
create or replace function private.handle_new_auth_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (user_id, email, full_name)
  values (new.id, lower(new.email), nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''))
  on conflict (user_id) do nothing;
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_auth_user();

create or replace function private.sync_auth_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set email = lower(new.email) where user_id = new.id;
  return new;
end;
$$;
create trigger on_auth_user_email_changed after update of email on auth.users
  for each row execute function private.sync_auth_email();

create type public.membership_status as enum ('invited', 'active', 'suspended', 'left');

create table public.tenant_memberships (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references platform.tenants(id),
  user_id       uuid not null references auth.users(id) on delete cascade,
  status        public.membership_status not null default 'active',
  joined_at     timestamptz not null default now(),
  perm_version  int not null default 1,
  created_at    timestamptz not null default now(),
  created_by    uuid,
  updated_at    timestamptz not null default now(),
  updated_by    uuid,
  row_version   int not null default 1,
  unique (tenant_id, user_id),
  unique (tenant_id, id)
);
create index on public.tenant_memberships (user_id) where status = 'active';

create table public.roles (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references platform.tenants(id),
  key           text not null check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  name          jsonb not null check (name ? 'en'),
  description   text,
  is_system     boolean not null default false,  -- created from a template
  is_protected  boolean not null default false,  -- cannot be deleted or stripped (owner)
  created_at    timestamptz not null default now(),
  created_by    uuid,
  updated_at    timestamptz not null default now(),
  updated_by    uuid,
  row_version   int not null default 1,
  unique (tenant_id, key),
  unique (tenant_id, id)
);

create table public.role_permissions (
  tenant_id       uuid not null,
  role_id         uuid not null,
  permission_key  text not null references public.permissions(key),
  scope           text not null default 'all' check (scope in ('all', 'own', 'assigned')),
  created_at      timestamptz not null default now(),
  created_by      uuid,
  primary key (tenant_id, role_id, permission_key),
  foreign key (tenant_id, role_id) references public.roles (tenant_id, id) on delete cascade
);

create or replace function private.check_tenant_permission() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.permissions p where p.key = new.permission_key and p.is_platform) then
    raise exception 'platform permission % cannot be granted to a tenant role', new.permission_key
      using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger trg_tenant_permission_only before insert or update on public.role_permissions
  for each row execute function private.check_tenant_permission();

create table public.membership_roles (
  tenant_id      uuid not null,
  membership_id  uuid not null,
  role_id        uuid not null,
  created_at     timestamptz not null default now(),
  created_by     uuid,
  primary key (tenant_id, membership_id, role_id),
  foreign key (tenant_id, membership_id) references public.tenant_memberships (tenant_id, id) on delete cascade,
  foreign key (tenant_id, role_id) references public.roles (tenant_id, id) on delete cascade
);
create index on public.membership_roles (tenant_id, role_id);

-- Denormalised, indexed permission set per user and tenant. Policies read this
-- table, never the JWT, so role changes take effect immediately.
create table public.effective_permissions (
  tenant_id       uuid not null references platform.tenants(id),
  user_id         uuid not null references auth.users(id) on delete cascade,
  permission_key  text not null references public.permissions(key),
  scope           text not null check (scope in ('all', 'own', 'assigned')),
  primary key (tenant_id, user_id, permission_key)
);
create index on public.effective_permissions (user_id, tenant_id);

create table public.invitations (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references platform.tenants(id),
  email        text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role_keys    text[] not null check (cardinality(role_keys) between 1 and 20),
  token_hash   text not null unique,
  expires_at   timestamptz not null,
  accepted_at  timestamptz,
  accepted_by  uuid references auth.users(id),
  revoked_at   timestamptz,
  created_at   timestamptz not null default now(),
  created_by   uuid,
  updated_at   timestamptz not null default now(),
  updated_by   uuid,
  row_version  int not null default 1,
  unique (tenant_id, id)
);
create unique index invitations_one_open_per_email on public.invitations (tenant_id, email)
  where accepted_at is null and revoked_at is null;

create table public.user_active_tenant (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  tenant_id   uuid not null references platform.tenants(id),
  updated_at  timestamptz not null default now()
);

create table public.user_preferences (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  tenant_id   uuid references platform.tenants(id),
  key         text not null check (key ~ '^[a-z][a-z0-9_.]{1,80}$'),
  value       jsonb not null,
  updated_at  timestamptz not null default now()
);
create unique index user_preferences_unique on public.user_preferences
  (user_id, coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), key);

select private.apply_table_standards('public.profiles', 'U');
select private.apply_table_standards('public.tenant_memberships', 'T');
select private.apply_table_standards('public.roles', 'T');
select private.apply_table_standards('public.role_permissions', 'T');
select private.apply_table_standards('public.membership_roles', 'T');
select private.apply_table_standards('public.effective_permissions', 'T');
select private.apply_table_standards('public.invitations', 'T');
select private.apply_table_standards('public.user_active_tenant', 'U');
select private.apply_table_standards('public.user_preferences', 'U');

-- ---------------------------------------------------------------------------
-- Effective permission maintenance
-- ---------------------------------------------------------------------------

create or replace function private.rebuild_effective_permissions(p_tenant uuid, p_user uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.effective_permissions where tenant_id = p_tenant and user_id = p_user;

  insert into public.effective_permissions (tenant_id, user_id, permission_key, scope)
  select m.tenant_id, m.user_id, rp.permission_key,
         -- widest scope wins: all > assigned > own
         (array['own', 'assigned', 'all'])[max(array_position(array['own', 'assigned', 'all'], rp.scope))]
    from public.tenant_memberships m
    join public.membership_roles mr on mr.tenant_id = m.tenant_id and mr.membership_id = m.id
    join public.role_permissions rp on rp.tenant_id = mr.tenant_id and rp.role_id = mr.role_id
   where m.tenant_id = p_tenant and m.user_id = p_user and m.status = 'active'
   group by m.tenant_id, m.user_id, rp.permission_key;

  update public.tenant_memberships
     set perm_version = perm_version + 1
   where tenant_id = p_tenant and user_id = p_user;
end;
$$;

create or replace function private.on_membership_roles_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r record;
begin
  for r in
    select distinct m.tenant_id, m.user_id
      from public.tenant_memberships m
     where (m.tenant_id, m.id) in (
       select coalesce(new.tenant_id, old.tenant_id), coalesce(new.membership_id, old.membership_id)
     )
  loop
    perform private.rebuild_effective_permissions(r.tenant_id, r.user_id);
  end loop;
  return null;
end;
$$;
create trigger trg_membership_roles_rebuild after insert or update or delete on public.membership_roles
  for each row execute function private.on_membership_roles_change();

create or replace function private.on_role_permissions_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r record;
begin
  for r in
    select distinct m.tenant_id, m.user_id
      from public.membership_roles mr
      join public.tenant_memberships m on m.tenant_id = mr.tenant_id and m.id = mr.membership_id
     where mr.tenant_id = coalesce(new.tenant_id, old.tenant_id)
       and mr.role_id = coalesce(new.role_id, old.role_id)
  loop
    perform private.rebuild_effective_permissions(r.tenant_id, r.user_id);
  end loop;
  return null;
end;
$$;
create trigger trg_role_permissions_rebuild after insert or update or delete on public.role_permissions
  for each row execute function private.on_role_permissions_change();

create or replace function private.on_membership_status_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status then
    perform private.rebuild_effective_permissions(new.tenant_id, new.user_id);
  end if;
  return null;
end;
$$;
create trigger trg_membership_status_rebuild after update of status on public.tenant_memberships
  for each row execute function private.on_membership_status_change();

-- ===== 20261214000400_security_helpers.sql =====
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

-- ===== 20261214000500_audit.sql =====
-- =============================================================================
-- 0500 Audit: append-only, hash-chained tenant and platform audit logs.
-- =============================================================================

create table audit.audit_logs (
  id                  bigint generated always as identity primary key,
  tenant_id           uuid not null references platform.tenants(id),
  occurred_at         timestamptz not null default clock_timestamp(),
  actor_user_id       uuid,
  support_session_id  uuid,
  action              text not null check (action ~ '^[a-z][a-z0-9_.]{2,80}$'),
  entity_type         text not null,
  entity_id           text,
  before              jsonb,
  after               jsonb,
  request_id          text,
  ip                  text,
  user_agent          text,
  prev_hash           text,
  hash                text not null
);
create index on audit.audit_logs (tenant_id, occurred_at desc);
create index on audit.audit_logs (tenant_id, entity_type, entity_id);

create table audit.platform_audit_logs (
  id                bigint generated always as identity primary key,
  occurred_at       timestamptz not null default clock_timestamp(),
  actor_user_id     uuid,
  target_tenant_id  uuid,
  action            text not null check (action ~ '^[a-z][a-z0-9_.]{2,80}$'),
  entity_type       text not null,
  entity_id         text,
  before            jsonb,
  after             jsonb,
  request_id        text,
  ip                text,
  user_agent        text,
  prev_hash         text,
  hash              text not null
);
create index on audit.platform_audit_logs (occurred_at desc);
create index on audit.platform_audit_logs (target_tenant_id, occurred_at desc);

select private.apply_table_standards('audit.audit_logs', 'TA');
select private.apply_table_standards('audit.platform_audit_logs', 'TA');

-- Fields that must never be written to an audit record.
create or replace function private.redact(p jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case when p is null then null
              else p - array['token_hash', 'verification_token', 'password', 'secret', 'api_key'] end
$$;

create or replace function private.request_header(p_name text) returns text
language sql stable set search_path = '' as $$
  select nullif(current_setting('request.headers', true), '')::jsonb ->> p_name
$$;

-- Computes the hash chain. One chain per tenant; serialised per tenant with an
-- advisory lock so concurrent writers cannot fork the chain.
create or replace function private.audit_chain() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_key bigint;
begin
  if tg_table_name = 'audit_logs' then
    v_key := hashtextextended('audit:' || new.tenant_id::text, 0);
    perform pg_advisory_xact_lock(v_key);
    select l.hash into new.prev_hash from audit.audit_logs l
     where l.tenant_id = new.tenant_id order by l.id desc limit 1;
  else
    perform pg_advisory_xact_lock(hashtextextended('audit:platform', 0));
    select l.hash into new.prev_hash from audit.platform_audit_logs l order by l.id desc limit 1;
  end if;

  new.before := private.redact(new.before);
  new.after := private.redact(new.after);
  new.request_id := coalesce(new.request_id, private.request_header('x-request-id'));
  new.ip := coalesce(new.ip, split_part(coalesce(private.request_header('x-forwarded-for'), ''), ',', 1));
  new.user_agent := coalesce(new.user_agent, left(private.request_header('user-agent'), 300));
  new.hash := encode(extensions.digest(
      coalesce(new.prev_hash, '') || '|' || extract(epoch from new.occurred_at)::text || '|' ||
      coalesce(new.actor_user_id::text, '') || '|' || new.action || '|' || new.entity_type || '|' ||
      coalesce(new.entity_id, '') || '|' || coalesce(new.before::text, '') || '|' || coalesce(new.after::text, ''),
      'sha256'), 'hex');
  return new;
end;
$$;

create trigger trg_audit_chain before insert on audit.audit_logs
  for each row execute function private.audit_chain();
create trigger trg_platform_audit_chain before insert on audit.platform_audit_logs
  for each row execute function private.audit_chain();

-- Writers. Only these functions insert into audit tables.
create or replace function private.audit(
  p_tenant uuid, p_action text, p_entity_type text, p_entity_id text,
  p_before jsonb default null, p_after jsonb default null
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into audit.audit_logs (tenant_id, actor_user_id, support_session_id, action, entity_type, entity_id, before, after)
  values (p_tenant, auth.uid(), app.active_support_session_id(p_tenant), p_action, p_entity_type, p_entity_id, p_before, p_after);
end;
$$;

create or replace function private.platform_audit(
  p_action text, p_entity_type text, p_entity_id text,
  p_target_tenant uuid default null, p_before jsonb default null, p_after jsonb default null
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into audit.platform_audit_logs (actor_user_id, target_tenant_id, action, entity_type, entity_id, before, after)
  values (auth.uid(), p_target_tenant, p_action, p_entity_type, p_entity_id, p_before, p_after);
end;
$$;

-- Verifies a tenant's chain; returns the id of the first broken row, or null.
create or replace function private.verify_audit_chain(p_tenant uuid) returns bigint
language plpgsql stable security definer set search_path = '' as $$
declare
  r record;
  v_prev text := null;
  v_expected text;
begin
  for r in select * from audit.audit_logs where tenant_id = p_tenant order by id loop
    v_expected := encode(extensions.digest(
        coalesce(v_prev, '') || '|' || extract(epoch from r.occurred_at)::text || '|' ||
        coalesce(r.actor_user_id::text, '') || '|' || r.action || '|' || r.entity_type || '|' ||
        coalesce(r.entity_id, '') || '|' || coalesce(r.before::text, '') || '|' || coalesce(r.after::text, ''),
        'sha256'), 'hex');
    if r.prev_hash is distinct from v_prev or r.hash <> v_expected then
      return r.id;
    end if;
    v_prev := r.hash;
  end loop;
  return null;
end;
$$;

-- Generic row-change trigger for audited configuration tables.
create or replace function private.audit_row_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_row jsonb := to_jsonb(coalesce(new, old));
  v_tenant uuid := (v_row ->> 'tenant_id')::uuid;
  v_id text := coalesce(v_row ->> 'id', v_row ->> 'key');
begin
  if v_tenant is null then
    return null;
  end if;
  -- Skip bookkeeping-only updates (version counters, timestamps).
  if tg_op = 'UPDATE' and (to_jsonb(old) - array['perm_version', 'updated_at', 'updated_by', 'row_version'])
                         = (to_jsonb(new) - array['perm_version', 'updated_at', 'updated_by', 'row_version']) then
    return null;
  end if;
  perform private.audit(
    v_tenant,
    tg_table_name || '.' || lower(tg_op),
    tg_table_name,
    v_id,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return null;
end;
$$;

create trigger trg_audit after insert or update or delete on public.roles
  for each row execute function private.audit_row_change();
create trigger trg_audit after insert or update or delete on public.tenant_memberships
  for each row execute function private.audit_row_change();

-- Read-only API views (security_invoker: RLS of the caller applies).
create view public.audit_log_entries with (security_invoker = true) as
  select id, tenant_id, occurred_at, actor_user_id, support_session_id, action,
         entity_type, entity_id, before, after, request_id, ip
    from audit.audit_logs;

create view platform.audit_log_entries with (security_invoker = true) as
  select id, occurred_at, actor_user_id, target_tenant_id, action, entity_type, entity_id, before, after, ip
    from audit.platform_audit_logs;

-- ===== 20261214000600_config_and_entitlements.sql =====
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

-- ===== 20261214000700_tenant_rpcs.sql =====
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

-- ===== 20261214000750_platform_rpcs.sql =====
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

-- ===== 20261214000800_rls_and_grants.sql =====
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

-- ===== 20261214000900_catalog_seed.sql =====
-- =============================================================================
-- 0900 Catalog seed: modules, features, permissions, platform roles,
-- configuration definitions, the "chamber of commerce" tenant template and an
-- internal pilot plan. These are product definitions (code), not tenant data.
-- =============================================================================

insert into public.modules (key, name, description, is_core, scope, depends_on, sort_order) values
  ('core',           '{"en":"Core","bn":"মূল"}',                        'Settings, users, roles and audit', true,  'tenant',   '{}', 0),
  ('platform',       '{"en":"Platform","bn":"প্ল্যাটফর্ম"}',            'SaaS control plane',               false, 'platform', '{}', 1),
  ('billing',        '{"en":"Billing","bn":"বিলিং"}',                   'Invoices, payments and receipts issued by the organization', false, 'tenant', '{}', 10),
  ('membership',     '{"en":"Membership","bn":"সদস্যপদ"}',              'Applications, members, renewals, cards', false, 'tenant', '{billing}', 20),
  ('finance',        '{"en":"Finance","bn":"অর্থ"}',                    'Income and expense vouchers with approvals', false, 'tenant', '{}', 30),
  ('communications', '{"en":"Communications","bn":"যোগাযোগ"}',          'Email and SMS',                    false, 'tenant', '{}', 40),
  ('board',          '{"en":"Board","bn":"পরিচালনা পর্ষদ"}',           'Board terms, positions and history', false, 'tenant', '{membership}', 50),
  ('documents',      '{"en":"Documents","bn":"নথিপত্র"}',              'Document library',                 false, 'tenant', '{}', 60),
  ('reports',        '{"en":"Reports","bn":"প্রতিবেদন"}',              'Reports and exports',              false, 'tenant', '{}', 70);

insert into public.features (key, module_key, kind, name, unit)
select 'module.' || key, key, 'module', name, null from public.modules where not is_core and scope = 'tenant';

insert into public.features (key, module_key, kind, name, unit) values
  ('limit.active_users',   'core',           'limit', '{"en":"Active staff users"}', 'users'),
  ('limit.members',        'membership',     'limit', '{"en":"Members"}',            'members'),
  ('limit.sms_per_month',  'communications', 'limit', '{"en":"SMS per month"}',      'messages'),
  ('limit.storage_gb',     'documents',      'limit', '{"en":"File storage"}',       'GB');

-- ------------------------------------------------------------------ permissions
insert into public.permissions (key, module_key, description, is_platform, risk_level, requires_mfa) values
  -- core: settings
  ('settings.organization.edit', 'core', 'Edit organization profile, language, timezone and currency', false, 'medium', false),
  ('settings.branding.edit',     'core', 'Edit logo, colours and login text', false, 'low', false),
  ('settings.config.edit',       'core', 'Edit organization configuration settings', false, 'medium', false),
  ('settings.modules.manage',    'core', 'Enable or disable modules within the plan', false, 'medium', false),
  ('settings.billing.read',      'core', 'See the organization''s SaaS plan and subscription', false, 'low', false),
  -- core: access
  ('access.users.read',          'core', 'See staff users and their roles', false, 'low', false),
  ('access.users.invite',        'core', 'Invite staff users', false, 'medium', false),
  ('access.users.manage',        'core', 'Suspend, reactivate or remove staff users', false, 'high', true),
  ('access.roles.read',          'core', 'See roles and their permissions', false, 'low', false),
  ('access.roles.assign',        'core', 'Change the roles of staff users', false, 'high', true),
  ('access.roles.manage',        'core', 'Create and edit roles', false, 'high', true),
  ('access.support.approve',     'core', 'Approve platform support write access', false, 'high', true),
  ('audit.read',                 'core', 'Read the organization audit log', false, 'low', false),
  -- membership
  ('membership.application.read',   'membership', 'See membership applications', false, 'low', false),
  ('membership.application.review', 'membership', 'Review applications and request corrections', false, 'medium', false),
  ('membership.application.decide', 'membership', 'Approve or reject applications', false, 'high', false),
  ('membership.member.read',        'membership', 'See members', false, 'low', false),
  ('membership.member.create',      'membership', 'Create members', false, 'medium', false),
  ('membership.member.edit',        'membership', 'Edit members', false, 'medium', false),
  ('membership.member.approve',     'membership', 'Approve members created by staff', false, 'high', false),
  ('membership.fees.manage',        'membership', 'Manage fee schedules and discounts', false, 'high', false),
  -- billing (the organization's own invoices to its members)
  ('billing.invoice.issue',   'billing', 'Issue invoices', false, 'medium', false),
  ('billing.invoice.void',    'billing', 'Void invoices', false, 'high', true),
  ('billing.payment.record',  'billing', 'Record payments received', false, 'high', true),
  ('billing.receipt.issue',   'billing', 'Issue money receipts', false, 'medium', false),
  -- finance
  ('finance.voucher.create',  'finance', 'Create vouchers (maker)', false, 'medium', false),
  ('finance.voucher.review',  'finance', 'Review vouchers (accounts officer)', false, 'medium', false),
  ('finance.voucher.approve', 'finance', 'Approve vouchers (approver)', false, 'high', true),
  ('finance.voucher.pay',     'finance', 'Pay or receive against vouchers (cashier)', false, 'high', true),
  ('finance.heads.manage',    'finance', 'Manage income and expense heads and accounts', false, 'medium', false),
  ('finance.reports.read',    'finance', 'Read finance reports', false, 'low', false),
  -- communications
  ('comms.template.manage',   'communications', 'Manage email and SMS templates', false, 'medium', false),
  ('comms.campaign.send',     'communications', 'Send individual and bulk messages', false, 'medium', false),
  ('comms.logs.read',         'communications', 'Read message logs', false, 'low', false),
  ('comms.providers.manage',  'communications', 'Configure email and SMS providers', false, 'high', true),
  -- board
  ('board.read',              'board', 'See the Board and its history', false, 'low', false),
  ('board.manage',            'board', 'Manage Board terms, positions and assignments', false, 'medium', false),
  -- documents
  ('documents.read',          'documents', 'Read documents', false, 'low', false),
  ('documents.upload',        'documents', 'Upload documents', false, 'low', false),
  ('documents.manage',        'documents', 'Manage document categories and retention', false, 'medium', false),
  -- reports and data
  ('reports.run',             'reports', 'Run reports', false, 'low', false),
  ('reports.define',          'reports', 'Create report definitions', false, 'medium', false),
  ('data.export',             'reports', 'Export data', false, 'high', true),
  ('data.import',             'reports', 'Import data', false, 'medium', false),
  -- platform
  ('platform.tenant.read',           'platform', 'See tenants', true, 'low', false),
  ('platform.tenant.create',         'platform', 'Provision tenants', true, 'high', true),
  ('platform.tenant.lifecycle',      'platform', 'Change tenant lifecycle status', true, 'high', true),
  ('platform.plan.manage',           'platform', 'Manage plans and prices', true, 'high', true),
  ('platform.subscription.manage',   'platform', 'Manage subscriptions', true, 'high', true),
  ('platform.billing.manage',        'platform', 'Manage SaaS invoices and payments', true, 'high', true),
  ('platform.entitlement.override',  'platform', 'Override tenant entitlements', true, 'high', true),
  ('platform.domain.manage',         'platform', 'Manage tenant domains', true, 'medium', true),
  ('platform.support.session.read',  'platform', 'Open read-only support sessions', true, 'medium', true),
  ('platform.support.session.write', 'platform', 'Request write support sessions', true, 'high', true),
  ('platform.user.manage',           'platform', 'Manage platform users', true, 'high', true),
  ('platform.config.global',         'platform', 'Manage global configuration', true, 'high', true),
  ('platform.audit.read',            'platform', 'Read the platform audit log', true, 'low', false);

insert into platform.platform_roles (key, name, description) values
  ('platform_super_admin', 'Platform Super Admin', 'Full control of the SaaS platform; no standing access to tenant data'),
  ('billing_admin',        'Billing Admin',        'Plans, subscriptions and SaaS billing'),
  ('support_agent',        'Support Agent',        'Tenant support through time-limited sessions'),
  ('platform_auditor',     'Platform Auditor',     'Read-only access to platform records and audit');

insert into platform.platform_role_permissions (role_key, permission_key)
select 'platform_super_admin', key from public.permissions where is_platform;
insert into platform.platform_role_permissions (role_key, permission_key) values
  ('billing_admin', 'platform.tenant.read'), ('billing_admin', 'platform.plan.manage'),
  ('billing_admin', 'platform.subscription.manage'), ('billing_admin', 'platform.billing.manage'),
  ('billing_admin', 'platform.entitlement.override'), ('billing_admin', 'platform.audit.read'),
  ('support_agent', 'platform.tenant.read'), ('support_agent', 'platform.domain.manage'),
  ('support_agent', 'platform.support.session.read'),
  ('platform_auditor', 'platform.tenant.read'), ('platform_auditor', 'platform.audit.read');

-- ------------------------------------------------------------------ configuration
insert into public.config_definitions (key, module_key, description, json_schema, allowed_scopes, is_protected, is_public, edit_permission, default_value) values
  ('branding.primary_color', 'core', 'Primary brand colour (sidebar, headers)',
     '{"type":"string","pattern":"^#[0-9A-Fa-f]{6}$"}', '{tenant}', false, true, 'settings.branding.edit', '"#1F2A44"'),
  ('branding.accent_color', 'core', 'Accent colour for primary actions',
     '{"type":"string","pattern":"^#[0-9A-Fa-f]{6}$"}', '{tenant}', false, true, 'settings.branding.edit', '"#2563EB"'),
  ('branding.logo_path', 'core', 'Logo object path in the tenant-public bucket',
     '{"type":["string","null"],"maxLength":300,"pattern":"^[0-9a-f-]{36}/branding/[A-Za-z0-9._-]+$"}', '{tenant}', false, true, 'settings.branding.edit', 'null'),
  ('branding.login_message', 'core', 'Short message on the sign-in page, per language',
     '{"type":"object","properties":{"en":{"type":"string","maxLength":200},"bn":{"type":"string","maxLength":200}},"additionalProperties":false}',
     '{tenant}', false, true, 'settings.branding.edit', '{}'),
  ('locale.date_format', 'core', 'Date display format',
     '{"type":"string","enum":["DD/MM/YYYY","YYYY-MM-DD","DD MMM YYYY"]}', '{tenant,user}', false, false, 'settings.config.edit', '"DD/MM/YYYY"'),
  ('locale.number_format', 'core', 'Number grouping (en-IN uses lakh and crore)',
     '{"type":"string","enum":["en-IN","en-US","bn-BD"]}', '{tenant,user}', false, false, 'settings.config.edit', '"en-IN"'),
  ('security.session_idle_minutes', 'core', 'Sign out after this many idle minutes',
     '{"type":"integer","minimum":5,"maximum":480}', '{tenant}', false, false, 'settings.config.edit', '60'),
  ('security.mfa_for_high_risk', 'core', 'High-risk actions require MFA (platform policy D-18)',
     '{"type":"boolean"}', '{tenant}', true, false, 'settings.config.edit', 'true'),
  ('security.separation_of_duties', 'core', 'Financial separation of duties is enforced (platform policy)',
     '{"type":"boolean","const":true}', '{tenant}', true, false, 'settings.config.edit', 'true');

-- ------------------------------------------------------------------ tenant template
insert into platform.tenant_templates (key, version, name, description, payload) values (
  'chamber_of_commerce', 1, 'Chamber of Commerce',
  'Roles, modules and defaults for a chamber or trade association',
  $json${
    "modules": ["billing", "membership", "finance", "communications", "board", "documents", "reports"],
    "config": {},
    "roles": [
      {"key": "owner", "is_protected": true,
       "name": {"en": "Organization Owner", "bn": "প্রতিষ্ঠানের মালিক"},
       "description": "Full control of the organization. Separation of duties still applies.",
       "permissions": ["*"]},
      {"key": "org_admin",
       "name": {"en": "Organization Admin", "bn": "প্রতিষ্ঠানের অ্যাডমিন"},
       "description": "Day-to-day administration. Cannot grant the Owner role.",
       "permissions": ["settings.organization.edit", "settings.branding.edit", "settings.config.edit",
         "settings.modules.manage", "settings.billing.read", "access.users.read", "access.users.invite",
         "access.users.manage", "access.roles.read", "access.roles.assign", "access.roles.manage", "audit.read",
         "membership.application.read", "membership.application.review", "membership.application.decide",
         "membership.member.read", "membership.member.create", "membership.member.edit", "membership.member.approve",
         "membership.fees.manage", "billing.invoice.issue", "billing.invoice.void", "finance.heads.manage",
         "finance.reports.read", "comms.template.manage", "comms.campaign.send", "comms.logs.read",
         "board.read", "board.manage", "documents.read", "documents.upload", "documents.manage",
         "reports.run", "reports.define", "data.export", "data.import"]},
      {"key": "membership_officer",
       "name": {"en": "Membership Officer", "bn": "সদস্যপদ কর্মকর্তা"},
       "permissions": ["membership.application.read", "membership.application.review", "membership.application.decide",
         "membership.member.read", "membership.member.create", "membership.member.edit", "membership.member.approve",
         "billing.invoice.issue", "comms.template.manage", "comms.campaign.send", "comms.logs.read",
         "documents.read", "documents.upload", "reports.run", "data.export", "data.import", "board.read"]},
      {"key": "maker",
       "name": {"en": "Maker", "bn": "মেকার"},
       "permissions": ["membership.member.read", "finance.voucher.create", "finance.reports.read",
         "documents.read", "documents.upload"]},
      {"key": "accounts_officer",
       "name": {"en": "Accounts Officer", "bn": "হিসাব কর্মকর্তা"},
       "permissions": ["membership.member.read", "billing.invoice.issue", "billing.invoice.void",
         "finance.voucher.review", "finance.heads.manage", "finance.reports.read",
         "documents.read", "documents.upload", "reports.run", "data.export"]},
      {"key": "approver",
       "name": {"en": "Approver", "bn": "অনুমোদনকারী"},
       "permissions": ["membership.member.read", "finance.voucher.approve", "finance.reports.read",
         "documents.read", "reports.run"]},
      {"key": "cashier",
       "name": {"en": "Cashier", "bn": "ক্যাশিয়ার"},
       "permissions": ["membership.member.read", "billing.payment.record", "billing.receipt.issue",
         "finance.voucher.pay", "finance.reports.read", "documents.read"]},
      {"key": "auditor",
       "name": {"en": "Auditor", "bn": "নিরীক্ষক"},
       "description": "Read-only by design.",
       "permissions": ["settings.billing.read", "access.users.read", "access.roles.read", "audit.read",
         "membership.application.read", "membership.member.read", "finance.reports.read", "comms.logs.read",
         "board.read", "documents.read", "reports.run", "data.export"]}
    ]
  }$json$::jsonb
);

-- ------------------------------------------------------------------ platform settings and pilot plan
-- base_domain and plan names/prices are open decisions (D-01, D-02). The pilot
-- plan is internal (not public, price 0) so the entitlement framework works
-- until commercial plans are decided in Phase 6.
insert into platform.settings (key, value) values ('base_domain', '"memberhub.localhost"');

do $$
declare
  v_plan uuid;
  v_version uuid;
begin
  insert into platform.subscription_plans (key, name, status, is_public)
  values ('pilot', 'Pilot (internal)', 'active', false) returning id into v_plan;
  insert into platform.plan_versions (plan_id, version, price, currency, billing_interval, trial_days, status)
  values (v_plan, 1, 0, 'BDT', 'year', 30, 'draft') returning id into v_version;
  insert into platform.plan_entitlements (plan_version_id, feature_key, enabled, limit_value)
  select v_version, f.key, true, null from public.features f;
end $$;

update platform.plan_versions set status = 'published', published_at = now()
 where plan_id = (select id from platform.subscription_plans where key = 'pilot');

-- ===== 20261214000950_function_privileges.sql =====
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

commit;
