begin;
select set_config('request.jwt.claim.role','service_role',true);
insert into gdap_private.accounts(subject,username,display_name,role_name) values('fdfdfdfd-fdfd-4dfd-8dfd-fdfdfdfdfd01','start-work-rollback','Start Fixture','Teknisi');
insert into gdap_private.credentials(subject,password_hash) values('fdfdfdfd-fdfd-4dfd-8dfd-fdfdfdfdfd01','$gdap$pbkdf2-sha256$1$600000$'||repeat('a',64)||'$'||repeat('b',64));
insert into gdap_private.permissions(subject,module,action) select 'fdfdfdfd-fdfd-4dfd-8dfd-fdfdfdfdfd01','tugas',x from unnest(array['lihat','edit']) x;
do $$
declare attempt jsonb; result jsonb; first_result jsonb; row_data jsonb; h jsonb; table_key text; row_number integer; team_index integer; state_index integer; original_revision uuid; new_revision uuid; audits integer; rejected boolean; state text; checks integer:=0;
begin
 attempt:=public.gdap_login_begin('start-work-rollback','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('b',64));
 if has_function_privilege('anon','public.gdap_work_order_start(text,text)','execute') or has_function_privilege('authenticated','public.gdap_work_order_start(text,text)','execute') then raise exception 'Public start privilege';end if;checks:=checks+1;
 foreach table_key in array array['WorkOrders','WO_Proyek'] loop
  select headers,revision into h,original_revision from gdap_private.business_tables where name=table_key;
  select coalesce(max(ordinal),0)+100 into row_number from gdap_private.business_rows where table_name=table_key;
  select jsonb_agg(''::text) into row_data from generate_series(1,jsonb_array_length(h));
  team_index:=case when table_key='WorkOrders' then 12 else 7 end;state_index:=case when table_key='WorkOrders' then 11 else 10 end;
  row_data:=jsonb_set(jsonb_set(jsonb_set(row_data,'{0}',to_jsonb('WO-START-ROLLBACK-'||table_key)),array[team_index::text],to_jsonb('Partner, Start Fixture'::text)),array[state_index::text],to_jsonb('Baru'::text));
  insert into gdap_private.business_rows(table_name,ordinal,data) values(table_key,row_number,row_data);
  result:=public.gdap_work_order_start(repeat('b',64),'WO-START-ROLLBACK-'||table_key);first_result:=result;
  if result->>'status'<>'Proses' or result->>'startedBy'<>'Start Fixture' or result->>'alreadyStarted'<>'false' then raise exception 'Initial result invalid';end if;checks:=checks+1;
  if (result->>'startedAt')::timestamptz < now()-interval '1 minute' or (result->>'startedAt')::timestamptz > clock_timestamp() then raise exception 'Not server time';end if;checks:=checks+1;
  select revision into new_revision from gdap_private.business_tables where name=table_key;if new_revision=original_revision then raise exception 'Revision not advanced';end if;checks:=checks+1;
  select count(*) into audits from gdap_private.business_changes where actor='fdfdfdfd-fdfd-4dfd-8dfd-fdfdfdfdfd01';
  result:=public.gdap_work_order_start(repeat('b',64),'WO-START-ROLLBACK-'||table_key);
  if result->>'startedAt'<>first_result->>'startedAt' or result->>'alreadyStarted'<>'true' then raise exception 'Retry changed start';end if;checks:=checks+1;
  if (select revision from gdap_private.business_tables where name=table_key)<>new_revision or (select count(*) from gdap_private.business_changes where actor='fdfdfdfd-fdfd-4dfd-8dfd-fdfdfdfdfd01')<>audits then raise exception 'Retry mutated data';end if;checks:=checks+1;
  select gdap_private.wo_record(t.headers,b.data,table_key='WO_Proyek',jsonb_array_length(t.headers)) into result from gdap_private.business_rows b join gdap_private.business_tables t on t.name=b.table_name where b.table_name=table_key and b.ordinal=row_number;
  if result->>'Waktu_Mulai'<>first_result->>'startedAt' or result->>'Dimulai_Oleh'<>'Start Fixture' then raise exception 'Read metadata missing';end if;checks:=checks+1;
  foreach state in array array['Selesai','Batal','Pending'] loop
   update gdap_private.business_rows set data=jsonb_set(data,array[state_index::text],to_jsonb(state)) where table_name=table_key and ordinal=row_number;
   rejected:=false;begin perform public.gdap_work_order_start(repeat('b',64),'WO-START-ROLLBACK-'||table_key);exception when invalid_parameter_value then rejected:=true;end;
   if not rejected then raise exception 'Closed/pending state accepted';end if;checks:=checks+1;
  end loop;
  update gdap_private.business_rows set data=jsonb_set(jsonb_set(data,array[state_index::text],to_jsonb('Baru'::text)),array[team_index::text],to_jsonb('Start Fixture Extra'::text)) where table_name=table_key and ordinal=row_number;
  rejected:=false;begin perform public.gdap_work_order_start(repeat('b',64),'WO-START-ROLLBACK-'||table_key);exception when insufficient_privilege then rejected:=true;end;
  if not rejected then raise exception 'Substring assignment accepted';end if;checks:=checks+1;
  update gdap_private.business_rows set data=jsonb_set(data,array[team_index::text],to_jsonb(''::text)) where table_name=table_key and ordinal=row_number;
  rejected:=false;begin perform public.gdap_work_order_start(repeat('b',64),'WO-START-ROLLBACK-'||table_key);exception when insufficient_privilege then rejected:=true;end;
  if not rejected then raise exception 'Unassigned work accepted';end if;checks:=checks+1;
 end loop;
 delete from gdap_private.permissions where subject='fdfdfdfd-fdfd-4dfd-8dfd-fdfdfdfdfd01' and action='edit';
 rejected:=false;begin perform public.gdap_work_order_start(repeat('b',64),'WO-START-ROLLBACK-WorkOrders');exception when insufficient_privilege then rejected:=true;end;if not rejected then raise exception 'Read-only start accepted';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_work_order_start(repeat('d',64),'WO-START-ROLLBACK-WorkOrders');exception when invalid_authorization_specification then rejected:=true;end;if not rejected then raise exception 'Invalid session accepted';end if;checks:=checks+1;
 if checks<>25 then raise exception 'Unexpected checks: %',checks;end if;
end $$;
rollback;
select 'PASS: 25 start-work checks; retail/project changes and sessions rolled back' as result;

