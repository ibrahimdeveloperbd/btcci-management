-- =====================================================================
-- BTCCI — 0004 Communications: templates, outbox, campaigns,
-- recipient groups, in-app notifications.
-- Delivery is performed by Edge Functions (Resend / BulkSmsBD).
-- =====================================================================

create table public.message_templates (
  id          uuid primary key default gen_random_uuid(),
  code        text not null,              -- application_received, payment_received, ...
  channel     text not null check (channel in ('email','sms')),
  name        text not null,
  subject_en  text,
  subject_bn  text,
  body_en     text not null,
  body_bn     text,
  is_active   boolean not null default true,
  updated_at  timestamptz not null default now(),
  unique (code, channel)
);
create trigger trg_tpl_updated before update on public.message_templates for each row execute function app.touch_updated_at();

-- Outbox: every message to send. dedupe_key prevents duplicate sends.
create table public.message_outbox (
  id            uuid primary key default gen_random_uuid(),
  channel       text not null check (channel in ('email','sms')),
  template_code text,
  recipient     text not null,             -- e-mail or phone
  recipient_name text,
  member_id     uuid references public.members(id) on delete set null,
  campaign_id   uuid,
  subject       text,
  body          text not null,
  attachments   jsonb,                     -- [{type:'receipt', id:...}]
  dedupe_key    text not null unique,
  status        text not null default 'queued'
                check (status in ('queued','sending','accepted','delivered','failed','cancelled')),
  -- 'accepted' = provider accepted the request (NOT proof of delivery)
  attempts      int not null default 0,
  provider      text,
  provider_message_id text,
  provider_response jsonb,
  last_error    text,
  sms_segments  int,
  created_at    timestamptz not null default now(),
  sent_at       timestamptz,
  next_attempt_at timestamptz not null default now()
);
create index on public.message_outbox(status, next_attempt_at);
create index on public.message_outbox(campaign_id);

create or replace function app.render_template(tpl text, vars jsonb) returns text
language plpgsql immutable as $$
declare k text; out text := coalesce(tpl,'');
begin
  for k in select jsonb_object_keys(coalesce(vars,'{}'::jsonb)) loop
    out := replace(out, '{{' || k || '}}', coalesce(vars->>k, ''));
  end loop;
  return out;
end $$;

create or replace function app.sms_segments(body text) returns int language sql immutable as $$
  select case
    when body ~ '[^\x00-\x7F]' then greatest(1, ceil(length(body)::numeric / case when length(body) <= 70 then 70 else 67 end))::int
    else greatest(1, ceil(length(body)::numeric / case when length(body) <= 160 then 160 else 153 end))::int end;
$$;

-- Queue a templated message for each enabled channel. Silently skips missing templates.
create or replace function app.enqueue_notification(p_code text, p_entity text, p_entity_id uuid,
     p_email text, p_phone text, p_name text, p_vars jsonb, p_member uuid default null,
     p_attachments jsonb default null)
returns void language plpgsql security definer set search_path = public, app as $$
declare t message_templates; lang text := 'en'; v jsonb;
begin
  v := coalesce(p_vars,'{}'::jsonb) || jsonb_build_object('org_name', 'Bangladesh Thai Chamber of Commerce & Industry');
  for t in select * from message_templates where code = p_code and is_active loop
    if t.channel = 'email' and coalesce(p_email,'') <> '' and coalesce((public.get_setting('email_enabled','true'::jsonb))::text::boolean, true) then
      insert into message_outbox(channel, template_code, recipient, recipient_name, member_id, subject, body, attachments, dedupe_key)
      values ('email', p_code, lower(p_email), p_name, p_member,
              app.render_template(t.subject_en, v), app.render_template(t.body_en, v), p_attachments,
              p_code || ':' || p_entity || ':' || p_entity_id || ':email')
      on conflict (dedupe_key) do nothing;
    elsif t.channel = 'sms' and coalesce(p_phone,'') <> '' and coalesce((public.get_setting('sms_enabled','true'::jsonb))::text::boolean, true) then
      insert into message_outbox(channel, template_code, recipient, recipient_name, member_id, body, dedupe_key, sms_segments)
      values ('sms', p_code, p_phone, p_name, p_member, app.render_template(t.body_en, v),
              p_code || ':' || p_entity || ':' || p_entity_id || ':sms',
              app.sms_segments(app.render_template(t.body_en, v)))
      on conflict (dedupe_key) do nothing;
    end if;
  end loop;
end $$;

