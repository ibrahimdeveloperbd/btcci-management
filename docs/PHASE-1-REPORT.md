# Phase 1 report: SaaS core

Date: 14 December 2026 · Scope: Phase 1 of the approved Phase 0 architecture
Decisions applied (approved as recommended): D-11 Organization Owner, D-12 cPanel with platform subdomains, D-13 shared database, D-14 Singapore + PITR, D-15 invitation-only onboarding, D-16 suspended = read-only, D-17 read-only support with owner-approved write, D-18 MFA for platform and high-risk actions, D-22 English/Asia/Dhaka/BDT defaults.

## 1. What was implemented

| Area | Delivered |
| --- | --- |
| Project foundation | npm workspace monorepo (`apps/web`, `packages/contracts`), Supabase project config, CI workflow, local test harness |
| Database | 11 ordered migrations: schemas and conventions, catalogs and control plane, identity and access, security helpers and access token hook, audit, configuration and entitlements, tenant RPCs, platform RPCs, RLS and grants, catalog seed, function privileges |
| Tenant management | `platform.provision_tenant` (template + plan + domain + subscription + owner invitation, idempotent), lifecycle state machine with reasons and history, owner invitation re-issue, tenant list and overview |
| Authentication | Sign-in, password reset, invitation acceptance with first-password set-up, TOTP MFA enrolment and step-up, idle sign-out from tenant configuration |
| Tenant resolution and switching | Custom access token hook (`active_tenant_id`, re-validated), `switch_active_tenant`, tenant-partitioned query caches |
| Platform/tenant admin | Separate platform console and organization shells; users, roles, modules, settings, support access, audit pages |
| RLS | Enabled on every table; class-based policies; column-level grants; append-only audit |
| Permissions | 57-permission catalog (44 tenant, 13 platform), template roles, `effective_permissions` rebuilt by trigger, grant ceiling, last-owner rule, MFA on high-risk permissions |
| Audit | Tenant and platform logs, SHA-256 hash chain per tenant, redaction, support-session attribution, verification function |
| Configuration | Registry with JSON Schema validation, protected policies, scope precedence (user > role > module > tenant > default), public branding keys, versioned config table ready for Phase 2 |
| Modules and entitlements | Module catalog with dependencies, plan entitlements, tenant overrides, server-side `module_enabled` and `require_module` |
| Edge Functions | `provision-tenant`, `invite-user`, `reissue-owner-invitation`; shared CORS and error mapping, Zod validation, Resend adapter, bilingual invitation email |
| UI | Navy/gold BTCCI branding from configuration, responsive layouts, loading, empty, error and access-denied states, English and Bangla |

## 2. Files

- `supabase/migrations/` — 11 files, about 2,800 lines of SQL
- `supabase/tests/` — 9 pgTAP suites + shared helpers
- `supabase/functions/` — 3 functions, `_shared/` (http, supabase clients, validation, invitations, email provider and templates), unit tests
- `apps/web/src/` — about 4,600 lines of TypeScript/TSX (app, core, ui, modules, i18n, tests)
- `packages/contracts/src/index.ts`
- `scripts/db-local.sh`, `scripts/dev/` (demo seed and local API stand-in for UI checks)
- `.github/workflows/ci.yml`, `README.md`, `docs/DEPLOYMENT.md`, this report

## 3. Security measures

- Tenant is never taken from the browser: JWT claim from a server-side table, re-checked against memberships on every row and RPC.
- Composite foreign keys `(tenant_id, id)`; `tenant_id` immutable by trigger.
- API roles have no direct write access except a user's own profile fields and preferences; all other writes go through `SECURITY DEFINER` RPCs with a fixed `search_path`.
- `anon` holds no table privileges; internal functions are not executable from the API (both checked by tests).
- Grant ceiling: nobody grants or removes permissions they don't hold; nobody edits their own roles or access; at least one owner always remains.
- MFA (aal2) required for platform permissions and high-risk tenant permissions.
- Suspended tenants are read-only and cancelled tenants are inaccessible, enforced in RLS helpers and RPCs.
- Platform admins have no standing tenant access. Support sessions last at most 4 hours, need a reason, are audited with the session ID, and write access needs owner approval.
- Invitation tokens are 256-bit, stored as SHA-256 hashes, expire in 7 days, are single-use and bound to the account's email.
- Append-only, hash-chained audit logs; secrets and token hashes are redacted.
- No service-role key or provider secret in the frontend; CI scans the bundle and the repository (gitleaks).
- Post-login redirects accept same-origin paths only (open-redirect test).
- `.htaccess`: HTTPS, HSTS, CSP, frame denial, nosniff.
- Production dependencies upgraded to patched versions (react-router 7.18, zod 4.6, i18next 27); `npm audit --omit=dev` reports 0 vulnerabilities.

