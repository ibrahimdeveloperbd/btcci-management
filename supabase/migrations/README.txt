BTCCI - SQL files, run in this order in Supabase SQL Editor (one file per query, one at a time)

01_foundation.sql ............... Run
02_catalogs_and_platform.sql .... Run
03_identity_and_access.sql ...... Run
04_security_helpers.sql ......... Run
05_audit.sql .................... Run
06_config_and_entitlements.sql .. Run
07_tenant_rpcs.sql .............. Run
08_platform_rpcs.sql ............ Run
09_rls_and_grants.sql ........... Run
10_catalog_seed.sql ............. Run
11_function_privileges.sql ...... Run
   -> Check:  select count(*) from public.permissions;   must return 57
   -> Authentication -> Hooks -> Customize Access Token -> public.custom_access_token_hook

12_first_platform_admin.sql ..... ONLY after creating your own user (Authentication -> Users)
                                  Replace YOUR-EMAIL@example.com (2 places) first.
13_btcci_domain.sql ............. ONLY after creating BTCCI (address "btcci") in the Platform Console.

Every file must show "Success" before you run the next one.
If a file shows an error: stop, send a screenshot. Do not run the next file.
Run each file only once.
