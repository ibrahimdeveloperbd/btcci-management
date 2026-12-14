# BTCCI staging deployment (new.btcci.org.bd)

Supabase project: `dsofylxkiitjhdgwjzdb` · App address: `https://new.btcci.org.bd`
Never put a secret key (service_role, database password, Resend API key) in chat, in the frontend or in Git.

## ধাপ ১: Supabase সেটিংস (Dashboard)

1. **Settings → API → Data API → Exposed schemas:** `public` এর পাশে `platform` যোগ করুন (শুধু এই দুটো)।
2. **Authentication → Sign In / Providers → Email:** "Allow new users to sign up" **বন্ধ** করুন (কর্মীরা শুধু আমন্ত্রণে আসবেন)।
3. **Authentication → Providers → Email → Password:** minimum length `10`, "lowercase, uppercase letters and digits" নির্বাচন করুন।
4. **Authentication → Multi-Factor:** TOTP চালু রাখুন।
5. **Authentication → URL Configuration:**
   - Site URL: `https://new.btcci.org.bd`
   - Redirect URLs: `https://new.btcci.org.bd/accept-invite`, `https://new.btcci.org.bd/reset-password`, `https://new.btcci.org.bd/**`

## ধাপ ২: ডাটাবেস

1. **SQL Editor → New query** → `01_database_setup.sql` এর পুরো লেখা পেস্ট করে **Run**। (একবারই, খালি প্রজেক্টে।)
2. **Authentication → Hooks → Customize Access Token** → Add hook → Postgres → schema `public`, function `custom_access_token_hook` → Save।
   এটা না করলে লগইনের পর কোনো প্রতিষ্ঠান খুলবে না।

## ধাপ ৩: প্রথম Platform Admin

1. **Authentication → Users → Add user** → নিজের ইমেইল দিয়ে user তৈরি করুন (password সহ)।
2. `02_first_platform_admin.sql` এ `YOUR-EMAIL@example.com` (২ জায়গায়) বদলে SQL Editor-এ Run করুন। শেষে একটা সারি দেখা যাবে।

## ধাপ ৪: Edge Functions (কম্পিউটারে Supabase CLI লাগবে)

```bash
npm i -g supabase
supabase login
supabase link --project-ref dsofylxkiitjhdgwjzdb
cp deploy/btcci/functions.env supabase/functions/.env      # তারপর RESEND_API_KEY নিজে বসান
supabase secrets set --env-file supabase/functions/.env
supabase functions deploy provision-tenant
supabase functions deploy invite-user
supabase functions deploy reissue-owner-invitation
```

## ধাপ ৫: Frontend → cPanel (`new.btcci.org.bd`)

```bash
cd apps/web
cp ../../deploy/btcci/web.env .env.production.local        # VITE_SUPABASE_ANON_KEY বসান (এটা public key)
npm ci && npm run build
```

`apps/web/dist/` এর ভেতরের **সব** ফাইল (লুকানো `.htaccess` সহ) cPanel File Manager-এ `new.btcci.org.bd` এর document root-এ আপলোড করুন।
cPanel → SSL/TLS Status থেকে `new.btcci.org.bd` এর জন্য AutoSSL চালু আছে কিনা দেখুন।

## ধাপ ৬: BTCCI তৈরি

1. `https://new.btcci.org.bd/login` → ধাপ ৩ এর অ্যাকাউন্টে লগইন → TOTP সেট আপ → Platform Console।
2. **New organization:** নাম `Bangladesh Thai Chamber of Commerce & Industry`, address `btcci`, plan `Pilot (internal)`, owner email = BTCCI-এর মালিকের ইমেইল, start as `Active`।
3. `03_btcci_domain.sql` SQL Editor-এ Run করুন (BTCCI কে `new.btcci.org.bd` এর মূল ঠিকানা বানায়)।
4. মালিক ইমেইলের লিংক থেকে যোগ দেবেন → Settings → Branding: Primary `#18263D`, Accent `#9B742C`।

## যাচাই

- `https://new.btcci.org.bd/app/users` রিফ্রেশ করলে পেজ খোলে (404 নয়)।
- লগইন পেজে "Bangladesh Thai Chamber of Commerce & Industry-এ সাইন ইন করুন" দেখা যায় (ধাপ ৬.৩ এর পর)।
- Platform Console → Organizations এ BTCCI দেখা যায়।
