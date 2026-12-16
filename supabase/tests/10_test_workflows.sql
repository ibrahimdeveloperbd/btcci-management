-- =====================================================================
-- BTCCI database test suite — critical business rules, RLS and workflows.
-- Runs against a fresh database (see run.sh). Any failed assertion aborts.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

create or replace function pg_temp.act(uid uuid, r text default 'authenticated') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', r)::text, false);
  execute format('set role %I', r);
end $$;
create or replace function pg_temp.reset_act() returns void language plpgsql as $$
begin reset role; perform set_config('request.jwt.claims', '', false); end $$;
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'PASS: %', msg; end $$;
-- expect a statement to fail
create or replace function pg_temp.fails(stmt text, msg text) returns void language plpgsql as $$
begin
  begin execute stmt; exception when others then raise notice 'PASS (blocked): % — %', msg, sqlerrm; return; end;
  raise exception 'FAIL: expected error: %', msg;
end $$;
grant execute on all functions in schema pg_temp to anon, authenticated;
set client_min_messages = notice;

-- ---------------------------------------------------------------------
-- Users
-- ---------------------------------------------------------------------
insert into auth.users(id, email) values
 ('00000000-0000-0000-0000-00000000000a','admin@btcci.test'),
 ('00000000-0000-0000-0000-00000000000b','maker@btcci.test'),
 ('00000000-0000-0000-0000-00000000000c','ao@btcci.test'),
 ('00000000-0000-0000-0000-00000000000d','approver@btcci.test'),
 ('00000000-0000-0000-0000-00000000000e','cashier@btcci.test'),
 ('00000000-0000-0000-0000-00000000000f','officer@btcci.test'),
 ('00000000-0000-0000-0000-000000000101','member1@co.test'),
 ('00000000-0000-0000-0000-000000000102','member2@co.test'),
 ('00000000-0000-0000-0000-000000000103','nobody@co.test');
update profiles set is_staff = true where email like '%@btcci.test';
insert into user_roles(user_id, role_id)
select u, (select id from roles where code = r) from (values
 ('00000000-0000-0000-0000-00000000000a'::uuid,'super_admin'),('00000000-0000-0000-0000-00000000000b','maker'),
 ('00000000-0000-0000-0000-00000000000c','accounts_officer'),('00000000-0000-0000-0000-00000000000d','approver'),
 ('00000000-0000-0000-0000-00000000000e','cashier'),('00000000-0000-0000-0000-00000000000f','membership_officer')) v(u,r);

\set admin   '00000000-0000-0000-0000-00000000000a'
\set maker   '00000000-0000-0000-0000-00000000000b'
\set ao      '00000000-0000-0000-0000-00000000000c'
\set appr    '00000000-0000-0000-0000-00000000000d'
\set cashier '00000000-0000-0000-0000-00000000000e'
\set officer '00000000-0000-0000-0000-00000000000f'
\set m1user  '00000000-0000-0000-0000-000000000101'
\set m2user  '00000000-0000-0000-0000-000000000102'
\set nobody  '00000000-0000-0000-0000-000000000103'

-- ---------------------------------------------------------------------
-- 1. Public submits application (anon); Corporate & Honorary refused
-- ---------------------------------------------------------------------
select pg_temp.act(null, 'anon');
select pg_temp.fails($$select public.submit_membership_application('{"category_code":"corporate","applicant_name":"X","company_name":"Y","applicant_email":"x@y.z","applicant_phone":"017","nid_number":"1234567890"}')$$, 'Corporate category rejected');
select pg_temp.fails($$select public.submit_membership_application('{"category_code":"honorary","applicant_name":"X","company_name":"Y","applicant_email":"x@y.z","applicant_phone":"017","nid_number":"1234567890"}')$$, 'Honorary not publicly applicable');
select pg_temp.fails($$select public.submit_membership_application('{"category_code":"general","applicant_name":"X","company_name":"Y","applicant_email":"x@y.z","applicant_phone":"017","nid_number":"12"}')$$, 'Invalid NID rejected');
create temp table t_app as select public.submit_membership_application(
 '{"category_code":"general","applicant_name":"Rahim Uddin","company_name":"Siam Bangla Ltd","applicant_email":"member1@co.test","applicant_phone":"01711000001","nid_number":"1234567890123"}') r;
