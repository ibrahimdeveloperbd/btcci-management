-- =====================================================================
-- BTCCI — 0003 Fees, invoices, payments, receipts, vouchers, ledger
-- Currency: BDT. Amounts numeric(14,2).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Fee schedules (configurable, effective-dated)
-- ---------------------------------------------------------------------
create table public.fee_schedules (
  id             uuid primary key default gen_random_uuid(),
  fee_type       text not null check (fee_type in ('registration','renewal')),
  category_code  text references public.membership_categories(code),   -- null = all categories
  amount         numeric(14,2) not null check (amount >= 0),
  effective_from date not null,
  effective_to   date,
  description    text,
  is_active      boolean not null default true,
  created_by     uuid default auth.uid(),
  created_at     timestamptz not null default now(),
  check (effective_to is null or effective_to >= effective_from)
);
create trigger trg_audit_fees after insert or update or delete on public.fee_schedules
  for each row execute function app.audit_row();

-- Discounts / offers (e.g. exhibition offers), applied as negative invoice lines
create table public.fee_discounts (
  id             uuid primary key default gen_random_uuid(),
  name           text not null,
  applies_to     text not null check (applies_to in ('registration','renewal','any')),
  discount_type  text not null check (discount_type in ('percent','fixed')),
  value          numeric(14,2) not null check (value >= 0),
  valid_from     date not null,
  valid_to       date,
  min_years      int not null default 1,     -- e.g. offer for 3+ years advance
  is_active      boolean not null default true,
  created_at     timestamptz not null default now()
);
create trigger trg_audit_discounts after insert or update or delete on public.fee_discounts
  for each row execute function app.audit_row();

create or replace function public.fee_amount(p_type text, p_category text, p_on date default current_date)
returns numeric language sql stable security definer set search_path = public as $$
  select amount from fee_schedules
   where fee_type = p_type and is_active
     and (category_code = p_category or category_code is null)
     and effective_from <= p_on and (effective_to is null or effective_to >= p_on)
   order by (category_code is null), effective_from desc
   limit 1;
$$;

-- ---------------------------------------------------------------------
-- Income / expense heads & accounts (configurable — not hard-coded)
-- ---------------------------------------------------------------------
create table public.finance_heads (
  id         uuid primary key default gen_random_uuid(),
  head_type  text not null check (head_type in ('income','expense')),
  code       text not null,
  name_en    text not null,
  name_bn    text,
  system_key text unique,          -- links fixed flows, e.g. 'registration_fee', 'subscription_fee'
  is_active  boolean not null default true,
  sort_order int not null default 0,
  unique (head_type, code)
);

create table public.finance_accounts (
  id           uuid primary key default gen_random_uuid(),
  name         text not null unique,
  account_type text not null check (account_type in ('cash','bank','mobile_banking')),
  bank_name    text,
  account_no   text,
  opening_balance numeric(14,2) not null default 0,
  is_active    boolean not null default true
);

-- ---------------------------------------------------------------------
-- Invoices
-- ---------------------------------------------------------------------
create type public.invoice_status as enum ('draft','issued','partially_paid','paid','cancelled');

create table public.invoices (
  id             uuid primary key default gen_random_uuid(),
  invoice_number text not null unique,
  member_id      uuid not null references public.members(id),
  issue_date     date not null default current_date,
  due_date       date not null,
  currency       text not null default 'BDT' check (currency = 'BDT'),
  status         public.invoice_status not null default 'issued',
  total_amount   numeric(14,2) not null default 0,
  paid_amount    numeric(14,2) not null default 0,
  notes          text,
  snapshot       jsonb,           -- member + fee rules at issue time
  source         text not null default 'manual' check (source in ('manual','registration','renewal_auto','renewal_member','import')),
  created_by     uuid default auth.uid(),
  created_at     timestamptz not null default now(),
  cancelled_reason text
);
create index on public.invoices(member_id);
create index on public.invoices(status);
create trigger trg_audit_invoices after insert or update or delete on public.invoices
  for each row execute function app.audit_row();

