begin;
do $$
declare saved jsonb; current_rows jsonb; key_name text; request_column integer; secret_ids uuid[]; fixture uuid:='cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd';
begin
 select value into saved from gdap_private.configuration where key='migration_public_http_fixture';
 if saved is null then raise exception 'Fixture checkpoint missing';end if;
 select ordinality::integer-1 into request_column from gdap_private.business_tables,jsonb_array_elements_text(headers) with ordinality h(value,ordinality) where name='Data_PSB' and h.value='Request ID';
 delete from gdap_private.business_rows where table_name='Data_PSB' and data->>request_column like 'PUB-%-migration-public-http-fixture-0001' and data->>2='Migration Public HTTP Fixture';
 delete from gdap_private.business_rows where table_name='Data_Sales_PSB' and data->>0='S-PUBLIC-HTTP-FIXTURE';
 foreach key_name in array array['Data_PSB','Data_Sales_PSB'] loop
  select coalesce(jsonb_agg(data order by ordinal),'[]'::jsonb) into current_rows from gdap_private.business_rows where table_name=key_name;
  if current_rows is distinct from saved->key_name->'rows' then raise exception 'Existing rows changed; cleanup halted';end if;
  update gdap_private.business_tables set headers=saved->key_name->'headers',formats=saved->key_name->'formats',revision=gen_random_uuid() where name=key_name;
 end loop;
 select array_agg(distinct secret_id) into secret_ids from (
  select secret_id from gdap_private.sales_links where sales_id='S-PUBLIC-HTTP-FIXTURE'
  union all select (previous_tables->>'secretId')::uuid from gdap_private.business_changes where actor=fixture and method='kelolaLinkSalesPSB' and previous_tables->>'secretId' is not null
 ) s;
 delete from gdap_private.sales_links where sales_id='S-PUBLIC-HTTP-FIXTURE';
 delete from gdap_private.public_form_rates where sales_id='S-PUBLIC-HTTP-FIXTURE';
 delete from vault.secrets where id=any(secret_ids);
 delete from gdap_private.business_changes where actor=fixture or (method='kirimFormSalesPublik' and previous_tables->>'salesId'='S-PUBLIC-HTTP-FIXTURE');
 delete from gdap_private.credential_checks where subject=fixture;
 delete from gdap_private.sessions where subject=fixture;
 delete from gdap_private.login_attempts where subject=fixture;
 delete from gdap_private.login_limits where bucket='account:migration-public-http-fixture';
 delete from gdap_private.permissions where subject=fixture;
 delete from gdap_private.credentials where subject=fixture;
 delete from gdap_private.accounts where subject=fixture;
 delete from gdap_private.configuration where key='migration_public_http_fixture';
end;
$$;
commit;
select (select count(*) from gdap_private.accounts where active) as active_accounts,
 (select count(*) from gdap_private.accounts where username like 'migration-%') as test_accounts,
 (select count(*) from gdap_private.sales_links) as sales_links,
 (select count(*) from gdap_private.business_rows where table_name='Data_PSB') as customers,
 (select count(*) from gdap_private.files) as files;