## 4. Tests performed and actual results

| Suite | Result |
| --- | --- |
| pgTAP (9 files): conventions, tenant isolation, switching, access control, lifecycle, audit, configuration and entitlements, support access, provisioning and invitations | **189 / 189 passed** (run repeatedly; one flaky test found and fixed, see below) |
| Edge Functions: `deno check` (3 functions + tests), `deno lint` | passed, 0 problems |
| Edge Functions unit tests | **14 / 14 passed** |
| Web: `tsc` strict type check, ESLint with module-boundary rules (0 warnings allowed) | passed |
| Web unit and component tests (Vitest) | **33 / 33 passed** |
| Web production build (Vite) | passed; the platform console is lazy-loaded |
| Manual UI walk-through (Playwright + Chrome, 20 screens, desktop, mobile and Bangla) against the real migrated database through a local API stand-in | all pages rendered with real data under RLS; 0 JavaScript errors |

### Problems the tests found and that were fixed

1. Internal functions kept PostgreSQL's default `EXECUTE` for `PUBLIC` → central revoke and allow-list migration (0950).
2. The access token hook's "earliest membership" was ambiguous within one transaction (flaky test) → test made explicit.
3. BTCCI gold `#9B742C` reaches at most 4.26:1 contrast with any text (WCAG AA needs 4.5:1) → buttons automatically use `#926D29` (4.73:1); the exact gold is kept for decoration; settings explain this.
4. The tenant-setting "idle sign-out" had no effect in the UI → implemented and tested.

## 5. Build status

Type check, lint, unit tests, Edge Function checks, pgTAP and production build all pass in this environment.
The CI workflow was written but **has not run on GitHub yet**, because no repository is connected.

## 6. Deviations from the Phase 0 document

| Phase 0 said | Implemented | Why |
| --- | --- | --- |
| `switch-tenant` Edge Function | `public.switch_active_tenant` RPC + client session refresh | Needs no secret; fewer moving parts; same server-side checks |
| RLS "enabled and forced" | Enabled, not forced | Forcing would apply RLS to the owner-run RPCs that do their own checks; tests prove no API role bypasses RLS |
| `pg_jsonschema` | Built-in validator (documented subset) | Works on any Postgres; can be swapped without changing callers |
| Unapproved write support session acts as read | Grants **no** access until approved | Safer; the owner sees the request first |
| — | Org Admin cannot change finance stage roles (maker, approver, cashier…) | Consequence of the grant ceiling: only the Owner holds voucher permissions. Confirm this is acceptable for BTCCI. |

## 7. Remaining issues and limits (not done or not verified)

- **Not run against a real Supabase project.** Docker images could not be downloaded here, so tests ran on PostgreSQL 16 with a local shim for `auth`/`storage`. Still unverified: the hook running inside Supabase Auth, the Edge Functions deployed, live Resend emails, and invitation links from `auth.admin.generateLink`.
- The local API stand-in used for the UI check does not support embedded selects, so the plan name on the platform tenant detail page could not be checked visually (real PostgREST supports it).
- Not in Phase 1 by design: storage buckets and upload policies (with documents/branding logo), rate-limit tables, usage metering, custom-domain verification job, Realtime, job queue, role editor UI, form and workflow engines (Phase 2).
- No automated Playwright end-to-end suite in CI yet (manual walk-through only).
- Platform "re-send owner invitation" is shown even when the tenant has an owner; the server refuses it with a clear message.

## 8. Next phase requirements (Phase 2: dynamic admin framework)

- A Supabase **staging** project (or permission to use Docker locally) to run the suite against real Supabase and deploy the functions.
- Resend account with a verified sending domain, for invitation and reset emails.
- Confirm: Org Admin cannot assign finance stage roles (section 6).
- Decide whether UI mock-ups are wanted before the Phase 2 form, workflow and dashboard builders.
