# Test Report — BTCCI Management System

_Run date: 16 December 2026 · Environment: PostgreSQL 16 with Supabase auth/storage shim (local), Node 22, Chrome headless_

## Summary

| Check | Command | Result |
|---|---|---|
| Database business rules, RLS & workflows | `supabase/tests/run.sh` | **111 / 111 passed** |
| Membership-number concurrency (30 parallel approvals) | `supabase/tests/concurrency_test.sh` | **Passed** — 30 unique, gap-free numbers |
| TypeScript (strict, noUnused*) | `npx tsc -b` | **0 errors** |
| Lint | `npx oxlint src` | **0 errors**, 17 non-blocking warnings (`Date` in render, fast-refresh export hints) |
| Unit tests (validity calc, SMS segments, CSV) | `npx vitest run` | **7 / 7 passed** |
| Production build | `npm run build` | **Success** (heavy libraries lazy-loaded) |
| Edge Functions type-check | `deno check supabase/functions/*/index.ts` | **Passed** |
| Frontend ↔ schema consistency (every table, column, filter and RPC referenced by the UI exists) | static checker | **0 mismatches** (40 tables, 22 RPCs) |
| Rendering (home desktop/mobile, apply, login, directory, track, admin dashboard & members) | headless Chrome | No JS errors; layout issues found and fixed (hero buttons, mobile overlap, header crowding) |

## Required critical scenarios

| # | Scenario | Status | Evidence |
|---|---|---|---|
| 1 | Public user submits application | ✅ Automated | anon RPC; Corporate/Honorary/invalid NID rejected |
| 2 | Admin reviews and approves | ✅ Automated | review → approve; non-authorised roles blocked |
| 3 | Membership number generated correctly | ✅ Automated + concurrency | BTCCI-0001…; shared series; never reused; reconciliation continues sequence |
| 4 | Member activates account | ⚠️ Partially | DB linking & `mark_member_activated` tested; invite e-mail requires live Supabase Auth |
| 5 | Member logs in from Public Website | ⚠️ UI verified | `/login` → `/portal` routing; live login needs Supabase project |
| 6 | Member sees only own info | ✅ Automated | RLS returns exactly one member row |
| 7 | Member cannot access another member's records | ✅ Automated | by id, invoices, status changes, privileged RPCs |
| 8 | Renewal & multi-year validity | ✅ Automated + unit | 1-year, 3-year advance, lapsed restart, fee change |
| 9 | Invoice & receipt generated correctly | ✅ Automated | 35,000 + 15,000; registration never twice; receipt MR-…; PDFs built client-side |
| 10 | Payment confirmation triggers notifications | ✅ Automated (queue) | e-mail + SMS queued with dedupe; actual sending needs credentials |
| 11 | Maker submits voucher | ✅ Automated | status spoofing on insert ignored |
| 12 | Accounts Officer reviews | ✅ Automated | |
| 13 | Approver approves | ✅ Automated | cannot approve before review |
| 14 | Same user cannot complete multiple stages | ✅ Automated | incl. Super Admin review→approve and reviewer→cashier |
| 15 | Cashier records payment | ✅ Automated | posts to immutable ledger |
| 16 | Admin manages homepage content | ✅ Automated (DB) + UI | |
| 17 | Admin manages news & events | ✅ Automated | draft/scheduled hidden from public |
| 18 | Unauthorized users cannot access admin functions | ✅ Automated + UI | role grants, campaigns, dashboard; `/admin` redirects |
| 19 | RLS blocks unauthorized database access | ✅ Automated | anon, member, maker without `members.view` |
| 20 | Import validation identifies duplicates/invalid | ✅ Automated | 1 valid, 2 duplicates, 3 errors detected |

## Still to run on staging (needs a real Supabase project and credentials)

1. Invite a member → receive e-mail → set password → land on dashboard (scenarios 4–5).
2. Record a payment → confirm e-mail via Resend and SMS via BulkSmsBD are received (scenario 10 end-to-end).
3. Upload/download private documents through Storage policies with real JWTs.
4. Realtime notification appears in the portal without refresh.
5. pg_cron renewal job on a staging clock.
6. Bangla rendering review by a native speaker; accessibility pass (keyboard, screen reader) on key forms.

## Database assertions (all passed)