create table public.invoice_items (
  id           uuid primary key default gen_random_uuid(),
  invoice_id   uuid not null references public.invoices(id) on delete cascade,
  item_type    text not null check (item_type in ('registration','renewal','discount','adjustment','other')),
  description  text not null,
  period_year  int,                 -- membership year covered (renewal items)
  quantity     numeric(10,2) not null default 1,
  unit_amount  numeric(14,2) not null,
  amount       numeric(14,2) generated always as (round(quantity * unit_amount, 2)) stored,
  head_id      uuid references public.finance_heads(id)
);
create unique index invoice_items_one_renewal_per_year
  on public.invoice_items(invoice_id, period_year) where item_type = 'renewal';

-- Historical amounts are frozen: items cannot be edited once the invoice is issued.
create or replace function app.guard_invoice_items() returns trigger
language plpgsql as $$
declare st invoice_status;
begin
  select status into st from invoices where id = coalesce(new.invoice_id, old.invoice_id);
  if st is not null and st <> 'draft' and coalesce(current_setting('btcci.invoice_build', true),'') <> 'on' then
    raise exception 'Issued invoices cannot be modified; cancel and re-issue instead';
  end if;
  return coalesce(new, old);
end $$;
create trigger trg_guard_invoice_items before insert or update or delete on public.invoice_items
  for each row execute function app.guard_invoice_items();

create or replace function app.next_doc_number(prefix text) returns text
language sql security definer set search_path = app, public as $$
  select prefix || '-' || to_char(now(),'YYYY') || '-' ||
         lpad(app.next_counter(lower(prefix)||':'||to_char(now(),'YYYY'))::text, 5, '0');
$$;

-- Years already covered or already invoiced (and not cancelled) for a member
create or replace function app.member_next_uncovered_year(p_member uuid) returns int
language sql stable security definer set search_path = public as $$
  select greatest(
    extract(year from current_date)::int,
    coalesce(extract(year from (select valid_until from members where id = p_member))::int + 1, 0),
    coalesce((select max(ii.period_year) + 1 from invoice_items ii join invoices i on i.id = ii.invoice_id
              where i.member_id = p_member and i.status <> 'cancelled' and ii.item_type = 'renewal'), 0)
  );
$$;

-- Build an invoice. include_registration is ignored if the member already paid it
-- (or has an open registration invoice). Returns invoice id.
create or replace function app.build_member_invoice(p_member uuid, p_years int, p_include_registration boolean,
                                                    p_source text, p_due_days int default 30, p_notes text default null,
                                                    p_start_year int default null)
returns uuid language plpgsql security definer set search_path = public, app as $$
declare
  m members; inv uuid; y0 int; y int; amt numeric; reg numeric; total numeric := 0;
  d record; disc numeric; base_reg numeric := 0; base_ren numeric := 0;
  reg_head uuid := (select id from finance_heads where system_key = 'registration_fee');
  sub_head uuid := (select id from finance_heads where system_key = 'subscription_fee');
