# Deployment Guide — cPanel (frontend) + Supabase (backend)

## 1. Supabase project

1. Create a Supabase project (region close to Bangladesh, e.g. Singapore). Create **separate projects for staging and production**.
2. Install the Supabase CLI, then from the repository root:
   ```bash
   supabase login
   supabase link --project-ref <project-ref>
   supabase db push            # applies supabase/migrations/*.sql in order
   ```
3. Dashboard → Database → Extensions: enable **pg_cron** (and **pg_net** if you schedule the dispatcher from the database). Then re-run migration 9's cron block, or run in the SQL editor:
   ```sql
   select cron.schedule('btcci-annual-renewals', '5 18 31 12 *',
     $$select public.generate_annual_renewal_invoices(extract(year from now() at time zone 'Asia/Dhaka')::int)$$);
   ```
4. Authentication → URL configuration: Site URL `https://btcci.org.bd`; add redirect `https://btcci.org.bd/set-password`. Authentication → Providers: e-mail on, **disable public sign-ups** (accounts are created only through invitations). Optionally set Supabase Auth SMTP to Resend so invite/reset e-mails come from your domain.
5. Storage buckets are created by migration 7.

## 2. Edge Functions & secrets

```bash
cp supabase/functions/_shared/.env.example supabase/functions/_shared/.env   # fill in — never commit
supabase secrets set --env-file supabase/functions/_shared/.env
supabase functions deploy invite-member admin-users dispatch-messages annual-renewals
```

| Secret | Purpose |
|---|---|
| `SITE_URL` | Base URL for activation/reset links |
| `ALLOWED_ORIGINS` | CORS allow-list (comma separated) |
| `RESEND_API_KEY`, `EMAIL_FROM` | Resend e-mail (verify the sending domain in Resend first) |
| `BULKSMSBD_API_KEY`, `BULKSMSBD_SENDER_ID` | BulkSmsBD SMS |
| `CRON_SECRET` | Shared secret for scheduled calls |

**Schedule the message dispatcher** every 2 minutes (pg_cron + pg_net, or any external cron):
```sql
select cron.schedule('btcci-dispatch', '*/2 * * * *', $$
  select net.http_post(url := 'https://<project-ref>.supabase.co/functions/v1/dispatch-messages',
    headers := jsonb_build_object('x-cron-secret', '<CRON_SECRET>', 'Content-Type', 'application/json'), body := '{}'::jsonb) $$);
```
(Store the secret in Supabase Vault rather than inline where possible.)

## 3. First Super Admin

1. Authentication → Users → **Invite user** with the administrator's e-mail.
2. In the SQL editor (runs as owner, so it bypasses the "no self-grant" rule once):
   ```sql
   update profiles set is_staff = true, full_name = 'Administrator Name' where email = 'admin@btcci.org.bd';
   insert into user_roles(user_id, role_id)
   select p.id, r.id from profiles p, roles r where p.email = 'admin@btcci.org.bd' and r.code = 'super_admin';
   ```
3. The admin sets a password from the invite e-mail, signs in at `/staff-login`, and invites all other staff from **Admin → Staff Users**.

## 4. Frontend build & cPanel upload

```bash
cd web
cp .env.example .env.production.local   # VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY (anon key only!)
npm ci
npm run build                           # outputs web/dist
```
Upload the **contents** of `web/dist/` (including the hidden `.htaccess`) to `public_html/` (or the subdomain's document root) via cPanel File Manager or FTP. The `.htaccess` provides SPA routing fallback, security headers and caching. Enable AutoSSL/Let's Encrypt in cPanel and force HTTPS.

Never upload `.env*` files or the `supabase/` folder to cPanel.

## 5. Go-live checklist

- [ ] Staging: `supabase db push` on staging, run through `TEST_REPORT.md` manual scenarios end-to-end
- [ ] Organisation details, sectors, heads, accounts, fees and templates configured in Admin
- [ ] CMS content (EN/BN) entered and reviewed by BTCCI
- [ ] Resend domain verified; test e-mail received; BulkSmsBD test SMS received
- [ ] Member master import dry-run reviewed → committed → number reconciliation approved & applied
- [ ] Activation invitations sent to members (in batches)
- [ ] Backups confirmed (below)

## 6. Backup & recovery

* **Supabase:** Pro plan includes daily backups; enable **Point-in-Time Recovery** for production. Before every migration or import, take an on-demand backup (Dashboard → Database → Backups) or `supabase db dump -f backup-YYYYMMDD.sql` (schema) and `supabase db dump --data-only -f data-YYYYMMDD.sql`.
* **Storage:** periodically mirror buckets (e.g. `supabase storage cp -r ss:///member-documents ./backup/…` or rclone with S3 credentials).
* **Restore drill:** restore the latest dump into the staging project quarterly and verify login, member counts and ledger totals.
* **Recovery from a bad import:** use *Roll back* on the import batch (archives the members) while no numbers/invoices exist; otherwise restore from the pre-import backup.
* **Frontend:** the build is reproducible from git; keep the previous `dist/` zip to roll back on cPanel.
