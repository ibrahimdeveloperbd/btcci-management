# Project Status — BTCCI Management System

_Last updated: 16 December 2026 · Version 1.0.0-rc1_

## Phase 0 — Discovery outcome

The project owner instructed that this be built as a **new project** rather than on any of the earlier BTCCI folders on their computer (`BTCCI-Management-NID-Only-Full-Project-20261207`, `…Phase4-Ledger`, `…Strict-Super-Admin-Security-Fix…`, `new.btcci.org.bd-upload`, etc.). Those folders were **not** read, modified or merged. Consequences:

* No existing Supabase schema was inspected; the schema here is designed from the Requirements PDF and is created fresh by migrations.
* Existing website content (homepage copy, images, board data) is **not** carried over. The CMS is seeded with neutral placeholder text that BTCCI staff should replace.
* If BTCCI later wants content or data from the old project, use the CMS and the Data Import module rather than copying code.

## Delivery by module

| Area | Status | Notes |
|---|---|---|
| Public website (home, about, board, committees, membership, directory, news/notices, events, gallery, publications, contact) | ✅ Built, CMS-driven | Bilingual fields (EN/BN) with switcher |
| Online membership application (General/Associate only, own NID only, uploads) | ✅ | Honorary & Corporate impossible at DB level |
| Application tracking (tracking ID + e-mail) | ✅ | Reveals status only |
| Member login → Member Dashboard | ✅ | `/login` → `/portal` |
| Admin: applications review / clarify / approve / reject | ✅ | Approval allocates number atomically |
| Admin: members CRUD, status changes, archive (no delete), export | ✅ | Admin-created = Pending Approval |
| Membership numbers BTCCI-0001, shared series, never reused | ✅ | Concurrency-tested (30 parallel) |
| Number reconciliation (prepare → 2nd-person approve → apply) | ✅ | Audited |
| Profile/document verification (separate workflow) + change requests | ✅ | |
| Account activation (invite link; no plaintext passwords) | ✅ | Edge Function `invite-member` |
| Member portal: profile, company, card, certificate, invoices, payments, renewal, documents, notifications, events | ✅ | Realtime notifications |
| Fee schedules (effective-dated), discounts/offers | ✅ | Historical invoices frozen |
| Invoices, multi-year renewal, registration once, receipts | ✅ | PDF invoice/receipt/card/certificate |
| Payments (staff-confirmed), reversal with ledger entry | ✅ | Partial payments off by default (setting) |
| Automatic renewal invoices on 1 January | ✅ | pg_cron job or `annual-renewals` function |
| Vouchers Maker → Accounts Officer → Approver → Cashier, SoD | ✅ | Enforced in DB, tested incl. Super Admin |
| Configurable income/expense heads, accounts, ledger, statements | ✅ | Reports from posted ledger only |
| SMS (BulkSmsBD) & e-mail (Resend), templates, recipient groups, preview, dedupe, retry, logs | ✅ structure | **Needs production credentials** |
| Board, past presidents, committees | ✅ | Separate from member import |
| Reports & analytics, Excel/PDF export (exports audited) | ✅ | |
| Users, roles, permissions (no self-elevation), settings, audit logs | ✅ | |
| Data import: dry-run, validation, duplicates, error report, commit, rollback | ✅ | Imports carry no numbers (reconcile after) |
| HR & Payroll | ⛔ Out of scope | Per requirements §2 |
| Online payment gateway | ⛔ Not built | Decision pending (§23) |

## Known limitations / pending external dependencies

1. **Credentials required to go live:** Supabase project (URL, anon & service-role keys), Resend API key + verified sending domain, BulkSmsBD API key + approved sender ID. Until set, messages queue and fail with a clear "not configured" error — nothing is silently dropped.
2. **Not yet run against a hosted Supabase project.** Migrations and business rules were tested on PostgreSQL 16 with a Supabase auth/storage compatibility shim; the Edge Functions were type-checked with Deno but not executed against live Auth/Resend/BulkSmsBD. A staging run is the first step of Phase 10 (see roadmap).
3. **Delivery status:** SMS/e-mail are marked *Accepted by provider*, never *Delivered*, because no delivery-report webhook is configured yet.
4. **E-mailed receipts** are an HTML receipt in the e-mail body; the PDF is downloadable in the portal. PDF attachments can be added later.
5. **Rich-text editing** in the CMS is HTML in a textarea (sanitised on display). A WYSIWYG editor can be added.
6. **Bangla UI** covers navigation and common labels; content Bangla comes from `*_bn` fields that BTCCI must fill. Official names are not machine-translated.
7. **Payment reversal** does not automatically roll back member validity — staff must review (by design, audited).
8. A member can see their own `internal_remarks` column via the API (row-level access is correct, but column-level hiding is not implemented). Keep internal remarks non-sensitive or move them to a staff-only table in a follow-up.
9. Applicant document uploads to the private `application-docs` bucket are insert-only for anonymous users under an unguessable folder; consider adding CAPTCHA / rate limiting on the public form.

## Business decisions still needed from BTCCI (Requirements §23)

* Whether a **new member's first invoice includes the current year's annual fee** in addition to the registration fee (system default: yes — staff can untick/adjust years when issuing).
* Partial-payment policy (default **off**), payment channels and bank accounts.
* Exact definitions of the SMS groups (current definitions are documented in `DATABASE_SCHEMA.md` §Communications).
* Final application document checklist, status dictionary visibility, public directory fields & consent policy.
* The approved member master file and the reviewed number-reconciliation mapping.
* Production e-mail/SMS template wording (EN/BN) and sender identities.