begin
  select * into m from members where id = p_member;
  if m.id is null then raise exception 'Member not found'; end if;
  if m.status in ('left','archived') then raise exception 'Member is not eligible for invoicing'; end if;
  if m.category_code = 'honorary' and p_source <> 'manual' then
    raise exception 'Honorary members are not invoiced automatically';
  end if;
  if p_years < 0 or p_years > 10 then raise exception 'Years must be between 0 and 10'; end if;

  if p_include_registration and (m.registration_fee_paid or exists (
       select 1 from invoice_items ii join invoices i on i.id = ii.invoice_id
       where i.member_id = p_member and ii.item_type = 'registration' and i.status <> 'cancelled')) then
    p_include_registration := false;  -- registration is charged only once
  end if;
  if not p_include_registration and p_years = 0 then raise exception 'Nothing to invoice'; end if;

  insert into invoices(invoice_number, member_id, due_date, status, source, notes, snapshot)
  values (app.next_doc_number('INV'), p_member, current_date + p_due_days, 'draft', p_source, p_notes,
          jsonb_build_object('member', jsonb_build_object('name', m.full_name, 'company', m.company_name,
               'membership_number', m.membership_number, 'category', m.category_code,
               'address', m.company_address, 'email', m.email, 'phone', m.phone),
               'generated_at', now()))
  returning id into inv;

  if p_include_registration then
    reg := public.fee_amount('registration', m.category_code);
    if reg is null then raise exception 'No active registration fee configured'; end if;
    insert into invoice_items(invoice_id, item_type, description, unit_amount, head_id)
    values (inv, 'registration', 'Registration Fee (one-time)', reg, reg_head);
    base_reg := reg;
  end if;

  y0 := coalesce(p_start_year, app.member_next_uncovered_year(p_member));
  for y in y0 .. y0 + p_years - 1 loop
    -- fee in force on the invoice date, or on 1 Jan of a future year if a change is already scheduled
    amt := public.fee_amount('renewal', m.category_code, greatest(current_date, make_date(y,1,1)));
    if amt is null then amt := public.fee_amount('renewal', m.category_code); end if;
    if amt is null then raise exception 'No active renewal fee configured'; end if;
    insert into invoice_items(invoice_id, item_type, description, period_year, unit_amount, head_id)
    values (inv, 'renewal', 'Annual Membership Fee ' || y || ' (1 Jan – 31 Dec ' || y || ')', y, amt, sub_head);
    base_ren := base_ren + amt;
  end loop;

  -- best active discount per applicable scope
  for d in select * from fee_discounts where is_active and valid_from <= current_date
             and (valid_to is null or valid_to >= current_date) and p_years >= min_years loop
    disc := 0;
    if d.applies_to in ('registration','any') and base_reg > 0 then
      disc := disc + case when d.discount_type='percent' then round(base_reg*d.value/100,2) else least(d.value, base_reg) end;
    end if;
    if d.applies_to in ('renewal','any') and base_ren > 0 then
      disc := disc + case when d.discount_type='percent' then round(base_ren*d.value/100,2) else least(d.value, base_ren) end;
    end if;
    if disc > 0 then
      insert into invoice_items(invoice_id, item_type, description, unit_amount)
      values (inv, 'discount', 'Discount: ' || d.name, -disc);
    end if;
  end loop;

  select coalesce(sum(amount),0) into total from invoice_items where invoice_id = inv;
  update invoices set total_amount = greatest(total,0), status = 'issued',
    snapshot = snapshot || jsonb_build_object('items', (select jsonb_agg(to_jsonb(ii) - 'invoice_id') from invoice_items ii where ii.invoice_id = inv))
   where id = inv;
  return inv;
end $$;

-- Staff: create invoice for a member
create or replace function public.create_member_invoice(p_member uuid, p_years int, p_include_registration boolean default false,
                                                        p_due_days int default 30, p_notes text default null)
returns uuid language plpgsql security definer set search_path = public, app as $$
declare inv uuid;
begin
  perform app.require_permission('invoices.create');
  inv := app.build_member_invoice(p_member, p_years, p_include_registration, 'manual', p_due_days, p_notes);
  perform app.enqueue_invoice_notification(inv, 'invoice_issued');
  return inv;
end $$;

-- Member: request renewal invoice for N years (own record only)
create or replace function public.request_renewal_invoice(p_years int)
returns uuid language plpgsql security definer set search_path = public, app as $$
declare m uuid := public.current_member_id(); inv uuid;
begin
  if m is null then raise exception 'No member account' using errcode = '42501'; end if;
  if p_years < 1 or p_years > 5 then raise exception 'Choose between 1 and 5 years'; end if;
  if exists (select 1 from invoices where member_id = m and status in ('issued','partially_paid') and source in ('renewal_member','renewal_auto')) then
    raise exception 'You already have an unpaid renewal invoice';
  end if;
  inv := app.build_member_invoice(m, p_years, false, 'renewal_member');
  return inv;
end $$;

-- Staff: cancel (never delete) an unpaid invoice
create or replace function public.cancel_invoice(p_invoice uuid, p_reason text)
returns void language plpgsql security definer set search_path = public, app as $$
begin
  perform app.require_permission('invoices.cancel');
  if coalesce(trim(p_reason),'') = '' then raise exception 'Reason required'; end if;
  update invoices set status = 'cancelled', cancelled_reason = p_reason
   where id = p_invoice and status in ('draft','issued') and paid_amount = 0;
  if not found then raise exception 'Only unpaid invoices can be cancelled'; end if;
end $$;

