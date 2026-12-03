begin;
select set_config('request.jwt.claim.role','service_role',true);
insert into gdap_private.accounts(subject,username,display_name,role_name) values
 ('fafafafa-fafa-4afa-8afa-fafafafafa01','timeline-rollback','Timeline Fixture','Teknisi'),
 ('fafafafa-fafa-4afa-8afa-fafafafafa02','timeline-other','Timeline Fixture Other','Teknisi'),
 ('fafafafa-fafa-4afa-8afa-fafafafafa03','timeline-admin','Timeline Admin','Administrator');
insert into gdap_private.credentials(subject,password_hash) select subject,'$gdap$pbkdf2-sha256$1$600000$'||repeat('a',64)||'$'||repeat('b',64) from gdap_private.accounts where username in ('timeline-rollback','timeline-other','timeline-admin');
insert into gdap_private.permissions(subject,module,action) select 'fafafafa-fafa-4afa-8afa-fafafafafa01',m,a from unnest(array['tugas','proyek']) m cross join unnest(array['lihat','edit']) a;
insert into gdap_private.permissions(subject,module,action) values('fafafafa-fafa-4afa-8afa-fafafafafa02','tugas','lihat');
insert into gdap_private.permissions(subject,module,action) select 'fafafafa-fafa-4afa-8afa-fafafafafa03',m,'lihat' from unnest(array['tiket','proyek']) m;
create function pg_temp.timeline_report(tbl text,task_id text,state text,note text) returns void language plpgsql as $$
declare snapshot jsonb; candidate jsonb; status_i integer; note_i integer; revision_id uuid;
begin
 snapshot:=gdap_private.business_read(tbl);status_i:=case when tbl='WorkOrders' then 11 else 10 end;note_i:=case when tbl='WorkOrders' then 19 else 8 end;
 select jsonb_agg(case when r->>0=task_id then jsonb_set(jsonb_set(r,array[status_i::text],to_jsonb(state)),array[note_i::text],to_jsonb(note)) else r end order by n) into candidate from jsonb_array_elements(snapshot->'rows') with ordinality x(r,n);
 snapshot:=jsonb_set(snapshot,'{rows}',candidate);select revision into revision_id from gdap_private.business_tables where name=tbl;
 perform public.gdap_operational_commit(repeat('a',64),case when tbl='WorkOrders' then 'closeTicket' else 'updateLaporanProyek' end,jsonb_build_object(tbl,revision_id),jsonb_build_object(tbl,snapshot),'[]','[]');
