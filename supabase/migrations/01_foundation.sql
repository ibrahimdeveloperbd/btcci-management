-- =============================================================================
-- 01 Foundation: schemas, privileges baseline, shared trigger functions.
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

-- Tables are not accessible by default; each table grants explicitly (see 09_rls_and_grants).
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
