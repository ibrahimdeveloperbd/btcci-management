-- =============================================================================
-- 0900 Catalog seed: modules, features, permissions, platform roles,
-- configuration definitions, the "chamber of commerce" tenant template and an
-- internal pilot plan. These are product definitions (code), not tenant data.
-- =============================================================================

insert into public.modules (key, name, description, is_core, scope, depends_on, sort_order) values
  ('core',           '{"en":"Core","bn":"মূল"}',                        'Settings, users, roles and audit', true,  'tenant',   '{}', 0),
  ('platform',       '{"en":"Platform","bn":"প্ল্যাটফর্ম"}',            'SaaS control plane',               false, 'platform', '{}', 1),
  ('billing',        '{"en":"Billing","bn":"বিলিং"}',                   'Invoices, payments and receipts issued by the organization', false, 'tenant', '{}', 10),
  ('membership',     '{"en":"Membership","bn":"সদস্যপদ"}',              'Applications, members, renewals, cards', false, 'tenant', '{billing}', 20),
  ('finance',        '{"en":"Finance","bn":"অর্থ"}',                    'Income and expense vouchers with approvals', false, 'tenant', '{}', 30),
  ('communications', '{"en":"Communications","bn":"যোগাযোগ"}',          'Email and SMS',                    false, 'tenant', '{}', 40),
  ('board',          '{"en":"Board","bn":"পরিচালনা পর্ষদ"}',           'Board terms, positions and history', false, 'tenant', '{membership}', 50),
  ('documents',      '{"en":"Documents","bn":"নথিপত্র"}',              'Document library',                 false, 'tenant', '{}', 60),
  ('reports',        '{"en":"Reports","bn":"প্রতিবেদন"}',              'Reports and exports',              false, 'tenant', '{}', 70);

insert into public.features (key, module_key, kind, name, unit)
select 'module.' || key, key, 'module', name, null from public.modules where not is_core and scope = 'tenant';

insert into public.features (key, module_key, kind, name, unit) values
  ('limit.active_users',   'core',           'limit', '{"en":"Active staff users"}', 'users'),
  ('limit.members',        'membership',     'limit', '{"en":"Members"}',            'members'),
  ('limit.sms_per_month',  'communications', 'limit', '{"en":"SMS per month"}',      'messages'),
  ('limit.storage_gb',     'documents',      'limit', '{"en":"File storage"}',       'GB');