-- ---------------------------------------------------------------------
-- Automated annual renewal invoices (run on 1 January by scheduler)
-- Idempotent: skips members already covered/invoiced for the year.
-- ---------------------------------------------------------------------
create or replace function public.generate_annual_renewal_invoices(p_year int default extract(year from current_date)::int)
returns int language plpgsql security definer set search_path = public, app as $$
declare r record; c int := 0;
begin
  if coalesce(auth.role(),'') <> 'service_role' and coalesce(session_user::text,'') not in ('postgres','supabase_admin') then
    perform app.require_permission('invoices.create');
  end if;
  for r in
    select m.id from members m
    where m.status in ('active','inactive') and m.category_code <> 'honorary'
      and m.membership_number is not null
      and (m.valid_until is null or extract(year from m.valid_until) < p_year)
      and not exists (select 1 from invoice_items ii join invoices i on i.id = ii.invoice_id
                      where i.member_id = m.id and i.status <> 'cancelled'
                        and ii.item_type = 'renewal' and ii.period_year = p_year)
  loop
    -- Only the target year is invoiced; earlier-year arrears stay on their own invoices
    -- (or are invoiced manually) so historical invoices remain intact.
    perform app.enqueue_invoice_notification(
      app.build_member_invoice(r.id, 1, false, 'renewal_auto', 60, 'Annual renewal ' || p_year, p_year),
      'renewal_invoice');
    c := c + 1;
  end loop;
  perform app.audit('RENEWAL_INVOICES_GENERATED', 'invoices', p_year::text, jsonb_build_object('count', c));
  return c;
end $$;

-- ---------------------------------------------------------------------
-- Payments & receipts
-- ---------------------------------------------------------------------
create type public.payment_status as enum ('confirmed','reversed');

create table public.payments (
  id             uuid primary key default gen_random_uuid(),
  invoice_id     uuid not null references public.invoices(id),
  member_id      uuid not null references public.members(id),
  amount         numeric(14,2) not null check (amount > 0),
  method         text not null check (method in ('cash','bank_transfer','cheque','bkash','nagad','rocket','card','other')),
  account_id     uuid references public.finance_accounts(id),
  reference_no   text,
  payment_date   date not null default current_date,
  evidence_path  text,
  status         public.payment_status not null default 'confirmed',
  received_by    uuid not null default auth.uid(),
  remarks        text,
  reversed_by    uuid,
  reversed_at    timestamptz,
  reversal_reason text,
  created_at     timestamptz not null default now()
);
create index on public.payments(member_id);
create unique index payments_unique_reference on public.payments(method, reference_no)
  where reference_no is not null and status = 'confirmed' and method <> 'cash';
create trigger trg_audit_payments after insert or update or delete on public.payments
  for each row execute function app.audit_row();

create table public.receipts (
  id             uuid primary key default gen_random_uuid(),
  receipt_number text not null unique,
  payment_id     uuid not null unique references public.payments(id),
  member_id      uuid not null references public.members(id),
  amount         numeric(14,2) not null,
  issued_at      timestamptz not null default now(),
  snapshot       jsonb not null
);

-- Ledger (authoritative for financial reports)
create table public.ledger_entries (
  id           bigint generated always as identity primary key,
  entry_date   date not null,
  head_id      uuid references public.finance_heads(id),
  account_id   uuid references public.finance_accounts(id),
  direction    text not null check (direction in ('in','out')),
  amount       numeric(14,2) not null,     -- negative for reversals
  source_type  text not null check (source_type in ('payment','voucher','payment_reversal','voucher_reversal')),
  source_id    uuid not null,
  description  text,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now()
);
create index on public.ledger_entries(entry_date);
create or replace function app.block_ledger_mutation() returns trigger language plpgsql as $$
begin raise exception 'Ledger entries are immutable; post a reversal instead'; end $$;
create trigger trg_ledger_immutable before update or delete on public.ledger_entries
  for each row execute function app.block_ledger_mutation();

-- Apply paid renewal years to member validity
create or replace function app.apply_invoice_coverage(p_invoice uuid) returns void
language plpgsql security definer set search_path = public as $$
declare mx int; has_reg boolean; mid uuid;
begin
  select member_id into mid from invoices where id = p_invoice;
  select max(period_year), bool_or(item_type='registration') into mx, has_reg
    from invoice_items where invoice_id = p_invoice;
  update members set
    valid_until = case when mx is null then valid_until else greatest(coalesce(valid_until, make_date(mx,12,31)), make_date(mx,12,31)) end,
    registration_fee_paid = registration_fee_paid or coalesce(has_reg,false)
  where id = mid;
