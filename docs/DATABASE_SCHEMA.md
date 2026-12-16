# Database Schema — BTCCI Management System

PostgreSQL (Supabase). 55 tables in `public`, helper functions in schema `app` (not exposed over the API). RLS is **enabled and forced on every public table**; anonymous users have no table access except the explicit public-content grants.

## Entity relationship overview

```mermaid
erDiagram
  auth_users ||--|| profiles : "1:1"
  profiles ||--o{ user_roles : has
  roles ||--o{ user_roles : grants
  roles ||--o{ role_permissions : includes
  permissions ||--o{ role_permissions : ""
  membership_categories ||--o{ members : ""
  membership_categories ||--o{ membership_applications : ""
  business_sectors ||--o{ members : ""
  membership_applications ||--o{ application_documents : ""
  membership_applications ||--o{ application_status_history : ""
  membership_applications |o--o| members : "approved into"
  auth_users |o--o| members : "portal login (user_id)"
  members ||--o{ member_status_history : ""
  members ||--o{ member_documents : ""
  members ||--o{ profile_change_requests : ""
  members ||--o{ membership_number_registry : "numbers ever held"
  number_reconciliations ||--o{ number_reconciliation_items : ""
  members ||--o{ invoices : ""
  invoices ||--o{ invoice_items : ""
  invoices ||--o{ payments : ""
  payments ||--|| receipts : ""
  finance_heads ||--o{ invoice_items : ""
  finance_heads ||--o{ vouchers : ""
  finance_accounts ||--o{ vouchers : ""
  vouchers ||--o{ voucher_actions : "approval trail"
  vouchers ||--o{ voucher_attachments : ""
  payments ||--o{ ledger_entries : "posts"
  vouchers ||--o{ ledger_entries : "posts"
  campaigns ||--o{ message_outbox : ""
  recipient_groups ||--o{ campaigns : ""
  members ||--o{ notifications : ""
  events ||--o{ event_registrations : ""
  gallery_albums ||--o{ gallery_items : ""
  board_terms ||--o{ board_members : ""
  board_positions ||--o{ board_members : ""
  committees ||--o{ committee_members : ""
  import_batches ||--o{ import_rows : ""
```

## Migrations

| File | Contents |
|---|---|
| `…01_foundation` | extensions, `profiles`, `roles`, `permissions`, `role_permissions`, `user_roles`, `has_permission()`, `is_super_admin()`, `my_permissions()`, `app_settings`, document counters, append-only `audit_logs` + audit triggers, role RPCs (no self-elevation, last-super-admin guard) |
| `…02_membership` | categories (check: general/associate/honorary only), sectors, applications, documents, histories, `members`, membership-number registry & allocator, status triggers, guards (number change, member self-edit limits, admin-insert → Pending Approval), application & member workflow RPCs, verification & change requests, reconciliation |
| `…03_finance` | fee schedules & discounts, heads, accounts, invoices (+frozen items & snapshot), coverage logic, renewal generator, payments, receipts, immutable ledger, vouchers + `voucher_transition()` with separation of duties, reversal RPCs, `finance_summary()`, `dashboard_stats()` |
| `…04_communications` | templates, outbox (dedupe key), notifications, recipient groups, `recipient_group_contacts()`, campaigns, preview/queue/retry, `claim_outbox_batch()` (service only) |
| `…05_cms_governance` | pages, menus, sliders, sections, posts, events & registration RPC, gallery, publications, contact messages, board/committees, `public_member_directory()`, import staging/validation/commit/rollback |
| `…06_rls` | RLS on all tables, grants, every policy |
| `…07_storage` | 5 buckets and storage policies |
| `…08_seed` | categories, 40 permissions, 8 roles + mapping, fees (35,000 / 15,000 from 2026-01-01), heads, cash account, 9 recipient groups, settings, templates, homepage sections, menu, pages, board positions |
| `…09_admin_helpers` | export audit, staff-name visibility, realtime publication, pg_cron renewal job, dispatcher helpers |

## Key business rules and where they are enforced

| Rule | Enforcement |
|---|---|
| Categories: General, Associate (public), Honorary (invitation). No Corporate. | `membership_categories.code` CHECK; `submit_membership_application()` accepts only `is_public_applicable`; import validation rejects Corporate |
| Membership number `BTCCI-0001`, one series, no year, no reuse | `app.allocate_membership_number()` — row-locked counter + `membership_number_registry` (PK on numeric value, kept even if the member is archived); CHECK `^BTCCI-[0-9]{4,}$`; trigger blocks any other change to `members.membership_number` |
| Number reconciliation | `number_reconciliations` (draft→approved→applied); preparer cannot approve; `apply_reconciliation()` advances the counter beyond the highest number |
| Admin-created members are Pending Approval | `trg_member_insert_pending` forces status + clears number on direct inserts |
| Approval ≠ verification | separate `status` and `verification_status`; separate RPCs and permissions; separate history (`kind`) |
| Registration fee once | `build_member_invoice()` skips registration if paid or already invoiced; `registration_fee_paid` flag |
| Validity to 31 Dec, multi-year extends | renewal lines carry `period_year`; full payment sets `valid_until = max(31 Dec of paid years)`; CHECK `valid_until` is a 31 Dec |
| Historical invoices keep amounts | items immutable after issue (trigger); invoice `snapshot` JSON |
| Renewal invoices on 1 January | `generate_annual_renewal_invoices(year)` — idempotent; pg_cron at 00:05 Asia/Dhaka |
| Never mark paid from client | only `record_payment()` (requires `payments.record`) changes `paid_amount`/status; members have no write path |
| Voucher SoD | `voucher_transition()` rejects any reviewer/approver/cashier who is the maker or acted at an earlier stage (applies to Super Admin too); direct status updates blocked by trigger |
| Posted transactions not deleted | `ledger_entries` UPDATE/DELETE blocked; reversals post negative entries |
| Audit | append-only `audit_logs` (UPDATE/DELETE blocked), row triggers on sensitive tables with NID stripped, domain events from RPCs, exports via `log_export()` |

## Security model

* `has_permission(code)` — true for active staff whose roles include the code, or for Super Admin. Every privileged RPC calls `app.require_permission()`.
* Members are resolved by `current_member_id()` = `members.user_id = auth.uid()` (never from client input).
* RLS summary: staff read with `*.view` permissions; members read only their own rows (`members`, invoices/items, payments, receipts, documents, history, notifications, registrations); public reads only live CMS content and the privacy-filtered directory function.
* Storage: `member-documents` folder = member id (owner + `members.view`); `application-docs` insert-only under `applications/<uuid>/`, readable only with `applications.view`; `finance-docs` for finance staff; `public-media` & `member-public` public read.

## Communications — recipient group definitions (to confirm with BTCCI)

| Label | Definition |
|---|---|
| All Member | not Left/Archived |
| Paid Member | `valid_until ≥ 31 Dec` of current year |
| Due Member | has an issued/partially-paid invoice |
| Collected Member | confirmed payment in current calendar year |
| Unpaid Member | Active/Inactive, non-Honorary, current year not covered, no payment this year |
| Active Member | status Active |
| Inactive Member | status Inactive or Suspended |
| Employee | active staff users |
| Left Member | status Left |

Outbox statuses: `queued → sending → accepted` (provider accepted; **not** proof of delivery) / `failed` (retry re-queues the same row). `dedupe_key` is unique (e.g. `payment_received:payment:<id>:sms`, `campaign:<id>:<recipient>`), so a message cannot be queued twice.
