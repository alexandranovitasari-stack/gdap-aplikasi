-- Isolated fixtures only. All accounts, sessions and task changes roll back.
begin;
select set_config('request.jwt.claim.role','service_role',true);
insert into gdap_private.accounts(subject,username,display_name,role_name) values
 ('fefefefe-fefe-4efe-8efe-fefefefefe01','workflow-role-admin','Workflow Role Admin','Administrator'),
 ('fefefefe-fefe-4efe-8efe-fefefefefe02','workflow-role-tech','Workflow Role Tech','Teknisi'),
 ('fefefefe-fefe-4efe-8efe-fefefefefe03','workflow-role-sales','Workflow Role Sales','Sales Utama');
insert into gdap_private.credentials(subject,password_hash)
 select subject,'$gdap$pbkdf2-sha256$1$600000$'||repeat('a',64)||'$'||repeat('b',64)
 from gdap_private.accounts where username in ('workflow-role-admin','workflow-role-tech','workflow-role-sales');
insert into gdap_private.permissions(subject,module,action) values
 ('fefefefe-fefe-4efe-8efe-fefefefefe01','proyek','lihat'),
 ('fefefefe-fefe-4efe-8efe-fefefefefe02','tugas','lihat'),
 ('fefefefe-fefe-4efe-8efe-fefefefefe02','tugas','edit'),
 ('fefefefe-fefe-4efe-8efe-fefefefefe03','psb','lihat');
do $$
declare attempt jsonb; result jsonb; h jsonb; r jsonb; num integer; team_i integer; state_i integer; denied boolean; method text; checks integer:=0; i integer;
begin
 for i in 1..3 loop
  attempt:=public.gdap_login_begin(case i when 1 then 'workflow-role-admin' when 2 then 'workflow-role-tech' else 'workflow-role-sales' end,case when i=1 then 'web' else 'android' end);
  perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat(i::text,64));
 end loop;
 select headers into h from gdap_private.business_tables where name='WO_Proyek';
 select n-1 into team_i from jsonb_array_elements_text(h) with ordinality x(v,n) where v='Tim_Teknisi';
 select n-1 into state_i from jsonb_array_elements_text(h) with ordinality x(v,n) where v='Status_Pengerjaan';
 select jsonb_agg(''::text) into r from generate_series(1,jsonb_array_length(h));
 r:=jsonb_set(jsonb_set(jsonb_set(r,'{0}','"PRJ-ROLE-MATRIX-ROLLBACK"'),array[team_i::text],'"Workflow Role Tech"'),array[state_i::text],'"Baru"');
 select coalesce(max(ordinal),0)+100 into num from gdap_private.business_rows where table_name='WO_Proyek';
 insert into gdap_private.business_rows(table_name,ordinal,data) values('WO_Proyek',num,r);
 perform public.gdap_work_order_timeline(repeat('1',64),'PRJ-ROLE-MATRIX-ROLLBACK');checks:=checks+1;
 perform public.gdap_work_order_timeline(repeat('2',64),'PRJ-ROLE-MATRIX-ROLLBACK');checks:=checks+1;
 result:=public.gdap_work_order_start(repeat('2',64),'PRJ-ROLE-MATRIX-ROLLBACK');
 if result->>'status'<>'Proses' then raise exception 'Assigned technician start failed';end if;checks:=checks+1;
 update gdap_private.business_rows set data=jsonb_set(data,array[state_i::text],'"Pending"') where table_name='WO_Proyek' and ordinal=num;
 result:=public.gdap_work_order_resume(repeat('2',64),'PRJ-ROLE-MATRIX-ROLLBACK',gen_random_uuid());
 if result->>'status'<>'Proses' then raise exception 'Assigned technician resume failed';end if;checks:=checks+1;
 -- Revoked read permission must block history, start and resume.
 delete from gdap_private.permissions where subject='fefefefe-fefe-4efe-8efe-fefefefefe02' and action='lihat';
 for i in 1..3 loop
  denied:=false;begin
   if i=1 then perform public.gdap_work_order_timeline(repeat('2',64),'PRJ-ROLE-MATRIX-ROLLBACK');
   elsif i=2 then perform public.gdap_work_order_start(repeat('2',64),'PRJ-ROLE-MATRIX-ROLLBACK');
   else perform public.gdap_work_order_resume(repeat('2',64),'PRJ-ROLE-MATRIX-ROLLBACK',gen_random_uuid());end if;
  exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'Revoked read permission accepted, case %',i;end if;checks:=checks+1;
 end loop;
 -- Sales-only rights do not grant task access even when the name is assigned.
 update gdap_private.business_rows set data=jsonb_set(data,array[team_i::text],'"Workflow Role Sales"') where table_name='WO_Proyek' and ordinal=num;
 for i in 1..3 loop
  denied:=false;begin
   if i=1 then perform public.gdap_work_order_timeline(repeat('3',64),'PRJ-ROLE-MATRIX-ROLLBACK');
   elsif i=2 then perform public.gdap_work_order_start(repeat('3',64),'PRJ-ROLE-MATRIX-ROLLBACK');
   else perform public.gdap_work_order_resume(repeat('3',64),'PRJ-ROLE-MATRIX-ROLLBACK',gen_random_uuid());end if;
  exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'Sales-only task access accepted, case %',i;end if;checks:=checks+1;
 end loop;
 delete from gdap_private.permissions where subject='fefefefe-fefe-4efe-8efe-fefefefefe01';
 denied:=false;begin perform public.gdap_work_order_timeline(repeat('1',64),'PRJ-ROLE-MATRIX-ROLLBACK');exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'Administrator bypassed revoked project read';end if;checks:=checks+1;
 if checks<>11 then raise exception 'Unexpected check count: %',checks;end if;
end $$;
rollback;
select 'PASS: 11 workflow role checks; synthetic fixtures rolled back' as result;
