begin;
select set_config('request.jwt.claim.role','service_role',true);
insert into gdap_private.accounts(subject,username,display_name,role_name) values('12121212-1212-4212-8212-121212121212','migration-area-fixture','Migration Area Fixture','Administrator');
insert into gdap_private.credentials(subject,password_hash) values('12121212-1212-4212-8212-121212121212','$gdap$pbkdf2-sha256$1$600000$'||repeat('a',64)||'$'||repeat('b',64));
insert into gdap_private.permissions(subject,module,action) select '12121212-1212-4212-8212-121212121212','jaringan',action from unnest(array['lihat','tambah','edit','hapus']) action;
do $$
declare attempt jsonb; context jsonb; graph jsonb; fresh jsonb; rejected boolean; checks integer:=0; node_count integer;
begin
 attempt:=public.gdap_login_begin('migration-area-fixture','web');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('c',64));
 context:=public.gdap_area_context(repeat('c',64));graph:=public.gdap_gis_context(repeat('c',64),'updateDataNode');select count(*) into node_count from gdap_private.network_rows where kind='nodes';
 perform public.gdap_area_commit(repeat('c',64),'tambahAreaGIS',(context->>'areaRevision')::uuid,'["MIG99","Migration Area Fixture","Aktif","","forged"]'::jsonb);
 if not exists(select 1 from gdap_private.areas where code='MIG99' and original->>4='migration-area-fixture') then raise exception 'Area actor was not set by server';end if;checks:=checks+1;
 if (select count(*) from gdap_private.network_rows where kind='nodes')<>node_count then raise exception 'Area operation changed topology';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_area_commit(repeat('c',64),'updateAreaGIS',(context->>'areaRevision')::uuid,'["MIG99","Stale","Nonaktif","",""]'::jsonb);exception when serialization_failure then rejected:=true;end;
 if not rejected then raise exception 'Stale area accepted';end if;checks:=checks+1;
 fresh:=public.gdap_area_context(repeat('c',64));
 rejected:=false;begin perform public.gdap_area_commit(repeat('c',64),'tambahAreaGIS',(fresh->>'areaRevision')::uuid,'["MIG98","migration area fixture","Aktif","",""]'::jsonb);exception when unique_violation then rejected:=true;end;
 if not rejected then raise exception 'Duplicate name accepted';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_gis_commit(repeat('c',64),'updateDataNode',(graph->>'revision')::uuid,graph->'snapshot',graph->'sequences',null,(graph->>'areaRevision')::uuid);exception when serialization_failure then rejected:=true;end;
 if not rejected then raise exception 'Graph saved across changed catalog';end if;checks:=checks+1;
 perform public.gdap_area_commit(repeat('c',64),'updateAreaGIS',(fresh->>'areaRevision')::uuid,'["MIG99","Migration Area Fixture","Nonaktif","",""]'::jsonb);
 if not exists(select 1 from gdap_private.areas where code='MIG99' and status='Nonaktif') then raise exception 'Area edit missing';end if;checks:=checks+1;
 raise notice 'Area checks passed: %',checks;
end;
$$;
rollback;
select 'PASS: 6 area checks; fixtures rolled back' as result;
