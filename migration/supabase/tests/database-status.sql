select jsonb_build_object(
 'project_phase','migration-staging',
 'private_tables',(select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('gdap_private','gdap_migration') and c.relkind='r'),
 'rls_tables',(select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('gdap_private','gdap_migration') and c.relkind='r' and c.relrowsecurity),
 'anon_schema_access',has_schema_privilege('anon','gdap_private','USAGE') or has_schema_privilege('anon','gdap_migration','USAGE'),
 'ordinary_user_schema_access',has_schema_privilege('authenticated','gdap_private','USAGE') or has_schema_privilege('authenticated','gdap_migration','USAGE'),
 'active_accounts',(select count(*) from gdap_private.accounts where active),
 'technical_actors',(select count(*) from gdap_private.accounts where not active and original_asset->>'technicalActor'='true'),
 'ipam_records',(select count(*) from gdap_private.ipam),
 'vlan_records',(select count(*) from gdap_private.vlan),
 'temporary_test_users',(select count(*) from auth.users where id='77777777-7777-4777-8777-777777777777'),
 'anonymous_rpc_access',exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'gdap_%' and has_function_privilege('anon',p.oid,'EXECUTE')),
 'authenticated_rpc_access',exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'gdap_%' and has_function_privilege('authenticated',p.oid,'EXECUTE')),
 'vault_client_access',has_table_privilege('anon','vault.decrypted_secrets','SELECT') or has_table_privilege('authenticated','vault.decrypted_secrets','SELECT')
) as migration_status;
