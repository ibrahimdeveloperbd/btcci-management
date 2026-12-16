-- =====================================================================
-- BTCCI — 0006 Row Level Security
-- Default deny: RLS on every public table; access granted only below.
-- Workflow state changes go through SECURITY DEFINER RPCs that check
-- permissions themselves.
-- =====================================================================

do $$ declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
  end loop;
end $$;

-- Table privileges (RLS still applies). anon gets nothing by default.
revoke all on all tables in schema public from anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to anon, authenticated;
revoke execute on function public.claim_outbox_batch(int) from anon, authenticated;
revoke execute on all functions in schema app from public, anon, authenticated;

-- Public (anon) readable tables
grant select on public.membership_categories, public.business_sectors, public.cms_pages, public.cms_menu_items,
  public.cms_sliders, public.cms_sections, public.cms_posts, public.events, public.gallery_albums,
  public.gallery_items, public.publications, public.board_terms, public.board_positions, public.board_members,
  public.past_presidents, public.committees, public.committee_members, public.app_settings, public.recipient_groups
  to anon;
grant insert on public.contact_messages to anon;

-- ---------------------------------------------------------------------
-- Identity
-- ---------------------------------------------------------------------
create policy profiles_self_read on public.profiles for select using (id = auth.uid() or public.has_permission('users.manage') or public.has_permission('audit.view'));
create policy profiles_self_update on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());
create policy profiles_admin on public.profiles for update using (public.has_permission('users.manage')) with check (public.has_permission('users.manage'));
-- is_staff / is_active can only be changed by admins
create or replace function app.guard_profile_flags() returns trigger language plpgsql as $$
begin
  if (new.is_staff is distinct from old.is_staff or new.is_active is distinct from old.is_active)
     and not public.has_permission('users.manage') and auth.uid() is not null then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger trg_guard_profile_flags before update on public.profiles for each row execute function app.guard_profile_flags();

create policy roles_read on public.roles for select using (public.is_staff());
create policy roles_write on public.roles for all using (public.has_permission('roles.manage')) with check (public.has_permission('roles.manage'));
create policy perms_read on public.permissions for select using (public.is_staff());
create policy role_perms_read on public.role_permissions for select using (public.is_staff());
-- role_permissions/user_roles are changed only through RPCs (no write policy)
create policy user_roles_read on public.user_roles for select using (user_id = auth.uid() or public.has_permission('users.manage'));

create policy settings_public on public.app_settings for select using (is_public or public.is_staff());
create policy settings_write on public.app_settings for all using (public.has_permission('settings.manage')) with check (public.has_permission('settings.manage'));

create policy audit_read on public.audit_logs for select using (public.has_permission('audit.view'));

-- ---------------------------------------------------------------------
-- Membership
-- ---------------------------------------------------------------------
create policy cat_read on public.membership_categories for select using (true);
create policy sector_read on public.business_sectors for select using (is_active or public.is_staff());
create policy sector_write on public.business_sectors for all using (public.has_permission('settings.manage')) with check (public.has_permission('settings.manage'));

create policy apps_staff_read on public.membership_applications for select using (public.has_permission('applications.view'));
create policy appdocs_staff_read on public.application_documents for select using (public.has_permission('applications.view'));
create policy apphist_staff_read on public.application_status_history for select using (public.has_permission('applications.view'));

create policy members_staff_read on public.members for select using (public.has_permission('members.view'));
create policy members_self_read on public.members for select using (user_id = auth.uid());
create policy members_staff_insert on public.members for insert with check (public.has_permission('members.create'));
create policy members_staff_update on public.members for update using (public.has_permission('members.edit')) with check (public.has_permission('members.edit'));
create policy members_self_update on public.members for update using (user_id = auth.uid()) with check (user_id = auth.uid());
-- no delete policy: members are archived, never deleted

create policy mhist_read on public.member_status_history for select using (
  public.has_permission('members.view') or member_id = public.current_member_id());

create policy mdocs_read on public.member_documents for select using (
  public.has_permission('members.view') or member_id = public.current_member_id());
create policy mdocs_self_insert on public.member_documents for insert with check (
  member_id = public.current_member_id() and status = 'pending');