end $$;
do $$
declare attempt jsonb; tbl text; task_id text; h jsonb; r jsonb; ordinal_id integer; status_i integer; team_i integer; before_count integer; result jsonb; receipt uuid; moment timestamptz:=clock_timestamp(); denied boolean; checks integer:=0;
begin
 attempt:=public.gdap_login_begin('timeline-rollback','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('a',64));
 attempt:=public.gdap_login_begin('timeline-other','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('b',64));
 attempt:=public.gdap_login_begin('timeline-admin','web');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('c',64));
 if has_function_privilege('anon','public.gdap_work_order_timeline(text,text)','execute') or has_function_privilege('authenticated','public.gdap_work_order_timeline(text,text)','execute') or has_table_privilege('anon','gdap_private.wo_events','select') then raise exception 'Public timeline access widened';end if;checks:=checks+1;
 foreach tbl in array array['WorkOrders','WO_Proyek'] loop
  task_id:='WO-TIMELINE-ROLLBACK-'||tbl;select headers into h from gdap_private.business_tables where name=tbl;
  select coalesce(max(ordinal),0)+100 into ordinal_id from gdap_private.business_rows where table_name=tbl;
  select jsonb_agg(''::text) into r from generate_series(1,jsonb_array_length(h));status_i:=case when tbl='WorkOrders' then 11 else 10 end;team_i:=case when tbl='WorkOrders' then 12 else 7 end;
  r:=jsonb_set(jsonb_set(jsonb_set(r,'{0}',to_jsonb(task_id)),array[status_i::text],to_jsonb('Baru'::text)),array[team_i::text],to_jsonb('Partner, Timeline Fixture'::text));
  insert into gdap_private.business_rows(table_name,ordinal,data) values(tbl,ordinal_id,r);
  result:=public.gdap_work_order_timeline(repeat('a',64),task_id);if result#>>'{duration,reason}'<>'NO_RECORDED_START' or result->>'totalEvents'<>'0' then raise exception 'Old history fabricated';end if;checks:=checks+1;
  perform public.gdap_work_order_start(repeat('a',64),task_id);perform public.gdap_work_order_start(repeat('a',64),task_id);
  if (select count(*) from gdap_private.wo_events where source_table=tbl and wo_key=lower(task_id))<>1 then raise exception 'Start replay duplicated events';end if;checks:=checks+1;
  begin perform pg_temp.timeline_report(tbl,task_id,'Pending','Must roll back');raise no_data_found;exception when no_data_found then null;end;
  if (select count(*) from gdap_private.wo_events where source_table=tbl and wo_key=lower(task_id))<>1 then raise exception 'Rolled back report left events';end if;checks:=checks+1;
  perform pg_temp.timeline_report(tbl,task_id,'Pending','Kendala pertama <img src=x>');
  update gdap_private.wo_events set happened_at=case step when 1 then moment-interval '2 hours' else moment-interval '1 hour' end where source_table=tbl and wo_key=lower(task_id);
  result:=gdap_private.wo_duration(tbl,lower(task_id),'Pending',moment);if (result->>'activeSeconds')::integer<>3600 or (result->>'pendingSeconds')::integer<>3600 then raise exception 'Open pending interval incorrect';end if;checks:=checks+1;
  receipt:=gen_random_uuid();perform public.gdap_work_order_resume(repeat('a',64),task_id,receipt);perform public.gdap_work_order_resume(repeat('a',64),task_id,receipt);
  if (select count(*) from gdap_private.wo_events where source_table=tbl and wo_key=lower(task_id))<>3 then raise exception 'Resume replay duplicated events';end if;checks:=checks+1;
  update gdap_private.wo_events set happened_at=moment-interval '30 minutes' where source_table=tbl and wo_key=lower(task_id) and step=3;
  result:=gdap_private.wo_duration(tbl,lower(task_id),'Proses',moment);if (result->>'activeSeconds')::integer<>5400 or (result->>'pendingSeconds')::integer<>1800 then raise exception 'Open active interval incorrect';end if;checks:=checks+1;
  perform pg_temp.timeline_report(tbl,task_id,'Pending','Kendala kedua');perform public.gdap_work_order_resume(repeat('a',64),task_id,gen_random_uuid());perform pg_temp.timeline_report(tbl,task_id,'Selesai','Selesai');perform pg_temp.timeline_report(tbl,task_id,'Selesai','Koreksi catatan selesai');
  result:=public.gdap_work_order_timeline(repeat('a',64),task_id);if result->>'totalEvents'<>'7' or result#>>'{events,6,kind}'<>'report_updated' then raise exception 'Unexpected transition events';end if;checks:=checks+1;
  if result#>>'{events,1,note}'<>'Kendala pertama <img src=x>' or result#>>'{events,3,note}'<>'Kendala kedua' then raise exception 'Pending history lost';end if;checks:=checks+1;
  update gdap_private.wo_events set happened_at=moment-interval '6 hours'+(step-1)*interval '1 hour' where source_table=tbl and wo_key=lower(task_id);
  result:=public.gdap_work_order_timeline(repeat('a',64),task_id);
  if result#>>'{duration,complete}'<>'true' or (result#>>'{duration,activeSeconds}')::integer<>10800 or (result#>>'{duration,pendingSeconds}')::integer<>7200 or (result#>>'{duration,elapsedSeconds}')::integer<>18000 then raise exception 'Duration excludes pending incorrectly: %',result->'duration';end if;checks:=checks+1;
  denied:=false;begin perform public.gdap_work_order_timeline(repeat('b',64),task_id);exception when insufficient_privilege then denied:=true;end;if not denied then raise exception 'Other or substring team member accepted';end if;checks:=checks+1;
  result:=public.gdap_work_order_timeline(repeat('c',64),task_id);if result->>'totalEvents'<>'7' then raise exception 'Authorized admin cannot read';end if;checks:=checks+1;
  delete from gdap_private.permissions where subject='fafafafa-fafa-4afa-8afa-fafafafafa03' and module=case when tbl='WorkOrders' then 'tiket' else 'proyek' end;
  denied:=false;begin perform public.gdap_work_order_timeline(repeat('c',64),task_id);exception when insufficient_privilege then denied:=true;end;if not denied then raise exception 'Admin bypassed menu permission';end if;checks:=checks+1;
  -- Open intervals are measured at the requested server instant, never from
  -- a client clock. The final report corrections cannot extend a closed task.
  result:=gdap_private.wo_duration(tbl,lower(task_id),'Selesai',moment+interval '1 day');if (result->>'elapsedSeconds')::integer<>18000 then raise exception 'Closed duration kept growing';end if;checks:=checks+1;
  update gdap_private.wo_events set happened_at=moment+interval '1 day' where source_table=tbl and wo_key=lower(task_id) and step=4;
  result:=public.gdap_work_order_timeline(repeat('a',64),task_id);if result#>>'{duration,complete}'<>'false' or result#>'{duration,activeSeconds}'<>'null'::jsonb then raise exception 'Malformed clock chain reported exact duration';end if;checks:=checks+1;
  update gdap_private.wo_events set happened_at=moment-interval '6 hours'+(step-1)*interval '1 hour' where source_table=tbl and wo_key=lower(task_id);
  delete from gdap_private.wo_events where source_table=tbl and wo_key=lower(task_id) and step=2;
  result:=public.gdap_work_order_timeline(repeat('a',64),task_id);if result#>>'{duration,complete}'<>'false' then raise exception 'Missing history reported exact duration';end if;checks:=checks+1;
  with audits as (insert into gdap_private.business_changes(actor,method,previous_tables) select 'fafafafa-fafa-4afa-8afa-fafafafafa01','timelineFixture','{}'::jsonb from generate_series(1,101) returning id)
  insert into gdap_private.wo_events(change_id,source_table,wo_key,wo_id,step,kind,from_status,to_status,actor_name,team,note) select audits.id,tbl,lower(task_id),task_id,7+row_number() over(),'report_updated','SELESAI','SELESAI','Fixture','Timeline Fixture','Pagination fixture' from audits;
  result:=public.gdap_work_order_timeline(repeat('a',64),task_id);if result->>'truncated'<>'true' or jsonb_array_length(result->'events')<>100 or (result->>'totalEvents')::integer<>107 then raise exception 'Timeline result unbounded';end if;checks:=checks+1;
 end loop;
 if not (gdap_private.backup_payload()->'tables' ? 'wo_events') then raise exception 'Timeline missing in backup';end if;checks:=checks+1;
 if exists(select 1 from gdap_private.wo_events e left join gdap_private.business_changes c on c.id=e.change_id where c.id is null) then raise exception 'Orphan events';end if;checks:=checks+1;
 denied:=false;begin perform public.gdap_work_order_timeline(repeat('d',64),'WO-TIMELINE-ROLLBACK-WorkOrders');exception when invalid_authorization_specification then denied:=true;end;if not denied then raise exception 'Expired session read accepted';end if;checks:=checks+1;
 if checks<>36 then raise exception 'Unexpected checks: %',checks;end if;
end $$;
create temp table timeline_restore_check (like gdap_private.wo_events including all) on commit drop;
insert into timeline_restore_check select * from jsonb_populate_recordset(null::gdap_private.wo_events,gdap_private.backup_payload()#>'{tables,wo_events}');
do $$begin if (select count(*) from timeline_restore_check)<>(select count(*) from gdap_private.wo_events) then raise exception 'Timeline restore differs';end if;end $$;
rollback;
select 'PASS: 37 timeline/security/duration/restore checks; all fixtures rolled back' as result;
