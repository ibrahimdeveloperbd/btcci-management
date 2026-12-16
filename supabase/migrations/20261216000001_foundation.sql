-- =====================================================================
-- BTCCI Management System — 0001 Foundation
-- Identity, roles & permissions, configuration, counters, audit log.
-- =====================================================================

create extension if not exists pgcrypto;
create extension if not exists citext;

create schema if not exists app;          -- internal helpers (not exposed via PostgREST)
grant usage on schema app to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Generic helpers
-- ---------------------------------------------------------------------
create or replace function app.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Staff / user profiles
-- ---------------------------------------------------------------------
create table public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  full_name     text not null default '',
  email         citext,
  phone         text,
  designation   text,
  is_staff      boolean not null default false,
  is_active     boolean not null default true,
  preferred_language text not null default 'en' check (preferred_language in ('en','bn')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create trigger trg_profiles_updated before update on public.profiles
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------
-- Roles & permissions (configurable; baseline seeded in 0010)
-- ---------------------------------------------------------------------
create table public.roles (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code ~ '^[a-z][a-z0-9_]*$'),
  name        text not null,
  description text,
  is_system   boolean not null default false,   -- baseline roles cannot be deleted
  created_at  timestamptz not null default now()
);

create table public.permissions (
  code        text primary key,                  -- e.g. members.view
  module      text not null,
  description text not null
);

create table public.role_permissions (
  role_id         uuid not null references public.roles(id) on delete cascade,
  permission_code text not null references public.permissions(code) on delete cascade,
  primary key (role_id, permission_code)
);

create table public.user_roles (
  user_id     uuid not null references auth.users(id) on delete cascade,
  role_id     uuid not null references public.roles(id) on delete cascade,
  assigned_by uuid references auth.users(id),
  assigned_at timestamptz not null default now(),
  primary key (user_id, role_id)
);

-- Security helpers ---------------------------------------------------
create or replace function public.is_super_admin(uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from user_roles ur
    join roles r on r.id = ur.role_id
    join profiles p on p.id = ur.user_id and p.is_active
    where ur.user_id = uid and r.code = 'super_admin'
  );
$$;