create policy mdocs_staff_insert on public.member_documents for insert with check (public.has_permission('members.edit'));
create policy mdocs_self_delete on public.member_documents for delete using (
  member_id = public.current_member_id() and status = 'pending');

create policy pcr_read on public.profile_change_requests for select using (
  public.has_permission('members.view') or member_id = public.current_member_id());

create policy registry_read on public.membership_number_registry for select using (public.has_permission('members.view'));
create policy recon_read on public.number_reconciliations for select using (public.has_permission('members.reconcile'));
create policy recon_insert on public.number_reconciliations for insert with check (public.has_permission('members.reconcile') and status = 'draft');
create policy recon_update on public.number_reconciliations for update using (public.has_permission('members.reconcile') and status = 'draft') with check (status in ('draft','cancelled'));
create policy recon_items_read on public.number_reconciliation_items for select using (public.has_permission('members.reconcile'));
create policy recon_items_write on public.number_reconciliation_items for all
  using (public.has_permission('members.reconcile') and (select status from public.number_reconciliations r where r.id = reconciliation_id) = 'draft')
  with check (public.has_permission('members.reconcile') and (select status from public.number_reconciliations r where r.id = reconciliation_id) = 'draft');

-- ---------------------------------------------------------------------
-- Finance
-- ---------------------------------------------------------------------
create policy fees_read on public.fee_schedules for select using (true);
create policy fees_write on public.fee_schedules for all using (public.has_permission('fees.configure')) with check (public.has_permission('fees.configure'));
create policy disc_read on public.fee_discounts for select using (public.is_staff());
create policy disc_write on public.fee_discounts for all using (public.has_permission('fees.configure')) with check (public.has_permission('fees.configure'));
grant select on public.fee_schedules to anon;

create policy heads_read on public.finance_heads for select using (public.is_staff());
create policy heads_write on public.finance_heads for all using (public.has_permission('finance.configure')) with check (public.has_permission('finance.configure'));
create policy accts_read on public.finance_accounts for select using (public.is_staff());
create policy accts_write on public.finance_accounts for all using (public.has_permission('finance.configure')) with check (public.has_permission('finance.configure'));

create policy inv_staff_read on public.invoices for select using (public.has_permission('invoices.view'));
create policy inv_self_read on public.invoices for select using (member_id = public.current_member_id());
create policy invitems_read on public.invoice_items for select using (
  public.has_permission('invoices.view') or exists (select 1 from public.invoices i where i.id = invoice_id and i.member_id = public.current_member_id()));

create policy pay_staff_read on public.payments for select using (public.has_permission('payments.view'));
create policy pay_self_read on public.payments for select using (member_id = public.current_member_id());
create policy rcpt_staff_read on public.receipts for select using (public.has_permission('payments.view'));
create policy rcpt_self_read on public.receipts for select using (member_id = public.current_member_id());

create policy ledger_read on public.ledger_entries for select using (public.has_permission('reports.finance'));

create policy vouchers_read on public.vouchers for select using (public.has_permission('vouchers.view'));
create policy vouchers_insert on public.vouchers for insert with check (public.has_permission('vouchers.create'));
create policy vouchers_update on public.vouchers for update using (public.has_permission('vouchers.create') and maker_id = auth.uid()) with check (maker_id = auth.uid());
create policy vactions_read on public.voucher_actions for select using (public.has_permission('vouchers.view'));
create policy vatt_read on public.voucher_attachments for select using (public.has_permission('vouchers.view'));
create policy vatt_insert on public.voucher_attachments for insert with check (
  public.has_permission('vouchers.create') and exists (select 1 from public.vouchers v where v.id = voucher_id and v.maker_id = auth.uid() and v.status in ('draft','returned')));

-- ---------------------------------------------------------------------
-- Communications
-- ---------------------------------------------------------------------
create policy tpl_read on public.message_templates for select using (public.has_permission('communications.view'));
create policy tpl_write on public.message_templates for all using (public.has_permission('communications.templates')) with check (public.has_permission('communications.templates'));
create policy outbox_read on public.message_outbox for select using (public.has_permission('communications.view'));
create policy rgroups_read on public.recipient_groups for select using (true);
create policy camp_read on public.campaigns for select using (public.has_permission('communications.view'));
create policy camp_insert on public.campaigns for insert with check (public.has_permission('communications.send') and status = 'draft');
create policy camp_update on public.campaigns for update using (public.has_permission('communications.send') and status = 'draft') with check (status in ('draft','cancelled'));

