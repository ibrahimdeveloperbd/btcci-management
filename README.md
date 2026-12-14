# MemberHub

A multi-tenant SaaS for chambers of commerce, associations and membership organizations.
BTCCI (Bangladesh Thai Chamber of Commerce & Industry) is the first tenant, set up as configuration rather than code.

**Status: Phase 1 (SaaS core) is complete.** Business modules (membership, finance, communications, Board) arrive in Phases 3–5.
The architecture is in the approved Phase 0 document; the Phase 1 report is in `docs/PHASE-1-REPORT.md`.

## Stack

React 18 + TypeScript + Vite + Tailwind · TanStack Query · React Hook Form + Zod · Recharts · Lucide ·
Supabase (PostgreSQL 15+, Auth, RLS, Edge Functions on Deno) · Resend · i18next (English, Bangla)

## Repository layout

```text
apps/web/                 React SPA (static build, deployable to cPanel)
  src/app/                router shells, layouts, navigation, route guards
  src/core/               auth, server session context, branding, feedback
  src/ui/                 dependency-free components (Button, DataTable, Dialog, Toast …)
  src/modules/            auth, account, org (tenant admin), platform (control plane)
  src/i18n/               en.ts, bn.ts (key parity is unit-tested)
packages/contracts/       shared TypeScript contracts for RPC results
supabase/
  migrations/             ordered SQL; the security model lives here
  functions/              Edge Functions + _shared (http, clients, Resend adapter, templates)
  tests/                  pgTAP suites (isolation, switching, roles, lifecycle, audit, config, support, provisioning)
  local/supabase_shim.sql test-only stand-in for Supabase's auth/storage schemas (never deploy)
  seed/                   one-time platform admin bootstrap
scripts/                  db-local.sh (reset + test), dev/ (local demo API and seed)
docs/                     deployment, architecture decisions, phase reports
```

## Quick start (local)

Prerequisites: Node 20+, Deno 2, and either Docker + Supabase CLI, or PostgreSQL 16 with pgTAP.

```bash
npm ci

# Database: with Docker
supabase start && supabase db reset && supabase test db
# Database: without Docker (plain PostgreSQL 16 + pgTAP)
npm run db:test

# Edge Functions
npm run fn:test

# Web
cp apps/web/.env.example apps/web/.env.local   # add the local Supabase URL and anon key
npm run dev                                     # http://localhost:5173  (?org=<slug> to preview a tenant's branding)
npm run typecheck && npm run lint && npm test && npm run build
```

## Security model, in one paragraph

The browser never decides the tenant. A Supabase access token hook places `active_tenant_id` in the JWT from a server-side table, and every RLS policy and RPC re-checks membership and permission against the database (`effective_permissions`), never the token's word alone. Tenant rows carry an immutable `tenant_id` and composite foreign keys, so cross-tenant links are impossible at the database level. State changes go through `SECURITY DEFINER` RPCs that check permission, MFA level, tenant lifecycle and a grant ceiling. Audit logs are append-only and hash-chained. Platform staff have no standing access to tenant data, only time-limited, reasoned and audited support sessions; write sessions also need the tenant owner's approval.

See `docs/DEPLOYMENT.md` to set up a real Supabase project and cPanel hosting.
