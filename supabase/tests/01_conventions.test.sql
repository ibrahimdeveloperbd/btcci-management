-- Schema conventions that keep isolation and audit checkable by machine.
begin;
\ir helpers/test_helpers.psql
select no_plan();

-- Every table in an exposed schema has RLS enabled.
select is(
  (select coalesce(array_agg(n.nspname || '.' || c.relname order by 1), '{}')
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'r' and n.nspname in ('public', 'platform', 'audit') and not c.relrowsecurity),
  '{}'::text[], 'every table in public, platform and audit has row-level security enabled');

-- Every table declares an ownership class.
select is(
  (select coalesce(array_agg(n.nspname || '.' || c.relname order by 1), '{}')
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'r' and n.nspname in ('public', 'platform', 'audit')
      and private.table_class(c.oid) is null),
  '{}'::text[], 'every table has an ownership class (P, TP, T, TA, G, U)');

-- Tenant-owned tables: tenant_id is NOT NULL.
select is(
  (select coalesce(array_agg(c.oid::regclass::text order by 1), '{}')
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
     join pg_attribute a on a.attrelid = c.oid and a.attname = 'tenant_id'
    where c.relkind = 'r' and n.nspname in ('public', 'platform', 'audit')
      and private.table_class(c.oid) in ('T', 'TA', 'TP') and not a.attnotnull),
  '{}'::text[], 'tenant_id is NOT NULL on every tenant table');

-- Tenant tables with an id column expose UNIQUE (tenant_id, id) for composite FKs.
select is(
  (select coalesce(array_agg(c.oid::regclass::text order by 1), '{}')
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'r' and n.nspname in ('public', 'platform')
      and private.table_class(c.oid) in ('T', 'TP')
      and exists (select 1 from pg_attribute where attrelid = c.oid and attname = 'id' and not attisdropped)
      and exists (select 1 from pg_attribute where attrelid = c.oid and attname = 'tenant_id' and not attisdropped)
      and c.relname not in ('support_sessions_unused')
      and not exists (
        select 1 from pg_constraint k
         where k.conrelid = c.oid and k.contype in ('u', 'p')
           and (select array_agg(attname::text order by attname) from pg_attribute
                 where attrelid = c.oid and attnum = any (k.conkey)) = array['id', 'tenant_id'])),
  '{}'::text[], 'tenant tables with an id have UNIQUE (tenant_id, id)');

-- anon holds no table privileges anywhere.
select is(
  (select coalesce(array_agg(distinct table_schema || '.' || table_name), '{}')
     from information_schema.role_table_grants
    where grantee = 'anon' and table_schema in ('public', 'platform', 'audit')),
  '{}'::text[], 'anon has no table privileges');

-- authenticated never has INSERT/UPDATE/DELETE except the documented exceptions.
select is(
  (select coalesce(array_agg(distinct table_schema || '.' || table_name || ':' || privilege_type), '{}')
     from information_schema.role_table_grants
    where grantee = 'authenticated' and table_schema in ('public', 'platform', 'audit')
      and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE')
      and table_name not in ('user_preferences')),
  '{}'::text[], 'authenticated can write only to its own preferences (profile updates are column grants)');

-- Internal functions are not callable from the API.
select is(
  (select coalesce(array_agg(p.oid::regprocedure::text order by 1), '{}')
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private'
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))),
  '{}'::text[], 'no private.* function is executable by anon or authenticated');

-- Every SECURITY DEFINER function pins its search_path.
select is(
  (select coalesce(array_agg(p.oid::regprocedure::text order by 1), '{}')
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'platform', 'app', 'private', 'audit') and p.prosecdef
      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')),
  '{}'::text[], 'every SECURITY DEFINER function sets search_path');

-- Views run with the caller's rights so RLS applies.
select is(
  (select coalesce(array_agg(c.oid::regclass::text order by 1), '{}')
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'v' and n.nspname in ('public', 'platform')
      and not coalesce(c.reloptions @> array['security_invoker=true'], false)),
  '{}'::text[], 'every API view is security_invoker');

-- The token hook is callable only by Supabase Auth.
select ok(not has_function_privilege('authenticated', 'public.custom_access_token_hook(jsonb)', 'execute'),
  'authenticated cannot call the access token hook');
select ok(has_function_privilege('supabase_auth_admin', 'public.custom_access_token_hook(jsonb)', 'execute'),
  'supabase_auth_admin can call the access token hook');

select * from finish();
rollback;
