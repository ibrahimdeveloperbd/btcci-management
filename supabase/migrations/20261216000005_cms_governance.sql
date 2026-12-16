-- =====================================================================
-- BTCCI — 0005 Website CMS, events, publications, gallery, governance,
-- imports, public directory.
-- =====================================================================

create type public.publish_status as enum ('draft','published','scheduled','archived');

create or replace function app.is_live(s public.publish_status, at timestamptz) returns boolean
language sql stable as $$
  select (s = 'published' and (at is null or at <= now())) or (s = 'scheduled' and at is not null and at <= now());
$$;

-- Pages ------------------------------------------------------------------
create table public.cms_pages (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title_en    text not null,
  title_bn    text,
  body_en     text,
  body_bn     text,
  hero_image  text,
  seo_description text,
  status      public.publish_status not null default 'draft',
  publish_at  timestamptz,
  sort_order  int not null default 0,
  updated_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Menus ------------------------------------------------------------------
create table public.cms_menu_items (
  id          uuid primary key default gen_random_uuid(),
  menu        text not null default 'main' check (menu in ('main','footer','quick')),
  parent_id   uuid references public.cms_menu_items(id) on delete cascade,
  label_en    text not null,
  label_bn    text,
  url         text not null,
  sort_order  int not null default 0,
  is_active   boolean not null default true,
  open_new_tab boolean not null default false
);

-- Hero slider --------------------------------------------------------------
create table public.cms_sliders (
  id          uuid primary key default gen_random_uuid(),
  title_en    text not null,
  title_bn    text,
  subtitle_en text,
  subtitle_bn text,
  image_url   text not null,
  cta_label_en text,
  cta_label_bn text,
  cta_url     text,
  sort_order  int not null default 0,
  status      public.publish_status not null default 'draft',
  publish_at  timestamptz
);

-- Homepage sections (focus areas, about, benefits, CTA blocks…)
create table public.cms_sections (
  id          uuid primary key default gen_random_uuid(),
  section_key text not null unique,     -- focus_areas, about, benefits, leadership_cta, membership_cta
  title_en    text not null,
  title_bn    text,
  body_en     text,
  body_bn     text,
  items       jsonb not null default '[]'::jsonb,   -- [{title_en,title_bn,text_en,text_bn,icon}]
  image_url   text,
  sort_order  int not null default 0,
  is_visible  boolean not null default true
);

-- News & notices ------------------------------------------------------------
create table public.cms_posts (
  id          uuid primary key default gen_random_uuid(),
  post_type   text not null check (post_type in ('news','notice','press_release')),
  slug        text not null unique,
  title_en    text not null,
  title_bn    text,
  excerpt_en  text,
  excerpt_bn  text,
  body_en     text,
  body_bn     text,
  cover_image text,
  attachment_url text,
  is_featured boolean not null default false,
  status      public.publish_status not null default 'draft',
  publish_at  timestamptz,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index on public.cms_posts(post_type, publish_at desc);

-- Events ---------------------------------------------------------------------
create table public.events (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique,
  title_en     text not null,
  title_bn     text,
  description_en text,
  description_bn text,
  venue        text,
  starts_at    timestamptz not null,
  ends_at      timestamptz,
  cover_image  text,
  registration_enabled boolean not null default false,
  registration_deadline timestamptz,
  capacity     int,
  members_only boolean not null default false,
  status       public.publish_status not null default 'draft',
  publish_at   timestamptz,
  created_at   timestamptz not null default now()
);

create table public.event_registrations (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events(id) on delete cascade,
  member_id   uuid references public.members(id) on delete cascade,
  name        text not null,
  email       citext,
  phone       text,
  attendees   int not null default 1 check (attendees between 1 and 10),
  status      text not null default 'registered' check (status in ('registered','cancelled','attended')),
  created_at  timestamptz not null default now(),
  unique (event_id, member_id)
);

create or replace function public.register_for_event(p_event uuid, p_attendees int default 1)
returns uuid language plpgsql security definer set search_path = public as $$
declare e events; m members; r uuid; taken int;
begin
  select * into m from members where user_id = auth.uid();
  if m.id is null then raise exception 'Member login required' using errcode='42501'; end if;
  if m.status <> 'active' then raise exception 'Only active members can register'; end if;
  select * into e from events where id = p_event for update;
  if e.id is null or not app.is_live(e.status, e.publish_at) or not e.registration_enabled then
    raise exception 'Registration is not open for this event';
  end if;
  if e.registration_deadline is not null and now() > e.registration_deadline then raise exception 'Registration deadline has passed'; end if;
  select coalesce(sum(attendees),0) into taken from event_registrations where event_id = p_event and status = 'registered';
  if e.capacity is not null and taken + p_attendees > e.capacity then raise exception 'Event is full'; end if;
  insert into event_registrations(event_id, member_id, name, email, phone, attendees)
  values (p_event, m.id, m.full_name, m.email, m.phone, p_attendees)
  on conflict (event_id, member_id) do update set status = 'registered', attendees = excluded.attendees
  returning id into r;
  return r;
end $$;

-- Gallery ---------------------------------------------------------------------
create table public.gallery_albums (
  id          uuid primary key default gen_random_uuid(),
  title_en    text not null,
  title_bn    text,
  description text,
  cover_image text,
  event_date  date,
  sort_order  int not null default 0,
  status      public.publish_status not null default 'draft',
  publish_at  timestamptz,
  created_at  timestamptz not null default now()
);
create table public.gallery_items (
  id          uuid primary key default gen_random_uuid(),
  album_id    uuid not null references public.gallery_albums(id) on delete cascade,
  media_type  text not null check (media_type in ('photo','video')),
  url         text not null,       -- storage public URL or YouTube URL
  caption_en  text,
  caption_bn  text,
  sort_order  int not null default 0
);

-- Publications ------------------------------------------------------------------
create table public.publications (
  id          uuid primary key default gen_random_uuid(),
  category    text not null check (category in ('annual_report','newsletter','research','press_release','directory','other')),
  title_en    text not null,
  title_bn    text,
  description text,
  file_url    text not null,
  cover_image text,
  published_on date,
  status      public.publish_status not null default 'draft',
  publish_at  timestamptz,
  created_at  timestamptz not null default now()
);

-- Contact messages from the public website
create table public.contact_messages (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  email       citext not null,
  phone       text,
  subject     text,
  message     text not null check (length(message) <= 5000),
  status      text not null default 'new' check (status in ('new','read','closed')),
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Governance: board terms, positions, members; committees
-- (separate from member import)
-- ---------------------------------------------------------------------
create table public.board_terms (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,            -- e.g. "Board of Directors 2025–2027"
  start_year  int not null,
  end_year    int,
  is_current  boolean not null default false,
  sort_order  int not null default 0
);
create unique index one_current_board on public.board_terms(is_current) where is_current;

create table public.board_positions (
  id          uuid primary key default gen_random_uuid(),
  name_en     text not null unique,
  name_bn     text,
  rank        int not null default 100   -- display order (President = 1)
);

create table public.board_members (
  id          uuid primary key default gen_random_uuid(),
  term_id     uuid not null references public.board_terms(id) on delete cascade,
  position_id uuid not null references public.board_positions(id),
  member_id   uuid references public.members(id) on delete set null,
  person_name text not null,
  company     text,
  photo_url   text,
  bio_en      text,
  bio_bn      text,
  sort_order  int not null default 0
);

create table public.past_presidents (
  id          uuid primary key default gen_random_uuid(),
  person_name text not null,
  company     text,
  from_year   int not null,
  to_year     int,
  photo_url   text,
  sort_order  int not null default 0
);

create table public.committees (
  id          uuid primary key default gen_random_uuid(),
  name_en     text not null,
  name_bn     text,
  description text,
  term_label  text,
  is_active   boolean not null default true,
  sort_order  int not null default 0
);
create table public.committee_members (
  id           uuid primary key default gen_random_uuid(),
  committee_id uuid not null references public.committees(id) on delete cascade,
  member_id    uuid references public.members(id) on delete set null,
  person_name  text not null,
  role         text not null default 'Member',   -- Chairman, Co-Chairman, Member…
  company      text,
  sort_order   int not null default 0
);

-- ---------------------------------------------------------------------
-- Public member directory (privacy-filtered; fields configurable)
-- app_settings.directory_fields = ["company_name","membership_number",...]
-- ---------------------------------------------------------------------
create or replace function public.public_member_directory(p_search text default null, p_category text default null,
     p_sector uuid default null, p_limit int default 24, p_offset int default 0)
returns table(id uuid, membership_number text, company_name text, representative text, designation text,
              category_code text, sector text, website text, company_email text, company_phone text,
              company_address text, logo_path text, valid_until date, total_count bigint)
language sql stable security definer set search_path = public as $$
  with f as (select coalesce(public.get_setting('directory_fields'),
               '["membership_number","company_name","representative","designation","category_code","sector","website","logo_path"]'::jsonb) v)
  select m.id,
    case when f.v ? 'membership_number' then m.membership_number end,
    m.company_name,
    case when f.v ? 'representative' then m.full_name end,
    case when f.v ? 'designation' then m.designation end,
    case when f.v ? 'category_code' then m.category_code end,
    case when f.v ? 'sector' then s.name_en end,
    case when f.v ? 'website' then m.website end,
    case when f.v ? 'company_email' then m.company_email::text end,
    case when f.v ? 'company_phone' then m.company_phone end,
    case when f.v ? 'company_address' then m.company_address end,
    case when f.v ? 'logo_path' then m.logo_path end,
    case when f.v ? 'valid_until' then m.valid_until end,
    count(*) over ()
  from members m cross join f left join business_sectors s on s.id = m.business_sector_id
  where m.status = 'active' and m.show_in_directory and m.membership_number is not null
    and (p_category is null or m.category_code = p_category)
    and (p_sector is null or m.business_sector_id = p_sector)
    and (p_search is null or p_search = '' or m.company_name ilike '%'||p_search||'%'
         or m.full_name ilike '%'||p_search||'%' or m.membership_number ilike '%'||p_search||'%')
  order by m.membership_number
  limit least(p_limit, 100) offset p_offset;
$$;

-- ---------------------------------------------------------------------
-- Imports (dry-run → review → commit) — staged rows with validation
-- ---------------------------------------------------------------------
create table public.import_batches (
  id           uuid primary key default gen_random_uuid(),
  source_file  text not null,
  import_type  text not null default 'members' check (import_type in ('members')),
  status       text not null default 'staged' check (status in ('staged','validated','committed','rolled_back','cancelled')),
  total_rows   int not null default 0,
  valid_rows   int not null default 0,
  error_rows   int not null default 0,
  duplicate_rows int not null default 0,
  notes        text,
  imported_by  uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  validated_at timestamptz,
  committed_at timestamptz,
  committed_by uuid
);
create table public.import_rows (
  id          bigint generated always as identity primary key,
  batch_id    uuid not null references public.import_batches(id) on delete cascade,
  row_number  int not null,
  data        jsonb not null,
  outcome     text not null default 'pending' check (outcome in ('pending','valid','error','duplicate','imported','skipped')),
  messages    text[] not null default '{}',
  member_id   uuid references public.members(id)
);
create index on public.import_rows(batch_id);

-- Expected row keys: full_name, company_name, category (General/Associate/Honorary), email, phone,
-- designation, company_address, website, sector, nid_number, joined_on, valid_until_year, source_number
create or replace function public.validate_import_batch(p_batch uuid)
returns jsonb language plpgsql security definer set search_path = public, app as $$
declare r import_rows; msgs text[]; cat text; v_outcome text; tot int; v int; e int; d int;
begin
  perform app.require_permission('imports.manage');
  for r in select * from import_rows where batch_id = p_batch order by row_number loop
    msgs := '{}'; v_outcome := 'valid';
    cat := lower(trim(coalesce(r.data->>'category','')));
    if coalesce(trim(r.data->>'company_name'),'') = '' then msgs := array_append(msgs, 'Missing company_name'::text); end if;
    if coalesce(trim(r.data->>'full_name'),'') = '' then msgs := array_append(msgs, 'Missing full_name'::text); end if;
    if cat = 'corporate' then msgs := array_append(msgs, 'Corporate is not a membership category'::text);
    elsif cat not in ('general','associate','honorary') then msgs := array_append(msgs, 'Invalid category: ' || coalesce(r.data->>'category','(blank)')); end if;
    if coalesce(r.data->>'email','') <> '' and (r.data->>'email') !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then msgs := array_append(msgs, 'Invalid email'::text); end if;
    if coalesce(r.data->>'nid_number','') <> '' and regexp_replace(r.data->>'nid_number','\s','','g') !~ '^[0-9]{10}$|^[0-9]{13}$|^[0-9]{17}$' then msgs := array_append(msgs, 'Invalid NID'::text); end if;
    if coalesce(r.data->>'valid_until_year','') <> '' and (r.data->>'valid_until_year') !~ '^(19|20)[0-9]{2}$' then msgs := array_append(msgs, 'Invalid valid_until_year'::text); end if;
    if array_length(msgs,1) > 0 then v_outcome := 'error'; end if;
    -- duplicates: inside batch and against existing members
    if v_outcome = 'valid' and (
       exists (select 1 from import_rows o where o.batch_id = p_batch and o.row_number < r.row_number and (
                 lower(trim(o.data->>'company_name')) = lower(trim(r.data->>'company_name'))
              or (coalesce(o.data->>'email','') <> '' and lower(o.data->>'email') = lower(r.data->>'email'))))
       or exists (select 1 from members m where lower(m.company_name) = lower(trim(r.data->>'company_name'))
              or (coalesce(r.data->>'email','') <> '' and m.email = (r.data->>'email')::citext))) then
      v_outcome := 'duplicate'; msgs := array_append(msgs, 'Possible duplicate (same company name or e-mail)'::text);
    end if;
    update import_rows set outcome = v_outcome, messages = msgs where id = r.id;
  end loop;
  select count(*), count(*) filter (where o.outcome='valid'), count(*) filter (where o.outcome='error'), count(*) filter (where o.outcome='duplicate')
    into tot, v, e, d from import_rows o where batch_id = p_batch;
  update import_batches set status='validated', total_rows=tot, valid_rows=v, error_rows=e, duplicate_rows=d, validated_at=now() where id = p_batch;
  return jsonb_build_object('total', tot, 'valid', v, 'errors', e, 'duplicates', d);
end $$;

-- Commit valid rows. Imported members do NOT receive membership numbers here;
-- numbers are assigned through an approved reconciliation (source numbers are known to be wrong).
create or replace function public.commit_import_batch(p_batch uuid)
returns int language plpgsql security definer set search_path = public, app as $$
declare r import_rows; mid uuid; c int := 0; b import_batches; yr int;
begin
  perform app.require_permission('imports.manage');
  select * into b from import_batches where id = p_batch for update;
  if b.status <> 'validated' then raise exception 'Batch must be validated first'; end if;
  if b.imported_by = auth.uid() and not public.is_super_admin() then
    raise exception 'A different authorised user must commit the import' using errcode='42501';
  end if;
  perform set_config('btcci.member_insert_mode', 'import', true);
  for r in select * from import_rows where batch_id = p_batch and outcome = 'valid' order by row_number loop
    yr := nullif(r.data->>'valid_until_year','')::int;
    insert into members(category_code, status, full_name, designation, email, phone, nid_number, company_name,
       company_address, website, business_sector_id, joined_on, valid_until, registration_fee_paid, internal_remarks)
    values (lower(trim(r.data->>'category')), 'active', trim(r.data->>'full_name'), r.data->>'designation',
       nullif(r.data->>'email',''), r.data->>'phone', nullif(regexp_replace(coalesce(r.data->>'nid_number',''),'\s','','g'),''),
       trim(r.data->>'company_name'), r.data->>'company_address', r.data->>'website',
       (select id from business_sectors where lower(name_en) = lower(trim(r.data->>'sector'))),
       nullif(r.data->>'joined_on','')::date, case when yr is not null then make_date(yr,12,31) end, true,
       'Imported batch ' || p_batch || ' row ' || r.row_number || coalesce(' — source no. ' || (r.data->>'source_number'), ''))
    returning id into mid;
    update import_rows set outcome = 'imported', member_id = mid where id = r.id;
    c := c + 1;
  end loop;
  perform set_config('btcci.member_insert_mode', '', true);
  update import_batches set status='committed', committed_at=now(), committed_by=auth.uid() where id = p_batch;
  perform app.audit('IMPORT_COMMITTED', 'import_batches', p_batch::text, jsonb_build_object('rows', c));
  return c;
end $$;

create or replace function public.rollback_import_batch(p_batch uuid)
returns int language plpgsql security definer set search_path = public, app as $$
declare c int;
begin
  perform app.require_permission('imports.manage');
  if (select status from import_batches where id = p_batch) <> 'committed' then raise exception 'Batch is not committed'; end if;
  if exists (select 1 from invoices i join import_rows r on r.member_id = i.member_id where r.batch_id = p_batch)
     or exists (select 1 from members m join import_rows r on r.member_id = m.id where r.batch_id = p_batch and (m.membership_number is not null or m.user_id is not null)) then
    raise exception 'Imported members already have numbers, invoices or accounts; rollback is no longer safe';
  end if;
  update members set status = 'archived' where id in (select member_id from import_rows where batch_id = p_batch);
  get diagnostics c = row_count;
  update import_rows set outcome = 'skipped' where batch_id = p_batch and outcome = 'imported';
  update import_batches set status = 'rolled_back' where id = p_batch;
  perform app.audit('IMPORT_ROLLED_BACK', 'import_batches', p_batch::text, jsonb_build_object('rows', c));
  return c;
end $$;
