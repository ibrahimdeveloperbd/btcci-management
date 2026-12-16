# Changelog

## 1.0.0-rc1 — 2026-12-16

Initial build of the BTCCI Management System (new project, per owner instruction).

### Added
- **Database** — 9 migrations: 55 tables, 120+ RLS/storage policies, business-rule functions and triggers, seed configuration (fees BDT 35,000 / 15,000, roles, permissions, recipient groups, templates, CMS sections).
- **Public Website** — CMS-driven homepage (slider, focus areas, about, benefits, leadership, news, events, gallery, CTA), About/Membership/custom pages, Board (term selector, past presidents), Committees, Member Directory (privacy-filtered), News & Notices, Events, Gallery (photo/YouTube), Publications, Contact form, Membership Application with document upload, Application Tracking, Member & Staff login, password set/reset.
- **Admin Workspace** — dashboard (realtime), applications, members (+create/edit/approve/status/archive/export), verification queue, number reconciliation, data import, invoices, payments & receipts, renewals, fees & offers, vouchers & approvals, heads & accounts, membership reports, financial reports, SMS & e-mail (campaigns, templates, log, retry), contact messages, homepage/menus, pages, news, events (+registrations), gallery & publications, board & committees, staff users, roles & permissions, settings, audit logs.
- **Member Portal** — dashboard, personal & company profile (with verified-change requests), membership card & certificate (PDF), invoices (PDF), payment history (receipt PDF), renewal request (1–5 years), documents, notifications (realtime), event registration.
- **Edge Functions** — `invite-member`, `admin-users`, `dispatch-messages` (Resend + BulkSmsBD, retries with back-off), `annual-renewals`.
- **Tests** — 111 database assertions, concurrency test, unit tests, static frontend↔schema check.
- **Docs** — status, roadmap, schema/ERD, deployment & backup guide, test report.

### Fixed during QA
- Renewal generator invoiced the next *uncovered* year instead of the target year (could duplicate on re-run) → now invoices exactly the target year; idempotency test added.
- Renewal pricing for the current year used the 1 January fee instead of the fee in force on the invoice date.
- `auth.role()` NULL checks in privileged functions hardened with `coalesce`.
- Import validator variable/column name clash.
- Public UI: invisible outline buttons on dark backgrounds, mobile hero/focus-card overlap, crowded desktop header.