-- ------------------------------------------------------------------ permissions
insert into public.permissions (key, module_key, description, is_platform, risk_level, requires_mfa) values
  -- core: settings
  ('settings.organization.edit', 'core', 'Edit organization profile, language, timezone and currency', false, 'medium', false),
  ('settings.branding.edit',     'core', 'Edit logo, colours and login text', false, 'low', false),
  ('settings.config.edit',       'core', 'Edit organization configuration settings', false, 'medium', false),
  ('settings.modules.manage',    'core', 'Enable or disable modules within the plan', false, 'medium', false),
  ('settings.billing.read',      'core', 'See the organization''s SaaS plan and subscription', false, 'low', false),
  -- core: access
  ('access.users.read',          'core', 'See staff users and their roles', false, 'low', false),
  ('access.users.invite',        'core', 'Invite staff users', false, 'medium', false),
  ('access.users.manage',        'core', 'Suspend, reactivate or remove staff users', false, 'high', true),
  ('access.roles.read',          'core', 'See roles and their permissions', false, 'low', false),
  ('access.roles.assign',        'core', 'Change the roles of staff users', false, 'high', true),
  ('access.roles.manage',        'core', 'Create and edit roles', false, 'high', true),
  ('access.support.approve',     'core', 'Approve platform support write access', false, 'high', true),
  ('audit.read',                 'core', 'Read the organization audit log', false, 'low', false),
  -- membership
  ('membership.application.read',   'membership', 'See membership applications', false, 'low', false),
  ('membership.application.review', 'membership', 'Review applications and request corrections', false, 'medium', false),
  ('membership.application.decide', 'membership', 'Approve or reject applications', false, 'high', false),
  ('membership.member.read',        'membership', 'See members', false, 'low', false),
  ('membership.member.create',      'membership', 'Create members', false, 'medium', false),
  ('membership.member.edit',        'membership', 'Edit members', false, 'medium', false),
  ('membership.member.approve',     'membership', 'Approve members created by staff', false, 'high', false),
  ('membership.fees.manage',        'membership', 'Manage fee schedules and discounts', false, 'high', false),
  -- billing (the organization's own invoices to its members)
  ('billing.invoice.issue',   'billing', 'Issue invoices', false, 'medium', false),
  ('billing.invoice.void',    'billing', 'Void invoices', false, 'high', true),
  ('billing.payment.record',  'billing', 'Record payments received', false, 'high', true),
  ('billing.receipt.issue',   'billing', 'Issue money receipts', false, 'medium', false),
  -- finance
  ('finance.voucher.create',  'finance', 'Create vouchers (maker)', false, 'medium', false),
  ('finance.voucher.review',  'finance', 'Review vouchers (accounts officer)', false, 'medium', false),
  ('finance.voucher.approve', 'finance', 'Approve vouchers (approver)', false, 'high', true),
  ('finance.voucher.pay',     'finance', 'Pay or receive against vouchers (cashier)', false, 'high', true),
  ('finance.heads.manage',    'finance', 'Manage income and expense heads and accounts', false, 'medium', false),
  ('finance.reports.read',    'finance', 'Read finance reports', false, 'low', false),
  -- communications
  ('comms.template.manage',   'communications', 'Manage email and SMS templates', false, 'medium', false),
  ('comms.campaign.send',     'communications', 'Send individual and bulk messages', false, 'medium', false),
  ('comms.logs.read',         'communications', 'Read message logs', false, 'low', false),
  ('comms.providers.manage',  'communications', 'Configure email and SMS providers', false, 'high', true),
  -- board
  ('board.read',              'board', 'See the Board and its history', false, 'low', false),
  ('board.manage',            'board', 'Manage Board terms, positions and assignments', false, 'medium', false),
  -- documents
  ('documents.read',          'documents', 'Read documents', false, 'low', false),
  ('documents.upload',        'documents', 'Upload documents', false, 'low', false),
  ('documents.manage',        'documents', 'Manage document categories and retention', false, 'medium', false),
  -- reports and data
  ('reports.run',             'reports', 'Run reports', false, 'low', false),
  ('reports.define',          'reports', 'Create report definitions', false, 'medium', false),
  ('data.export',             'reports', 'Export data', false, 'high', true),
  ('data.import',             'reports', 'Import data', false, 'medium', false),
  -- platform
  ('platform.tenant.read',           'platform', 'See tenants', true, 'low', false),
  ('platform.tenant.create',         'platform', 'Provision tenants', true, 'high', true),
  ('platform.tenant.lifecycle',      'platform', 'Change tenant lifecycle status', true, 'high', true),
  ('platform.plan.manage',           'platform', 'Manage plans and prices', true, 'high', true),
  ('platform.subscription.manage',   'platform', 'Manage subscriptions', true, 'high', true),
  ('platform.billing.manage',        'platform', 'Manage SaaS invoices and payments', true, 'high', true),
  ('platform.entitlement.override',  'platform', 'Override tenant entitlements', true, 'high', true),
  ('platform.domain.manage',         'platform', 'Manage tenant domains', true, 'medium', true),
  ('platform.support.session.read',  'platform', 'Open read-only support sessions', true, 'medium', true),
  ('platform.support.session.write', 'platform', 'Request write support sessions', true, 'high', true),
  ('platform.user.manage',           'platform', 'Manage platform users', true, 'high', true),
  ('platform.config.global',         'platform', 'Manage global configuration', true, 'high', true),
  ('platform.audit.read',            'platform', 'Read the platform audit log', true, 'low', false);

insert into platform.platform_roles (key, name, description) values
  ('platform_super_admin', 'Platform Super Admin', 'Full control of the SaaS platform; no standing access to tenant data'),
  ('billing_admin',        'Billing Admin',        'Plans, subscriptions and SaaS billing'),
  ('support_agent',        'Support Agent',        'Tenant support through time-limited sessions'),
  ('platform_auditor',     'Platform Auditor',     'Read-only access to platform records and audit');

insert into platform.platform_role_permissions (role_key, permission_key)
select 'platform_super_admin', key from public.permissions where is_platform;
insert into platform.platform_role_permissions (role_key, permission_key) values
  ('billing_admin', 'platform.tenant.read'), ('billing_admin', 'platform.plan.manage'),
  ('billing_admin', 'platform.subscription.manage'), ('billing_admin', 'platform.billing.manage'),
  ('billing_admin', 'platform.entitlement.override'), ('billing_admin', 'platform.audit.read'),
  ('support_agent', 'platform.tenant.read'), ('support_agent', 'platform.domain.manage'),
  ('support_agent', 'platform.support.session.read'),
  ('platform_auditor', 'platform.tenant.read'), ('platform_auditor', 'platform.audit.read');

-- ------------------------------------------------------------------ configuration
insert into public.config_definitions (key, module_key, description, json_schema, allowed_scopes, is_protected, is_public, edit_permission, default_value) values
  ('branding.primary_color', 'core', 'Primary brand colour (sidebar, headers)',
     '{"type":"string","pattern":"^#[0-9A-Fa-f]{6}$"}', '{tenant}', false, true, 'settings.branding.edit', '"#1F2A44"'),
  ('branding.accent_color', 'core', 'Accent colour for primary actions',
     '{"type":"string","pattern":"^#[0-9A-Fa-f]{6}$"}', '{tenant}', false, true, 'settings.branding.edit', '"#2563EB"'),
  ('branding.logo_path', 'core', 'Logo object path in the tenant-public bucket',
     '{"type":["string","null"],"maxLength":300,"pattern":"^[0-9a-f-]{36}/branding/[A-Za-z0-9._-]+$"}', '{tenant}', false, true, 'settings.branding.edit', 'null'),
  ('branding.login_message', 'core', 'Short message on the sign-in page, per language',
     '{"type":"object","properties":{"en":{"type":"string","maxLength":200},"bn":{"type":"string","maxLength":200}},"additionalProperties":false}',
     '{tenant}', false, true, 'settings.branding.edit', '{}'),
  ('locale.date_format', 'core', 'Date display format',
     '{"type":"string","enum":["DD/MM/YYYY","YYYY-MM-DD","DD MMM YYYY"]}', '{tenant,user}', false, false, 'settings.config.edit', '"DD/MM/YYYY"'),
  ('locale.number_format', 'core', 'Number grouping (en-IN uses lakh and crore)',
     '{"type":"string","enum":["en-IN","en-US","bn-BD"]}', '{tenant,user}', false, false, 'settings.config.edit', '"en-IN"'),
  ('security.session_idle_minutes', 'core', 'Sign out after this many idle minutes',
     '{"type":"integer","minimum":5,"maximum":480}', '{tenant}', false, false, 'settings.config.edit', '60'),
  ('security.mfa_for_high_risk', 'core', 'High-risk actions require MFA (platform policy D-18)',
     '{"type":"boolean"}', '{tenant}', true, false, 'settings.config.edit', 'true'),
  ('security.separation_of_duties', 'core', 'Financial separation of duties is enforced (platform policy)',
     '{"type":"boolean","const":true}', '{tenant}', true, false, 'settings.config.edit', 'true');

-- ------------------------------------------------------------------ tenant template
insert into platform.tenant_templates (key, version, name, description, payload) values (
  'chamber_of_commerce', 1, 'Chamber of Commerce',
  'Roles, modules and defaults for a chamber or trade association',
  $json${
    "modules": ["billing", "membership", "finance", "communications", "board", "documents", "reports"],
    "config": {},
    "roles": [
      {"key": "owner", "is_protected": true,
       "name": {"en": "Organization Owner", "bn": "প্রতিষ্ঠানের মালিক"},
       "description": "Full control of the organization. Separation of duties still applies.",
       "permissions": ["*"]},
      {"key": "org_admin",
       "name": {"en": "Organization Admin", "bn": "প্রতিষ্ঠানের অ্যাডমিন"},
       "description": "Day-to-day administration. Cannot grant the Owner role.",
       "permissions": ["settings.organization.edit", "settings.branding.edit", "settings.config.edit",
         "settings.modules.manage", "settings.billing.read", "access.users.read", "access.users.invite",
         "access.users.manage", "access.roles.read", "access.roles.assign", "access.roles.manage", "audit.read",
         "membership.application.read", "membership.application.review", "membership.application.decide",
         "membership.member.read", "membership.member.create", "membership.member.edit", "membership.member.approve",
         "membership.fees.manage", "billing.invoice.issue", "billing.invoice.void", "finance.heads.manage",
         "finance.reports.read", "comms.template.manage", "comms.campaign.send", "comms.logs.read",
         "board.read", "board.manage", "documents.read", "documents.upload", "documents.manage",
         "reports.run", "reports.define", "data.export", "data.import"]},
      {"key": "membership_officer",
       "name": {"en": "Membership Officer", "bn": "সদস্যপদ কর্মকর্তা"},
       "permissions": ["membership.application.read", "membership.application.review", "membership.application.decide",
         "membership.member.read", "membership.member.create", "membership.member.edit", "membership.member.approve",
         "billing.invoice.issue", "comms.template.manage", "comms.campaign.send", "comms.logs.read",
         "documents.read", "documents.upload", "reports.run", "data.export", "data.import", "board.read"]},
      {"key": "maker",
       "name": {"en": "Maker", "bn": "মেকার"},
       "permissions": ["membership.member.read", "finance.voucher.create", "finance.reports.read",
         "documents.read", "documents.upload"]},
      {"key": "accounts_officer",
       "name": {"en": "Accounts Officer", "bn": "হিসাব কর্মকর্তা"},
       "permissions": ["membership.member.read", "billing.invoice.issue", "billing.invoice.void",
         "finance.voucher.review", "finance.heads.manage", "finance.reports.read",
         "documents.read", "documents.upload", "reports.run", "data.export"]},
      {"key": "approver",
       "name": {"en": "Approver", "bn": "অনুমোদনকারী"},
       "permissions": ["membership.member.read", "finance.voucher.approve", "finance.reports.read",
         "documents.read", "reports.run"]},
      {"key": "cashier",
       "name": {"en": "Cashier", "bn": "ক্যাশিয়ার"},
       "permissions": ["membership.member.read", "billing.payment.record", "billing.receipt.issue",
         "finance.voucher.pay", "finance.reports.read", "documents.read"]},
      {"key": "auditor",
       "name": {"en": "Auditor", "bn": "নিরীক্ষক"},
       "description": "Read-only by design.",
       "permissions": ["settings.billing.read", "access.users.read", "access.roles.read", "audit.read",
         "membership.application.read", "membership.member.read", "finance.reports.read", "comms.logs.read",
         "board.read", "documents.read", "reports.run", "data.export"]}
    ]
  }$json$::jsonb
);

-- ------------------------------------------------------------------ platform settings and pilot plan
-- base_domain and plan names/prices are open decisions (D-01, D-02). The pilot
-- plan is internal (not public, price 0) so the entitlement framework works
-- until commercial plans are decided in Phase 6.
insert into platform.settings (key, value) values ('base_domain', '"memberhub.localhost"');

do $$
declare
  v_plan uuid;
  v_version uuid;
begin
  insert into platform.subscription_plans (key, name, status, is_public)
  values ('pilot', 'Pilot (internal)', 'active', false) returning id into v_plan;
  insert into platform.plan_versions (plan_id, version, price, currency, billing_interval, trial_days, status)
  values (v_plan, 1, 0, 'BDT', 'year', 30, 'draft') returning id into v_version;
  insert into platform.plan_entitlements (plan_version_id, feature_key, enabled, limit_value)
  select v_version, f.key, true, null from public.features f;
end $$;

update platform.plan_versions set status = 'published', published_at = now()
 where plan_id = (select id from platform.subscription_plans where key = 'pilot');
