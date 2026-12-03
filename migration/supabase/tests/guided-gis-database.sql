begin;
select set_config('request.jwt.claim.role','service_role',true);
insert into gdap_private.accounts(subject,username,display_name,role_name) values('13131313-1313-4313-8313-131313131313','migration-guided-fixture','Migration Guided Fixture','Administrator');
insert into gdap_private.credentials(subject,password_hash) values('13131313-1313-4313-8313-131313131313','$gdap$pbkdf2-sha256$1$600000$'||repeat('a',64)||'$'||repeat('b',64));
insert into gdap_private.permissions(subject,module,action) select '13131313-1313-4313-8313-131313131313','jaringan',action from unnest(array['lihat','tambah','edit']) action;
do $$
declare attempt jsonb; context jsonb; saved jsonb; candidate jsonb; archive jsonb; request text:=repeat('d',32); rejected boolean; checks integer:=0;
begin
 attempt:=public.gdap_login_begin('migration-guided-fixture','web');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('d',64));
 context:=public.gdap_gis_operation_context(repeat('d',64),'simpanCatatJaringan',request);candidate:=context->'snapshot';
 archive:=jsonb_build_object('id','CAT-'||request,'petugas','migration-guided-fixture','waktu',now(),'summary',jsonb_build_object('mode','catat-jaringan','portAsal','Belum diverifikasi'),'data',jsonb_build_object('digest','fixture','ringkasan',jsonb_build_object('node','fixture')));
 perform public.gdap_gis_commit(repeat('d',64),'simpanCatatJaringan',(context->>'revision')::uuid,candidate,context->'sequences',archive,(context->>'areaRevision')::uuid);
 saved:=public.gdap_gis_operation_context(repeat('d',64),'statusCatatJaringan',request);
 if saved#>>'{tables,GIS_Riwayat_Penggantian,rows,0,0}'<>'CAT-'||request then raise exception 'Persistent receipt missing';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_gis_commit(repeat('d',64),'simpanCatatJaringan',(saved->>'revision')::uuid,candidate,saved->'sequences',archive,(saved->>'areaRevision')::uuid);exception when unique_violation then rejected:=true;end;
 if not rejected then raise exception 'Duplicate operation archive accepted';end if;checks:=checks+1;
 delete from gdap_private.permissions where subject='13131313-1313-4313-8313-131313131313' and module='jaringan' and action='edit';
 archive:=jsonb_set(archive,'{id}',to_jsonb('CAT-'||repeat('e',32)));archive:=jsonb_set(archive,'{summary,portAsal}','"Allocated source"'::jsonb);
 rejected:=false;begin perform public.gdap_gis_commit(repeat('d',64),'simpanCatatJaringan',(saved->>'revision')::uuid,candidate,saved->'sequences',archive,(saved->>'areaRevision')::uuid);exception when insufficient_privilege then rejected:=true;end;
 if not rejected then raise exception 'Source allocation without edit accepted';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_gis_commit(repeat('d',64),'getRiwayatPenggantianGIS',(saved->>'revision')::uuid,candidate,saved->'sequences',null,(saved->>'areaRevision')::uuid);exception when insufficient_privilege then rejected:=true;end;
 if not rejected then raise exception 'Read operation committed';end if;checks:=checks+1;
 raise notice 'Guided GIS checks passed: %',checks;
end;
$$;
rollback;
select 'PASS: 4 guided GIS checks; fixtures rolled back' as result;
