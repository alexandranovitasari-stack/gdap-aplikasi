begin;
do $$
declare saved jsonb; actual jsonb; sheet_name text; actor_id uuid:='cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcd01';
begin
 select value into saved from gdap_private.configuration where key='migration_wo_retry_fixture';if saved is null then raise exception 'Fixture checkpoint missing';end if;
 if (select count(*) from gdap_private.wo_requests where actor=actor_id)<>3 or (select count(*) from gdap_private.business_changes where actor=actor_id)<>3 then raise exception 'Unexpected fixture writes';end if;
 foreach sheet_name in array array['WorkOrders','WO_Proyek'] loop
  delete from gdap_private.business_rows where table_name=sheet_name and data->>2 in ('WO retry synthetic 20261122','WO retry browser 20261122') and data->>4='Synthetic test only';
  select coalesce(jsonb_agg(data order by ordinal),'[]'::jsonb) into actual from gdap_private.business_rows where table_name=sheet_name;
  if actual is distinct from saved->sheet_name->'rows' then raise exception 'Original rows differ: %',sheet_name;end if;
  update gdap_private.business_tables set headers=saved->sheet_name->'headers',formats=saved->sheet_name->'formats',revision=gen_random_uuid() where name=sheet_name;
 end loop;
 delete from gdap_private.integration_outbox where change_id in(select id from gdap_private.business_changes where actor=actor_id);
 delete from gdap_private.business_changes where actor=actor_id;
 delete from gdap_private.wo_requests where actor=actor_id;
 update gdap_private.sessions set revoked_at=coalesce(revoked_at,now()) where subject=actor_id;
 delete from gdap_private.login_handoffs where parent_hash in(select token_hash from gdap_private.sessions where subject=actor_id);
 delete from gdap_private.web_qr where parent_hash in(select token_hash from gdap_private.sessions where subject=actor_id) or result_hash in(select token_hash from gdap_private.sessions where subject=actor_id);
 delete from gdap_private.sessions where subject=actor_id and parent_hash is not null;
 delete from gdap_private.sessions where subject=actor_id;
 delete from gdap_private.login_attempts where subject=actor_id;
 delete from gdap_private.login_limits where bucket='account:migration-wo-retry-fixture';
 delete from gdap_private.permissions where subject=actor_id;
 delete from gdap_private.credentials where subject=actor_id;
 delete from gdap_private.accounts where subject=actor_id;
 delete from gdap_private.configuration where key='migration_wo_retry_fixture';
end $$;
commit;
select (select count(*) from gdap_private.accounts where active) active_accounts,(select count(*) from gdap_private.accounts where username like 'migration-%') fixtures,(select count(*) from gdap_private.wo_requests) receipts,(select count(*) from gdap_private.integration_outbox) queued_notifications,(select count(*) from gdap_private.network_rows) network_rows,(select count(*) from gdap_private.files) files;