- PASS (blocked): Corporate category rejected — Invalid membership category
- PASS (blocked): Honorary not publicly applicable — Invalid membership category
- PASS (blocked): Invalid NID rejected — new row for relation "membership_applications" violates check constraint "nid_format"
- PASS: 1. application submitted with tracking id
- PASS (blocked): anon cannot read applications table — permission denied for table membership_applications
- PASS: tracking with correct e-mail works
- PASS: tracking with wrong e-mail reveals nothing
- PASS: acknowledgement e-mail + SMS queued for each application
- PASS (blocked): member cannot approve applications — Permission denied: applications.approve
- PASS (blocked): maker (finance role) cannot approve applications — Permission denied: applications.approve
- PASS (blocked): membership officer without applications.approve cannot approve — Permission denied: applications.approve
- PASS: 3. first approval → BTCCI-0001
- PASS: 3. second approval → BTCCI-0002 (shared series)
- PASS (blocked): cannot approve twice — Application already finalised
- PASS (blocked): direct membership-number change blocked — Membership numbers can only be changed through the reconciliation process
- PASS: approval does not verify profile (separate workflows)
- PASS: admin-created member starts Pending Approval, no number
- PASS (blocked): Corporate category cannot be stored — insert or update on table "members" violates foreign key constraint "members_category_code_fkey"
- PASS: Honorary shares the sequence → BTCCI-0003
- PASS: numbers are never reused
- PASS: 6. member sees exactly one member row (own)
- PASS: 6. it is their own record
- PASS: 7. member cannot read another member by id
- PASS (blocked): member cannot change own status/validity — This field requires a verified change request
- PASS: member can edit permitted own fields
- PASS: member cannot read audit logs
- PASS: unlinked user sees no members
- PASS: non-staff gets no dashboard or vouchers
- PASS: new member invoice = 35,000 registration + 15,000 annual
- PASS: other member cannot see the invoice
- PASS (blocked): membership officer cannot record payments — Permission denied: payments.record
- PASS (blocked): partial payment blocked by policy — Partial payments are disabled by policy; outstanding is 50000.00
- PASS (blocked): non-cash payment requires reference — Reference number is required for non-cash payments
- PASS: 9. invoice marked paid
- PASS: 9. money receipt generated
- PASS: 8. validity extended to 31 Dec of paid year
- PASS: registration fee flagged as paid
- PASS: 10. payment confirmation e-mail + SMS queued
- PASS: payment posted to ledger by head
- PASS: ledger total equals payment
- PASS: registration fee never charged twice
- PASS: 8. 3-year advance = 3 × 15,000
- PASS: multi-year invoice covers the next three uncovered years
- PASS (blocked): duplicate bank reference rejected — duplicate key value violates unique constraint "payments_unique_reference"
- PASS: 8. multi-year payment extends validity by 3 years
- PASS: fee change does not alter historical invoices
- PASS (blocked): issued invoice lines are immutable — Issued invoices cannot be modified; cancel and re-issue instead
- PASS: member renewal uses current fee (2 × 18,000)
- PASS (blocked): only one open renewal invoice at a time — You already have an unpaid renewal invoice
- PASS (blocked): member cannot mark own invoice paid — Permission denied: payments.record
- PASS: voucher insert forced to draft (status spoofing ignored)
- PASS: 11. maker submits voucher, number assigned
- PASS (blocked): maker cannot review own voucher — Permission denied: vouchers.review
- PASS (blocked): status cannot be changed by direct update — Voucher can only be edited in draft/returned state
- PASS (blocked): cannot approve before review — Voucher must be reviewed before approval
- PASS: 12. accounts officer reviewed
- PASS (blocked): cashier cannot pay before approval — Voucher must be approved before payment
- PASS: 13. approver approved
- PASS (blocked): approver lacks cashier permission — Permission denied: vouchers.pay
- PASS: 15. cashier recorded payment
- PASS: paid voucher posted to ledger
- PASS (blocked): ledger entries cannot be deleted — Ledger entries are immutable; post a reversal instead
- PASS (blocked): 14. same user cannot review AND approve (even super admin) — Separation of duties: you already acted on this voucher at another stage
- PASS (blocked): 14. reviewer cannot also act as cashier — Separation of duties: you already acted on this voucher at another stage
- PASS: 16/17. anon sees only published (not draft/future) news
- PASS: 16. homepage content managed by admin
- PASS (blocked): anon cannot write CMS — permission denied for table cms_posts
- PASS (blocked): member cannot write CMS — new row violates row-level security policy for table "cms_posts"
- PASS (blocked): member cannot grant roles — Permission denied: users.manage
- PASS (blocked): member cannot send campaigns — Permission denied: communications.send
- PASS: member gets no admin dashboard data
- PASS: member cannot read vouchers
- PASS: member cannot read ledger
- PASS (blocked): staff cannot self-elevate — Permission denied: users.manage
- PASS: maker (no members.view) cannot read members
- PASS: public directory lists active numbered members
- PASS: directory hides non-configured private fields
- PASS (blocked): anon has no access to members table — permission denied for table members
- PASS: renewal invoices generated for next year
- PASS: renewal generation is idempotent
- PASS: member paid in advance is not re-invoiced
- PASS: Paid Member group count
- PASS: Due Member group count
- PASS: Employee group = staff
- PASS: campaign queued
- PASS (blocked): campaign cannot be sent twice — Campaign already queued
- PASS: exact SMS recipient labels
- PASS (blocked): officer without imports.manage cannot import — new row violates row-level security policy for table "import_batches"
- PASS: 20. one valid row
- PASS: 20. duplicates detected (in-batch + existing member)
- PASS: 20. invalid rows detected (Corporate, missing name, bad NID)
- PASS: valid rows committed
- PASS: imported members wait for number reconciliation
- PASS (blocked): preparer cannot approve own reconciliation — The preparer cannot approve their own reconciliation
- PASS: reconciliation applied
- PASS: reconciled number set
- PASS: sequence continues after highest reconciled number
- PASS: number allocation audited
- PASS: payments audited
- PASS: NID never written to audit log
- PASS (blocked): audit log is append-only — audit_logs is append-only
- PASS (blocked): audit log cannot be edited — audit_logs is append-only
- PASS: exports are audited
- PASS: staff can see staff names (approval trails)
- PASS (blocked): members cannot log exports / are not staff — Permission denied
- PASS: member sees only own profile
- PASS (blocked): auth e-mail lookup not callable by users — permission denied for function find_auth_user_by_email
- PASS (blocked): outbox worker not callable by users — permission denied for function claim_outbox_batch
- PASS: campaign marked completed once all messages processed
- PASS: dispatcher can claim queued transactional messages
- PASS: claimed messages are not claimed twice

