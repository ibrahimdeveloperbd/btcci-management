-- =====================================================================
-- BTCCI — 0002 Membership
-- Categories, applications, members, numbering, status history,
-- documents, profile verification, reconciliation.
-- =====================================================================

-- Categories: General, Associate (public) and Honorary (invitation only).
-- Corporate is NOT a category; the check constraint blocks it permanently.
create table public.membership_categories (
  code                 text primary key check (code in ('general','associate','honorary')),
  name_en              text not null,
  name_bn              text not null,
  is_public_applicable boolean not null default false,
  sort_order           int not null default 0
);

create table public.business_sectors (
  id         uuid primary key default gen_random_uuid(),
  name_en    text not null unique,
  name_bn    text,
  is_active  boolean not null default true,
  sort_order int not null default 0
);

create type public.application_status as enum
  ('submitted','under_review','clarification_requested','approved','rejected','withdrawn');

create type public.member_status as enum
  ('pending_approval','active','inactive','suspended','left','archived');

create type public.verification_status as enum
  ('not_submitted','pending','verified','rejected');

-- ---------------------------------------------------------------------
-- Applications
-- ---------------------------------------------------------------------
create table public.membership_applications (
  id                uuid primary key default gen_random_uuid(),
  tracking_id       text not null unique,                 -- APP-2026-00001
  upload_token      uuid not null default gen_random_uuid(),-- lets applicant attach docs once
  category_code     text not null references public.membership_categories(code),
  status            public.application_status not null default 'submitted',
  -- applicant
  applicant_name    text not null,
  applicant_designation text,
  applicant_email   citext not null,
  applicant_phone   text not null,
  nid_number        text not null,                        -- applicant's own NID only
  date_of_birth     date,
  -- company
  company_name      text not null,
  company_address   text,
  business_sector_id uuid references public.business_sectors(id),
  business_type     text,
  trade_license_no  text,
  tin_no            text,
  website           text,
  company_phone     text,
  company_email     citext,
  thai_business_link text,                                -- relationship with Thailand
  remarks           text,
  -- review
  reviewer_id       uuid references auth.users(id),
  review_remarks    text,
  reviewed_at       timestamptz,
  member_id         uuid,                                 -- set on approval
  submitted_at      timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint nid_format check (nid_number ~ '^[0-9]{10}$|^[0-9]{13}$|^[0-9]{17}$')
);
create index on public.membership_applications(status);
create trigger trg_app_updated before update on public.membership_applications
  for each row execute function app.touch_updated_at();

create table public.application_documents (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.membership_applications(id) on delete cascade,
  doc_type       text not null,      -- nid, trade_license, tin, photo, company_profile, other
  storage_path   text not null,
  file_name      text,
  uploaded_at    timestamptz not null default now()
);