grant select on t_app to public;
create temp table t_app2 as select public.submit_membership_application(
 '{"category_code":"associate","applicant_name":"Karim Ahmed","company_name":"Chao Phraya Traders","applicant_email":"member2@co.test","applicant_phone":"01711000002","nid_number":"9876543210"}') r;
grant select on t_app2 to public;
select pg_temp.ok((select r->>'tracking_id' from t_app) like 'APP-%', '1. application submitted with tracking id');
select pg_temp.fails($$select count(*) from public.membership_applications$$, 'anon cannot read applications table');
select pg_temp.ok(public.track_application((select r->>'tracking_id' from t_app), 'member1@co.test')->>'status' = 'submitted', 'tracking with correct e-mail works');
select pg_temp.ok(public.track_application((select r->>'tracking_id' from t_app), 'wrong@co.test') is null, 'tracking with wrong e-mail reveals nothing');
select pg_temp.reset_act();
select pg_temp.ok((select count(*) from message_outbox where template_code='application_received') = 4, 'acknowledgement e-mail + SMS queued for each application');

-- ---------------------------------------------------------------------
-- 2/3. Review & approve → membership number
-- ---------------------------------------------------------------------
select pg_temp.act(:'m1user');
select pg_temp.fails(format('select public.approve_application(%L)', (select (r->>'id')::uuid from t_app)), 'member cannot approve applications');
select pg_temp.act(:'maker');
select pg_temp.fails(format('select public.approve_application(%L)', (select (r->>'id')::uuid from t_app)), 'maker (finance role) cannot approve applications');
select pg_temp.act(:'officer');
select public.set_application_status((select (r->>'id')::uuid from t_app), 'under_review');
select pg_temp.fails(format('select public.approve_application(%L)', (select (r->>'id')::uuid from t_app)), 'membership officer without applications.approve cannot approve');
select pg_temp.act(:'admin');
create temp table t_ap1 as select public.approve_application((select (r->>'id')::uuid from t_app), 'Welcome') r;
grant select on t_ap1 to public;
create temp table t_ap2 as select public.approve_application((select (r->>'id')::uuid from t_app2)) r;
grant select on t_ap2 to public;
select pg_temp.ok((select r->>'membership_number' from t_ap1) = 'BTCCI-0001', '3. first approval → BTCCI-0001');
select pg_temp.ok((select r->>'membership_number' from t_ap2) = 'BTCCI-0002', '3. second approval → BTCCI-0002 (shared series)');
select pg_temp.fails(format('select public.approve_application(%L)', (select (r->>'id')::uuid from t_app)), 'cannot approve twice');
select pg_temp.fails(format('update members set membership_number = %L where id = %L', 'BTCCI-0099', (select (r->>'member_id')::uuid from t_ap1)), 'direct membership-number change blocked');
select pg_temp.ok((select verification_status from members where id = (select (r->>'member_id')::uuid from t_ap1)) = 'not_submitted', 'approval does not verify profile (separate workflows)');

-- admin-created member is forced to Pending Approval without number
insert into members(category_code, status, full_name, company_name, membership_number)
values ('honorary', 'active', 'Dr. Honorary', 'Honorary Guest', 'BTCCI-0500');
select pg_temp.ok((select status::text || coalesce(membership_number,'∅') from members where company_name='Honorary Guest') = 'pending_approval∅', 'admin-created member starts Pending Approval, no number');
select pg_temp.fails($$insert into members(category_code, full_name, company_name) values ('corporate','A','B')$$, 'Corporate category cannot be stored');
select pg_temp.ok(public.approve_member((select id from members where company_name='Honorary Guest')) = 'BTCCI-0003', 'Honorary shares the sequence → BTCCI-0003');
-- number never reused after archive
select public.change_member_status((select id from members where company_name='Honorary Guest'), 'archived', 'test');
insert into members(category_code, full_name, company_name) values ('general','Temp','Temp Co');
select pg_temp.ok(public.approve_member((select id from members where company_name='Temp Co')) = 'BTCCI-0004', 'numbers are never reused');
select pg_temp.reset_act();

