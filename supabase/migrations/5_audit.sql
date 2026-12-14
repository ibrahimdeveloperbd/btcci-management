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
