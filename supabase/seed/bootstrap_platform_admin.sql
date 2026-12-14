-- One-time bootstrap: make an existing Auth user the first Platform Super Admin.
--
-- 1. In Supabase Dashboard -> Authentication -> Users, invite or create the
--    user (for example ops@your-company.com) and let them set a password.
-- 2. Run this in the SQL editor (it runs as the postgres role), replacing the email.
-- 3. The user enrols TOTP MFA at first sign-in; platform actions require it.
--
-- There is deliberately no API or UI path that can create the first platform
-- admin: it requires database owner access.

insert into platform.platform_admins (user_id, role_key, mfa_required)
select id, 'platform_super_admin', true
  from auth.users
 where email = lower('ops@your-company.com')
on conflict (user_id) do update set role_key = excluded.role_key, active = true;

insert into audit.platform_audit_logs (actor_user_id, action, entity_type, entity_id, after)
select null, 'platform_admin.bootstrapped', 'platform_admin', id::text, jsonb_build_object('email', email)
  from auth.users where email = lower('ops@your-company.com');