-- ---------------------------------------------------------------------
-- 4–7. Activation, member sees only own data
-- ---------------------------------------------------------------------
select public.link_member_user((select (r->>'member_id')::uuid from t_ap1), :'m1user') from (select pg_temp.act(:'admin')) x;
select public.link_member_user((select (r->>'member_id')::uuid from t_ap2), :'m2user');
select pg_temp.act(:'m1user');
select public.mark_member_activated();
select pg_temp.ok((select count(*) from members) = 1, '6. member sees exactly one member row (own)');
select pg_temp.ok((select company_name from members) = 'Siam Bangla Ltd', '6. it is their own record');
select pg_temp.ok((select count(*) from members where id = (select (r->>'member_id')::uuid from t_ap2)) = 0, '7. member cannot read another member by id');
select pg_temp.fails($$update members set status = 'active', valid_until = '2099-12-31'$$, 'member cannot change own status/validity');
update members set website = 'https://siambangla.test' where user_id = auth.uid();
select pg_temp.ok((select website from members) = 'https://siambangla.test', 'member can edit permitted own fields');
select pg_temp.ok((select count(*) from audit_logs) = 0, 'member cannot read audit logs');
select pg_temp.act(:'nobody');
select pg_temp.ok((select count(*) from members) = 0, 'unlinked user sees no members');
select pg_temp.ok(public.dashboard_stats() is null and (select count(*) from vouchers) = 0, 'non-staff gets no dashboard or vouchers');
select pg_temp.reset_act();

-- ---------------------------------------------------------------------
-- 8/9/10. Invoices, payment, receipts, validity, notifications
-- ---------------------------------------------------------------------
select pg_temp.act(:'officer');
create temp table t_inv1 as select public.create_member_invoice((select (r->>'member_id')::uuid from t_ap1), 1, true) id;
grant select on t_inv1 to public;
select pg_temp.ok((select total_amount from invoices where id = (select id from t_inv1)) = 50000, 'new member invoice = 35,000 registration + 15,000 annual');
select pg_temp.act(:'m2user');
select pg_temp.ok((select count(*) from invoices where id = (select id from t_inv1)) = 0, 'other member cannot see the invoice');
select pg_temp.act(:'officer');
select pg_temp.fails(format('select public.record_payment(%L, 50000, %L)', (select id from t_inv1), 'cash'), 'membership officer cannot record payments');
select pg_temp.act(:'cashier');
select pg_temp.fails(format('select public.record_payment(%L, 20000, %L)', (select id from t_inv1), 'cash'), 'partial payment blocked by policy');
select pg_temp.fails(format('select public.record_payment(%L, 50000, %L)', (select id from t_inv1), 'bank_transfer'), 'non-cash payment requires reference');
create temp table t_pay1 as select public.record_payment((select id from t_inv1), 50000, 'bank_transfer', 'TRX-001') r;
grant select on t_pay1 to public;
select pg_temp.ok((select status::text from invoices where id = (select id from t_inv1)) = 'paid', '9. invoice marked paid');
select pg_temp.ok((select r->>'receipt_number' from t_pay1) like 'MR-%', '9. money receipt generated');
select pg_temp.reset_act();
select pg_temp.ok((select valid_until from members where id = (select (r->>'member_id')::uuid from t_ap1)) = make_date(extract(year from current_date)::int,12,31), '8. validity extended to 31 Dec of paid year');
select pg_temp.ok((select registration_fee_paid from members where id = (select (r->>'member_id')::uuid from t_ap1)), 'registration fee flagged as paid');
select pg_temp.ok((select count(*) from message_outbox where template_code='payment_received') = 2, '10. payment confirmation e-mail + SMS queued');
select pg_temp.ok((select count(*) from ledger_entries where source_type='payment') >= 2, 'payment posted to ledger by head');
select pg_temp.ok((select sum(amount) from ledger_entries where source_type='payment') = 50000, 'ledger total equals payment');