create or replace function app.enqueue_payment_notification(p_payment uuid) returns void
language plpgsql security definer set search_path = public, app as $$
declare p record;
begin
  select pay.id, pay.amount, pay.method, pay.payment_date, i.invoice_number, r.receipt_number, r.id receipt_id,
         m.id member_id, m.full_name, m.email, m.phone, m.membership_number, m.valid_until
    into p from payments pay join invoices i on i.id = pay.invoice_id
    join members m on m.id = pay.member_id left join receipts r on r.payment_id = pay.id
   where pay.id = p_payment;
  perform app.enqueue_notification('payment_received', 'payment', p_payment, p.email, p.phone, p.full_name,
    jsonb_build_object('name', p.full_name, 'amount', to_char(p.amount,'FM999,999,990.00'),
      'invoice_number', p.invoice_number, 'receipt_number', p.receipt_number,
      'membership_number', coalesce(p.membership_number,''), 'valid_until', coalesce(to_char(p.valid_until,'DD Mon YYYY'),''),
      'payment_date', to_char(p.payment_date,'DD Mon YYYY')),
    p.member_id, jsonb_build_array(jsonb_build_object('type','receipt','id',p.receipt_id)));
  insert into notifications(member_id, title, body, link)
  values (p.member_id, 'Payment received', 'BDT ' || to_char(p.amount,'FM999,999,990.00') || ' received. Receipt ' || p.receipt_number, '/portal/payments');
end $$;

create or replace function app.enqueue_invoice_notification(p_invoice uuid, p_code text) returns void
language plpgsql security definer set search_path = public, app as $$
declare i record;
begin
  select inv.id, inv.invoice_number, inv.total_amount, inv.due_date, m.id member_id, m.full_name, m.email, m.phone
    into i from invoices inv join members m on m.id = inv.member_id where inv.id = p_invoice;
  if i.id is null then return; end if;
  perform app.enqueue_notification(p_code, 'invoice', p_invoice, i.email, i.phone, i.full_name,
    jsonb_build_object('name', i.full_name, 'invoice_number', i.invoice_number,
      'amount', to_char(i.total_amount,'FM999,999,990.00'), 'due_date', to_char(i.due_date,'DD Mon YYYY')),
    i.member_id, jsonb_build_array(jsonb_build_object('type','invoice','id',p_invoice)));
  insert into notifications(member_id, title, body, link)
  values (i.member_id, 'New invoice ' || i.invoice_number, 'Amount BDT ' || to_char(i.total_amount,'FM999,999,990.00') || ', due ' || to_char(i.due_date,'DD Mon YYYY'), '/portal/invoices');
end $$;

-- ---------------------------------------------------------------------
-- In-app notifications (member portal)
-- ---------------------------------------------------------------------
create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  member_id  uuid references public.members(id) on delete cascade,
  user_id    uuid references auth.users(id) on delete cascade,
  title      text not null,
  body       text,
  link       text,
  read_at    timestamptz,
  created_at timestamptz not null default now(),
  check (member_id is not null or user_id is not null)
);
create index on public.notifications(member_id, created_at desc);

-- ---------------------------------------------------------------------
-- Recipient groups (exact approved labels). These are FILTERS.
-- Definitions (confirm with BTCCI):
--  All Member       – every member not Left/Archived
--  Paid Member      – current membership year fully covered (valid_until >= 31 Dec this year)
--  Due Member       – has an issued / partially paid invoice with balance
--  Collected Member – made a confirmed payment in the current calendar year
--  Unpaid Member    – current year NOT covered and no payment this year
--  Active Member    – status Active
--  Inactive Member  – status Inactive or Suspended
--  Employee         – active staff users
--  Left Member      – status Left
-- ---------------------------------------------------------------------
create table public.recipient_groups (
  code       text primary key,
  label      text not null unique,
  sort_order int not null
);

create or replace function public.recipient_group_contacts(p_group text)
returns table(member_id uuid, name text, email text, phone text)
language plpgsql stable security definer set search_path = public as $$
declare y_end date := make_date(extract(year from current_date)::int, 12, 31);
        y_start date := date_trunc('year', current_date)::date;
begin
  if not public.has_permission('communications.send') then
    raise exception 'Permission denied' using errcode = '42501';
  end if;
  if p_group = 'employee' then
    return query select null::uuid, p.full_name, p.email::text, p.phone from profiles p where p.is_staff and p.is_active;
    return;
  end if;
  return query
  select m.id, m.full_name, m.email::text, m.phone from members m
   where case p_group
     when 'all'       then m.status not in ('left','archived')
     when 'paid'      then m.status not in ('left','archived') and m.valid_until >= y_end
     when 'due'       then m.status not in ('left','archived') and exists (select 1 from invoices i where i.member_id = m.id and i.status in ('issued','partially_paid'))
     when 'collected' then exists (select 1 from payments p where p.member_id = m.id and p.status = 'confirmed' and p.payment_date >= y_start)
     when 'unpaid'    then m.status in ('active','inactive') and m.category_code <> 'honorary'
                           and (m.valid_until is null or m.valid_until < y_end)
                           and not exists (select 1 from payments p where p.member_id = m.id and p.status='confirmed' and p.payment_date >= y_start)
     when 'active'    then m.status = 'active'
     when 'inactive'  then m.status in ('inactive','suspended')
     when 'left'      then m.status = 'left'
     else false end;
