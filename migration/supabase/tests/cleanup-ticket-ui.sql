begin;
do $$
declare saved jsonb; actual jsonb; subjects uuid[]:=array['acacacac-acac-4aca-8aca-acacacacac01','acacacac-acac-4aca-8aca-acacacacac02']::uuid[];
begin
 select value into saved from gdap_private.configuration where key='migration_ticket_ui_fixture';
 if saved is null then raise exception 'Fixture checkpoint missing';end if;
 delete from gdap_private.business_rows where table_name='WorkOrders' and data->>2='Audit <b data-fixture="ticket-ui">Aman & kutip</b>' and data->>4='Alamat uji <img src=x> & "kutip"';
 select coalesce(jsonb_agg(data order by ordinal),'[]'::jsonb) into actual from gdap_private.business_rows where table_name='WorkOrders';
 if actual is distinct from saved->'rows' then raise exception 'Existing work orders differ; cleanup halted';end if;
 update gdap_private.business_tables set headers=saved->'headers',formats=saved->'formats',revision=gen_random_uuid() where name='WorkOrders';
 delete from gdap_private.integration_outbox where change_id in(select id from gdap_private.business_changes where actor=any(subjects));
 delete from gdap_private.business_changes where actor=any(subjects);
 delete from gdap_private.wo_requests where actor=any(subjects);
 update gdap_private.sessions set revoked_at=coalesce(revoked_at,now()) where subject=any(subjects);
 delete from gdap_private.login_handoffs where parent_hash in(select token_hash from gdap_private.sessions where subject=any(subjects));
 delete from gdap_private.web_qr where parent_hash in(select token_hash from gdap_private.sessions where subject=any(subjects)) or result_hash in(select token_hash from gdap_private.sessions where subject=any(subjects));
 delete from gdap_private.sessions where subject=any(subjects) and parent_hash is not null;
 delete from gdap_private.sessions where subject=any(subjects);
 delete from gdap_private.login_attempts where subject=any(subjects);
 delete from gdap_private.login_limits where bucket in ('account:migration-ticket-ui-0','account:migration-ticket-ui-1');
 delete from gdap_private.permissions where subject=any(subjects);
 delete from gdap_private.credentials where subject=any(subjects);
 delete from gdap_private.accounts where subject=any(subjects);
 delete from gdap_private.configuration where key='migration_ticket_ui_fixture';
end $$;
commit;
select (select count(*) from gdap_private.accounts where active) active_accounts,
 (select count(*) from gdap_private.accounts where username like 'migration-%') fixtures,
 (select count(*) from gdap_private.files) files,
 (select count(*) from gdap_private.integration_outbox) queued_notifications;
