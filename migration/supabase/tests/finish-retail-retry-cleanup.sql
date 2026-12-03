begin;
do $$ declare saved jsonb; actual jsonb; fixture uuid:='f0f0f0f0-f0f0-40f0-80f0-f0f0f0f0f001';begin
 select value into strict saved from gdap_private.configuration where key='retail_retry_checkpoint_20261122';
 select coalesce(jsonb_agg(data order by ordinal),'[]'::jsonb) into actual from gdap_private.business_rows where table_name='WorkOrders';
 if actual is distinct from saved->'saved'->'rows' then raise exception 'Original WO rows changed';end if;
 if exists(select 1 from gdap_private.files where owner_id=fixture) or exists(select 1 from storage.objects where bucket_id='gdap-private' and name like fixture::text||'/%') then raise exception 'Fixture photos not fully collected';end if;
 if exists(select 1 from gdap_private.files f where not (saved->'filesBefore') @> jsonb_build_array(f.id)) or exists(select 1 from jsonb_array_elements_text(saved->'filesBefore') old(id) where not exists(select 1 from gdap_private.files f where f.id=old.id::uuid)) then raise exception 'Original file ID set differs';end if;
 if exists(select 1 from gdap_private.business_changes where actor=fixture and method<>'cleanupUnusedUploads') then raise exception 'Unexpected fixture operation';end if;
 delete from gdap_private.business_changes where actor=fixture and method='cleanupUnusedUploads';
 update gdap_private.sessions set revoked_at=coalesce(revoked_at,now()) where subject=fixture;
 delete from gdap_private.login_handoffs where parent_hash in(select token_hash from gdap_private.sessions where subject=fixture);
 delete from gdap_private.web_qr where parent_hash in(select token_hash from gdap_private.sessions where subject=fixture) or result_hash in(select token_hash from gdap_private.sessions where subject=fixture);
 delete from gdap_private.sessions where subject=fixture and parent_hash is not null;delete from gdap_private.sessions where subject=fixture;
 delete from gdap_private.login_attempts where subject=fixture;delete from gdap_private.login_limits where bucket='account:migration-retail-retry';
 delete from gdap_private.permissions where subject=fixture;delete from gdap_private.credentials where subject=fixture;delete from gdap_private.accounts where subject=fixture;
 delete from gdap_private.configuration where key='retail_retry_checkpoint_20261122';
end $$;
commit;
select (select count(*) from gdap_private.accounts where active) active_accounts,(select count(*) from gdap_private.accounts where username like 'migration-%') fixture_accounts,(select count(*) from gdap_private.files) files,(select count(*) from gdap_private.wo_upload_intents) pending_intents,(select count(*) from gdap_private.integration_outbox) held_notifications;