-- duplicate reference rejected
select pg_temp.act(:'officer');
create temp table t_inv2 as select public.create_member_invoice((select (r->>'member_id')::uuid from t_ap1), 3, true) id;
grant select on t_inv2 to public;
select pg_temp.ok((select count(*) from invoice_items where invoice_id = (select id from t_inv2) and item_type='registration') = 0, 'registration fee never charged twice');
select pg_temp.ok((select total_amount from invoices where id = (select id from t_inv2)) = 45000, '8. 3-year advance = 3 × 15,000');
select pg_temp.ok((select array_agg(period_year order by period_year) from invoice_items where invoice_id = (select id from t_inv2))
  = array[extract(year from current_date)::int+1, extract(year from current_date)::int+2, extract(year from current_date)::int+3], 'multi-year invoice covers the next three uncovered years');
select pg_temp.act(:'cashier');
select pg_temp.fails(format('select public.record_payment(%L, 45000, %L, %L)', (select id from t_inv2), 'bank_transfer', 'TRX-001'), 'duplicate bank reference rejected');
select public.record_payment((select id from t_inv2), 45000, 'bank_transfer', 'TRX-002');
select pg_temp.reset_act();
select pg_temp.ok((select valid_until from members where id = (select (r->>'member_id')::uuid from t_ap1)) = make_date(extract(year from current_date)::int+3,12,31), '8. multi-year payment extends validity by 3 years');
-- historical invoice preserved when fee changes
update fee_schedules set effective_to = current_date - 1 where fee_type='renewal';
insert into fee_schedules(fee_type, amount, effective_from) values ('renewal', 18000, current_date - 1 + 1);
select pg_temp.ok((select total_amount from invoices where id = (select id from t_inv2)) = 45000, 'fee change does not alter historical invoices');
select pg_temp.fails(format('update invoice_items set unit_amount = 1 where invoice_id = %L', (select id from t_inv2)), 'issued invoice lines are immutable');

-- member self-service renewal
select pg_temp.act(:'m2user');
create temp table t_inv3 as select public.request_renewal_invoice(2) id;
grant select on t_inv3 to public;
select pg_temp.ok((select total_amount from invoices where id = (select id from t_inv3)) = 36000, 'member renewal uses current fee (2 × 18,000)');
select pg_temp.fails('select public.request_renewal_invoice(1)', 'only one open renewal invoice at a time');
select pg_temp.fails(format('select public.record_payment(%L, 36000, %L)', (select id from t_inv3), 'cash'), 'member cannot mark own invoice paid');
select pg_temp.reset_act();

