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
