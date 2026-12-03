begin;
select set_config('request.jwt.claim.role','service_role',true);
insert into gdap_private.accounts(subject,username,display_name,role_name) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','migration-gis-fixture','Migration GIS Fixture','Administrator');
insert into gdap_private.credentials(subject,password_hash) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','$gdap$pbkdf2-sha256$1$600000$'||repeat('a',64)||'$'||repeat('b',64));
insert into gdap_private.permissions(subject,module,action) select 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','jaringan',v from unnest(array['lihat','tambah','edit','hapus']) v;
do $$
declare attempt jsonb; context jsonb; result jsonb; fresh jsonb; rejected boolean; checks integer:=0;
begin
 attempt:=public.gdap_login_begin('migration-gis-fixture','web');
 perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('5',64));
 context:=public.gdap_gis_context(repeat('5',64),'getInfrastrukturGIS');
 if jsonb_array_length(context->'snapshot'->'nodes')<>268 or jsonb_array_length(context->'snapshot'->'kabel')<>137 then raise exception 'Source counts do not match';end if;checks:=checks+1;
 result:=public.gdap_gis_commit(repeat('5',64),'updateDataNode',(context->>'revision')::uuid,context->'snapshot',context->'sequences',null);
 if result->>'revision'=context->>'revision' then raise exception 'Revision did not advance';end if;checks:=checks+1;
 fresh:=public.gdap_gis_context(repeat('5',64),'getInfrastrukturGIS');
 if fresh->'snapshot' is distinct from context->'snapshot' then raise exception 'Snapshot values changed unexpectedly';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_gis_commit(repeat('5',64),'updateDataNode',(context->>'revision')::uuid,context->'snapshot',context->'sequences',null);exception when serialization_failure then rejected:=true;end;
 if not rejected then raise exception 'Stale revision accepted';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_gis_commit(repeat('5',64),'getInfrastrukturGIS',(fresh->>'revision')::uuid,fresh->'snapshot',fresh->'sequences',null);exception when insufficient_privilege then rejected:=true;end;
 if not rejected then raise exception 'Read operation allowed to commit';end if;checks:=checks+1;
 delete from gdap_private.permissions where subject='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and action='edit';
 rejected:=false;begin perform public.gdap_gis_commit(repeat('5',64),'updateDataNode',(fresh->>'revision')::uuid,fresh->'snapshot',fresh->'sequences',null);exception when insufficient_privilege then rejected:=true;end;
 if not rejected then raise exception 'Commit did not recheck current permissions';end if;checks:=checks+1;
 if not exists(select 1 from gdap_private.network_changes where actor='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') then raise exception 'Change evidence missing';end if;checks:=checks+1;
 raise notice 'GIS database checks passed: %',checks;
end;
$$;
rollback;
select 'PASS: 7 GIS database checks; original network and fixtures restored' as result;