end $$;

create or replace function public.record_payment(p_invoice uuid, p_amount numeric, p_method text,
   p_reference text default null, p_payment_date date default current_date, p_account uuid default null,
   p_remarks text default null, p_evidence text default null)
returns jsonb language plpgsql security definer set search_path = public, app as $$
declare
  inv invoices; pay uuid; rc text; rec uuid; outstanding numeric; allow_partial boolean;
  inc_head uuid; it record; remaining numeric; share numeric;
begin
  perform app.require_permission('payments.record');
  select * into inv from invoices where id = p_invoice for update;
  if inv.id is null then raise exception 'Invoice not found'; end if;
  if inv.status not in ('issued','partially_paid') then raise exception 'Invoice is not payable (status %)', inv.status; end if;
  outstanding := inv.total_amount - inv.paid_amount;
  allow_partial := coalesce((public.get_setting('allow_partial_payments','false'::jsonb))::text::boolean, false);
  if p_amount > outstanding then raise exception 'Amount exceeds outstanding balance (%)', outstanding; end if;
  if p_amount < outstanding and not allow_partial then
    raise exception 'Partial payments are disabled by policy; outstanding is %', outstanding;
  end if;
  if p_method <> 'cash' and coalesce(trim(p_reference),'') = '' then
    raise exception 'Reference number is required for non-cash payments';
  end if;

  insert into payments(invoice_id, member_id, amount, method, account_id, reference_no, payment_date, remarks, evidence_path)
  values (p_invoice, inv.member_id, p_amount, p_method, p_account, nullif(trim(p_reference),''), p_payment_date, p_remarks, p_evidence)
  returning id into pay;

  update invoices set paid_amount = paid_amount + p_amount,
    status = case when paid_amount + p_amount >= total_amount then 'paid' else 'partially_paid' end::invoice_status
   where id = p_invoice;

  if inv.paid_amount + p_amount >= inv.total_amount then
    perform app.apply_invoice_coverage(p_invoice);
  end if;

  -- ledger: split by invoice line heads proportionally (discounts reduce subscription head)
  remaining := p_amount;
  for it in select head_id, sum(amount) amt from invoice_items where invoice_id = p_invoice and amount > 0 group by head_id loop
    share := round(p_amount * it.amt / nullif((select sum(amount) from invoice_items where invoice_id = p_invoice and amount > 0),0), 2);
    share := least(share, remaining);
    remaining := remaining - share;
    insert into ledger_entries(entry_date, head_id, account_id, direction, amount, source_type, source_id, description)
    values (p_payment_date, it.head_id, p_account, 'in', share, 'payment', pay, 'Payment for ' || inv.invoice_number);
  end loop;
  if remaining <> 0 then
    insert into ledger_entries(entry_date, head_id, account_id, direction, amount, source_type, source_id, description)
    values (p_payment_date, (select id from finance_heads where system_key='subscription_fee'), p_account, 'in', remaining, 'payment', pay, 'Rounding ' || inv.invoice_number);
  end if;

  rc := app.next_doc_number('MR');
  insert into receipts(receipt_number, payment_id, member_id, amount, snapshot)
  values (rc, pay, inv.member_id, p_amount, jsonb_build_object(
     'invoice_number', inv.invoice_number, 'member', inv.snapshot->'member', 'method', p_method,
     'reference_no', p_reference, 'payment_date', p_payment_date,
     'received_by', (select full_name from profiles where id = auth.uid()),
     'items', inv.snapshot->'items', 'invoice_total', inv.total_amount,
     'balance_after', outstanding - p_amount))
  returning id into rec;

  perform app.audit('PAYMENT_RECORDED', 'payments', pay::text, jsonb_build_object('invoice', inv.invoice_number, 'amount', p_amount, 'receipt', rc));
  perform app.enqueue_payment_notification(pay);
  return jsonb_build_object('payment_id', pay, 'receipt_id', rec, 'receipt_number', rc);
