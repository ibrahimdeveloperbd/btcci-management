-- =====================================================================
-- BTCCI — 0009 Admin helpers: export audit, staff directory visibility,
-- realtime publication, scheduled jobs (pg_cron) where available.
-- =====================================================================

-- Exports are audited (who exported what, how many rows, which format).
create or replace function public.log_export(p_entity text, p_count int, p_format text)
returns void language plpgsql security definer set search_path = public, app as $$
begin
  if not public.is_staff() then raise exception 'Permission denied' using errcode = '42501'; end if;
  perform app.audit('EXPORT', p_entity, null, jsonb_build_object('rows', p_count, 'format', p_format));
end $$;
grant execute on function public.log_export(text, int, text) to authenticated;

-- Staff can see names of other staff (approval trails, audit viewer); members cannot.
create policy profiles_staff_read_staff on public.profiles for select using (public.is_staff() and is_staff);

-- Realtime for live dashboards / member notifications (RLS still applies to subscribers).
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.notifications, public.membership_applications, public.payments;
  end if;
exception when duplicate_object then null; end $$;

-- Scheduled jobs. On Supabase enable the pg_cron extension (Dashboard → Database → Extensions) first;
-- this block is skipped if pg_cron is not installed. Times are UTC (00:05 Asia/Dhaka = 18:05 UTC previous day).
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('btcci-annual-renewals', '5 18 31 12 *',
      $cron$select public.generate_annual_renewal_invoices(extract(year from now() at time zone 'Asia/Dhaka')::int)$cron$);
  end if;
end $$;

-- Used by invite-member edge function (service role only) to resolve an existing auth user.
create or replace function public.find_auth_user_by_email(p_email text)
returns uuid language sql stable security definer set search_path = public, auth as $$
  select id from auth.users where lower(email) = lower(p_email) limit 1;
$$;
revoke execute on function public.find_auth_user_by_email(text) from public, anon, authenticated;

-- Dispatcher housekeeping: campaigns with no queued/sending messages are completed.
create or replace function public.complete_finished_campaigns()
returns int language sql security definer set search_path = public as $$
  with done as (
    update campaigns c set status = 'completed'
     where c.status in ('queued','sending')
       and not exists (select 1 from message_outbox o where o.campaign_id = c.id and o.status in ('queued','sending'))
    returning 1)
  select count(*)::int from done;
$$;
revoke execute on function public.complete_finished_campaigns() from public, anon, authenticated;

-- Stale 'sending' rows (dispatcher crashed) are re-queued after 15 minutes.
create or replace function public.requeue_stale_messages()
returns int language sql security definer set search_path = public as $$
  with x as (update message_outbox set status = 'queued' where status = 'sending' and created_at < now() - interval '15 minutes' and attempts < 5 returning 1)
  select count(*)::int from x;
$$;
revoke execute on function public.requeue_stale_messages() from public, anon, authenticated;