-- ---------------------------------------------------------------------
-- 11–15. Voucher workflow with separation of duties
-- ---------------------------------------------------------------------
select pg_temp.act(:'maker');
insert into vouchers(voucher_type, head_id, amount, payee_payer, description, payment_method, status, approved_by)
values ('expense', (select id from finance_heads where code='OFF'), 25000, 'Landlord', 'Office rent December', 'cash', 'paid', :'maker');
create temp table t_v as select id from vouchers;
grant select on t_v to public;
select pg_temp.ok((select status::text || coalesce(approved_by::text,'∅') from vouchers) = 'draft∅', 'voucher insert forced to draft (status spoofing ignored)');
select public.voucher_transition((select id from t_v), 'submit');
select pg_temp.ok((select voucher_number from vouchers) like 'EV-%', '11. maker submits voucher, number assigned');
select pg_temp.fails(format('select public.voucher_transition(%L, %L)', (select id from t_v), 'review'), 'maker cannot review own voucher');
select pg_temp.fails(format('update vouchers set status = %L where id = %L', 'approved', (select id from t_v)), 'status cannot be changed by direct update');
select pg_temp.act(:'appr');
select pg_temp.fails(format('select public.voucher_transition(%L, %L)', (select id from t_v), 'approve'), 'cannot approve before review');
select pg_temp.act(:'ao');
select public.voucher_transition((select id from t_v), 'review', 'Checked');
select pg_temp.ok((select status::text from vouchers) = 'reviewed', '12. accounts officer reviewed');
select pg_temp.act(:'cashier');
select pg_temp.fails(format('select public.voucher_transition(%L, %L)', (select id from t_v), 'pay'), 'cashier cannot pay before approval');
select pg_temp.act(:'appr');
select public.voucher_transition((select id from t_v), 'approve');
select pg_temp.ok((select status::text from vouchers) = 'approved', '13. approver approved');
select pg_temp.fails(format('select public.voucher_transition(%L, %L)', (select id from t_v), 'pay'), 'approver lacks cashier permission');
select pg_temp.act(:'cashier');
select public.voucher_transition((select id from t_v), 'pay');
select pg_temp.ok((select status::text from vouchers) = 'paid', '15. cashier recorded payment');
select pg_temp.reset_act();
select pg_temp.ok((select amount from ledger_entries where source_type='voucher') = 25000, 'paid voucher posted to ledger');
select pg_temp.fails('delete from ledger_entries', 'ledger entries cannot be deleted');

-- 14. Same person (super admin holds every permission) cannot complete two stages
select pg_temp.act(:'maker');
insert into vouchers(voucher_type, head_id, amount, payee_payer, description) values ('income', (select id from finance_heads where code='ADV'), 5000, 'Sponsor', 'Ad income');
create temp table t_v2 as select id from vouchers where voucher_type='income';
grant select on t_v2 to public;
select public.voucher_transition((select id from t_v2), 'submit');
select pg_temp.act(:'admin');
select public.voucher_transition((select id from t_v2), 'review');
select pg_temp.fails(format('select public.voucher_transition(%L, %L)', (select id from t_v2), 'approve'), '14. same user cannot review AND approve (even super admin)');
select pg_temp.act(:'appr');
select public.voucher_transition((select id from t_v2), 'approve');
select pg_temp.act(:'admin');
select pg_temp.fails(format('select public.voucher_transition(%L, %L)', (select id from t_v2), 'pay'), '14. reviewer cannot also act as cashier');
select pg_temp.reset_act();

-- ---------------------------------------------------------------------
-- 16/17. CMS visibility
-- ---------------------------------------------------------------------
select pg_temp.act(:'admin');
insert into cms_posts(post_type, slug, title_en, status) values ('news','published-news','Live','published'),('news','draft-news','Draft','draft'),
  ('notice','future-notice','Future','scheduled');
update cms_posts set publish_at = now() + interval '1 day' where slug='future-notice';
insert into events(slug, title_en, starts_at, status) values ('agm', 'AGM', now() + interval '10 days', 'published');
update cms_sections set title_en = 'About Us' where section_key='about';
select pg_temp.act(null, 'anon');
select pg_temp.ok((select count(*) from cms_posts) = 1, '16/17. anon sees only published (not draft/future) news');
select pg_temp.ok((select title_en from cms_sections where section_key='about') = 'About Us', '16. homepage content managed by admin');
select pg_temp.fails($$insert into cms_posts(post_type, slug, title_en) values ('news','x','x')$$, 'anon cannot write CMS');
select pg_temp.act(:'m1user');
select pg_temp.fails($$insert into cms_posts(post_type, slug, title_en) values ('news','y','y')$$, 'member cannot write CMS');
select pg_temp.reset_act();

