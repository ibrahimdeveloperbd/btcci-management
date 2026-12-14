-- Configuration registry: validation, protection, precedence, public branding,
-- and module entitlements.
begin;
\ir helpers/test_helpers.psql
select no_plan();

create temp table t as select tests.provision('alpha') as a;
grant select on t to authenticated, anon;
select tests.add_member((select a from t), 'admin@test.local', array['org_admin']);

select tests.login('admin@test.local', 'aal2');
select is(app.get_config((select a from t), 'branding.primary_color'), '"#1F2A44"'::jsonb, 'platform default applies before any change');
select is(public.set_config_value('branding.primary_color', '"#18263D"'), '"#18263D"'::jsonb, 'valid value is stored and returned');
select is(public.set_config_value('branding.accent_color', '"#9B742C"'), '"#9B742C"'::jsonb, 'BTCCI gold accent stored');
select throws_like($$ select public.set_config_value('branding.primary_color', '"navy"') $$, '%does not match%', 'invalid colour is rejected');
select throws_like($$ select public.set_config_value('security.session_idle_minutes', '1') $$, '%must be >= 5%', 'out-of-range number is rejected');
select throws_like($$ select public.set_config_value('security.session_idle_minutes', '"60"') $$, '%expected integer%', 'wrong type is rejected');
select throws_like($$ select public.set_config_value('branding.login_message', '{"fr":"x"}') $$, '%not allowed%', 'unknown property is rejected');
select throws_like($$ select public.set_config_value('security.separation_of_duties', 'false') $$, '%protected%', 'protected platform policy cannot be changed');
select throws_like($$ select public.set_config_value('branding.primary_color', '"#000000"', 'role', 'maker') $$, '%not allowed%', 'scope must be allowed by the definition');
select throws_like($$ select public.set_config_value('no.such_key', '1') $$, '%unknown configuration key%', 'unknown key is rejected');

-- Precedence: user preference beats tenant value for user-scoped keys
select public.set_config_value('locale.date_format', '"YYYY-MM-DD"');
select is(app.get_config((select a from t), 'locale.date_format'), '"YYYY-MM-DD"'::jsonb, 'tenant value applies');
insert into public.user_preferences (user_id, tenant_id, key, value)
values (auth.uid(), (select a from t), 'locale.date_format', '"DD MMM YYYY"');
select is(app.get_config((select a from t), 'locale.date_format'), '"DD MMM YYYY"'::jsonb, 'user preference wins for a user-scoped key');
insert into public.user_preferences (user_id, key, value) values (auth.uid(), 'branding.primary_color', '"#FF0000"');
select is(app.get_config((select a from t), 'branding.primary_color'), '"#18263D"'::jsonb, 'user preference is ignored for a non-user key');
select throws_ok($$ insert into public.user_preferences (user_id, key, value) values ('00000000-0000-0000-0000-000000000001', 'x.y', '1') $$,
  '42501', null, 'cannot write another user''s preferences');
select ok(public.my_config() ? 'branding.primary_color', 'my_config returns resolved values');

-- Public branding (before sign-in)
select tests.login_anon();
select is(public.resolve_tenant_branding('alpha.memberhub.localhost') #>> '{branding,branding.primary_color}', '#18263D',
  'branding resolves by hostname');
select is(public.resolve_tenant_branding('ALPHA') ->> 'name', 'Alpha Chamber', 'and by slug, case-insensitive');
select ok(not (public.resolve_tenant_branding('alpha') -> 'branding' ? 'security.session_idle_minutes'),
  'non-public settings are never returned');
select is(public.resolve_tenant_branding('unknown.example.com'), null, 'unknown host returns nothing');
select throws_ok($$ select * from public.config_values $$, '42501', null, 'anon cannot read configuration tables');

-- Modules and entitlements
select tests.login('admin@test.local', 'aal2');
select ok(app.module_enabled((select a from t), 'finance'), 'finance module is on from the template');
select throws_like($$ select public.set_tenant_module('billing', false) $$, '%depends on%',
  'billing cannot be disabled while membership depends on it');
select lives_ok($$ select public.set_tenant_module('finance', false) $$, 'finance can be disabled');
select ok(not app.module_enabled((select a from t), 'finance'), 'and is then off');
select tests.logout();
insert into platform.tenant_entitlement_overrides (tenant_id, feature_key, enabled, reason)
values ((select a from t), 'module.finance', false, 'not in contract');
select tests.login('admin@test.local', 'aal2');
select throws_like($$ select public.set_tenant_module('finance', true) $$, '%plan does not include%',
  'a module outside the entitlement cannot be enabled');
select throws_like($$ select public.set_tenant_module('core', false) $$, '%cannot be switched%', 'core module cannot be switched');
select is((select enabled from public.my_entitlements() where feature_key = 'module.finance'), false, 'my_entitlements reflects the override');

-- Own subscription summary
select is(public.my_subscription() ->> 'plan_name', 'Pilot (internal)', 'owner-level users see their own plan name');
select tests.logout();
select tests.add_member((select a from t), 'maker@test.local', array['maker']);
select tests.login('maker@test.local');
select throws_like($$ select public.my_subscription() $$, '%permission denied%', 'staff without settings.billing.read cannot');

select * from finish();
rollback;
