begin;
select set_config('request.jwt.claim.role','service_role',true);
insert into gdap_private.accounts(subject,username,display_name,role_name) values
 ('acacacac-acac-4cac-8cac-acacacacac11','push-test-admin','Push Test Admin','Admin'),
 ('acacacac-acac-4cac-8cac-acacacacac12','push-test-tech','Push Test Tech','Teknisi'),
 ('acacacac-acac-4cac-8cac-acacacacac13','push-test-other','Push Test Other','Teknisi');
insert into gdap_private.credentials(subject,password_hash) select subject,'$gdap$pbkdf2-sha256$1$600000$'||repeat('a',64)||'$'||repeat('b',64) from gdap_private.accounts where username like 'push-test-%';
select gdap_private.refresh_account_permissions(subject) from gdap_private.accounts where username like 'push-test-%';
update gdap_private.configuration set value=jsonb_build_object('enabledFrom',clock_timestamp(),'externalDelivery',false) where key='work_inbox';
update gdap_private.configuration set value='{"enabled":true}' where key='work_push';
-- Real devices can now be registered. Isolate synthetic deliveries in this
-- transaction; rollback below restores every actual device and queue row.
update gdap_private.push_devices set enabled=false where subject not in ('acacacac-acac-4cac-8cac-acacacacac11','acacacac-acac-4cac-8cac-acacacacac12','acacacac-acac-4cac-8cac-acacacacac13');
do $$ declare attempt jsonb; headers jsonb; row_data jsonb; c uuid; e uuid; r jsonb; job jsonb; old_lease uuid; checks integer:=0; wake_id text; original_clock text;
begin
 perform set_config('gdap.push_wake_request_id','',true);
 attempt:=public.gdap_login_begin('push-test-admin','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('d',64));
 attempt:=public.gdap_login_begin('push-test-tech','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('e',64));
 attempt:=public.gdap_login_begin('push-test-other','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('f',64));
 perform public.gdap_push_register(repeat('d',64),'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1','web','synthetic-admin-push-token-123456');
 perform public.gdap_push_register(repeat('e',64),'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2','android','synthetic-tech-push-token-123456');
 perform public.gdap_push_register(repeat('e',64),'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2','android','synthetic-tech-push-token-123456');
 if (select count(*) from gdap_private.push_devices where subject='acacacac-acac-4cac-8cac-acacacacac12')<>1 then raise exception 'Registration duplicates';end if;checks:=checks+1;
 select t.headers into headers from gdap_private.business_tables t where name='WorkOrders';
 select jsonb_agg(case h.value when 'ID_WO' then 'WO-PUSH-SYNTHETIC' when 'Nama_Teknisi' then 'Push Test Tech' when 'Status_Pengerjaan' then 'Proses' else '' end order by h.ordinality) into row_data from jsonb_array_elements_text(headers) with ordinality h;
 insert into gdap_private.business_rows(table_name,ordinal,data) select 'WorkOrders',coalesce(max(ordinal),0)+1,row_data from gdap_private.business_rows where table_name='WorkOrders';
 insert into gdap_private.business_changes(actor,method,previous_tables) values('acacacac-acac-4cac-8cac-acacacacac11','push_test','{}') returning id into c;
 insert into gdap_private.business_changes(actor,method,previous_tables) values('acacacac-acac-4cac-8cac-acacacacac11','push_test','{}') returning id into c;
 insert into gdap_private.wo_events(change_id,source_table,wo_key,wo_id,step,happened_at,kind,from_status,to_status,actor_name,team,note)
 values(c,'WorkOrders','wo-push-synthetic','WO-PUSH-SYNTHETIC',1,clock_timestamp(),'assigned','BARU','PROSES','Push Test Admin','Push Test Tech','') returning id into e;
 if (select count(*) from gdap_private.push_deliveries where event_id=e)<>1 or not exists(select 1 from gdap_private.push_deliveries where event_id=e and subject='acacacac-acac-4cac-8cac-acacacacac12') then raise exception 'Wrong assignment recipient';end if;checks:=checks+1;
 wake_id:=nullif(current_setting('gdap.push_wake_request_id',true),'');if wake_id is null then raise exception 'Queue insert did not wake dispatcher';end if;checks:=checks+1;
 if not exists(select 1 from net.http_request_queue where id=wake_id::bigint and url='https://ynfqolxzidbjvrujkbda.supabase.co/functions/v1/gdap-push') then raise exception 'Immediate wake has no HTTP request';end if;checks:=checks+1;
 if exists(select 1 from net._http_response where id=wake_id::bigint) then raise exception 'HTTP executed before transaction commit';end if;checks:=checks+1;
 r:=public.gdap_push_claim();if jsonb_array_length(r)<>1 then raise exception 'Claim failed';end if;job:=r->0;
 if jsonb_array_length(public.gdap_push_claim())<>0 then raise exception 'Concurrent duplicate claim';end if;checks:=checks+1;
 if public.gdap_push_finish((job->>'id')::uuid,gen_random_uuid(),'sent') then raise exception 'Wrong lease accepted';end if;checks:=checks+1;
 perform public.gdap_push_finish((job->>'id')::uuid,(job->>'lease')::uuid,'retry');
 if jsonb_array_length(public.gdap_push_claim())<>0 then raise exception 'Retry backoff ignored';end if;checks:=checks+1;
 update gdap_private.push_deliveries set ready_at=now()-interval '1 second' where event_id=e;
 r:=public.gdap_push_claim();old_lease:=(job->>'lease')::uuid;job:=r->0;
 if public.gdap_push_finish((job->>'id')::uuid,old_lease,'sent') then raise exception 'Expired lease accepted';end if;checks:=checks+1;
 perform public.gdap_push_finish((job->>'id')::uuid,(job->>'lease')::uuid,'unregistered');
 if exists(select 1 from gdap_private.push_devices where installation='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2' and enabled) then raise exception 'Unregistered device enabled';end if;checks:=checks+1;
 perform public.gdap_push_register(repeat('e',64),'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2','android','synthetic-tech-push-token-rotated');
 insert into gdap_private.business_changes(actor,method,previous_tables) values('acacacac-acac-4cac-8cac-acacacacac11','push_test','{}') returning id into c;
 insert into gdap_private.wo_events(change_id,source_table,wo_key,wo_id,step,happened_at,kind,from_status,to_status,actor_name,team,note)
 values(c,'WorkOrders','wo-push-synthetic','WO-PUSH-SYNTHETIC',2,clock_timestamp(),'assigned','BARU','PROSES','Push Test Admin','Push Test Tech','') returning id into e;
 if current_setting('gdap.push_wake_request_id',true)<>wake_id then raise exception 'Repeated enqueue scheduled another wake in the same transaction';end if;checks:=checks+1;
 perform public.gdap_work_inbox_read(repeat('e',64),e);r:=public.gdap_push_claim();if jsonb_array_length(r)<>0 then raise exception 'Read event pushed';end if;checks:=checks+1;
 insert into gdap_private.business_changes(actor,method,previous_tables) values('acacacac-acac-4cac-8cac-acacacacac11','push_test','{}') returning id into c;
 insert into gdap_private.wo_events(change_id,source_table,wo_key,wo_id,step,happened_at,kind,from_status,to_status,actor_name,team,note)
 values(c,'WorkOrders','wo-push-synthetic','WO-PUSH-SYNTHETIC',3,clock_timestamp(),'assigned','BARU','PROSES','Push Test Admin','Push Test Tech','') returning id into e;
 perform public.gdap_push_register(repeat('f',64),'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2','android','synthetic-tech-push-token-rotated');
 if jsonb_array_length(public.gdap_push_claim())<>0 then raise exception 'Account switch leaks old queue';end if;checks:=checks+1;
 perform public.gdap_push_register(repeat('e',64),'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2','android','synthetic-tech-push-token-rotated');
 insert into gdap_private.business_changes(actor,method,previous_tables) values('acacacac-acac-4cac-8cac-acacacacac11','push_test','{}') returning id into c;
 insert into gdap_private.wo_events(change_id,source_table,wo_key,wo_id,step,happened_at,kind,from_status,to_status,actor_name,team,note)
 values(c,'WorkOrders','wo-push-synthetic','WO-PUSH-SYNTHETIC',4,clock_timestamp(),'assigned','BARU','PROSES','Push Test Admin','Push Test Tech','') returning id into e;
 delete from gdap_private.permissions where subject='acacacac-acac-4cac-8cac-acacacacac12' and module='tugas';
 if jsonb_array_length(public.gdap_push_claim())<>0 then raise exception 'Revoked permissions accepted';end if;checks:=checks+1;
 perform gdap_private.refresh_account_permissions('acacacac-acac-4cac-8cac-acacacacac12');
 insert into gdap_private.business_changes(actor,method,previous_tables) values('acacacac-acac-4cac-8cac-acacacacac11','push_test','{}') returning id into c;
 insert into gdap_private.wo_events(change_id,source_table,wo_key,wo_id,step,happened_at,kind,from_status,to_status,actor_name,team,note)
 values(c,'WorkOrders','wo-push-synthetic','WO-PUSH-SYNTHETIC',5,clock_timestamp(),'assigned','BARU','PROSES','Push Test Admin','Push Test Tech','') returning id into e;
 update gdap_private.sessions set revoked_at=now() where token_hash=repeat('e',64);
 if jsonb_array_length(public.gdap_push_claim())<>0 then raise exception 'Logged out session pushed';end if;checks:=checks+1;
 insert into gdap_private.business_changes(actor,method,previous_tables) values('acacacac-acac-4cac-8cac-acacacacac12','push_test','{}') returning id into c;
 insert into gdap_private.business_changes(actor,method,previous_tables) values('acacacac-acac-4cac-8cac-acacacacac12','push_test','{}') returning id into c;
 insert into gdap_private.wo_events(change_id,source_table,wo_key,wo_id,step,happened_at,kind,from_status,to_status,actor_name,team,note)
 values(c,'WorkOrders','wo-push-synthetic','WO-PUSH-SYNTHETIC',6,clock_timestamp(),'pending','PROSES','PENDING','Push Test Tech','Push Test Tech','') returning id into e;
 if (select count(*) from gdap_private.push_deliveries where event_id=e)<>1 or not exists(select 1 from gdap_private.push_deliveries where event_id=e and subject='acacacac-acac-4cac-8cac-acacacacac11') then raise exception 'Admin report recipient mismatch';end if;checks:=checks+1;
 perform public.gdap_push_unregister(repeat('d',64),'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');if jsonb_array_length(public.gdap_push_claim())<>0 then raise exception 'Disabled device pushed';end if;checks:=checks+1;
 if has_function_privilege('anon','public.gdap_push_claim()','EXECUTE') or has_function_privilege('authenticated','public.gdap_push_register(text,uuid,text,text)','EXECUTE') or has_table_privilege('anon','gdap_private.push_devices','SELECT') then raise exception 'Push tables exposed';end if;checks:=checks+1;
 perform set_config('gdap.push_wake_request_id','',true);
 insert into gdap_private.push_deliveries(device_id,device_version,event_id,subject) select device_id,device_version,event_id,subject from gdap_private.push_deliveries where false;
 if nullif(current_setting('gdap.push_wake_request_id',true),'') is not null then raise exception 'Empty insert woke dispatcher';end if;checks:=checks+1;
 if has_function_privilege('anon','gdap_private.push_wake_after_enqueue()','EXECUTE') or has_function_privilege('authenticated','gdap_private.push_wake_after_enqueue()','EXECUTE') then raise exception 'Wake trigger callable by client';end if;checks:=checks+1;
 -- Fault injection is transaction-local and rolled back. Other sessions keep
 -- seeing the actual clock; no synthetic request is committed or sent.
 original_clock:=pg_get_functiondef('gdap_private.push_clock_tick()'::regprocedure);
 execute $mock$create or replace function gdap_private.push_clock_tick() returns bigint language plpgsql security definer set search_path='' as $body$begin raise exception 'Synthetic wake failure';end; $body$; $mock$;
 perform public.gdap_push_register(repeat('d',64),'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1','web','synthetic-admin-push-token-123456');
 insert into gdap_private.business_changes(actor,method,previous_tables) values('acacacac-acac-4cac-8cac-acacacacac12','push_test','{}') returning id into c;
 insert into gdap_private.wo_events(change_id,source_table,wo_key,wo_id,step,happened_at,kind,from_status,to_status,actor_name,team,note)
 values(c,'WorkOrders','wo-push-synthetic','WO-PUSH-SYNTHETIC',7,clock_timestamp(),'pending','PROSES','PENDING','Push Test Tech','Push Test Tech','') returning id into e;
 if not exists(select 1 from gdap_private.push_deliveries where event_id=e and state='pending') or nullif(current_setting('gdap.push_wake_request_id',true),'') is not null then raise exception 'Failed wake rolled back durable notification';end if;checks:=checks+1;
 execute original_clock;
 if checks<>21 then raise exception 'Checks missing: %',checks;end if;
end $$;
rollback;
select 'PASS: 21 push/wake/lease/session/permission checks; HTTP and fixtures rolled back' as result;
