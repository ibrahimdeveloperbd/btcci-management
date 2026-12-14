-- Local demo data for UI checks against the local test database (NOT for Supabase).
-- Creates a platform admin, BTCCI (navy/gold) and a second association, using
-- the real RPCs so everything goes through the same checks as production.
--   MEMBERHUB_TEST_DB=memberhub_dev scripts/db-local.sh reset
--   sudo -u postgres psql -d memberhub_dev -f scripts/dev/demo_seed.sql
begin;
\ir ../../supabase/tests/helpers/test_helpers.psql

select tests.platform_admin('root@platform.test');
update public.profiles set full_name = 'Platform Operations' where email = 'root@platform.test';

-- BTCCI
select tests.login('root@platform.test', 'aal2');
create temp table seed as
  select platform.provision_tenant('btcci', 'Bangladesh Thai Chamber of Commerce & Industry', 'owner@btcci.test', 'pilot',
    p_initial_status => 'active', p_legal_name => 'Bangladesh Thai Chamber of Commerce & Industry (BTCCI)') as btcci,
         platform.provision_tenant('dhaka-traders', 'Dhaka Traders Association', 'owner@dta.test', 'pilot',
    p_initial_status => 'trial', p_default_locale => 'bn') as dta;
select tests.logout();
select tests.create_user('owner@btcci.test');
update public.profiles set full_name = 'Farhana Rahman' where email = 'owner@btcci.test';
select tests.login('owner@btcci.test');
select public.accept_invitation((select btcci ->> 'invitation_token' from seed));
select tests.login('owner@btcci.test', 'aal2');
select public.set_config_value('branding.primary_color', '"#18263D"');
select public.set_config_value('branding.accent_color', '"#9B742C"');
select public.set_config_value('branding.login_message',
  '{"en":"Staff portal of the Bangladesh Thai Chamber of Commerce & Industry","bn":"বাংলাদেশ থাই চেম্বার অব কমার্স অ্যান্ড ইন্ডাস্ট্রির স্টাফ পোর্টাল"}');
select public.create_invitation('new.officer@btcci.test', array['membership_officer']);

select tests.logout();
select tests.add_member((select (btcci ->> 'tenant_id')::uuid from seed), 'admin@btcci.test', array['org_admin']);
select tests.add_member((select (btcci ->> 'tenant_id')::uuid from seed), 'maker@btcci.test', array['maker']);
select tests.add_member((select (btcci ->> 'tenant_id')::uuid from seed), 'accounts@btcci.test', array['accounts_officer']);
select tests.add_member((select (btcci ->> 'tenant_id')::uuid from seed), 'approver@btcci.test', array['approver']);
select tests.add_member((select (btcci ->> 'tenant_id')::uuid from seed), 'cashier@btcci.test', array['cashier']);
select tests.add_member((select (btcci ->> 'tenant_id')::uuid from seed), 'auditor@btcci.test', array['auditor']);
update public.profiles p set full_name = v.n from (values
  ('admin@btcci.test', 'Tanvir Ahmed'), ('maker@btcci.test', 'Nusrat Jahan'), ('accounts@btcci.test', 'Kamal Hossain'),
  ('approver@btcci.test', 'Somchai Prasert'), ('cashier@btcci.test', 'Rafiq Islam'), ('auditor@btcci.test', 'Ayesha Siddiqua')) v(e, n)
 where p.email = v.e;

-- Second tenant; the BTCCI owner also belongs to it (shows the switcher).
select tests.create_user('owner@dta.test');
select tests.login('owner@dta.test');
select public.accept_invitation((select dta ->> 'invitation_token' from seed));
select tests.logout();
select tests.add_member((select (dta ->> 'tenant_id')::uuid from seed), 'owner@btcci.test', array['auditor']);
update public.tenant_memberships set joined_at = now() + interval '1 minute'
 where tenant_id = (select (dta ->> 'tenant_id')::uuid from seed) and user_id = tests.user_id('owner@btcci.test');

-- A read-only support session on BTCCI (visible on the Support page).
select tests.login('root@platform.test', 'aal2');
select platform.start_support_session((select (btcci ->> 'tenant_id')::uuid from seed), 'read',
  'Customer asked for help checking role setup (ticket 1042)', 60);
select tests.logout();

commit;
