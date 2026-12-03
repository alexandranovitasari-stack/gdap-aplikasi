begin;
do $$
declare actor_id uuid:='edededed-eded-4ded-8ded-ededededed01';
begin
 if not exists(select 1 from gdap_private.accounts where subject=actor_id and username='migration-full-recovery-fixture') then raise exception 'Read-only fixture missing';end if;
 if exists(select 1 from gdap_private.files where owner_id=actor_id) or exists(select 1 from gdap_private.business_changes where actor=actor_id) or exists(select 1 from gdap_private.network_changes where actor=actor_id) or exists(select 1 from gdap_private.wo_requests where actor=actor_id) then raise exception 'Unexpected fixture writes; inspect before cleanup';end if;
 update gdap_private.sessions set revoked_at=coalesce(revoked_at,now()) where subject=actor_id;
 delete from gdap_private.login_handoffs where parent_hash in(select token_hash from gdap_private.sessions where subject=actor_id);
 delete from gdap_private.web_qr where parent_hash in(select token_hash from gdap_private.sessions where subject=actor_id) or result_hash in(select token_hash from gdap_private.sessions where subject=actor_id);
 delete from gdap_private.sessions where subject=actor_id and parent_hash is not null;
 delete from gdap_private.sessions where subject=actor_id;
 delete from gdap_private.login_attempts where subject=actor_id;
 delete from gdap_private.login_limits where bucket='account:migration-full-recovery-fixture';
 delete from gdap_private.permissions where subject=actor_id;
 delete from gdap_private.credentials where subject=actor_id;
 delete from gdap_private.accounts where subject=actor_id;
 delete from gdap_private.configuration where key='migration_recovery_export_20261122';
end $$;
commit;
select (select count(*) from gdap_private.accounts where active) active_accounts,(select count(*) from gdap_private.accounts where username like 'migration-%') fixtures,(select count(*) from gdap_private.files) files,(select count(*) from gdap_private.network_rows) network_rows,(select count(*) from gdap_private.integration_outbox) outbox,(select count(*) from gdap_private.permissions) permissions;