end $$;

create or replace function public.reverse_payment(p_payment uuid, p_reason text)
returns void language plpgsql security definer set search_path = public, app as $$
declare p payments;
begin
  perform app.require_permission('payments.reverse');
  if coalesce(trim(p_reason),'') = '' then raise exception 'Reason required'; end if;
  select * into p from payments where id = p_payment for update;
  if p.status <> 'confirmed' then raise exception 'Payment already reversed'; end if;
  if p.received_by = auth.uid() then raise exception 'The receiver cannot reverse their own payment' using errcode='42501'; end if;
  update payments set status='reversed', reversed_by=auth.uid(), reversed_at=now(), reversal_reason=p_reason where id = p_payment;
  update invoices set paid_amount = paid_amount - p.amount,
     status = case when paid_amount - p.amount <= 0 then 'issued' else 'partially_paid' end::invoice_status
   where id = p.invoice_id;
  insert into ledger_entries(entry_date, head_id, account_id, direction, amount, source_type, source_id, description)
  select current_date, head_id, account_id, 'in', -amount, 'payment_reversal', p_payment, 'Reversal: ' || p_reason
    from ledger_entries where source_type='payment' and source_id = p_payment;
  -- note: member validity is NOT automatically rolled back; staff must review (audited)
  perform app.audit('PAYMENT_REVERSED', 'payments', p_payment::text, null, p_reason);
end $$;

-- ---------------------------------------------------------------------
-- Vouchers: Maker → Accounts Officer → Approver → Cashier
-- Separation of duties enforced here.
-- ---------------------------------------------------------------------
create type public.voucher_status as enum
  ('draft','submitted','reviewed','approved','returned','rejected','paid','cancelled','reversed');

create table public.vouchers (
  id            uuid primary key default gen_random_uuid(),
  voucher_number text unique,
  voucher_type  text not null check (voucher_type in ('income','expense')),
  head_id       uuid not null references public.finance_heads(id),
  account_id    uuid references public.finance_accounts(id),
  amount        numeric(14,2) not null check (amount > 0),
  voucher_date  date not null default current_date,
  payee_payer   text not null,
  description   text not null,
  payment_method text check (payment_method in ('cash','bank_transfer','cheque','bkash','nagad','rocket','card','other')),
  reference_no  text,
  status        public.voucher_status not null default 'draft',
  maker_id      uuid not null default auth.uid(),
  reviewed_by   uuid, reviewed_at timestamptz,
  approved_by   uuid, approved_at timestamptz,
  paid_by       uuid, paid_at timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index on public.vouchers(status);
create trigger trg_vouchers_updated before update on public.vouchers for each row execute function app.touch_updated_at();
create trigger trg_audit_vouchers after insert or update or delete on public.vouchers
  for each row execute function app.audit_row();

create table public.voucher_actions (
  id          bigint generated always as identity primary key,
  voucher_id  uuid not null references public.vouchers(id) on delete cascade,
  action      text not null,       -- submit, review, approve, pay, return, reject, cancel, reverse
  from_status public.voucher_status,
  to_status   public.voucher_status not null,
  actor_id    uuid not null,
  comment     text,
  acted_at    timestamptz not null default now()
);

create table public.voucher_attachments (
  id          uuid primary key default gen_random_uuid(),
  voucher_id  uuid not null references public.vouchers(id) on delete cascade,
  storage_path text not null,
  file_name   text,
  uploaded_by uuid default auth.uid(),
  uploaded_at timestamptz not null default now()
);

-- Only drafts/returned vouchers may be edited directly, and only by the maker.
create or replace function app.guard_voucher_update() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('btcci.voucher_transition', true),'') = 'on' then return new; end if;
  if old.status not in ('draft','returned') then
    raise exception 'Voucher can only be edited in draft/returned state';
  end if;
  if new.status is distinct from old.status or new.maker_id is distinct from old.maker_id
     or new.reviewed_by is distinct from old.reviewed_by or new.approved_by is distinct from old.approved_by
     or new.paid_by is distinct from old.paid_by or new.voucher_number is distinct from old.voucher_number then
    raise exception 'Use the voucher workflow functions to change status';
  end if;
  if old.maker_id <> auth.uid() then raise exception 'Only the maker can edit this voucher'; end if;
  return new;
