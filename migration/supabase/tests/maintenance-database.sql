begin;
select set_config('request.jwt.claim.role','service_role',true);
insert into gdap_private.accounts(subject,username,display_name,role_name) values
 ('fefefefe-fefe-4efe-8efe-fefefefefefe','migration-maintenance-fixture','Migration Maintenance Fixture','Administrator'),
 ('afafafaf-afaf-4faf-8faf-afafafafafaf','migration-maintenance-tech','Migration Maintenance Tech','Teknisi');
insert into gdap_private.credentials(subject,password_hash) select subject,'$gdap$pbkdf2-sha256$1$600000$'||repeat('a',64)||'$'||repeat('b',64) from gdap_private.accounts where username in ('migration-maintenance-fixture','migration-maintenance-tech');
do $$
declare attempt jsonb; state jsonb; preview jsonb; cfg jsonb; clock_hash text; context jsonb; expected jsonb; entry jsonb; backup jsonb; row_index integer; original_rows jsonb; effects jsonb; rejected boolean; checks integer:=0; dummy_ids uuid[]; object_id uuid; i integer;
begin
 attempt:=public.gdap_login_begin('migration-maintenance-fixture','web');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('f',64));
 attempt:=public.gdap_login_begin('migration-maintenance-tech','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('c',64));
 select value into cfg from gdap_private.configuration where key='maintenance_config';clock_hash:=cfg->>'clockHash';
 state:=public.gdap_maintenance_status(repeat('f',64));
 if jsonb_array_length(state->'jobs')<>2 or state::text like '%clockHash%' then raise exception 'Invalid maintenance status';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_attendance_maintenance_context(repeat('c',64),null);exception when insufficient_privilege then rejected:=true;end;
 if not rejected then raise exception 'Technician maintenance accepted';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_backup_clock_start(repeat('0',64));exception when insufficient_privilege then rejected:=true;end;
 if not rejected then raise exception 'Forged clock accepted';end if;checks:=checks+1;
 preview:=public.gdap_maintenance_preview(repeat('f',64));
 perform cron.alter_job((cfg->>'backupJobId')::bigint,active:=true);
 rejected:=false;begin perform public.gdap_maintenance_apply(repeat('f',64),(preview->>'plan')::uuid,'AMANKAN JADWAL');exception when serialization_failure then rejected:=true;end;
 if not rejected then raise exception 'Changed schedule accepted';end if;checks:=checks+1;
 perform cron.alter_job((cfg->>'backupJobId')::bigint,active:=false);
 preview:=public.gdap_maintenance_preview(repeat('f',64));state:=public.gdap_maintenance_apply(repeat('f',64),(preview->>'plan')::uuid,'AMANKAN JADWAL');
 if exists(select 1 from jsonb_array_elements(state->'jobs') j where j->'secured'<>'true'::jsonb) then raise exception 'Schedule not activated';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_maintenance_apply(repeat('f',64),(preview->>'plan')::uuid,'AMANKAN JADWAL');exception when insufficient_privilege then rejected:=true;end;
 if not rejected then raise exception 'Plan replay accepted';end if;checks:=checks+1;
 backup:=public.gdap_backup_clock_start(clock_hash);
 -- A real verified daily backup may already exist on repeated audit runs.
 -- Keep it untouched; inspect a fixture-owned manual snapshot in that case.
 if backup->'skipped'='true'::jsonb then backup:=public.gdap_backup_start(repeat('f',64));end if;
 if backup->>'id' is null or not ((backup->>'payloadText')::jsonb->'gisHeaders'?'GIS_Slot_Modul') then raise exception 'Clock snapshot missing schema';end if;checks:=checks+1;
 update gdap_private.backup_runs set state='verified',finished_at=now() where id=(backup->>'id')::uuid;
 if public.gdap_backup_clock_start(clock_hash)->'skipped'<>'true'::jsonb then raise exception 'Daily backup replay accepted';end if;checks:=checks+1;
 original_rows:=gdap_private.business_read('Absensi')->'rows';row_index:=jsonb_array_length(original_rows);
 insert into gdap_private.business_rows(table_name,ordinal,data) values('Absensi',row_index+1,jsonb_build_array(to_char((now() at time zone 'Asia/Jakarta')::date-1,'DD/MM/YYYY'),'Migration Maintenance Tech','','08:00:00','','','','','','','','','','','','',''));
 update gdap_private.business_tables set revision=gen_random_uuid() where name='Absensi';
 insert into gdap_private.gps_positions(subject,session_hash,payload) values('afafafaf-afaf-4faf-8faf-afafafafafaf',repeat('c',64),jsonb_build_object('sesi_kerja',to_char(now() at time zone 'Asia/Jakarta','YYYY-MM-DD')||':08:00:00'));
 context:=public.gdap_attendance_maintenance_context(repeat('f',64),null);
 select jsonb_object_agg(key,value->'revision') into expected from jsonb_each(context->'tables') where value?'revision';
 entry:=jsonb_set(context#>'{tables,Absensi}',array['rows',row_index::text,'6'],'"17:00:00"'::jsonb);
 effects:='[{"kind":"stop-radar","nama":"Migration Maintenance Tech"}]'::jsonb;
 rejected:=false;begin perform public.gdap_attendance_maintenance_commit(repeat('f',64),null,(context->>'runId')::uuid,expected||jsonb_build_object('Absensi',gen_random_uuid()),jsonb_build_object('Absensi',entry),effects,1);exception when serialization_failure then rejected:=true;end;
 if not rejected then raise exception 'Stale attendance commit accepted';end if;checks:=checks+1;
 perform public.gdap_attendance_maintenance_commit(repeat('f',64),null,(context->>'runId')::uuid,expected,jsonb_build_object('Absensi',entry),effects,1);
 if not exists(select 1 from gdap_private.gps_positions where subject='afafafaf-afaf-4faf-8faf-afafafafafaf') then raise exception 'Current shift GPS removed';end if;checks:=checks+1;
 update gdap_private.business_rows set data=jsonb_set(data,'{6}','""'::jsonb) where table_name='Absensi' and ordinal=row_index+1;
 update gdap_private.business_tables set revision=gen_random_uuid() where name='Absensi';
 update gdap_private.gps_positions set payload=jsonb_build_object('sesi_kerja',to_char((now() at time zone 'Asia/Jakarta')::date-1,'YYYY-MM-DD')||':08:00:00') where subject='afafafaf-afaf-4faf-8faf-afafafafafaf';
 update gdap_private.maintenance_runs set created_at=now()-interval '2 minutes' where actor='fefefefe-fefe-4efe-8efe-fefefefefefe';
 context:=public.gdap_attendance_maintenance_context(repeat('f',64),null);
 select jsonb_object_agg(key,value->'revision') into expected from jsonb_each(context->'tables') where value?'revision';
 entry:=jsonb_set(context#>'{tables,Absensi}',array['rows',row_index::text,'6'],'"17:00:00"'::jsonb);
 perform public.gdap_attendance_maintenance_commit(repeat('f',64),null,(context->>'runId')::uuid,expected,jsonb_build_object('Absensi',entry),effects,1);
 if exists(select 1 from gdap_private.gps_positions where subject='afafafaf-afaf-4faf-8faf-afafafafafaf') then raise exception 'Old shift GPS not removed';end if;checks:=checks+1;
 if (select jsonb_agg(data order by ordinal) from gdap_private.business_rows where table_name='Absensi' and ordinal<=row_index) is distinct from original_rows then raise exception 'Unrelated attendance changed';end if;checks:=checks+1;
 update gdap_private.maintenance_runs set created_at=now()-interval '2 minutes' where actor='fefefefe-fefe-4efe-8efe-fefefefefefe';
 context:=public.gdap_attendance_maintenance_context(null,clock_hash);
 select jsonb_object_agg(key,value->'revision') into expected from jsonb_each(context->'tables') where value?'revision';
 perform public.gdap_attendance_maintenance_commit(null,clock_hash,(context->>'runId')::uuid,expected,'{}'::jsonb,'[]'::jsonb,0);
 if public.gdap_attendance_maintenance_context(null,clock_hash)->'skipped'<>'true'::jsonb then raise exception 'Attendance clock replay accepted';end if;checks:=checks+1;
 -- Synthetic metadata only: no Storage object is created or removed here.
 for i in 1..16 loop
  object_id:=gen_random_uuid();dummy_ids:=array_append(dummy_ids,object_id);
  insert into gdap_private.backup_runs(id,actor,state,object_path,key_id,plaintext_sha,counts,created_at,finished_at) values(object_id,'fefefefe-fefe-4efe-8efe-fefefefefefe','verified','retention-fixture/'||object_id::text||'.gdapbak',(backup->>'keyId')::uuid,repeat('a',64),'{}'::jsonb,now()+interval '1 day'+i*interval '1 minute',now());
 end loop;
 perform public.gdap_backup_retention(repeat('f',64),null,dummy_ids);
 if (select count(*) from gdap_private.backup_runs b where b.id=any(dummy_ids) and b.state='verified')<>14 then raise exception 'Retention did not preserve newest 14';end if;checks:=checks+1;
 if has_function_privilege('anon','public.gdap_backup_clock_start(text)','EXECUTE') or has_function_privilege('authenticated','public.gdap_maintenance_apply(text,uuid,text)','EXECUTE') then raise exception 'Clock or plan RPC exposed';end if;checks:=checks+1;
 raise notice 'Maintenance checks passed: %',checks;
end;
$$;
rollback;
select 'PASS: 15 maintenance checks; fixtures and schedule activation rolled back' as result;
