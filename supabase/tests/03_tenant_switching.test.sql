-- Tenant switching: the active tenant comes from server-side state, is
-- re-validated by the token hook, and can only point at accessible tenants.
begin;
\ir helpers/test_helpers.psql
select no_plan();

create temp table t as select tests.provision('alpha') as a, tests.provision('bravo') as b, tests.provision('charlie') as c;
grant select on t to authenticated;
select tests.add_member((select a from t), 'both@test.local', array['auditor']);
select tests.add_member((select b from t), 'both@test.local', array['maker']);
-- Same transaction means same now(); make "earliest" explicit.
update public.tenant_memberships set joined_at = now() + interval '1 minute'
 where tenant_id = (select b from t) and user_id = tests.user_id('both@test.local');

select is((tests.login('both@test.local') ->> 'active_tenant_id')::uuid, (select a from t),
  'with no stored choice the hook picks the earliest membership');
select is((select count(*)::int from public.my_tenants()), 2, 'my_tenants lists both organizations');

select is(public.switch_active_tenant((select b from t)), (select b from t), 'switch to bravo succeeds');
select is((tests.login('both@test.local') ->> 'active_tenant_id')::uuid, (select b from t),
  'after refreshing, the new token carries bravo');
select is(public.my_context() #>> '{tenant,slug}', 'bravo', 'my_context follows the new tenant');
select ok(public.my_context() -> 'permissions' ? 'finance.voucher.create', 'permissions are bravo''s (maker)');
select ok(not (public.my_context() -> 'permissions' ? 'audit.read'), 'alpha-only permission is not carried over');

select throws_ok(format('select public.switch_active_tenant(%L)', (select c from t)), '42501', null,
  'cannot switch to an organization you do not belong to');

-- A suspended membership is dropped by the hook on the next refresh.
select tests.logout();
update public.tenant_memberships set status = 'suspended'
 where tenant_id = (select b from t) and user_id = tests.user_id('both@test.local');
select is((tests.login('both@test.local') ->> 'active_tenant_id')::uuid, (select a from t),
  'suspended membership: hook falls back to alpha');
select throws_ok(format('select public.switch_active_tenant(%L)', (select b from t)), '42501', null,
  'cannot switch back into a suspended membership');

-- Lifecycle: a cancelled tenant is not offered and not selected.
select tests.logout();
update public.tenant_memberships set status = 'active'
 where tenant_id = (select b from t) and user_id = tests.user_id('both@test.local');
update platform.tenants set status = 'cancelled' where id = (select a from t);
select is((tests.login('both@test.local') ->> 'active_tenant_id')::uuid, (select b from t),
  'cancelled tenant is skipped by the hook');
select is((select count(*)::int from public.my_tenants()), 1, 'cancelled tenant is not listed');

-- A user with no accessible tenant gets no tenant claim at all.
select tests.logout();
select tests.create_user('loner@test.local');
select is(tests.login('loner@test.local') ->> 'active_tenant_id', null, 'no membership: no active tenant');
select is(public.my_context() -> 'tenant', null, 'my_context has no tenant');

select * from finish();
rollback;
