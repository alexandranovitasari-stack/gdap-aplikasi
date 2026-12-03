begin;
do $$
declare subjects uuid[];
begin
 select array_agg(subject) into subjects from gdap_private.accounts where username in ('migration-role-0','migration-role-1','migration-role-2','migration-role-3') and subject::text like 'dededede-dede-4ded-8ded-dedededede0_';
 if coalesce(cardinality(subjects),0)<>4 then raise exception 'Expected exactly four role fixtures';end if;
 if exists(select 1 from gdap_private.files where owner_id=any(subjects)) or exists(select 1 from gdap_private.business_changes where actor=any(subjects)) or exists(select 1 from gdap_private.network_changes where actor=any(subjects)) or exists(select 1 from gdap_private.backup_runs where actor=any(subjects)) then raise exception 'Unexpected fixture business data';end if;
 update gdap_private.sessions set revoked_at=coalesce(revoked_at,now()) where subject=any(subjects);
 delete from gdap_private.login_handoffs where parent_hash in(select token_hash from gdap_private.sessions where subject=any(subjects));
 delete from gdap_private.web_qr where parent_hash in(select token_hash from gdap_private.sessions where subject=any(subjects)) or result_hash in(select token_hash from gdap_private.sessions where subject=any(subjects));
 delete from gdap_private.sessions where subject=any(subjects) and parent_hash is not null;
 delete from gdap_private.sessions where subject=any(subjects);
 delete from gdap_private.login_attempts where subject=any(subjects);
 delete from gdap_private.login_limits where bucket in ('account:migration-role-0','account:migration-role-1','account:migration-role-2','account:migration-role-3');
 delete from gdap_private.permissions where subject=any(subjects);
 delete from gdap_private.credentials where subject=any(subjects);
 delete from gdap_private.accounts where subject=any(subjects);
end $$;
commit;
select (select count(*) from gdap_private.accounts where active) active_accounts,
 (select count(*) from gdap_private.accounts where username like 'migration-%') fixture_accounts,
 (select count(*) from gdap_private.files) files,
 (select count(*) from gdap_private.business_rows where table_name='Data_PSB') customers,
 (select count(*) from gdap_private.integration_outbox) queued_notifications;
