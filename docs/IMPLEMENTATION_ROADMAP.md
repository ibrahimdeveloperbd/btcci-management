# Implementation Roadmap

| Phase | Scope | Status |
|---|---|---|
| 0 — Discovery | Owner chose a fresh build; requirements PDF analysed; no legacy code inspected or reused | ✅ |
| 1 — Foundation | Vite/React/TS/Tailwind app, design system (Navy #18263D / Gold #9B742C), EN/BN i18n, Supabase Auth, roles & permissions, audit framework, migrations | ✅ |
| 2 — Membership | Applications, tracking, review/approve/reject, numbering, directory, member records, status management | ✅ |
| 3 — Member Portal | Login, activation, dashboard, profile/company, documents, card, certificate | ✅ |
| 4 — Fees & Finance | Fee schedules, offers, registration/renewal/multi-year invoices, payments, receipts, vouchers with SoD, ledger, reports | ✅ |
| 5 — SMS & E-mail | Resend & BulkSmsBD functions, templates, recipient groups, automated notifications, logs, retries | ✅ code · ⏳ credentials |
| 6 — Website & CMS | Homepage slider/sections/menus, pages, news/notices, events, gallery, publications, contact | ✅ |
| 7 — Governance | Board terms/positions/members, past presidents, committees | ✅ |
| 8 — Reports & Admin | Dashboards, membership & financial reports, Excel/PDF export, users, roles, settings, audit logs | ✅ |
| 9 — Data Migration | Import tooling (dry-run, validation, duplicates, error report, commit, rollback) + reconciliation | ✅ tooling · ⏳ approved source file & mapping from BTCCI |
| 10 — QA & Deployment | Automated tests done; staging run, credentials, content entry, training, go-live | ⏳ |

## Next steps (recommended order)

1. **Provision staging Supabase** → `supabase db push` → deploy functions → create first Super Admin (DEPLOYMENT_GUIDE §3).
2. **Configure** organisation details, sectors, heads/accounts, fees, templates (EN/BN), directory fields.
3. **Run the staging scenarios** in TEST_REPORT "Still to run".
4. **Content entry** (CMS) by BTCCI staff; board and committees.
5. **Data migration:** BTCCI supplies the approved member master file → dry run → review error report → commit → prepare reconciliation mapping → second person approves → apply.
6. **Production** cut-over, activation invitations in batches, staff training.
7. **Post-launch backlog:** delivery-report webhooks (Resend/BulkSmsBD), PDF receipt attachments, WYSIWYG editor, online payment gateway (if approved), CAPTCHA on public forms, column-level hiding of internal remarks, HR & Payroll (separate scope).
