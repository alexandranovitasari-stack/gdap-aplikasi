begin;
select set_config('request.jwt.claim.role','service_role',true);
insert into gdap_private.accounts(subject,username,display_name,role_name) values
 ('acacacac-acac-4cac-8cac-acacacacac01','inbox-test-admin','Inbox Test Admin','Admin'),
 ('acacacac-acac-4cac-8cac-acacacacac02','inbox-test-tech-a','Inbox Test Tech A','Teknisi'),
 ('acacacac-acac-4cac-8cac-acacacacac03','inbox-test-tech-b','Inbox Test Tech B','Teknisi');
insert into gdap_private.credentials(subject,password_hash) select subject,'$gdap$pbkdf2-sha256$1$600000$'||repeat('a',64)||'$'||repeat('b',64) from gdap_private.accounts where username like 'inbox-test-%';
select gdap_private.refresh_account_permissions(subject) from gdap_private.accounts where username like 'inbox-test-%';
update gdap_private.configuration set value=jsonb_build_object('enabledFrom',clock_timestamp(),'externalDelivery',false) where key='work_inbox';
create temp table inbox_test_result(checks integer) on commit drop;
do $$
declare headers jsonb; data_row jsonb; n integer; change_uuid uuid; event_uuid uuid; first_uuid uuid; report_uuid uuid; baseline_rows jsonb; baseline_outbox integer; result jsonb; attempt jsonb; rejected boolean; checks integer:=0;
begin
 attempt:=public.gdap_login_begin('inbox-test-admin','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('a',64));
 attempt:=public.gdap_login_begin('inbox-test-tech-a','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('b',64));
 attempt:=public.gdap_login_begin('inbox-test-tech-b','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('c',64));
 select coalesce(jsonb_agg(to_jsonb(b) order by table_name,ordinal),'[]'::jsonb) into baseline_rows from gdap_private.business_rows b;
 select count(*) into baseline_outbox from gdap_private.integration_outbox;
 select t.headers into headers from gdap_private.business_tables t where name='WorkOrders';
 select jsonb_agg(case h.value when 'ID_WO' then 'WO-INBOX-SYNTHETIC' when 'Nama_Teknisi' then 'Inbox Test Tech A' when 'Status_Pengerjaan' then 'Proses' else '' end order by h.ordinality) into data_row from jsonb_array_elements_text(headers) with ordinality h;
 insert into gdap_private.business_rows(table_name,ordinal,data) select 'WorkOrders',coalesce(max(ordinal),0)+1,data_row from gdap_private.business_rows where table_name='WorkOrders';
 for n in 1..25 loop
  insert into gdap_private.business_changes(actor,method,previous_tables) values('acacacac-acac-4cac-8cac-acacacacac01','inbox_test','{}') returning id into change_uuid;
  insert into gdap_private.wo_events(change_id,source_table,wo_key,wo_id,step,happened_at,kind,from_status,to_status,actor_name,team,note) values(change_uuid,'WorkOrders','wo-inbox-synthetic','WO-INBOX-SYNTHETIC',n,clock_timestamp()+n*interval '1 second','assigned','BARU','PROSES','Inbox Test Admin','Inbox Test Tech A','PRIVATE_REPORT_TEXT') returning id into event_uuid;
  if n=1 then first_uuid:=event_uuid;end if;
 end loop;
 insert into gdap_private.business_changes(actor,method,previous_tables) values('acacacac-acac-4cac-8cac-acacacacac02','inbox_test','{}') returning id into change_uuid;
 insert into gdap_private.wo_events(change_id,source_table,wo_key,wo_id,step,happened_at,kind,from_status,to_status,actor_name,team,note) values(change_uuid,'WorkOrders','wo-inbox-synthetic','WO-INBOX-SYNTHETIC',26,clock_timestamp()+interval '26 seconds','pending','PROSES','PENDING','Inbox Test Tech A','Inbox Test Tech A','PRIVATE_REPORT_TEXT') returning id into report_uuid;
 result:=public.gdap_work_inbox(repeat('b',64));if (result->>'unread')::integer<>25 or jsonb_array_length(result->'items')<>20 or result->>'nextCursor' is null then raise exception 'Task recipient or pagination mismatch';end if;checks:=checks+1;
 if result::text like '%PRIVATE_REPORT_TEXT%' or result::text like '%Inbox Test Admin%' then raise exception 'Inbox exposes report or actor data';end if;checks:=checks+1;
 result:=public.gdap_work_inbox(repeat('b',64),(result->>'nextCursor')::uuid);if jsonb_array_length(result->'items')<>5 or result->>'nextCursor' is not null then raise exception 'Second page mismatch';end if;checks:=checks+1;
 if (public.gdap_work_inbox(repeat('c',64))->>'unread')::integer<>0 then raise exception 'Other technician sees tasks';end if;checks:=checks+1;
 if (public.gdap_work_inbox(repeat('a',64))->>'unread')::integer<>1 then raise exception 'Admin report visibility mismatch';end if;checks:=checks+1;
 perform public.gdap_work_inbox_read(repeat('b',64),first_uuid);perform public.gdap_work_inbox_read(repeat('b',64),first_uuid);
 if (public.gdap_work_inbox(repeat('b',64),null,true)->>'unread')::integer<>24 or (select count(*) from gdap_private.inbox_reads where subject='acacacac-acac-4cac-8cac-acacacacac02')<>1 then raise exception 'Read receipt not idempotent';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_work_inbox_read(repeat('c',64),first_uuid);exception when insufficient_privilege then rejected:=true;end;if not rejected then raise exception 'Cross-account mark accepted';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_work_inbox(repeat('c',64),first_uuid);exception when invalid_parameter_value then rejected:=true;end;if not rejected then raise exception 'Cross-account cursor accepted';end if;checks:=checks+1;
 perform public.gdap_work_inbox_read(repeat('a',64));if (public.gdap_work_inbox(repeat('a',64))->>'unread')::integer<>0 or (public.gdap_work_inbox(repeat('b',64))->>'unread')::integer<>24 then raise exception 'Read-all crossed accounts';end if;checks:=checks+1;
 select id into event_uuid from gdap_private.wo_events where wo_key='wo-inbox-synthetic' and step=25;
 perform public.gdap_work_inbox_read(repeat('b',64),event_uuid);if (public.gdap_work_inbox(repeat('b',64))->>'unread')::integer<>0 then raise exception 'Earlier same-work updates remain unread';end if;checks:=checks+1;
 insert into gdap_private.business_rows(table_name,ordinal,data) select 'WorkOrders',(select max(ordinal)+1 from gdap_private.business_rows where table_name='WorkOrders'),jsonb_set(data,array['0'],'"WO-INBOX-OTHER"') from gdap_private.business_rows where table_name='WorkOrders' and data->>0='WO-INBOX-SYNTHETIC';
 insert into gdap_private.business_changes(actor,method,previous_tables) values('acacacac-acac-4cac-8cac-acacacacac01','inbox_test','{}') returning id into change_uuid;
 insert into gdap_private.wo_events(change_id,source_table,wo_key,wo_id,step,happened_at,kind,from_status,to_status,actor_name,team,note) values(change_uuid,'WorkOrders','wo-inbox-other','WO-INBOX-OTHER',1,clock_timestamp(),'assigned','BARU','PROSES','Inbox Test Admin','Inbox Test Tech A','');
 perform public.gdap_work_inbox_read(repeat('b',64),event_uuid);if (public.gdap_work_inbox(repeat('b',64))->>'unread')::integer<>1 then raise exception 'Different work order incorrectly acknowledged';end if;checks:=checks+1;
 delete from gdap_private.business_rows where table_name='WorkOrders' and data->>0='WO-INBOX-OTHER';
 insert into gdap_private.business_changes(actor,method,previous_tables) values('acacacac-acac-4cac-8cac-acacacacac01','inbox_test','{}') returning id into change_uuid;
 insert into gdap_private.wo_events(change_id,source_table,wo_key,wo_id,step,happened_at,kind,from_status,to_status,actor_name,team,note) values(change_uuid,'WorkOrders','wo-inbox-synthetic','WO-INBOX-SYNTHETIC',27,clock_timestamp()+interval '27 seconds','assigned','PROSES','PROSES','Inbox Test Admin','Inbox Test Tech A','') returning id into first_uuid;
 perform public.gdap_work_inbox_read(repeat('b',64),event_uuid);if (public.gdap_work_inbox(repeat('b',64))->>'unread')::integer<>1 then raise exception 'Reading old update acknowledged newer event';end if;checks:=checks+1;
 delete from gdap_private.permissions where subject='acacacac-acac-4cac-8cac-acacacacac02' and module='tugas';if jsonb_array_length(public.gdap_work_inbox(repeat('b',64))->'items')<>0 then raise exception 'Revoked permission still visible';end if;checks:=checks+1;
 perform gdap_private.refresh_account_permissions('acacacac-acac-4cac-8cac-acacacacac02');
 update gdap_private.business_rows set data=jsonb_set(data,array[(select (ordinality-1)::text from jsonb_array_elements_text(headers) with ordinality h where h.value='Nama_Teknisi')],'"Inbox Test Tech B"') where table_name='WorkOrders' and data->>0='WO-INBOX-SYNTHETIC';
 if jsonb_array_length(public.gdap_work_inbox(repeat('b',64))->'items')<>0 then raise exception 'Former assignee still sees task';end if;checks:=checks+1;
 if position('inbox_reads' in pg_get_functiondef('gdap_private.backup_payload()'::regprocedure))=0 then raise exception 'Receipts excluded from backup';end if;checks:=checks+1;
 if has_function_privilege('anon','public.gdap_work_inbox(text,uuid,boolean)','EXECUTE') or has_function_privilege('authenticated','public.gdap_work_inbox_read(text,uuid)','EXECUTE') or has_table_privilege('anon','gdap_private.inbox_reads','SELECT') then raise exception 'Inbox exposed directly';end if;checks:=checks+1;
 if (select count(*) from gdap_private.integration_outbox)<>baseline_outbox then raise exception 'External outbox changed';end if;checks:=checks+1;
 if (select coalesce(jsonb_agg(to_jsonb(b) order by table_name,ordinal),'[]'::jsonb) from gdap_private.business_rows b where not(table_name='WorkOrders' and data->>0='WO-INBOX-SYNTHETIC')) is distinct from baseline_rows then raise exception 'Real WO data changed';end if;checks:=checks+1;
 if checks<>18 then raise exception 'Check count mismatch';end if;
 insert into inbox_test_result values(checks);
end $$;
select checks from inbox_test_result;
rollback;
select 'PASS: 18 inbox checks; fixtures and read receipts rolled back' as result;