create table public.application_status_history (
  id             bigint generated always as identity primary key,
  application_id uuid not null references public.membership_applications(id) on delete cascade,
  from_status    public.application_status,
  to_status      public.application_status not null,
  remarks        text,
  changed_by     uuid,
  changed_at     timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Members
-- ---------------------------------------------------------------------
create table public.members (
  id                   uuid primary key default gen_random_uuid(),
  membership_number    text unique check (membership_number ~ '^BTCCI-[0-9]{4,}$'),
  category_code        text not null references public.membership_categories(code),
  status               public.member_status not null default 'pending_approval',
  verification_status  public.verification_status not null default 'not_submitted',
  user_id              uuid unique references auth.users(id) on delete set null,
  application_id       uuid references public.membership_applications(id),
  -- representative / person
  full_name            text not null,
  designation          text,
  email                citext,
  phone                text,
  nid_number           text,
  date_of_birth        date,
  photo_path           text,
  -- company
  company_name         text not null,
  company_name_bn      text,
  company_address      text,
  business_sector_id   uuid references public.business_sectors(id),
  business_type        text,
  trade_license_no     text,
  tin_no               text,
  website              text,
  company_phone        text,
  company_email        citext,
  company_description  text,
  logo_path            text,
  profile_pdf_path     text,
  -- membership lifecycle
  joined_on            date,
  valid_until          date,                -- always a 31 December
  registration_fee_paid boolean not null default false,
  show_in_directory    boolean not null default true,
  activated_at         timestamptz,
  left_on              date,
  internal_remarks     text,
  created_by           uuid references auth.users(id),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint valid_until_is_year_end check (valid_until is null or (extract(month from valid_until)=12 and extract(day from valid_until)=31))
);
create index on public.members(status);
create index on public.members(category_code);
create index members_search_idx on public.members using gin (to_tsvector('simple', coalesce(company_name,'')||' '||coalesce(full_name,'')||' '||coalesce(membership_number,'')));
create trigger trg_members_updated before update on public.members
  for each row execute function app.touch_updated_at();
create trigger trg_audit_members after insert or update or delete on public.members
  for each row execute function app.audit_row();

alter table public.membership_applications
  add constraint fk_app_member foreign key (member_id) references public.members(id);

create table public.member_status_history (
  id          bigint generated always as identity primary key,
  member_id   uuid not null references public.members(id) on delete cascade,
  kind        text not null check (kind in ('membership','verification')),
  from_value  text,
  to_value    text not null,
  remarks     text,
  changed_by  uuid,
  changed_at  timestamptz not null default now()
);
create index on public.member_status_history(member_id);

create or replace function app.track_member_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into member_status_history(member_id, kind, to_value, changed_by)
    values (new.id, 'membership', new.status::text, auth.uid());
  else
    if new.status is distinct from old.status then
      insert into member_status_history(member_id, kind, from_value, to_value, changed_by, remarks)
      values (new.id, 'membership', old.status::text, new.status::text, auth.uid(),
              current_setting('btcci.status_remarks', true));
    end if;
    if new.verification_status is distinct from old.verification_status then
      insert into member_status_history(member_id, kind, from_value, to_value, changed_by, remarks)
      values (new.id, 'verification', old.verification_status::text, new.verification_status::text,
              auth.uid(), current_setting('btcci.status_remarks', true));
    end if;
  end if;
  return new;
end $$;
create trigger trg_member_status after insert or update on public.members
  for each row execute function app.track_member_status();

-- Membership numbers may only be changed by the allocation / reconciliation functions.
create or replace function app.guard_membership_number() returns trigger
language plpgsql as $$
begin
  if new.membership_number is distinct from old.membership_number
     and coalesce(current_setting('btcci.allow_number_change', true), '') <> 'on' then
    raise exception 'Membership numbers can only be changed through the reconciliation process'
      using errcode = '42501';
  end if;
  return new;
end $$;
create trigger trg_guard_member_number before update on public.members
  for each row execute function app.guard_membership_number();

-- Members may only edit non-sensitive own fields (status/number/etc. locked).
create or replace function app.guard_member_self_update() returns trigger
language plpgsql as $$
begin
  if public.is_staff() or auth.uid() is null then return new; end if;
  if new.status is distinct from old.status
     or new.verification_status is distinct from old.verification_status
     or new.membership_number is distinct from old.membership_number
     or new.category_code is distinct from old.category_code
     or new.user_id is distinct from old.user_id
     or new.valid_until is distinct from old.valid_until
     or new.registration_fee_paid is distinct from old.registration_fee_paid
     or new.internal_remarks is distinct from old.internal_remarks
     or new.nid_number is distinct from old.nid_number
     or new.company_name is distinct from old.company_name
     or new.trade_license_no is distinct from old.trade_license_no
     or new.tin_no is distinct from old.tin_no
     or new.joined_on is distinct from old.joined_on then
    raise exception 'This field requires a verified change request' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger trg_member_self_update before update on public.members
  for each row execute function app.guard_member_self_update();

-- ---------------------------------------------------------------------
-- Membership number allocation — one shared sequence, never reused.
-- Every allocated number is recorded in a registry (unique), so even
-- deleted/retired members' numbers stay consumed.
-- ---------------------------------------------------------------------
create table public.membership_number_registry (
  number_value  int primary key,
  membership_number text not null unique,
  member_id     uuid references public.members(id) on delete set null,
  allocated_at  timestamptz not null default now(),
  allocated_by  uuid,
  source        text not null default 'allocation'   -- allocation | reconciliation | import
);

create or replace function app.allocate_membership_number(p_member uuid, p_source text default 'allocation')
returns text language plpgsql security definer set search_path = public, app as $$
declare
  n int; num text;
begin
  -- serialize allocations; the counter row is locked until commit
  n := app.next_counter('membership_number');
  -- skip anything already consumed (e.g. by reconciliation / import)
  while exists (select 1 from membership_number_registry where number_value = n) loop
    n := app.next_counter('membership_number');
  end loop;
  num := 'BTCCI-' || lpad(n::text, 4, '0');
  insert into membership_number_registry(number_value, membership_number, member_id, allocated_by, source)
  values (n, num, p_member, auth.uid(), p_source);
  perform set_config('btcci.allow_number_change', 'on', true);
  update members set membership_number = num where id = p_member;
  perform set_config('btcci.allow_number_change', 'off', true);
  perform app.audit('MEMBERSHIP_NUMBER_ALLOCATED', 'members', p_member::text, jsonb_build_object('membership_number', num));
  return num;
end $$;

-- ---------------------------------------------------------------------
-- Public application RPCs
-- ---------------------------------------------------------------------
create or replace function public.submit_membership_application(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, app as $$
declare
  v_id uuid; v_track text; v_token uuid; v_cat text := lower(p->>'category_code');
begin
  if not exists (select 1 from membership_categories where code = v_cat and is_public_applicable) then
    raise exception 'Invalid membership category' using errcode = '22023';
  end if;
  if coalesce(trim(p->>'applicant_name'),'') = '' or coalesce(trim(p->>'company_name'),'') = ''
     or coalesce(trim(p->>'applicant_email'),'') = '' or coalesce(trim(p->>'applicant_phone'),'') = '' then
    raise exception 'Required fields missing' using errcode = '22023';
  end if;
  -- simple abuse guard: max 3 open applications per e-mail
  if (select count(*) from membership_applications
      where applicant_email = (p->>'applicant_email')::citext
        and status in ('submitted','under_review','clarification_requested')) >= 3 then
    raise exception 'Too many open applications for this e-mail address' using errcode = '22023';
  end if;
  v_track := 'APP-' || to_char(now(),'YYYY') || '-' || lpad(app.next_counter('application:'||to_char(now(),'YYYY'))::text, 5, '0');
  insert into membership_applications(
    tracking_id, category_code, applicant_name, applicant_designation, applicant_email, applicant_phone,
    nid_number, date_of_birth, company_name, company_address, business_sector_id, business_type,
    trade_license_no, tin_no, website, company_phone, company_email, thai_business_link, remarks)
  values (
    v_track, v_cat, trim(p->>'applicant_name'), p->>'applicant_designation', p->>'applicant_email',
    p->>'applicant_phone', regexp_replace(p->>'nid_number','\s','','g'), nullif(p->>'date_of_birth','')::date,
    trim(p->>'company_name'), p->>'company_address', nullif(p->>'business_sector_id','')::uuid,
    p->>'business_type', p->>'trade_license_no', p->>'tin_no', p->>'website', p->>'company_phone',
    nullif(p->>'company_email',''), p->>'thai_business_link', p->>'remarks')
  returning id, upload_token into v_id, v_token;
  insert into application_status_history(application_id, to_status) values (v_id, 'submitted');
  perform app.enqueue_notification('application_received', 'application', v_id,
           p->>'applicant_email', p->>'applicant_phone', p->>'applicant_name',
           jsonb_build_object('tracking_id', v_track, 'name', p->>'applicant_name', 'company', p->>'company_name'));
  return jsonb_build_object('id', v_id, 'tracking_id', v_track, 'upload_token', v_token);
end $$;

-- Applicant attaches uploaded documents (files uploaded to applications/<upload_token>/...)
create or replace function public.attach_application_documents(p_tracking text, p_token uuid, p_docs jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare v_app uuid; d jsonb; c int := 0;
begin
  select id into v_app from membership_applications
   where tracking_id = p_tracking and upload_token = p_token
     and status in ('submitted','clarification_requested');
  if v_app is null then raise exception 'Invalid application or token' using errcode = '42501'; end if;
  for d in select * from jsonb_array_elements(p_docs) loop
    if (d->>'storage_path') not like ('applications/' || p_token::text || '/%') then
      raise exception 'Invalid document path';
    end if;
    insert into application_documents(application_id, doc_type, storage_path, file_name)
    values (v_app, coalesce(d->>'doc_type','other'), d->>'storage_path', d->>'file_name');
    c := c + 1;
  end loop;
  return c;
end $$;

-- Public tracking: needs tracking id + matching e-mail; returns status only.
create or replace function public.track_application(p_tracking text, p_email text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'tracking_id', a.tracking_id, 'status', a.status, 'category', a.category_code,
    'company_name', a.company_name, 'submitted_at', a.submitted_at, 'updated_at', a.updated_at,
    'message', case when a.status in ('clarification_requested','rejected') then a.review_remarks end,
    'history', (select jsonb_agg(jsonb_build_object('status', h.to_status, 'at', h.changed_at) order by h.changed_at)
                from application_status_history h where h.application_id = a.id))
  from membership_applications a
  where a.tracking_id = upper(trim(p_tracking)) and a.applicant_email = lower(trim(p_email))::citext;
$$;

-- ---------------------------------------------------------------------
-- Staff application workflow
-- ---------------------------------------------------------------------
create or replace function public.set_application_status(p_app uuid, p_status public.application_status, p_remarks text default null)
returns void language plpgsql security definer set search_path = public, app as $$
declare a membership_applications;
begin
  perform app.require_permission('applications.review');
  select * into a from membership_applications where id = p_app for update;
  if a.id is null then raise exception 'Application not found'; end if;
  if a.status in ('approved','rejected') then raise exception 'Application already finalised'; end if;
  if p_status = 'approved' then raise exception 'Use approve_application()'; end if;
  if p_status in ('rejected','clarification_requested') and coalesce(trim(p_remarks),'') = '' then
    raise exception 'Remarks are required';
  end if;
  if p_status = 'rejected' then perform app.require_permission('applications.approve'); end if;
  update membership_applications set status = p_status, review_remarks = coalesce(p_remarks, review_remarks),
         reviewer_id = auth.uid(), reviewed_at = now() where id = p_app;
  insert into application_status_history(application_id, from_status, to_status, remarks, changed_by)
  values (p_app, a.status, p_status, p_remarks, auth.uid());
  perform app.audit('APPLICATION_'||upper(p_status::text), 'membership_applications', p_app::text, null, p_remarks);
  perform app.enqueue_notification('application_status', 'application', p_app,
     a.applicant_email, a.applicant_phone, a.applicant_name,
     jsonb_build_object('tracking_id', a.tracking_id, 'status', replace(p_status::text,'_',' '), 'remarks', coalesce(p_remarks,'')));
end $$;

create or replace function public.approve_application(p_app uuid, p_remarks text default null, p_link_member uuid default null)
returns jsonb language plpgsql security definer set search_path = public, app as $$
declare a membership_applications; m uuid; num text;
begin
  perform app.require_permission('applications.approve');
  select * into a from membership_applications where id = p_app for update;
  if a.id is null then raise exception 'Application not found'; end if;
  if a.status in ('approved','rejected','withdrawn') then raise exception 'Application already finalised'; end if;

  if p_link_member is not null then
    m := p_link_member;
    update members set application_id = p_app where id = m;
  else
    insert into members(category_code, status, application_id, full_name, designation, email, phone,
       nid_number, date_of_birth, company_name, company_address, business_sector_id, business_type,
       trade_license_no, tin_no, website, company_phone, company_email, joined_on, created_by)
    values (a.category_code, 'active', a.id, a.applicant_name, a.applicant_designation, a.applicant_email,
       a.applicant_phone, a.nid_number, a.date_of_birth, a.company_name, a.company_address,
       a.business_sector_id, a.business_type, a.trade_license_no, a.tin_no, a.website, a.company_phone,
       a.company_email, current_date, auth.uid())
    returning id into m;
  end if;

  select membership_number into num from members where id = m;
  if num is null then num := app.allocate_membership_number(m); end if;
  update members set status = case when status = 'pending_approval' then 'active' else status end where id = m;

  update membership_applications set status = 'approved', member_id = m, reviewer_id = auth.uid(),
         reviewed_at = now(), review_remarks = coalesce(p_remarks, review_remarks) where id = p_app;
  insert into application_status_history(application_id, from_status, to_status, remarks, changed_by)
  values (p_app, a.status, 'approved', p_remarks, auth.uid());
  perform app.audit('APPLICATION_APPROVED', 'membership_applications', p_app::text,
                    jsonb_build_object('member_id', m, 'membership_number', num), p_remarks);
  perform app.enqueue_notification('application_approved', 'application', p_app,
     a.applicant_email, a.applicant_phone, a.applicant_name,
     jsonb_build_object('tracking_id', a.tracking_id, 'membership_number', num, 'name', a.applicant_name));
  return jsonb_build_object('member_id', m, 'membership_number', num);
end $$;

-- ---------------------------------------------------------------------
-- Admin-created members start as Pending Approval (no number yet)
-- ---------------------------------------------------------------------
create or replace function app.force_pending_on_staff_insert() returns trigger
language plpgsql as $$
begin
  -- direct inserts (not via approve_application/import) are always pending approval
  if coalesce(current_setting('btcci.member_insert_mode', true), '') not in ('import') and new.application_id is null then
    new.status := 'pending_approval';
    new.membership_number := null;
  end if;
  new.created_by := coalesce(new.created_by, auth.uid());
  return new;
end $$;
create trigger trg_member_insert_pending before insert on public.members
  for each row execute function app.force_pending_on_staff_insert();

create or replace function public.approve_member(p_member uuid, p_remarks text default null)
returns text language plpgsql security definer set search_path = public, app as $$
declare num text; st member_status;
begin
  perform app.require_permission('members.approve');
  select status, membership_number into st, num from members where id = p_member for update;
  if st is null then raise exception 'Member not found'; end if;
  if st <> 'pending_approval' then raise exception 'Member is not pending approval'; end if;
  if num is null then num := app.allocate_membership_number(p_member); end if;
  perform set_config('btcci.status_remarks', coalesce(p_remarks,''), true);
  update members set status = 'active', joined_on = coalesce(joined_on, current_date) where id = p_member;
  perform app.audit('MEMBER_APPROVED', 'members', p_member::text, jsonb_build_object('membership_number', num), p_remarks);
  return num;
end $$;

create or replace function public.change_member_status(p_member uuid, p_status public.member_status, p_remarks text)
returns void language plpgsql security definer set search_path = public, app as $$
declare cur member_status;
begin
  perform app.require_permission('members.status');
  if coalesce(trim(p_remarks),'') = '' then raise exception 'Remarks are required'; end if;
  select status into cur from members where id = p_member for update;
  if cur is null then raise exception 'Member not found'; end if;
  if cur = 'pending_approval' then raise exception 'Approve the member first'; end if;
  if p_status = 'pending_approval' then raise exception 'Invalid transition'; end if;
  perform set_config('btcci.status_remarks', p_remarks, true);
  update members set status = p_status,
     left_on = case when p_status = 'left' then current_date else left_on end
   where id = p_member;
end $$;

-- ---------------------------------------------------------------------
-- Member documents & profile verification (separate workflow)
-- ---------------------------------------------------------------------
create table public.member_documents (
  id           uuid primary key default gen_random_uuid(),
  member_id    uuid not null references public.members(id) on delete cascade,
  doc_type     text not null,
  storage_path text not null,
  file_name    text,
  status       public.verification_status not null default 'pending',
  review_remarks text,
  reviewed_by  uuid,
  reviewed_at  timestamptz,
  uploaded_by  uuid default auth.uid(),
  uploaded_at  timestamptz not null default now()
);
create index on public.member_documents(member_id);

create table public.profile_change_requests (
  id           uuid primary key default gen_random_uuid(),
  member_id    uuid not null references public.members(id) on delete cascade,
  changes      jsonb not null,              -- {field: new_value}
  status       public.verification_status not null default 'pending',
  review_remarks text,
  requested_by uuid default auth.uid(),
  requested_at timestamptz not null default now(),
  reviewed_by  uuid,
  reviewed_at  timestamptz
);

create or replace function public.current_member_id()
returns uuid language sql stable security definer set search_path = public as $$
  select id from members where user_id = auth.uid();
$$;

-- Member submits profile for verification
create or replace function public.submit_profile_for_verification()
returns void language plpgsql security definer set search_path = public as $$
declare m uuid := public.current_member_id();
begin
  if m is null then raise exception 'No member account' using errcode='42501'; end if;
  update members set verification_status = 'pending' where id = m and verification_status <> 'verified';
end $$;

create or replace function public.request_profile_change(p_changes jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare m uuid := public.current_member_id(); r uuid; k text;
begin
  if m is null then raise exception 'No member account' using errcode='42501'; end if;
  for k in select jsonb_object_keys(p_changes) loop
    if k not in ('company_name','trade_license_no','tin_no','nid_number','date_of_birth','company_name_bn') then
      raise exception 'Field % cannot be changed through a request', k;
    end if;
  end loop;
  insert into profile_change_requests(member_id, changes) values (m, p_changes) returning id into r;
  return r;
end $$;

create or replace function public.review_profile_change(p_req uuid, p_approve boolean, p_remarks text default null)
returns void language plpgsql security definer set search_path = public, app as $$
declare r profile_change_requests;
begin
  perform app.require_permission('members.verify');
  select * into r from profile_change_requests where id = p_req for update;
  if r.status <> 'pending' then raise exception 'Already reviewed'; end if;
  if p_approve then
    update members set
      company_name     = coalesce(r.changes->>'company_name', company_name),
      company_name_bn  = coalesce(r.changes->>'company_name_bn', company_name_bn),
      trade_license_no = coalesce(r.changes->>'trade_license_no', trade_license_no),
      tin_no           = coalesce(r.changes->>'tin_no', tin_no),
      nid_number       = coalesce(r.changes->>'nid_number', nid_number),
      date_of_birth    = coalesce((r.changes->>'date_of_birth')::date, date_of_birth)
    where id = r.member_id;
  end if;
  update profile_change_requests set status = case when p_approve then 'verified' else 'rejected' end::verification_status,
    review_remarks = p_remarks, reviewed_by = auth.uid(), reviewed_at = now() where id = p_req;
  perform app.audit(case when p_approve then 'PROFILE_CHANGE_APPROVED' else 'PROFILE_CHANGE_REJECTED' end,
                    'profile_change_requests', p_req::text, r.changes, p_remarks);
end $$;

create or replace function public.set_verification_status(p_member uuid, p_status public.verification_status, p_remarks text default null)
returns void language plpgsql security definer set search_path = public, app as $$
begin
  perform app.require_permission('members.verify');
  if p_status = 'rejected' and coalesce(trim(p_remarks),'') = '' then raise exception 'Remarks are required'; end if;
  perform set_config('btcci.status_remarks', coalesce(p_remarks,''), true);
  update members set verification_status = p_status where id = p_member;
end $$;

create or replace function public.review_member_document(p_doc uuid, p_status public.verification_status, p_remarks text default null)
returns void language plpgsql security definer set search_path = public, app as $$
begin
  perform app.require_permission('members.verify');
  update member_documents set status = p_status, review_remarks = p_remarks,
    reviewed_by = auth.uid(), reviewed_at = now() where id = p_doc;
  perform app.audit('DOCUMENT_'||upper(p_status::text), 'member_documents', p_doc::text, null, p_remarks);
end $$;

-- Link an auth user to a member (called by invite-member edge function with service role,
-- or by staff with members.activate)
create or replace function public.link_member_user(p_member uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public, app as $$
begin
  if coalesce(auth.role(),'') <> 'service_role' then perform app.require_permission('members.activate'); end if;
  if exists (select 1 from members where user_id = p_user and id <> p_member) then
    raise exception 'User already linked to another member';
  end if;
  update members set user_id = p_user where id = p_member;
  perform app.audit('MEMBER_ACCOUNT_LINKED', 'members', p_member::text, jsonb_build_object('user_id', p_user));
end $$;

-- Called by the member after first login / password set
create or replace function public.mark_member_activated()
returns void language sql security definer set search_path = public as $$
  update members set activated_at = coalesce(activated_at, now()) where user_id = auth.uid();
$$;

-- ---------------------------------------------------------------------
-- Membership-number reconciliation (controlled, reviewed, audited)
-- ---------------------------------------------------------------------
create table public.number_reconciliations (
  id           uuid primary key default gen_random_uuid(),
  title        text not null,
  status       text not null default 'draft' check (status in ('draft','approved','applied','cancelled')),
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  approved_by  uuid,
  approved_at  timestamptz,
  applied_at   timestamptz,
  notes        text
);
create table public.number_reconciliation_items (
  id                uuid primary key default gen_random_uuid(),
  reconciliation_id uuid not null references public.number_reconciliations(id) on delete cascade,
  member_id         uuid not null references public.members(id),
  old_number        text,
  new_number        text not null check (new_number ~ '^BTCCI-[0-9]{4,}$'),
  note              text,
  unique (reconciliation_id, member_id),
  unique (reconciliation_id, new_number)
);

create or replace function public.approve_reconciliation(p_id uuid)
returns void language plpgsql security definer set search_path = public, app as $$
begin
  perform app.require_permission('members.reconcile');
  if (select created_by from number_reconciliations where id = p_id) = auth.uid() then
    raise exception 'The preparer cannot approve their own reconciliation' using errcode='42501';
  end if;
  update number_reconciliations set status='approved', approved_by=auth.uid(), approved_at=now()
   where id = p_id and status='draft';
  if not found then raise exception 'Reconciliation is not in draft'; end if;
end $$;

create or replace function public.apply_reconciliation(p_id uuid)
returns int language plpgsql security definer set search_path = public, app as $$
declare it record; c int := 0; nval int;
begin
  perform app.require_permission('members.reconcile');
  if (select status from number_reconciliations where id = p_id) <> 'approved' then
    raise exception 'Reconciliation must be approved first';
  end if;
  perform pg_advisory_xact_lock(hashtext('membership_number'));
  -- conflict check: a new number must not be held by a member outside this batch
  if exists (select 1 from number_reconciliation_items i
             join members m on m.membership_number = i.new_number and m.id <> i.member_id
             where i.reconciliation_id = p_id
               and m.id not in (select member_id from number_reconciliation_items where reconciliation_id = p_id)) then
    raise exception 'A target number is already held by a member outside this reconciliation';
  end if;
  perform set_config('btcci.allow_number_change', 'on', true);
  -- record the numbers being replaced
  update number_reconciliation_items i set old_number = m.membership_number
    from members m where i.reconciliation_id = p_id and m.id = i.member_id;
  -- two-phase to avoid transient unique violations
  update members m set membership_number = null
    from number_reconciliation_items i where i.reconciliation_id = p_id and i.member_id = m.id;
  for it in select * from number_reconciliation_items where reconciliation_id = p_id loop
    update members set membership_number = it.new_number where id = it.member_id;
    nval := substring(it.new_number from 7)::int;
    insert into membership_number_registry(number_value, membership_number, member_id, allocated_by, source)
    values (nval, it.new_number, it.member_id, auth.uid(), 'reconciliation')
    on conflict (number_value) do update set member_id = excluded.member_id, source = 'reconciliation';
    c := c + 1;
  end loop;
  perform set_config('btcci.allow_number_change', 'off', true);
  -- ensure the sequence continues after the highest number in use
  update app.counters set last_value = greatest(last_value, (select max(number_value) from membership_number_registry))
   where scope = 'membership_number';
  insert into app.counters(scope, last_value)
    select 'membership_number', coalesce(max(number_value),0) from membership_number_registry
    on conflict (scope) do nothing;
  update number_reconciliations set status = 'applied', applied_at = now() where id = p_id;
  perform app.audit('NUMBER_RECONCILIATION_APPLIED', 'number_reconciliations', p_id::text, jsonb_build_object('items', c));
  return c;
end $$;
