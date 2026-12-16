-- 12 (after 01-11): make YOUR account the first Platform Super Admin.
-- 1. Supabase Dashboard -> Authentication -> Users -> "Add user" -> "Send invitation"
--    (or "Create new user"), using your own email.
-- 2. Replace YOUR-EMAIL@example.com below (2 places) and run this in the SQL Editor.
-- 3. Sign in at https://new.btcci.org.bd and set up two-factor authentication when asked.

insert into platform.platform_admins (user_id, role_key, mfa_required)
select id, 'platform_super_admin', true from auth.users where email = lower('mdibrahimkhalil505@gmail.com')
on conflict (user_id) do update set role_key = excluded.role_key, active = true;

insert into audit.platform_audit_logs (action, entity_type, entity_id, after)
select 'platform_admin.bootstrapped', 'platform_admin', id::text, jsonb_build_object('email', email)
  from auth.users where email = lower('mdibrahimkhalil505@gmail.com');

-- Must return one row; if it returns none, the email did not match an Auth user.
select a.user_id, u.email, a.role_key from platform.platform_admins a join auth.users u on u.id = a.user_id;
