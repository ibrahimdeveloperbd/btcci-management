-- Roles, grant ceiling, self-protection, MFA and immediate permission changes.
begin;
\ir helpers/test_helpers.psql
select no_plan();

create temp table t as select tests.provision('alpha') as a;
grant select on t to authenticated;
select tests.add_member((select a from t), 'admin@test.local', array['org_admin']);
select tests.add_member((select a from t), 'maker@test.local', array['maker']);
select tests.add_member((select a from t), 'second@test.local', array['auditor']);

-- Template sanity
select is((select count(*)::int from public.roles where tenant_id = (select a from t)), 8, 'template created 8 roles');
select is(
  (select count(*)::int from public.role_permissions rp join public.roles r on r.id = rp.role_id
    where r.tenant_id = (select a from t) and r.key = 'owner'),
  (select count(*)::int from public.permissions where not is_platform),
  'owner holds every tenant permission');
select throws_ok(format($$ insert into public.role_permissions (tenant_id, role_id, permission_key)
                          values (%L, (select id from public.roles where tenant_id = %L and key = 'maker'), 'platform.tenant.create') $$,
                        (select a from t), (select a from t)),
  '23514', null, 'a platform permission can never be granted to a tenant role');

-- MFA for high-risk permissions
select tests.login('admin@test.local', 'aal1');
select throws_like(format($$ select public.assign_roles(%L, array['auditor']) $$, tests.membership_id((select a from t), 'maker@test.local')),
  '%multi-factor%', 'role changes need an MFA (aal2) session');

-- Effective permissions change immediately
select tests.login('maker@test.local');
select ok(app.has_permission((select a from t), 'finance.voucher.create'), 'maker can create vouchers');
select tests.login('admin@test.local', 'aal2');
select throws_like(format($$ select public.assign_roles(%L, array['auditor']) $$, tests.membership_id((select a from t), 'maker@test.local')),
  '%do not hold%finance.voucher.create%', 'admin cannot take away a finance stage role it does not hold');
select tests.login('alpha-owner@test.local', 'aal2');
select lives_ok(format($$ select public.assign_roles(%L, array['auditor']) $$, tests.membership_id((select a from t), 'maker@test.local')),
  'owner changes maker to auditor');
select tests.login('maker@test.local');
select ok(not app.has_permission((select a from t), 'finance.voucher.create'), 'the old permission is gone at once (no token refresh needed)');
select ok(app.has_permission((select a from t), 'audit.read'), 'the new permission applies at once');

-- Grant ceiling
select tests.login('admin@test.local', 'aal2');
select throws_like(format($$ select public.assign_roles(%L, array['owner']) $$, tests.membership_id((select a from t), 'second@test.local')),
  '%do not hold%', 'admin cannot grant the Owner role');
select throws_like(format($$ select public.assign_roles(%L, array['maker']) $$, tests.membership_id((select a from t), 'alpha-owner@test.local')),
  '%do not hold%', 'admin cannot change the Owner''s roles');
select throws_like(format($$ select public.set_membership_status(%L, 'suspended', 'test') $$, tests.membership_id((select a from t), 'alpha-owner@test.local')),
  '%do not hold%', 'admin cannot suspend the Owner');
select throws_like($$ select public.create_invitation('x@test.local', array['owner']) $$,
  '%do not hold%', 'admin cannot invite someone as Owner');
select throws_like(format($$ select public.assign_roles(%L, array['auditor']) $$, tests.membership_id((select a from t), 'admin@test.local')),
  '%own roles%', 'nobody can change their own roles');
select throws_like(format($$ select public.set_membership_status(%L, 'left', 'test') $$, tests.membership_id((select a from t), 'admin@test.local')),
  '%own access%', 'nobody can change their own access');

-- Owner hand-over keeps at least one owner
select tests.login('alpha-owner@test.local', 'aal2');
select lives_ok(format($$ select public.assign_roles(%L, array['owner']) $$, tests.membership_id((select a from t), 'second@test.local')),
  'owner can make a second owner');
select tests.login('second@test.local', 'aal2');
select lives_ok(format($$ select public.assign_roles(%L, array['org_admin']) $$, tests.membership_id((select a from t), 'alpha-owner@test.local')),
  'the second owner can demote the first');
select tests.logout();
delete from public.membership_roles where tenant_id = (select a from t)
   and membership_id = tests.membership_id((select a from t), 'second@test.local');
select throws_like(format('select private.require_an_owner(%L)', (select a from t)), '%at least one active Organization Owner%',
  'the last-owner rule fires when no owner remains');

-- Plain staff cannot use admin RPCs
select tests.add_member((select a from t), 'cashier@test.local', array['cashier']);
select tests.login('cashier@test.local', 'aal2');
select throws_like($$ select public.create_invitation('y@test.local', array['maker']) $$, '%permission denied%',
  'cashier cannot invite users');
select throws_like($$ select public.set_config_value('branding.primary_color', '"#000000"') $$, '%permission denied%',
  'cashier cannot change branding');
select is((select count(*)::int from public.tenant_memberships), 1, 'cashier sees only their own membership row');

select * from finish();
rollback;