create or replace function public.has_permission(perm text, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select uid is not null and (
    public.is_super_admin(uid) or exists (
      select 1 from user_roles ur
      join role_permissions rp on rp.role_id = ur.role_id
      join profiles p on p.id = ur.user_id and p.is_active and p.is_staff
      where ur.user_id = uid and rp.permission_code = perm
    )
  );
$$;

create or replace function public.is_staff(uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = uid and is_staff and is_active);
$$;

create or replace function public.my_permissions()
returns setof text language sql stable security definer set search_path = public as $$
  select code from permissions where public.is_super_admin()
  union
  select rp.permission_code from user_roles ur
  join role_permissions rp on rp.role_id = ur.role_id
  join profiles p on p.id = ur.user_id and p.is_active and p.is_staff
  where ur.user_id = auth.uid();
$$;

create or replace function app.require_permission(perm text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_permission(perm) then
    raise exception 'Permission denied: %', perm using errcode = '42501';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- System configuration (key/value JSON)
-- ---------------------------------------------------------------------
create table public.app_settings (
  key         text primary key,
  value       jsonb not null,
  is_public   boolean not null default false,   -- readable by anon (e.g. contact details)
  description text,
  updated_by  uuid references auth.users(id),
  updated_at  timestamptz not null default now()
);

create or replace function public.get_setting(k text, fallback jsonb default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select value from app_settings where key = k), fallback);
$$;

-- ---------------------------------------------------------------------
-- Document counters (invoice, receipt, voucher numbers).
-- Row-locked increments → gap-free & concurrency-safe per scope.
-- ---------------------------------------------------------------------
create table app.counters (
  scope      text primary key,      -- e.g. 'invoice:2026'
  last_value bigint not null default 0
);

create or replace function app.next_counter(p_scope text) returns bigint
language plpgsql security definer set search_path = app, public as $$
declare v bigint;
begin
  insert into app.counters(scope, last_value) values (p_scope, 1)
  on conflict (scope) do update set last_value = app.counters.last_value + 1
  returning last_value into v;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- Audit log (append-only)
-- ---------------------------------------------------------------------
create table public.audit_logs (
  id          bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_id    uuid,
  action      text not null,              -- INSERT/UPDATE/DELETE or domain verb
  entity      text not null,
  entity_id   text,
  old_data    jsonb,
  new_data    jsonb,
  note        text
);
create index audit_logs_entity_idx on public.audit_logs(entity, entity_id);
create index audit_logs_time_idx on public.audit_logs(occurred_at desc);

create or replace function app.block_audit_mutation() returns trigger
language plpgsql as $$
begin
  raise exception 'audit_logs is append-only';
end $$;
create trigger trg_audit_immutable before update or delete on public.audit_logs
  for each row execute function app.block_audit_mutation();

-- Domain-level audit entry
create or replace function app.audit(p_action text, p_entity text, p_entity_id text,
                                     p_new jsonb default null, p_note text default null,
                                     p_old jsonb default null)
returns void language sql security definer set search_path = public as $$
  insert into audit_logs(actor_id, action, entity, entity_id, old_data, new_data, note)
  values (auth.uid(), p_action, p_entity, p_entity_id, p_old, p_new, p_note);
$$;

-- Row-level audit trigger (attach to sensitive tables). NID is masked.
create or replace function app.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  o jsonb := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end;
  n jsonb := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end;
  rid text;
begin
  o := o - 'nid_number'; n := n - 'nid_number';
  rid := coalesce(n->>'id', o->>'id', n->>'key', o->>'key');
  if tg_op = 'UPDATE' and o = n then return new; end if;
  insert into audit_logs(actor_id, action, entity, entity_id, old_data, new_data)
  values (auth.uid(), tg_op, tg_table_name, rid, o, n);
  return coalesce(new, old);
end $$;

create trigger trg_audit_roles after insert or update or delete on public.roles
  for each row execute function app.audit_row();
create trigger trg_audit_settings after insert or update or delete on public.app_settings
  for each row execute function app.audit_row();

-- role_permissions / user_roles have composite keys → custom audit
create or replace function app.audit_role_links() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_logs(actor_id, action, entity, entity_id, old_data, new_data)
  values (auth.uid(), tg_op, tg_table_name,
          coalesce((to_jsonb(new)->>'role_id'), (to_jsonb(old)->>'role_id')),
          case when tg_op='DELETE' then to_jsonb(old) end,
          case when tg_op='INSERT' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;
create trigger trg_audit_role_perms after insert or delete on public.role_permissions
  for each row execute function app.audit_role_links();
create trigger trg_audit_user_roles after insert or delete on public.user_roles
  for each row execute function app.audit_role_links();

-- ---------------------------------------------------------------------
-- Role administration RPCs (no self-elevation)
-- ---------------------------------------------------------------------
create or replace function public.assign_role(p_user uuid, p_role_code text)
returns void language plpgsql security definer set search_path = public as $$
declare rid uuid;
begin
  perform app.require_permission('users.manage');
  if p_user = auth.uid() then
    raise exception 'You cannot change your own roles' using errcode = '42501';
  end if;
  select id into rid from roles where code = p_role_code;
  if rid is null then raise exception 'Unknown role %', p_role_code; end if;
  if p_role_code = 'super_admin' and not public.is_super_admin() then
    raise exception 'Only a Super Admin can grant super_admin' using errcode = '42501';
  end if;
  update profiles set is_staff = true where id = p_user;
  insert into user_roles(user_id, role_id, assigned_by) values (p_user, rid, auth.uid())
  on conflict do nothing;
end $$;

create or replace function public.revoke_role(p_user uuid, p_role_code text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform app.require_permission('users.manage');
  if p_user = auth.uid() then
    raise exception 'You cannot change your own roles' using errcode = '42501';
  end if;
  if p_role_code = 'super_admin' and not public.is_super_admin() then
    raise exception 'Only a Super Admin can revoke super_admin' using errcode = '42501';
  end if;
  if p_role_code = 'super_admin' and (
     select count(*) from user_roles ur join roles r on r.id = ur.role_id where r.code = 'super_admin') <= 1 then
    raise exception 'Cannot remove the last Super Admin';
  end if;
  delete from user_roles where user_id = p_user
    and role_id = (select id from roles where code = p_role_code);
end $$;

create or replace function public.set_role_permissions(p_role uuid, p_perms text[])
returns void language plpgsql security definer set search_path = public as $$
begin
  perform app.require_permission('roles.manage');
  if (select code from roles where id = p_role) = 'super_admin' then
    raise exception 'super_admin always has every permission';
  end if;
  -- prevent a staff member from editing a role they themselves hold (self-elevation)
  if exists (select 1 from user_roles where user_id = auth.uid() and role_id = p_role)
     and not public.is_super_admin() then
    raise exception 'You cannot edit permissions of a role you hold' using errcode = '42501';
  end if;
  delete from role_permissions where role_id = p_role and permission_code <> all(p_perms);
  insert into role_permissions(role_id, permission_code)
  select p_role, unnest(p_perms) on conflict do nothing;
end $$;

create or replace function public.set_user_active(p_user uuid, p_active boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform app.require_permission('users.manage');
  if p_user = auth.uid() then raise exception 'You cannot disable yourself'; end if;
  update profiles set is_active = p_active where id = p_user;
  perform app.audit(case when p_active then 'USER_ENABLED' else 'USER_DISABLED' end,
                    'profiles', p_user::text);
end $$;

-- Auto-create profile row for every new auth user
create or replace function app.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles(id, email, full_name, phone)
  values (new.id, new.email,
          coalesce(new.raw_user_meta_data->>'full_name', ''),
          new.raw_user_meta_data->>'phone')
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function app.handle_new_user();
