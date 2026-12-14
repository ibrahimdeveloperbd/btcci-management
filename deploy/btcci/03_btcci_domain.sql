-- Step 4 (after creating BTCCI in the Platform Console with address "btcci"):
-- serve BTCCI at https://new.btcci.org.bd, so its sign-in page shows BTCCI branding
-- and invitation links use this address.

update platform.tenant_domains set is_primary = false
 where tenant_id = (select id from platform.tenants where slug = 'btcci');

insert into platform.tenant_domains (tenant_id, hostname, kind, is_primary, verified_at, ssl_status)
select id, 'new.btcci.org.bd', 'custom', true, now(), 'active' from platform.tenants where slug = 'btcci'
on conflict (hostname) do update set is_primary = true, verified_at = now(), ssl_status = 'active';

insert into audit.platform_audit_logs (action, entity_type, entity_id, target_tenant_id, after)
select 'tenant.domain_added', 'tenant_domain', 'new.btcci.org.bd', id, '{"hostname":"new.btcci.org.bd","primary":true}'
  from platform.tenants where slug = 'btcci';

-- Must show new.btcci.org.bd as primary:
select hostname, kind, is_primary from platform.tenant_domains
 where tenant_id = (select id from platform.tenants where slug = 'btcci');