create policy notif_read on public.notifications for select using (member_id = public.current_member_id() or user_id = auth.uid());
create policy notif_update on public.notifications for update using (member_id = public.current_member_id() or user_id = auth.uid())
  with check (member_id = public.current_member_id() or user_id = auth.uid());

-- ---------------------------------------------------------------------
-- CMS (public sees only live content; staff with cms.manage see all)
-- ---------------------------------------------------------------------
do $$ declare t text;
begin
  foreach t in array array['cms_pages','cms_sliders','cms_posts','events','gallery_albums','publications'] loop
    execute format('create policy %1$s_public on public.%1$I for select using (app.is_live(status, publish_at) or public.has_permission(''cms.manage''))', t);
    execute format('create policy %1$s_write on public.%1$I for all using (public.has_permission(''cms.manage'')) with check (public.has_permission(''cms.manage''))', t);
  end loop;
end $$;
grant execute on function app.is_live(public.publish_status, timestamptz) to anon, authenticated;
grant usage on schema app to anon, authenticated;

create policy menu_public on public.cms_menu_items for select using (is_active or public.has_permission('cms.manage'));
create policy menu_write on public.cms_menu_items for all using (public.has_permission('cms.manage')) with check (public.has_permission('cms.manage'));
create policy sections_public on public.cms_sections for select using (is_visible or public.has_permission('cms.manage'));
create policy sections_write on public.cms_sections for all using (public.has_permission('cms.manage')) with check (public.has_permission('cms.manage'));
create policy gitems_public on public.gallery_items for select using (
  exists (select 1 from public.gallery_albums a where a.id = album_id and (app.is_live(a.status, a.publish_at) or public.has_permission('cms.manage'))));
create policy gitems_write on public.gallery_items for all using (public.has_permission('cms.manage')) with check (public.has_permission('cms.manage'));

create policy evreg_read on public.event_registrations for select using (public.has_permission('events.manage') or member_id = public.current_member_id());
create policy evreg_self_cancel on public.event_registrations for update using (member_id = public.current_member_id()) with check (member_id = public.current_member_id() and status in ('registered','cancelled'));
create policy evreg_staff on public.event_registrations for all using (public.has_permission('events.manage')) with check (public.has_permission('events.manage'));

create policy contact_insert on public.contact_messages for insert with check (status = 'new');
create policy contact_read on public.contact_messages for select using (public.has_permission('cms.manage'));
create policy contact_update on public.contact_messages for update using (public.has_permission('cms.manage'));

-- Governance
do $$ declare t text;
begin
  foreach t in array array['board_terms','board_positions','board_members','past_presidents','committees','committee_members'] loop
    execute format('create policy %1$s_public on public.%1$I for select using (true)', t);
    execute format('create policy %1$s_write on public.%1$I for all using (public.has_permission(''governance.manage'')) with check (public.has_permission(''governance.manage''))', t);
  end loop;
end $$;

-- Imports
create policy ib_read on public.import_batches for select using (public.has_permission('imports.manage'));
create policy ib_insert on public.import_batches for insert with check (public.has_permission('imports.manage') and status = 'staged');
create policy ib_update on public.import_batches for update using (public.has_permission('imports.manage') and status in ('staged','validated')) with check (status in ('staged','cancelled','validated'));
create policy ir_read on public.import_rows for select using (public.has_permission('imports.manage'));
create policy ir_insert on public.import_rows for insert with check (
  public.has_permission('imports.manage') and (select status from public.import_batches b where b.id = batch_id) = 'staged');

-- ---------------------------------------------------------------------
-- Column protection: never let anon/authenticated read NID through
-- the public directory — handled by RPC. Members' NID only visible to
-- staff with members.view and to the member themselves (row policies).
-- ---------------------------------------------------------------------
