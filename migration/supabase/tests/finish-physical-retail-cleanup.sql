begin;
do $$ declare saved jsonb; actual jsonb; fixture uuid:='e5e5e5e5-e5e5-45e5-85e5-e5e5e5e5e501'; begin
 select value into strict saved from gdap_private.configuration where key='physical_retail_checkpoint_20261122';
 select coalesce(jsonb_agg(data order by ordinal),'[]'::jsonb) into actual from gdap_private.business_rows where table_name='WorkOrders';
 if actual is distinct from saved->'saved'->'rows' then raise exception 'Original retail WO rows changed; stop cleanup';end if;
 if exists(select 1 from gdap_private.files where id='4f3508fe-548b-4126-ba8f-5c0865bcb0a3') or exists(select 1 from storage.objects where bucket_id='gdap-private' and name like '%4f3508fe-548b-4126-ba8f-5c0865bcb0a3%') then raise exception 'Disposable photo collection incomplete';end if;
 if exists(select 1 from gdap_private.files f where not (saved->'filesBefore') @> jsonb_build_array(f.id)) or exists(select 1 from jsonb_array_elements_text(saved->'filesBefore') old(id) where not exists(select 1 from gdap_private.files f where f.id=old.id::uuid)) then raise exception 'Original file ID set differs';end if;
 if exists(select 1 from gdap_private.business_changes where actor=fixture and (method<>'cleanupUnusedUploads' or previous_tables->>'fileId'<>'4f3508fe-548b-4126-ba8f-5c0865bcb0a3')) then raise exception 'Unexpected verifier changes';end if;
 delete from gdap_private.business_changes where actor=fixture and method='cleanupUnusedUploads' and previous_tables->>'fileId'='4f3508fe-548b-4126-ba8f-5c0865bcb0a3';
 update gdap_private.sessions set revoked_at=coalesce(revoked_at,now()) where subject=fixture;
 delete from gdap_private.login_handoffs where parent_hash in(select token_hash from gdap_private.sessions where subject=fixture);
 delete from gdap_private.web_qr where parent_hash in(select token_hash from gdap_private.sessions where subject=fixture) or result_hash in(select token_hash from gdap_private.sessions where subject=fixture);
 delete from gdap_private.sessions where subject=fixture and parent_hash is not null;
 delete from gdap_private.sessions where subject=fixture;
 delete from gdap_private.login_attempts where subject=fixture;
 delete from gdap_private.login_limits where bucket='account:migration-physical-checker';
 delete from gdap_private.permissions where subject=fixture;
 delete from gdap_private.credentials where subject=fixture;
 delete from gdap_private.accounts where subject=fixture and username='migration-physical-checker';
 delete from gdap_private.configuration where key='physical_retail_checkpoint_20261122';
end $$;
commit;
select (select count(*) from gdap_private.accounts where active) as active_accounts,
 (select count(*) from gdap_private.accounts where username like 'migration-%') as fixture_accounts,
 (select count(*) from gdap_private.files) as files,
 (select count(*) from gdap_private.integration_outbox) as held_notifications,
 (select count(*) from gdap_private.business_rows where data->>0='WO-UJI-HP-20261122') as fixture_projects;
