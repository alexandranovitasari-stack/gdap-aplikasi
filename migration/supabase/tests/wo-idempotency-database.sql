begin;
select set_config('request.jwt.claim.role','service_role',true);
insert into gdap_private.accounts(subject,username,display_name,role_name) values('cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcd01','migration-wo-retry-fixture','WO Retry Fixture','Administrator');
insert into gdap_private.credentials(subject,password_hash) values('cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcd01','$gdap$pbkdf2-sha256$1$600000$'||repeat('a',64)||'$'||repeat('b',64));
insert into gdap_private.permissions(subject,module,action) select 'cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcd01',module,action from unnest(array['dashboard','tugas','tiket','proyek','absensi','lembur','jadwal','pengaturan','akun','pelanggan']) module cross join unnest(array['lihat','tambah','edit','hapus']) action;
do $$
declare attempt jsonb; context jsonb; expected jsonb; changes jsonb; result jsonb; first_result jsonb; rejected boolean; requests integer; audits integer; notices integer; method text; table_name text; request_key uuid; checks integer:=0;
begin
 attempt:=public.gdap_login_begin('migration-wo-retry-fixture','web');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('c',64));
 foreach method in array array['createTicket','simpanWOProyek','updateLaporanProyek','updateTicket','updateTicketProyek','deleteTicket','deleteTicketProyek'] loop
  table_name:=case when method in ('createTicket','updateTicket','deleteTicket') then 'WorkOrders' else 'WO_Proyek' end;request_key:=gen_random_uuid();
  if public.gdap_wo_request_lookup(repeat('c',64),method,request_key,repeat('d',64))->'found'<>'false'::jsonb then raise exception 'Unexpected receipt';end if;checks:=checks+1;
  context:=public.gdap_operational_write_context(repeat('c',64),method);
  select jsonb_object_agg(key,value->'revision') into expected from jsonb_each(context->'tables') where value->>'revision' is not null;
  changes:=jsonb_build_object(table_name,jsonb_set(context->'tables'->table_name,'{rows}',(context->'tables'->table_name->'rows')||jsonb_build_array(jsonb_build_array('WO-RETRY-'||request_key::text,'Synthetic rollback fixture'))));
  result:=public.gdap_wo_request_commit(repeat('c',64),method,request_key,repeat('d',64),expected,changes,'[{"fixture":"held-only"}]','[]',to_jsonb('WO saved'::text));first_result:=result->'result';
  if result->'replayed'<>'false'::jsonb or first_result#>>'{}' not like '%Notifikasi ditahan%' then raise exception 'Initial receipt missing';end if;checks:=checks+1;
  select count(*) into requests from gdap_private.wo_requests;select count(*) into audits from gdap_private.business_changes;select count(*) into notices from gdap_private.integration_outbox;
  result:=public.gdap_wo_request_commit(repeat('c',64),method,request_key,repeat('d',64),expected,changes,'[{"fixture":"held-only"}]','[]',to_jsonb('New result must be ignored'::text));
  if result->'replayed'<>'true'::jsonb or result->'result' is distinct from first_result then raise exception 'Original result not returned';end if;checks:=checks+1;
  if requests<>(select count(*) from gdap_private.wo_requests) or audits<>(select count(*) from gdap_private.business_changes) or notices<>(select count(*) from gdap_private.integration_outbox) then raise exception 'Replay duplicated changes';end if;checks:=checks+1;
  rejected:=false;begin perform public.gdap_wo_request_lookup(repeat('c',64),method,request_key,repeat('e',64));exception when invalid_parameter_value then rejected:=true;end;if not rejected then raise exception 'Changed body accepted';end if;checks:=checks+1;
  request_key:=gen_random_uuid();rejected:=false;
  begin perform public.gdap_wo_request_commit(repeat('c',64),method,request_key,repeat('d',64),expected,changes,'[]','[]',to_jsonb('stale'::text));exception when sqlstate 'PT409' then rejected:=true;end;
  if not rejected or exists(select 1 from gdap_private.wo_requests w where w.request_id=request_key) then raise exception 'Failed transaction retained receipt';end if;checks:=checks+1;
 end loop;
 if not gdap_private.backup_payload()->'tables' ? 'wo_requests' then raise exception 'Receipts missing from backup';end if;checks:=checks+1;
 if has_function_privilege('anon','public.gdap_wo_request_lookup(text,text,uuid,text)','execute') or has_function_privilege('authenticated','public.gdap_wo_request_commit(text,text,uuid,text,jsonb,jsonb,jsonb,jsonb,jsonb)','execute') then raise exception 'Public receipt access';end if;checks:=checks+1;
 delete from gdap_private.permissions where subject='cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcd01' and module='tiket' and action='tambah';
 rejected:=false;begin perform public.gdap_wo_request_lookup(repeat('c',64),'createTicket',(select w.request_id from gdap_private.wo_requests w where w.method='createTicket' limit 1),repeat('d',64));exception when insufficient_privilege then rejected:=true;end;
 if not rejected then raise exception 'Revoked permission ignored';end if;checks:=checks+1;
 if checks<>45 then raise exception 'Unexpected check count: %',checks;end if;
end $$;
rollback;
select 'PASS: 45 WO idempotency checks; all fixtures rolled back' as result;