end $$;
create trigger trg_guard_voucher before update on public.vouchers
  for each row execute function app.guard_voucher_update();

create or replace function app.force_voucher_insert() returns trigger
language plpgsql as $$
begin
  new.status := 'draft'; new.maker_id := auth.uid();
  new.reviewed_by := null; new.approved_by := null; new.paid_by := null; new.voucher_number := null;
  return new;
end $$;
create trigger trg_voucher_insert before insert on public.vouchers
  for each row execute function app.force_voucher_insert();

create or replace function public.voucher_transition(p_voucher uuid, p_action text, p_comment text default null)
returns public.voucher_status language plpgsql security definer set search_path = public, app as $$
declare v vouchers; nxt voucher_status; me uuid := auth.uid();
begin
  select * into v from vouchers where id = p_voucher for update;
  if v.id is null then raise exception 'Voucher not found'; end if;

  case p_action
    when 'submit' then
      perform app.require_permission('vouchers.create');
      if v.maker_id <> me then raise exception 'Only the maker can submit'; end if;
      if v.status not in ('draft','returned') then raise exception 'Cannot submit from %', v.status; end if;
      nxt := 'submitted';
    when 'review' then
      perform app.require_permission('vouchers.review');
      if v.status <> 'submitted' then raise exception 'Voucher is not awaiting review'; end if;
      nxt := 'reviewed';
    when 'approve' then
      perform app.require_permission('vouchers.approve');
      if v.status <> 'reviewed' then raise exception 'Voucher must be reviewed before approval'; end if;
      nxt := 'approved';
    when 'pay' then
      perform app.require_permission('vouchers.pay');
      if v.status <> 'approved' then raise exception 'Voucher must be approved before payment'; end if;
      nxt := 'paid';
    when 'return' then
      if v.status = 'submitted' then perform app.require_permission('vouchers.review');
      elsif v.status = 'reviewed' then perform app.require_permission('vouchers.approve');
      else raise exception 'Cannot return from %', v.status; end if;
      if coalesce(trim(p_comment),'') = '' then raise exception 'Comment required'; end if;
      nxt := 'returned';
    when 'reject' then
      if v.status = 'submitted' then perform app.require_permission('vouchers.review');
      elsif v.status = 'reviewed' then perform app.require_permission('vouchers.approve');
      else raise exception 'Cannot reject from %', v.status; end if;
      if coalesce(trim(p_comment),'') = '' then raise exception 'Comment required'; end if;
      nxt := 'rejected';
    when 'cancel' then
      if v.maker_id <> me then raise exception 'Only the maker can cancel'; end if;
      if v.status not in ('draft','returned') then raise exception 'Only drafts can be cancelled'; end if;
      nxt := 'cancelled';
    else raise exception 'Unknown action %', p_action;
  end case;

  -- SEPARATION OF DUTIES: a person may act at only one stage of the same voucher.
  if p_action in ('review','approve','pay','return','reject') then
    if me = v.maker_id or me in (v.reviewed_by, v.approved_by) then
      raise exception 'Separation of duties: you already acted on this voucher at another stage'
        using errcode = '42501';
    end if;
  end if;

  perform set_config('btcci.voucher_transition', 'on', true);
  update vouchers set status = nxt,
    voucher_number = case when p_action='submit' and voucher_number is null
                          then app.next_doc_number(case when v.voucher_type='income' then 'IV' else 'EV' end)
                          else voucher_number end,
    reviewed_by = case when p_action='review' then me when p_action='submit' then null else reviewed_by end,
    reviewed_at = case when p_action='review' then now() when p_action='submit' then null else reviewed_at end,
    approved_by = case when p_action='approve' then me when p_action='submit' then null else approved_by end,
    approved_at = case when p_action='approve' then now() when p_action='submit' then null else approved_at end,
    paid_by = case when p_action='pay' then me else paid_by end,
    paid_at = case when p_action='pay' then now() else paid_at end
  where id = p_voucher;
  perform set_config('btcci.voucher_transition', 'off', true);

  insert into voucher_actions(voucher_id, action, from_status, to_status, actor_id, comment)
  values (p_voucher, p_action, v.status, nxt, me, p_comment);

  if nxt = 'paid' then  -- post to ledger
    insert into ledger_entries(entry_date, head_id, account_id, direction, amount, source_type, source_id, description)
    values (current_date, v.head_id, v.account_id, case when v.voucher_type='income' then 'in' else 'out' end,
            v.amount, 'voucher', p_voucher, v.description);
  end if;
  return nxt;
