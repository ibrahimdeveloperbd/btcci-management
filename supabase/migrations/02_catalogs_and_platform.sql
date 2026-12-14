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
