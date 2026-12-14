-- Tenant lifecycle transitions and their effect on access (decision D-16).
begin;
\ir helpers/test_helpers.psql
select no_plan();

create temp table t as select tests.provision('alpha') as a;
grant select on t to authenticated;

select tests.add_member((select a from t), 'staff@test.local', array['org_admin']);
select tests.login('staff@test.local', 'aal2');
select throws_like(format($$ select platform.transition_tenant(%L, 'suspended', 'not allowed') $$, (select a from t)),
  '%platform permission denied%', 'tenant staff cannot change lifecycle');

select tests.login('root@platform.test', 'aal1');
select throws_like(format($$ select platform.transition_tenant(%L, 'suspended', 'no mfa') $$, (select a from t)),
  '%platform permission denied%', 'platform admin without MFA cannot change lifecycle');

select tests.login('root@platform.test', 'aal2');
select throws_like(format($$ select platform.transition_tenant(%L, 'archived', 'skip ahead') $$, (select a from t)),
  '%cannot move%', 'invalid transition trial -> archived is refused');
select throws_like(format($$ select platform.transition_tenant(%L, 'suspended', '') $$, (select a from t)),
  '%reason%', 'a reason is required');
select lives_ok(format($$ select platform.transition_tenant(%L, 'suspended', 'payment overdue 90 days') $$, (select a from t)),
  'trial -> suspended with a reason');
select is((select count(*)::int from platform.tenant_lifecycle_events where tenant_id = (select a from t)), 3,
  'lifecycle history: provisioning, trial, suspended');

-- Suspended: read-only
select tests.login('staff@test.local', 'aal2');
select is(public.my_context() ->> 'access_mode', 'read_only', 'suspended tenant is read-only');
select ok((select count(*) from public.roles) > 0, 'reads still work');
select throws_like($$ select public.set_config_value('branding.primary_color', '"#000000"') $$,
  '%read-only%', 'writes are refused while suspended');
select throws_like($$ select public.create_invitation('n@test.local', array['maker']) $$,
  '%read-only%', 'invitations are refused while suspended');

-- Cancelled: no access
select tests.login('root@platform.test', 'aal2');
select lives_ok(format($$ select platform.transition_tenant(%L, 'cancelled', 'customer left') $$, (select a from t)), 'suspended -> cancelled');
select tests.login('staff@test.local');
select is(public.my_context() -> 'tenant', null, 'cancelled tenant: no tenant in context');
select is((select count(*)::int from public.roles), 0, 'cancelled tenant: no rows readable');

-- Reactivation restores access
select tests.login('root@platform.test', 'aal2');
select lives_ok(format($$ select platform.transition_tenant(%L, 'active', 'customer returned') $$, (select a from t)), 'cancelled -> active');
select tests.login('staff@test.local', 'aal2');
select is(public.my_context() ->> 'access_mode', 'full', 'reactivated tenant has full access');
select lives_ok($$ select public.set_config_value('branding.primary_color', '"#18263D"') $$, 'writes work again');

select tests.logout();
select is((select count(*)::int from audit.platform_audit_logs where action = 'tenant.lifecycle'), 3,
  'each transition is in the platform audit log');

select * from finish();
rollback;