end $$;

create or replace function public.reverse_voucher(p_voucher uuid, p_reason text)
returns void language plpgsql security definer set search_path = public, app as $$
declare v vouchers;
begin
  perform app.require_permission('vouchers.reverse');
  if coalesce(trim(p_reason),'') = '' then raise exception 'Reason required'; end if;
  select * into v from vouchers where id = p_voucher for update;
  if v.status <> 'paid' then raise exception 'Only posted (paid) vouchers can be reversed'; end if;
  perform set_config('btcci.voucher_transition', 'on', true);
  update vouchers set status = 'reversed' where id = p_voucher;
  perform set_config('btcci.voucher_transition', 'off', true);
  insert into voucher_actions(voucher_id, action, from_status, to_status, actor_id, comment)
  values (p_voucher, 'reverse', 'paid', 'reversed', auth.uid(), p_reason);
  insert into ledger_entries(entry_date, head_id, account_id, direction, amount, source_type, source_id, description)
  values (current_date, v.head_id, v.account_id, case when v.voucher_type='income' then 'in' else 'out' end,
          -v.amount, 'voucher_reversal', p_voucher, 'Reversal: ' || p_reason);
end $$;

-- ---------------------------------------------------------------------
-- Reporting helpers
-- ---------------------------------------------------------------------
create or replace function public.finance_summary(p_from date, p_to date)
returns table(head_id uuid, head_name text, direction text, total numeric)
language sql stable security definer set search_path = public as $$
  select l.head_id, coalesce(h.name_en,'(Unassigned)'), l.direction, sum(l.amount)
    from ledger_entries l left join finance_heads h on h.id = l.head_id
   where public.has_permission('reports.finance') and l.entry_date between p_from and p_to
   group by 1,2,3 order by 3,2;
$$;

create or replace function public.dashboard_stats()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when not public.is_staff() then null else jsonb_build_object(
    'members_total',   (select count(*) from members where status not in ('archived')),
    'members_active',  (select count(*) from members where status = 'active'),
    'members_inactive',(select count(*) from members where status in ('inactive','suspended')),
    'members_left',    (select count(*) from members where status = 'left'),
    'members_pending', (select count(*) from members where status = 'pending_approval'),
    'by_category',     (select jsonb_object_agg(category_code, c) from (select category_code, count(*) c from members where status not in ('archived','left') group by 1) x),
    'applications_open',(select count(*) from membership_applications where status in ('submitted','under_review','clarification_requested')),
    'renewals_due',    (select count(*) from members where status in ('active','inactive') and category_code <> 'honorary'
                          and (valid_until is null or valid_until < make_date(extract(year from current_date)::int,12,31))),
    'verification_pending', (select count(*) from members where verification_status = 'pending'),
    'outstanding',     (select coalesce(sum(total_amount - paid_amount),0) from invoices where status in ('issued','partially_paid')),
    'income_ytd',      case when public.has_permission('reports.finance') then (select coalesce(sum(amount),0) from ledger_entries where direction='in' and entry_date >= date_trunc('year', current_date)) end,
    'expense_ytd',     case when public.has_permission('reports.finance') then (select coalesce(sum(amount),0) from ledger_entries where direction='out' and entry_date >= date_trunc('year', current_date)) end,
    'vouchers_pending',(select count(*) from vouchers where status in ('submitted','reviewed','approved')),
    'monthly',         case when public.has_permission('reports.finance') then (select jsonb_agg(x order by x.month) from (
                          select to_char(date_trunc('month', entry_date),'YYYY-MM') as month,
                                 sum(amount) filter (where direction='in') as income,
                                 sum(amount) filter (where direction='out') as expense
                            from ledger_entries where entry_date >= date_trunc('month', current_date) - interval '11 months'
                           group by 1) x) end
  ) end;
$$;
