-- Platform admins have no standing tenant access; support sessions are
-- time-limited, reasoned, audited, and write access needs tenant approval.
begin;
\ir helpers/test_helpers.psql
select no_plan();

create temp table t as select tests.provision('alpha') as a;
grant select on t to authenticated;

select tests.platform_admin('agent@platform.test', 'support_agent');
select tests.login('root@platform.test', 'aal2');
select is((select count(*)::int from public.roles), 0, 'platform super admin sees no tenant roles');
select is((select count(*)::int from public.audit_log_entries), 0, 'platform super admin sees no tenant audit');
select throws_ok(format('select public.switch_active_tenant(%L)', (select a from t)), '42501', null,
  'platform admin cannot enter a tenant without a support session');

select tests.login('agent@platform.test', 'aal1');
select throws_like(format($$ select platform.start_support_session(%L, 'read', 'customer ticket 1234 login issue') $$, (select a from t)),
  '%platform permission denied%', 'support needs an MFA session');

select tests.login('agent@platform.test', 'aal2');
select throws_like(format($$ select platform.start_support_session(%L, 'write', 'customer ticket 1234 login issue') $$, (select a from t)),
  '%platform permission denied%', 'support agents cannot request write access');
select throws_like(format($$ select platform.start_support_session(%L, 'read', 'too short') $$, (select a from t)),
  '%', 'a meaningful reason is required');
create temp table s (id uuid);
grant select, insert on s to authenticated;
insert into s select platform.start_support_session((select a from t), 'read', 'customer ticket 1234 login issue', 30);
select lives_ok(format('select public.switch_active_tenant(%L)', (select a from t)), 'with a session, the agent can enter the tenant');
select is((tests.login('agent@platform.test', 'aal2') ->> 'active_tenant_id')::uuid, (select a from t), 'token now carries the tenant');
select ok((select count(*) from public.roles) > 0, 'read session: tenant data is readable');
select is(public.my_context() #>> '{support,access}', 'read', 'my_context reports read support access');
select throws_like($$ select public.set_config_value('branding.primary_color', '"#000000"') $$, '%permission denied%',
  'read session: no writes');
select ok(exists (select 1 from public.audit_log_entries where action = 'support.enter_tenant'
                   and support_session_id = (select id from s)), 'entering is audited with the session id');

select lives_ok(format('select platform.end_support_session(%L)', (select id from s)), 'agent ends the session');
select is((tests.login('agent@platform.test', 'aal2') ->> 'active_tenant_id'), null, 'after ending, the token has no tenant');
select is((select count(*)::int from public.roles), 0, 'and tenant data is hidden again');

-- Write access requires the tenant owner's approval
select tests.login('root@platform.test', 'aal2');
delete from s;
insert into s select platform.start_support_session((select a from t), 'write', 'fix misconfigured branding colour', 30);
select throws_ok(format('select public.switch_active_tenant(%L)', (select a from t)), '42501', null,
  'an unapproved write session grants no access at all');

select tests.login('alpha-owner@test.local', 'aal2');
select is((select count(*)::int from platform.support_sessions where tenant_id = (select a from t)), 2,
  'the owner can see every support session on the organization');
select lives_ok(format('select public.approve_support_session(%L)', (select id from s)), 'owner approves write access');

select tests.login('root@platform.test', 'aal2');
select lives_ok(format('select public.switch_active_tenant(%L)', (select a from t)), 'after approval the admin can enter');
select tests.login('root@platform.test', 'aal2');
select is(public.my_context() #>> '{support,access}', 'write', 'my_context reports write access');
select lives_ok($$ select public.set_config_value('branding.primary_color', '"#18263D"') $$, 'approved session can write');
select ok(exists (select 1 from public.audit_log_entries where action = 'config_values.insert'
                   and support_session_id = (select id from s)), 'the write is audited with the support session id');

-- Expired sessions give nothing
select tests.logout();
update platform.support_sessions set starts_at = now() - interval '3 hours', expires_at = now() - interval '1 minute'
 where id = (select id from s);
select tests.login('root@platform.test', 'aal2');
select is((select count(*)::int from public.roles), 0, 'expired session: no access');

select * from finish();
rollback;