-- ---------------------------------------------------------------------
-- 18/19. Unauthorized access blocked
-- ---------------------------------------------------------------------
select pg_temp.act(:'m1user');
select pg_temp.fails($$select public.assign_role('00000000-0000-0000-0000-000000000101', 'super_admin')$$, 'member cannot grant roles');
select pg_temp.fails($$select public.queue_campaign(gen_random_uuid())$$, 'member cannot send campaigns');
select pg_temp.ok(public.dashboard_stats() is null, 'member gets no admin dashboard data');
select pg_temp.ok((select count(*) from vouchers) = 0, 'member cannot read vouchers');
select pg_temp.ok((select count(*) from ledger_entries) = 0, 'member cannot read ledger');
select pg_temp.act(:'maker');
select pg_temp.fails($$select public.assign_role('00000000-0000-0000-0000-00000000000b', 'approver')$$, 'staff cannot self-elevate');
select pg_temp.ok((select count(*) from members) = 0, 'maker (no members.view) cannot read members');
select pg_temp.act(null, 'anon');
select pg_temp.ok((select count(*) from public_member_directory()) = 4 - 1, 'public directory lists active numbered members');
select pg_temp.ok((select bool_and(company_email is null and company_phone is null) from public_member_directory()), 'directory hides non-configured private fields');
select pg_temp.fails($$select nid_number from members$$, 'anon has no access to members table');
select pg_temp.reset_act();

-- ---------------------------------------------------------------------
-- Renewal automation (idempotent)
-- ---------------------------------------------------------------------
select pg_temp.ok(public.generate_annual_renewal_invoices(extract(year from current_date)::int + 1) >= 1, 'renewal invoices generated for next year');
select pg_temp.ok(public.generate_annual_renewal_invoices(extract(year from current_date)::int + 1) = 0, 'renewal generation is idempotent');
select pg_temp.ok(not exists (select 1 from invoices i join members m on m.id=i.member_id where i.source='renewal_auto' and m.company_name='Siam Bangla Ltd'), 'member paid in advance is not re-invoiced');

-- ---------------------------------------------------------------------
-- Communications
-- ---------------------------------------------------------------------
select pg_temp.act(:'admin');
select pg_temp.ok((select (public.preview_campaign('paid','sms','Hello {{name}}')->>'total')::int) = 1, 'Paid Member group count');
select pg_temp.ok((select (public.preview_campaign('due','sms','x')->>'total')::int) >= 1, 'Due Member group count');
select pg_temp.ok((select (public.preview_campaign('employee','email','x')->>'total')::int) = 6, 'Employee group = staff');
insert into campaigns(title, channel, recipient_group, body) values ('Test', 'sms', 'all', 'Dear {{name}}, hello');
select pg_temp.ok(public.queue_campaign((select id from campaigns)) >= 2, 'campaign queued');
select pg_temp.fails('select public.queue_campaign((select id from campaigns))', 'campaign cannot be sent twice');
select pg_temp.ok((select array_agg(label order by sort_order) from recipient_groups) = array['All Member','Paid Member','Due Member','Collected Member','Unpaid Member','Active Member','Inactive Member','Employee','Left Member'], 'exact SMS recipient labels');
select pg_temp.reset_act();

-- ---------------------------------------------------------------------
-- 20. Import validation
-- ---------------------------------------------------------------------
select pg_temp.act(:'officer');
select pg_temp.fails($$insert into import_batches(source_file) values ('x.xlsx')$$, 'officer without imports.manage cannot import');
select pg_temp.act(:'admin');
insert into import_batches(source_file) values ('members.xlsx');
insert into import_rows(batch_id, row_number, data) select (select id from import_batches), n, d from (values
 (1, '{"full_name":"A One","company_name":"Alpha Ltd","category":"General","email":"a@alpha.test"}'::jsonb),
 (2, '{"full_name":"B Two","company_name":"Alpha Ltd","category":"General"}'),
 (3, '{"full_name":"C","company_name":"Gamma","category":"Corporate"}'),
 (4, '{"full_name":"","company_name":"Delta","category":"Associate"}'),
 (5, '{"full_name":"E","company_name":"Siam Bangla Ltd","category":"General"}'),
 (6, '{"full_name":"F","company_name":"Foxtrot","category":"Honorary","nid_number":"12"}')) v(n,d);
