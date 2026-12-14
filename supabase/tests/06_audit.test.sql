-- Audit logs are written by the system, append-only, and tamper-evident.
begin;
\ir helpers/test_helpers.psql
select no_plan();

create temp table t as select tests.provision('alpha') as a;
grant select on t to authenticated;
select tests.add_member((select a from t), 'admin@test.local', array['org_admin']);

select tests.login('admin@test.local', 'aal2');
select public.create_invitation('audited@test.local', array['auditor']);
select public.set_config_value('branding.primary_color', '"#18263D"');

select tests.logout();
select ok(exists (select 1 from audit.audit_logs where tenant_id = (select a from t) and action = 'invitation.created'),
  'invitation creation is audited');
select ok(exists (select 1 from audit.audit_logs where tenant_id = (select a from t) and action = 'config_values.insert'
                   and actor_user_id = tests.user_id('admin@test.local')),
  'configuration change is audited with the actor');
select ok(exists (select 1 from audit.audit_logs where tenant_id = (select a from t) and action = 'invitation.accepted'),
  'owner invitation acceptance is audited');
select ok(exists (select 1 from audit.platform_audit_logs where action = 'tenant.provisioned'),
  'provisioning is in the platform audit log');
select is((select count(*)::int from audit.audit_logs where after ? 'token_hash' or before ? 'token_hash'), 0,
  'token hashes are redacted from audit records');

select is(private.verify_audit_chain((select a from t)), null::bigint, 'the hash chain verifies');

-- Append-only, even for the owner of the table
select throws_ok($$ update audit.audit_logs set action = 'x.y.z' $$, '42501', null, 'audit rows cannot be updated (even by the table owner)');
select throws_ok($$ delete from audit.audit_logs $$, '42501', null, 'audit rows cannot be deleted (even by the table owner)');
select throws_ok($$ update audit.platform_audit_logs set action = 'x.y.z' $$, '42501', null, 'platform audit rows cannot be updated');

-- Tampering is detected if someone bypasses the trigger with superuser rights
alter table audit.audit_logs disable trigger trg_append_only;
update audit.audit_logs set after = '{"tampered": true}'
 where id = (select min(id) from audit.audit_logs where tenant_id = (select a from t)) ;
alter table audit.audit_logs enable trigger trg_append_only;
select is(private.verify_audit_chain((select a from t)),
  (select min(id) from audit.audit_logs where tenant_id = (select a from t)), 'tampering is detected at the altered row');

-- Who can read
select tests.add_member((select a from t), 'maker@test.local', array['maker']);
select tests.login('maker@test.local');
select is((select count(*)::int from public.audit_log_entries), 0, 'a maker (no audit.read) sees no audit entries');
select tests.login('admin@test.local');
select ok((select count(*) from public.audit_log_entries) > 0, 'admin with audit.read sees entries');
select is((select count(*)::int from platform.audit_log_entries), 0, 'tenant admins never see the platform audit log');

select * from finish();
rollback;
