-- Tenant A can never read or change Tenant B data, through tables, views or RPCs.
begin;
\ir helpers/test_helpers.psql
select no_plan();

create temp table t as select tests.provision('alpha') as a, tests.provision('bravo') as b;
grant select on t to authenticated, anon;
select tests.add_member((select a from t), 'alpha-admin@test.local', array['org_admin']);
select tests.add_member((select b from t), 'bravo-admin@test.local', array['org_admin']);

-- ---------------------------------------------------------------- reads as alpha
select tests.login('alpha-owner@test.local');

select is((select count(*)::int from platform.tenants), 1, 'alpha owner sees exactly one tenant row');
select is((select id from platform.tenants), (select a from t), 'and it is alpha');
select ok((select count(*) from public.tenant_memberships) > 0, 'alpha sees alpha memberships');
select is((select count(*)::int from public.tenant_memberships where tenant_id <> (select a from t)), 0, 'no bravo memberships');
select is((select count(*)::int from public.roles where tenant_id <> (select a from t)), 0, 'no bravo roles');
select is((select count(*)::int from public.role_permissions where tenant_id <> (select a from t)), 0, 'no bravo role permissions');
select is((select count(*)::int from public.membership_roles where tenant_id <> (select a from t)), 0, 'no bravo membership roles');
select is((select count(*)::int from public.effective_permissions where tenant_id <> (select a from t)), 0, 'no bravo effective permissions');
select is((select count(*)::int from public.tenant_modules where tenant_id <> (select a from t)), 0, 'no bravo modules');
select is((select count(*)::int from public.config_values where tenant_id <> (select a from t)), 0, 'no bravo config');
select is((select count(*)::int from public.invitations where tenant_id <> (select a from t)), 0, 'no bravo invitations');
select is((select count(*)::int from public.audit_log_entries where tenant_id <> (select a from t)), 0, 'no bravo audit entries');
select is((select count(*)::int from public.tenant_member_directory where tenant_id <> (select a from t)), 0, 'no bravo directory rows');
select is((select count(*)::int from public.profiles where email like 'bravo-%'), 0, 'no bravo staff profiles');
select is((select count(*)::int from platform.tenant_domains where tenant_id <> (select a from t)), 0, 'no bravo domains');
select ok((select count(*) from public.audit_log_entries) > 0, 'alpha sees its own audit entries');

-- ---------------------------------------------------------------- direct writes are not possible
select throws_ok($$ insert into public.roles (tenant_id, key, name) values ((select b from t), 'x', '{"en":"x"}') $$,
  '42501', null, 'cannot insert roles directly, even into another tenant');
select throws_ok($$ update platform.tenants set name = 'hacked' $$, '42501', null, 'cannot update tenants directly');
select throws_ok($$ delete from public.tenant_memberships $$, '42501', null, 'cannot delete memberships directly');
select throws_ok($$ update public.config_values set value = '"#000000"' $$, '42501', null, 'cannot update config directly');
select throws_ok($$ insert into audit.audit_logs (tenant_id, action, entity_type, hash) values ((select a from t), 'x.y.z', 'x', 'h') $$,
  '42501', null, 'cannot write audit entries directly');

-- ---------------------------------------------------------------- RPCs act on the JWT tenant only
select lives_ok($$ select public.create_invitation('new@alpha.test', array['maker']) $$, 'owner can invite into alpha');
select is((select tenant_id from public.invitations where email = 'new@alpha.test'), (select a from t),
  'the invitation landed in alpha, the active tenant');

-- ---------------------------------------------------------------- forged claim
select tests.login_with_claims('alpha-owner@test.local', jsonb_build_object('active_tenant_id', (select b from t)));
select is((select count(*)::int from public.roles), 0, 'forged active_tenant_id: no bravo roles visible');
select is((select count(*)::int from public.config_values), 0, 'forged active_tenant_id: no bravo config visible');
select is((select count(*)::int from public.audit_log_entries), 0, 'forged active_tenant_id: no bravo audit visible');
select is((select count(*)::int from platform.tenants where id = (select b from t)), 0, 'forged active_tenant_id: bravo tenant row hidden');
select throws_ok($$ select public.create_invitation('x@bravo.test', array['maker']) $$, '42501', null,
  'forged active_tenant_id: RPC refuses');
select throws_ok($$ select public.set_config_value('branding.primary_color', '"#000000"') $$, '42501', null,
  'forged active_tenant_id: config change refused');
select is(public.my_context() -> 'tenant', null, 'forged active_tenant_id: my_context shows no tenant');

-- ---------------------------------------------------------------- bravo cannot see alpha
select tests.login('bravo-admin@test.local', 'aal2');
select is((select count(*)::int from public.tenant_memberships where tenant_id = (select a from t)), 0, 'bravo admin sees no alpha memberships');
select is((select count(*)::int from public.audit_log_entries where tenant_id = (select a from t)), 0, 'bravo admin sees no alpha audit');
select throws_ok(format($$ select public.assign_roles(%L, array['auditor']) $$,
  tests.membership_id((select a from t), 'alpha-admin@test.local')), 'P0002', null,
  'bravo admin cannot change roles of an alpha member');

-- ---------------------------------------------------------------- database-level guarantees
select tests.logout();
select throws_ok(format($$ insert into public.membership_roles (tenant_id, membership_id, role_id)
                            values (%L, %L, (select id from public.roles where tenant_id = %L and key = 'owner')) $$,
  (select a from t), tests.membership_id((select a from t), 'alpha-admin@test.local'), (select b from t)),
  '23503', null, 'composite foreign key blocks linking an alpha member to a bravo role');
select throws_ok(format($$ update public.roles set tenant_id = %L where tenant_id = %L and key = 'maker' $$,
  (select b from t), (select a from t)), '42501', null, 'tenant_id cannot be changed after insert');

select * from finish();
rollback;
