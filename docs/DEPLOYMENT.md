# Deployment guide

The frontend is a static site (cPanel). The backend is a hosted Supabase project.
Use three Supabase projects: **dev**, **staging** and **production**. Region: Singapore (`ap-southeast-1`, decision D-14).

## 1. Supabase project

1. Create the project on a plan with **Point-in-Time Recovery** (D-14: RPO 15 min, RTO 4 h).
2. **Settings → API → Exposed schemas:** `public, platform` (nothing else).
3. **Authentication → Providers → Email:** disable sign-ups (staff are invited, D-15); keep email confirmation on.
4. **Authentication → Policies:** minimum password length 10, with lower- and upper-case letters and a digit (the UI enforces the same rule).
5. **Authentication → MFA:** enable TOTP.
6. **Authentication → URL configuration:** set Site URL to your app URL; add redirect URLs `https://<app>/accept-invite` and `https://<app>/reset-password` (and every tenant hostname you serve).
7. **Authentication → SMTP:** point Supabase Auth at Resend's SMTP so password-reset mail is branded and deliverable.

## 2. Database

```bash
supabase link --project-ref <ref>
supabase db push                       # applies supabase/migrations in order
```

Then **Authentication → Hooks → Customize Access Token** → Postgres function `public.custom_access_token_hook`.
Sign-in will not carry a tenant until this hook is enabled.

Never run `supabase/local/supabase_shim.sql` against a real project. It exists only for local tests.

### First platform admin

1. Authentication → Users → **Invite user** with your operations email.
2. Edit the email in `supabase/seed/bootstrap_platform_admin.sql` and run it in the SQL editor.
3. Sign in; you will be asked to set up two-factor authentication before the platform console opens.

### Platform base domain

```sql
update platform.settings set value = '"your-domain.com"' where key = 'base_domain';
```

Tenants get `<slug>.your-domain.com`. This needs a wildcard DNS record and wildcard SSL (see section 5).

## 3. Edge Functions

```bash
cp supabase/functions/.env.example supabase/functions/.env   # fill in; never commit
supabase secrets set --env-file supabase/functions/.env
supabase functions deploy provision-tenant
supabase functions deploy invite-user
supabase functions deploy reissue-owner-invitation
```

`RESEND_API_KEY` and `EMAIL_FROM` (a verified Resend domain) are required to email invitations.
Without them, invitations are still created and the UI says the email was not sent.

## 4. Frontend on cPanel

```bash
cd apps/web
VITE_SUPABASE_URL=https://<ref>.supabase.co VITE_SUPABASE_ANON_KEY=<anon key> npm run build
```

1. Replace `YOUR_PROJECT_REF` in `apps/web/public/.htaccess` (the Content-Security-Policy) **before** building.
2. Upload the contents of `apps/web/dist/` (including `.htaccess`) to the domain's document root.
3. Check: refreshing a deep link such as `/app/users` loads the app (SPA rewrite), and the response headers include `Content-Security-Policy` and `Strict-Transport-Security`.

Only the public anon key is in the build. The service-role key must never be in any frontend file; CI checks the bundle.

## 5. Tenant hostnames (decision D-12)

- **Platform subdomains** (`btcci.your-domain.com`): add a wildcard DNS `A` record and a wildcard certificate in cPanel (AutoSSL with DNS validation, or a purchased wildcard certificate). Point the wildcard subdomain at the same document root.
- **Custom domains** (`portal.btcci.org`): on cPanel each one is added by hand as an alias with AutoSSL. When tenants need self-service custom domains, put Cloudflare (SaaS custom hostnames) in front.

## 6. Backups and recovery

- PITR on production; plus a nightly `pg_dump` to storage outside Supabase, kept 30 days.
- Quarterly restore drill into staging; record the result.
- Audit-chain integrity check after any restore: `select private.verify_audit_chain('<tenant id>')` returns `null` when intact.

## 7. Release checklist

- [ ] CI green (pgTAP, Edge Functions, web, secret scan)
- [ ] Migrations applied to staging first; smoke-tested
- [ ] Access token hook enabled in the target project
- [ ] Function secrets set; `APP_ALLOWED_ORIGINS` lists only real app origins
- [ ] `.htaccess` CSP has the right project ref
