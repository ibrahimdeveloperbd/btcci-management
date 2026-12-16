-- =====================================================================
-- BTCCI — 0008 Reference & configuration seed (idempotent)
-- No member, user or financial data is seeded.
-- =====================================================================

insert into public.membership_categories(code, name_en, name_bn, is_public_applicable, sort_order) values
  ('general',   'General',   'সাধারণ',  true,  1),
  ('associate', 'Associate', 'সহযোগী',  true,  2),
  ('honorary',  'Honorary',  'সম্মানসূচক', false, 3)
on conflict (code) do nothing;

insert into public.permissions(code, module, description) values
  ('members.view','Membership','View member records'),
  ('members.create','Membership','Create member records (start as Pending Approval)'),
  ('members.edit','Membership','Edit member records'),
  ('members.approve','Membership','Approve pending members (allocates number)'),
  ('members.status','Membership','Suspend / activate / mark left / archive'),
  ('members.verify','Membership','Verify member profile & documents'),
  ('members.activate','Membership','Send account activation invitations'),
  ('members.reconcile','Membership','Prepare / approve / apply membership-number reconciliation'),
  ('members.export','Membership','Export member data'),
  ('applications.view','Applications','View membership applications'),
  ('applications.review','Applications','Review applications / request clarification'),
  ('applications.approve','Applications','Approve or reject applications'),
  ('invoices.view','Billing','View invoices'),
  ('invoices.create','Billing','Create invoices / run renewals'),
  ('invoices.cancel','Billing','Cancel unpaid invoices'),
  ('payments.view','Billing','View payments & receipts'),
  ('payments.record','Billing','Record & confirm payments'),
  ('payments.reverse','Billing','Reverse payments'),
  ('fees.configure','Billing','Configure fee schedules & discounts'),
  ('finance.view','Finance','View finance heads & accounts'),
  ('finance.configure','Finance','Configure income/expense heads & accounts'),
  ('vouchers.view','Finance','View vouchers'),
  ('vouchers.create','Finance','Create & submit vouchers (Maker)'),
  ('vouchers.review','Finance','Review vouchers (Accounts Officer)'),
  ('vouchers.approve','Finance','Approve vouchers (Approver)'),
  ('vouchers.pay','Finance','Pay / receive vouchers (Cashier)'),
  ('vouchers.reverse','Finance','Reverse posted vouchers'),
  ('reports.membership','Reports','Membership reports'),
  ('reports.finance','Reports','Financial reports & ledger'),
  ('communications.view','Communications','View message logs & templates'),
  ('communications.send','Communications','Send SMS / e-mail campaigns'),
  ('communications.templates','Communications','Edit message templates'),
  ('cms.manage','Website','Manage website content'),
  ('events.manage','Website','Manage event registrations'),
  ('governance.manage','Governance','Manage board & committees'),
  ('imports.manage','System','Import data'),
  ('users.manage','System','Manage staff users'),
  ('roles.manage','System','Manage roles & permissions'),
  ('settings.manage','System','Manage system configuration'),
  ('audit.view','System','View audit logs')
on conflict (code) do nothing;

insert into public.roles(code, name, description, is_system) values
  ('super_admin','Super Admin','Full control of the system', true),
  ('maker','Maker','Prepares and submits vouchers', true),
  ('accounts_officer','Accounts Officer','Reviews vouchers', true),
  ('approver','Approver','Approves vouchers', true),
  ('cashier','Cashier','Pays/receives approved vouchers and records member payments', true),
  ('auditor','Auditor','Read-only access to records, reports and audit logs', true),
  ('membership_officer','Membership Officer','Handles applications and member records', false),
  ('content_editor','Content Editor','Manages website content', false)
on conflict (code) do nothing;

with m(role, perms) as (values
  ('maker',            array['finance.view','vouchers.view','vouchers.create']),
  ('accounts_officer', array['finance.view','vouchers.view','vouchers.review','invoices.view','payments.view','reports.finance']),
  ('approver',         array['finance.view','vouchers.view','vouchers.approve','reports.finance']),
  ('cashier',          array['finance.view','vouchers.view','vouchers.pay','invoices.view','payments.view','payments.record','members.view']),
  ('auditor',          array['members.view','applications.view','invoices.view','payments.view','finance.view','vouchers.view',
                             'reports.membership','reports.finance','communications.view','audit.view']),
  ('membership_officer', array['members.view','members.create','members.edit','members.verify','members.activate','members.export',
                             'applications.view','applications.review','invoices.view','invoices.create','payments.view',
                             'reports.membership','communications.view']),
  ('content_editor',   array['cms.manage','events.manage','governance.manage'])
)
insert into public.role_permissions(role_id, permission_code)
select r.id, unnest(m.perms) from m join public.roles r on r.code = m.role
on conflict do nothing;