create temp table t_val as select public.validate_import_batch((select id from import_batches)) r;
grant select on t_val to public;
select pg_temp.ok((select (r->>'valid')::int from t_val) = 1, '20. one valid row');
select pg_temp.ok((select (r->>'duplicates')::int from t_val) = 2, '20. duplicates detected (in-batch + existing member)');
select pg_temp.ok((select (r->>'errors')::int from t_val) = 3, '20. invalid rows detected (Corporate, missing name, bad NID)');
select pg_temp.ok(public.commit_import_batch((select id from import_batches)) = 1, 'valid rows committed');
select pg_temp.ok((select membership_number is null from members where company_name='Alpha Ltd'), 'imported members wait for number reconciliation');
select pg_temp.reset_act();

-- ---------------------------------------------------------------------
-- Membership-number reconciliation (maker-checker)
-- ---------------------------------------------------------------------
select pg_temp.act(:'admin');
insert into number_reconciliations(title) values ('Initial reconciliation');
insert into number_reconciliation_items(reconciliation_id, member_id, new_number)
select (select id from number_reconciliations), id, 'BTCCI-0010' from members where company_name='Alpha Ltd';
select pg_temp.fails('select public.approve_reconciliation((select id from number_reconciliations))', 'preparer cannot approve own reconciliation');
select pg_temp.reset_act();
insert into user_roles(user_id, role_id) values (:'officer', (select id from roles where code='super_admin'));
select pg_temp.act(:'officer');
select public.approve_reconciliation((select id from number_reconciliations));
select pg_temp.ok(public.apply_reconciliation((select id from number_reconciliations)) = 1, 'reconciliation applied');
select pg_temp.ok((select membership_number from members where company_name='Alpha Ltd') = 'BTCCI-0010', 'reconciled number set');
insert into members(category_code, full_name, company_name) values ('general','Next','Next Co');
select pg_temp.ok(public.approve_member((select id from members where company_name='Next Co')) = 'BTCCI-0011', 'sequence continues after highest reconciled number');
select pg_temp.reset_act();

-- ---------------------------------------------------------------------
-- Audit
-- ---------------------------------------------------------------------
select pg_temp.ok((select count(*) from audit_logs where action='MEMBERSHIP_NUMBER_ALLOCATED') >= 5, 'number allocation audited');
select pg_temp.ok((select count(*) from audit_logs where action='PAYMENT_RECORDED') = 2, 'payments audited');
select pg_temp.ok(not exists (select 1 from audit_logs where new_data ? 'nid_number' or old_data ? 'nid_number'), 'NID never written to audit log');
select pg_temp.fails('delete from audit_logs', 'audit log is append-only');
select pg_temp.fails('update audit_logs set note = $$x$$', 'audit log cannot be edited');

-- ---------------------------------------------------------------------
-- 0009 helpers
-- ---------------------------------------------------------------------
select pg_temp.act(:'admin');
select public.log_export('members', 10, 'xlsx');
select pg_temp.ok((select count(*) from audit_logs where action = 'EXPORT') = 1, 'exports are audited');
select pg_temp.ok((select count(*) from profiles where is_staff) >= 6, 'staff can see staff names (approval trails)');
select pg_temp.act(:'m1user');
select pg_temp.fails($$select public.log_export('members', 1, 'xlsx')$$, 'members cannot log exports / are not staff');
select pg_temp.ok((select count(*) from profiles) = 1, 'member sees only own profile');
select pg_temp.fails($$select public.find_auth_user_by_email('admin@btcci.test')$$, 'auth e-mail lookup not callable by users');
select pg_temp.fails($$select public.claim_outbox_batch(10)$$, 'outbox worker not callable by users');
select pg_temp.reset_act();
update message_outbox set status = 'accepted' where campaign_id is not null;
select pg_temp.ok(public.complete_finished_campaigns() = 1, 'campaign marked completed once all messages processed');
select pg_temp.ok((select count(*) from public.claim_outbox_batch(500)) > 0, 'dispatcher can claim queued transactional messages');
select pg_temp.ok((select count(*) from public.claim_outbox_batch(500)) = 0, 'claimed messages are not claimed twice');
