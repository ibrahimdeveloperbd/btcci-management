-- =====================================================================
-- BTCCI — 0007 Storage buckets & policies
--   public-media      : public website images/files (CMS)            [public]
--   member-public     : member logos / photos shown in directory      [public]
--   member-documents  : private member docs   path: <member_id>/...   [private]
--   application-docs  : applicant uploads     path: applications/<upload_token>/... [private]
--   finance-docs      : voucher/payment evidence                      [private]
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('public-media',     'public-media',     true,  10485760, array['image/jpeg','image/png','image/webp','image/gif','application/pdf','video/mp4']),
  ('member-public',    'member-public',    true,  2097152,  array['image/jpeg','image/png','image/webp']),
  ('member-documents', 'member-documents', false, 5242880,  array['image/jpeg','image/png','application/pdf']),
  ('application-docs', 'application-docs', false, 5242880,  array['image/jpeg','image/png','application/pdf']),
  ('finance-docs',     'finance-docs',     false, 5242880,  array['image/jpeg','image/png','application/pdf'])
on conflict (id) do nothing;

-- public-media: anyone reads; CMS staff write
create policy "public media read"  on storage.objects for select using (bucket_id = 'public-media');
create policy "public media write" on storage.objects for insert with check (bucket_id = 'public-media' and public.has_permission('cms.manage'));
create policy "public media update" on storage.objects for update using (bucket_id = 'public-media' and public.has_permission('cms.manage'));
create policy "public media delete" on storage.objects for delete using (bucket_id = 'public-media' and public.has_permission('cms.manage'));

-- member-public: members upload into their own folder; staff any
create policy "member public read" on storage.objects for select using (bucket_id = 'member-public');
create policy "member public write" on storage.objects for insert with check (
  bucket_id = 'member-public' and (
    (storage.foldername(name))[1] = public.current_member_id()::text or public.has_permission('members.edit')));
create policy "member public update" on storage.objects for update using (
  bucket_id = 'member-public' and (
    (storage.foldername(name))[1] = public.current_member_id()::text or public.has_permission('members.edit')));

-- member-documents: owner + staff with members.view; never public
create policy "member docs read" on storage.objects for select using (
  bucket_id = 'member-documents' and (
    (storage.foldername(name))[1] = public.current_member_id()::text or public.has_permission('members.view')));
create policy "member docs write" on storage.objects for insert with check (
  bucket_id = 'member-documents' and (
    (storage.foldername(name))[1] = public.current_member_id()::text or public.has_permission('members.edit')));

-- application-docs: anyone may upload into applications/<uuid>/ (unguessable token, insert only,
-- no read, no overwrite). Staff with applications.view can read.
create policy "app docs upload" on storage.objects for insert with check (
  bucket_id = 'application-docs' and (storage.foldername(name))[1] = 'applications'
  and (storage.foldername(name))[2] ~ '^[0-9a-f-]{36}$');
create policy "app docs read" on storage.objects for select using (
  bucket_id = 'application-docs' and public.has_permission('applications.view'));

-- finance-docs
create policy "finance docs read" on storage.objects for select using (
  bucket_id = 'finance-docs' and (public.has_permission('vouchers.view') or public.has_permission('payments.view')));
create policy "finance docs write" on storage.objects for insert with check (
  bucket_id = 'finance-docs' and (public.has_permission('vouchers.create') or public.has_permission('payments.record')));