insert into public.fee_schedules(fee_type, category_code, amount, effective_from, description)
select * from (values
  ('registration', null::text, 35000.00, date '2026-01-01', 'One-time registration fee'),
  ('renewal',      null::text, 15000.00, date '2026-01-01', 'Annual membership (renewal) fee')) v(a,b,c,d,e)
where not exists (select 1 from public.fee_schedules);

insert into public.finance_heads(head_type, code, name_en, system_key, sort_order) values
  ('income','REG','Registration Fee','registration_fee',1),
  ('income','SUB','Subscription Fee','subscription_fee',2),
  ('income','ADV','Advertisement',null,3),
  ('income','DON','Donation',null,4),
  ('income','B2B','B2B Registration Fee',null,5),
  ('expense','OFF','Office Rent',null,1),
  ('expense','SAL','Salaries & Allowances',null,2),
  ('expense','UTL','Utilities',null,3),
  ('expense','EVT','Event Expenses',null,4),
  ('expense','MISC','Miscellaneous',null,9)
on conflict do nothing;

insert into public.finance_accounts(name, account_type) values ('Cash in Hand','cash') on conflict do nothing;

insert into public.recipient_groups(code, label, sort_order) values
  ('all','All Member',1),('paid','Paid Member',2),('due','Due Member',3),('collected','Collected Member',4),
  ('unpaid','Unpaid Member',5),('active','Active Member',6),('inactive','Inactive Member',7),
  ('employee','Employee',8),('left','Left Member',9)
on conflict (code) do nothing;

insert into public.app_settings(key, value, is_public, description) values
  ('allow_partial_payments', 'false', false, 'Allow partial payments against an invoice (policy decision)'),
  ('email_enabled', 'true', false, 'Send transactional e-mails'),
  ('sms_enabled', 'true', false, 'Send transactional SMS'),
  ('event_registration_enabled', 'true', true, 'Members may register for events in the portal'),
  ('directory_fields', '["membership_number","company_name","representative","designation","category_code","sector","website","logo_path"]', true, 'Fields shown in the public member directory'),
  ('organization', '{"name_en":"Bangladesh Thai Chamber of Commerce & Industry","name_bn":"বাংলাদেশ থাই চেম্বার অব কমার্স অ্যান্ড ইন্ডাস্ট্রি","short":"BTCCI","address":"","phone":"","email":"","website":"https://btcci.org.bd","facebook":"","linkedin":"","youtube":""}', true, 'Organisation contact details (edit in System Settings)'),
  ('invoice_terms', '"Payment is due within 30 days. Membership year runs 1 January – 31 December."', true, 'Terms printed on invoices')
on conflict (key) do nothing;

-- Message templates (English; Bangla variants editable in Admin → Communications → Templates)
insert into public.message_templates(code, channel, name, subject_en, body_en) values
  ('application_received','email','Application received','BTCCI membership application received — {{tracking_id}}',
   'Dear {{name}},\n\nThank you for applying for BTCCI membership on behalf of {{company}}. Your tracking ID is {{tracking_id}}. You can track your application on our website.\n\nRegards,\n{{org_name}}'),
  ('application_received','sms','Application received',null,'BTCCI: Application received. Tracking ID {{tracking_id}}.'),
  ('application_status','email','Application status update','BTCCI application {{tracking_id}}: {{status}}',
   'Your BTCCI membership application {{tracking_id}} is now: {{status}}.\n{{remarks}}\n\nRegards,\n{{org_name}}'),
  ('application_approved','email','Application approved','Welcome to BTCCI — Membership {{membership_number}}',
   'Dear {{name}},\n\nCongratulations! Your membership application has been approved. Your membership number is {{membership_number}}. You will receive a separate e-mail to activate your member account.\n\nRegards,\n{{org_name}}'),
  ('application_approved','sms','Application approved',null,'BTCCI: Congratulations! Membership approved. No. {{membership_number}}.'),
  ('invoice_issued','email','Invoice issued','BTCCI invoice {{invoice_number}}',
   'Dear {{name}},\n\nInvoice {{invoice_number}} for BDT {{amount}} has been issued, due {{due_date}}. You can view it in the Member Portal.\n\nRegards,\n{{org_name}}'),
  ('renewal_invoice','email','Annual renewal invoice','BTCCI annual membership renewal — {{invoice_number}}',
   'Dear {{name}},\n\nYour annual membership renewal invoice {{invoice_number}} for BDT {{amount}} is due by {{due_date}}. Please pay to keep your membership active.\n\nRegards,\n{{org_name}}'),
  ('renewal_invoice','sms','Annual renewal invoice',null,'BTCCI: Renewal invoice {{invoice_number}} BDT {{amount}} due {{due_date}}.'),
  ('payment_received','email','Payment received','BTCCI payment received — receipt {{receipt_number}}',
   'Dear {{name}},\n\nWe have received BDT {{amount}} on {{payment_date}} against invoice {{invoice_number}}. Money receipt: {{receipt_number}}. Membership valid until: {{valid_until}}.\n\nRegards,\n{{org_name}}'),
  ('payment_received','sms','Payment received',null,'BTCCI: BDT {{amount}} received. Receipt {{receipt_number}}. Valid until {{valid_until}}. Thank you.')