end $$;

-- ---------------------------------------------------------------------
-- Campaigns
-- ---------------------------------------------------------------------
create table public.campaigns (
  id            uuid primary key default gen_random_uuid(),
  title         text not null,
  channel       text not null check (channel in ('email','sms')),
  recipient_group text not null references public.recipient_groups(code),
  subject       text,
  body          text not null,
  status        text not null default 'draft' check (status in ('draft','queued','sending','completed','cancelled')),
  recipient_count int,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  queued_at     timestamptz,
  queued_by     uuid
);
alter table public.message_outbox add constraint fk_outbox_campaign foreign key (campaign_id) references public.campaigns(id);

create or replace function public.preview_campaign(p_group text, p_channel text, p_body text)
returns jsonb language plpgsql stable security definer set search_path = public, app as $$
declare total int; reachable int;
begin
  select count(*), count(*) filter (where case when p_channel='email' then coalesce(email,'') <> '' else coalesce(phone,'') <> '' end)
    into total, reachable from public.recipient_group_contacts(p_group);
  return jsonb_build_object('total', total, 'reachable', reachable,
     'segments_per_message', case when p_channel='sms' then app.sms_segments(coalesce(p_body,'')) end,
     'estimated_segments', case when p_channel='sms' then reachable * app.sms_segments(coalesce(p_body,'')) end);
end $$;

-- Queue a campaign once (idempotent): dedupe_key campaign:<id>:<recipient>
create or replace function public.queue_campaign(p_campaign uuid)
returns int language plpgsql security definer set search_path = public, app as $$
declare c campaigns; n int;
begin
  perform app.require_permission('communications.send');
  select * into c from campaigns where id = p_campaign for update;
  if c.status <> 'draft' then raise exception 'Campaign already queued'; end if;
  insert into message_outbox(channel, recipient, recipient_name, member_id, campaign_id, subject, body, dedupe_key, sms_segments)
  select distinct on (lower(case when c.channel='email' then r.email else regexp_replace(r.phone,'\D','','g') end))
         c.channel, case when c.channel='email' then lower(r.email) else r.phone end, r.name, r.member_id, c.id,
         app.render_template(c.subject, jsonb_build_object('name', r.name)),
         app.render_template(c.body, jsonb_build_object('name', r.name)),
         'campaign:' || c.id || ':' || lower(case when c.channel='email' then r.email else regexp_replace(r.phone,'\D','','g') end),
         case when c.channel='sms' then app.sms_segments(app.render_template(c.body, jsonb_build_object('name', r.name))) end
    from public.recipient_group_contacts(c.recipient_group) r
   where case when c.channel='email' then coalesce(r.email,'') <> '' else coalesce(r.phone,'') <> '' end
  on conflict (dedupe_key) do nothing;
  get diagnostics n = row_count;
  update campaigns set status = 'queued', recipient_count = n, queued_at = now(), queued_by = auth.uid() where id = p_campaign;
  perform app.audit('CAMPAIGN_QUEUED', 'campaigns', p_campaign::text, jsonb_build_object('recipients', n, 'group', c.recipient_group));
  return n;
end $$;

-- Staff retry of a failed message (no duplicate: same row is re-queued)
create or replace function public.retry_message(p_id uuid)
returns void language plpgsql security definer set search_path = public, app as $$
begin
  perform app.require_permission('communications.send');
  update message_outbox set status = 'queued', next_attempt_at = now(), last_error = null
   where id = p_id and status = 'failed';
  if not found then raise exception 'Only failed messages can be retried'; end if;
end $$;

-- Worker claims a batch (used by the dispatch edge function with service role)
create or replace function public.claim_outbox_batch(p_limit int default 50)
returns setof public.message_outbox language sql security definer set search_path = public as $$
  update message_outbox set status = 'sending', attempts = attempts + 1
   where id in (select id from message_outbox where status = 'queued' and next_attempt_at <= now()
                order by created_at limit p_limit for update skip locked)
  returning *;
$$;
revoke execute on function public.claim_outbox_batch(int) from public, anon, authenticated;
