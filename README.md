# BTCCI Management System

Integrated system for the **Bangladesh Thai Chamber of Commerce & Industry**: Public Website, Admin & Staff Workspace and Member Portal on one governed Supabase backend.

```
btcci/
├── web/                     React 19 + TypeScript + Vite + Tailwind (all three applications, separate route groups)
│   ├── src/pages/public     Public website  (/, /about, /directory, /apply, /track, /login …)
│   ├── src/pages/admin      Staff workspace (/admin/…) — permission-gated
│   ├── src/pages/portal     Member portal   (/portal/…) — own records only
│   └── public/.htaccess     cPanel SPA fallback + security headers
├── supabase/
│   ├── migrations/          9 version-controlled SQL migrations (schema, business rules, RLS, storage, seed)
│   ├── functions/           Edge Functions: invite-member, admin-users, dispatch-messages, annual-renewals
│   └── tests/               Database test suite (111 assertions) + concurrency test
└── docs/                    Status, roadmap, schema, changelog, deployment, test report
```

## Quick start (development)

```bash
# 1. Database (Supabase CLI)
supabase link --project-ref <your-project-ref>
supabase db push                      # applies supabase/migrations in order
supabase secrets set --env-file supabase/functions/_shared/.env
supabase functions deploy invite-member admin-users dispatch-messages annual-renewals

# 2. Frontend
cd web
cp .env.example .env.local            # set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (anon key only)
npm install
npm run dev
```

Create the first Super Admin as described in `docs/DEPLOYMENT_GUIDE.md` §3.

## Verification commands

```bash
cd web && npx tsc -b && npx oxlint src && npx vitest run && npm run build
cd supabase/tests && ./run.sh && ./concurrency_test.sh     # needs a local PostgreSQL 15+ (PGHOST/PGPORT/PGUSER)
```

See `docs/` for everything else.
