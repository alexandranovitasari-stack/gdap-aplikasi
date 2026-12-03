begin;
do $$
declare actor_id uuid:='adadadad-adad-4dad-8dad-adadadadad01';
begin
 if not exists(select 1 from gdap_private.accounts where subject=actor_id and username='migration-psb-retry-fixture') then raise exception 'Read-only fixture missing';end if;
 delete from gdap_private.business_rows where table_name='Data_PSB' and data->>11='PSB-a0a1c1ce-41c7-40d2-9911-13a292c27e3b' and data->>2='Migration Retry Fixture 20261122';
 if (select coalesce(jsonb_agg(data order by ordinal),'[]'::jsonb) from gdap_private.business_rows where table_name='Data_PSB') is distinct from (select value->'rows' from gdap_private.configuration where key='migration_psb_retry_checkpoint') then raise exception 'Original PSB rows differ';end if;
 update gdap_private.business_tables set headers=(select value->'headers' from gdap_private.configuration where key='migration_psb_retry_checkpoint'),formats=(select value->'formats' from gdap_private.configuration where key='migration_psb_retry_checkpoint'),revision=gen_random_uuid() where name='Data_PSB';
 if exists(select 1 from gdap_private.business_changes where actor=actor_id and method<>'simpanPendaftaranPSBNew') then raise exception 'Unexpected retry fixture writes';end if;
 delete from gdap_private.business_changes where actor=actor_id;
 delete from gdap_private.configuration where key='migration_psb_retry_checkpoint';
 if exists(select 1 from gdap_private.files where owner_id=actor_id) or exists(select 1 from gdap_private.business_changes where actor=actor_id) or exists(select 1 from gdap_private.network_changes where actor=actor_id) or exists(select 1 from gdap_private.wo_requests where actor=actor_id) then raise exception 'Unexpected fixture writes; inspect before cleanup';end if;
 update gdap_private.sessions set revoked_at=coalesce(revoked_at,now()) where subject=actor_id;
 delete from gdap_private.login_handoffs where parent_hash in(select token_hash from gdap_private.sessions where subject=actor_id);
 delete from gdap_private.web_qr where parent_hash in(select token_hash from gdap_private.sessions where subject=actor_id) or result_hash in(select token_hash from gdap_private.sessions where subject=actor_id);
 delete from gdap_private.sessions where subject=actor_id and parent_hash is not null;
 delete from gdap_private.sessions where subject=actor_id;
 delete from gdap_private.login_attempts where subject=actor_id;
 delete from gdap_private.login_limits where bucket='account:migration-psb-retry-fixture';
 delete from gdap_private.permissions where subject=actor_id;
 delete from gdap_private.credentials where subject=actor_id;
 delete from gdap_private.accounts where subject=actor_id;
end $$;
commit;
select (select count(*) from gdap_private.accounts where active) active_accounts,(select count(*) from gdap_private.accounts where username like 'migration-%') fixtures,(select count(*) from gdap_private.files) files,(select count(*) from gdap_private.network_rows) network_rows,(select count(*) from gdap_private.integration_outbox) outbox,(select count(*) from gdap_private.permissions) permissions;
