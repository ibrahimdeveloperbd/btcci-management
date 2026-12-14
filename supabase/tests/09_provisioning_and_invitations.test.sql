-- Provisioning creates a complete tenant without code changes; invitations
-- are single-use, expiring and bound to an email address.
begin;
\ir helpers/test_helpers.psql
select no_plan();

select tests.platform_admin();
select tests.create_user('nobody@test.local');
select tests.login('nobody@test.local', 'aal2');
select throws_like($$ select platform.provision_tenant('evil', 'Evil', 'e@test.local', 'pilot') $$,
  '%platform permission denied%', 'a normal user cannot provision tenants');

select tests.login('root@platform.test', 'aal1');
select throws_like($$ select platform.provision_tenant('nomfa', 'No MFA', 'e@test.local', 'pilot') $$,
  '%platform permission denied%', 'provisioning needs MFA');

select tests.login('root@platform.test', 'aal2');
create temp table r as
  select platform.provision_tenant('btcci', 'Bangladesh Thai Chamber of Commerce & Industry', 'Owner@BTCCI.test', 'pilot',
                                   p_initial_status => 'active', p_idempotency_key => 'req-1') as j;
grant select on r to authenticated, anon;

select tests.logout();
select is((select j ->> 'slug' from r), 'btcci', 'tenant created');
select ok((select j ->> 'invitation_token' from r) ~ '^[0-9a-f]{64}$', 'a 256-bit owner invitation token is returned once');
select is((select status::text from platform.tenants where slug = 'btcci'), 'active', 'tenant is active');
select is((select hostname from platform.tenant_domains where tenant_id = (select (j ->> 'tenant_id')::uuid from r)),
  'btcci.memberhub.localhost', 'platform subdomain assigned');
select is((select count(*)::int from public.tenant_modules where tenant_id = (select (j ->> 'tenant_id')::uuid from r) and enabled), 7,
  'template modules enabled');
select is((select count(*)::int from platform.subscriptions where tenant_id = (select (j ->> 'tenant_id')::uuid from r)), 1,
  'subscription created');
select is((select token_hash from public.invitations where tenant_id = (select (j ->> 'tenant_id')::uuid from r)) <> (select j ->> 'invitation_token' from r),
  true, 'only the token hash is stored');

select tests.login('root@platform.test', 'aal2');
select is(platform.provision_tenant('btcci-again', 'Other', 'x@test.local', 'pilot', p_idempotency_key => 'req-1') ->> 'replayed', 'true',
  'a retry with the same idempotency key returns the existing tenant');
select is((select count(*)::int from platform.list_tenants()), 1, 'and creates nothing new');
select throws_like($$ select platform.provision_tenant('btcci', 'Dup', 'x@test.local', 'pilot') $$, '%already taken%', 'slugs are unique');
select throws_like($$ select platform.provision_tenant('Bad Slug!', 'Bad', 'x@test.local', 'pilot') $$, '%', 'invalid slug is rejected');
select throws_like($$ select platform.provision_tenant('noplan', 'No plan', 'x@test.local', 'no-such-plan') $$, '%no published version%', 'unknown plan is rejected');

-- Invitation preview (public) and acceptance
select tests.login_anon();
select is(public.invitation_preview((select j ->> 'invitation_token' from r)) ->> 'status', 'open', 'anyone with the token can preview it');
select is(public.invitation_preview('0000') , null, 'a wrong token reveals nothing');

select tests.logout();
select tests.create_user('intruder@test.local');
select tests.login('intruder@test.local');
select throws_like(format('select public.accept_invitation(%L)', (select j ->> 'invitation_token' from r)),
  '%different email%', 'an invitation cannot be used by another account');

select tests.logout();
select tests.create_user('owner@btcci.test');
select tests.login('owner@btcci.test');
select is(public.accept_invitation((select j ->> 'invitation_token' from r)), (select (j ->> 'tenant_id')::uuid from r),
  'the invited owner accepts');
select is((tests.login('owner@btcci.test') ->> 'active_tenant_id')::uuid, (select (j ->> 'tenant_id')::uuid from r),
  'the owner lands in the new tenant');
select ok(public.my_context() -> 'permissions' ? 'access.roles.assign', 'and holds owner permissions');
select throws_like(format('select public.accept_invitation(%L)', (select j ->> 'invitation_token' from r)),
  '%already been used%', 'invitations are single-use');

select tests.login('root@platform.test', 'aal2');
select throws_like(format($$ select platform.reissue_owner_invitation(%L, 'x@test.local') $$, (select j ->> 'tenant_id' from r)),
  '%already has an active owner%', 'platform cannot add owners once the tenant has one');

-- Expiry
select tests.login('owner@btcci.test', 'aal2');
create temp table inv as select * from public.create_invitation('late@btcci.test', array['maker']);
grant select on inv to authenticated;
select tests.logout();
update public.invitations set expires_at = now() - interval '1 minute' where id = (select invitation_id from inv);
select tests.create_user('late@btcci.test');
select tests.login('late@btcci.test');
select throws_like(format('select public.accept_invitation(%L)', (select token from inv)), '%expired%', 'expired invitations are refused');

-- Platform list and overview
select tests.login('root@platform.test', 'aal2');
select is((select total_count::int from platform.list_tenants() limit 1), 1, 'platform tenant list works');
select is((select active_users::int from platform.list_tenants() limit 1), 1, 'it shows user counts, not user data');
select ok(platform.overview() ? 'tenants_by_status', 'platform overview works');

select * from finish();
rollback;