on conflict (code, channel) do nothing;

update public.message_templates set body_en = replace(body_en, '\n', E'\n');

insert into public.cms_sections(section_key, title_en, title_bn, body_en, items, sort_order) values
  ('about','About BTCCI','বিটিসিসিআই সম্পর্কে','The Bangladesh Thai Chamber of Commerce & Industry promotes trade, investment and business cooperation between Bangladesh and Thailand.','[]',1),
  ('focus_areas','Our Focus Areas','আমাদের কার্যক্ষেত্র',null,
   '[{"title_en":"Trade Promotion","text_en":"Facilitating bilateral trade between Bangladesh and Thailand.","icon":"TrendingUp"},
     {"title_en":"Investment","text_en":"Connecting investors with opportunities in both countries.","icon":"Briefcase"},
     {"title_en":"Business Networking","text_en":"B2B meetings, delegations and events for members.","icon":"Users"},
     {"title_en":"Policy Advocacy","text_en":"Representing member interests to policymakers.","icon":"Landmark"}]',2),
  ('benefits','Membership Benefits','সদস্যপদের সুবিধা',null,
   '[{"title_en":"Business matchmaking with Thai companies"},{"title_en":"Trade delegations and exhibitions"},
     {"title_en":"Listing in the BTCCI member directory"},{"title_en":"Recommendation letters for visas and business"},
     {"title_en":"Seminars, workshops and networking events"},{"title_en":"Market information and publications"}]',3),
  ('membership_cta','Become a Member','সদস্য হোন','Join a network of businesses building Bangladesh–Thailand trade.','[]',4)
on conflict (section_key) do nothing;

insert into public.cms_menu_items(menu, label_en, label_bn, url, sort_order)
select * from (values
  ('main','Home','হোম','/',1),('main','About','আমাদের সম্পর্কে','/about',2),('main','Board','পরিচালনা পর্ষদ','/board',3),
  ('main','Committees','কমিটি','/committees',4),('main','Membership','সদস্যপদ','/membership',5),
  ('main','Directory','সদস্য তালিকা','/directory',6),('main','News','সংবাদ','/news',7),('main','Events','ইভেন্ট','/events',8),
  ('main','Gallery','গ্যালারি','/gallery',9),('main','Publications','প্রকাশনা','/publications',10),('main','Contact','যোগাযোগ','/contact',11)
) v(a,b,c,d,e) where not exists (select 1 from public.cms_menu_items);

insert into public.cms_pages(slug, title_en, title_bn, body_en, status) values
  ('about','About BTCCI','বিটিসিসিআই সম্পর্কে','<p>Content to be provided by BTCCI. Edit this page in Admin → Website → Pages.</p>','published'),
  ('membership','Membership','সদস্যপদ','<p>BTCCI offers General and Associate membership. Honorary membership is conferred by the Board of Directors by invitation.</p><p>Registration fee: BDT 35,000 (one-time). Annual fee: BDT 15,000. Membership year: 1 January – 31 December.</p>','published')
on conflict (slug) do nothing;

insert into public.board_positions(name_en, rank) values
  ('President',1),('Senior Vice President',2),('Vice President',3),('Secretary General',4),('Treasurer',5),('Director',10)
on conflict do nothing;

-- Ensure counters exist
insert into app.counters(scope, last_value) values ('membership_number', 0) on conflict do nothing;
