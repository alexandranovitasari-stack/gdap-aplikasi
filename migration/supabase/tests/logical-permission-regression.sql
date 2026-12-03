begin;
select set_config('request.jwt.claim.role','service_role',true);
-- Self-contained fixture: do not depend on the archived HTTP test accounts.
insert into gdap_private.accounts(subject,username,display_name,role_name)
values('ecececec-ecec-4ece-8ece-ececececec01','logical-permission-regression','Logical Permission Regression','Teknisi');
insert into gdap_private.credentials(subject,password_hash)
values('ecececec-ecec-4ece-8ece-ececececec01','$gdap$pbkdf2-sha256$1$600000$'||repeat('a',64)||'$'||repeat('b',64));
do $$ declare attempt jsonb; denied boolean; method text;begin
 attempt:=public.gdap_login_begin('logical-permission-regression','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('6',64));
 insert into gdap_private.permissions(subject,module,action) values('ecececec-ecec-4ece-8ece-ececececec01','jaringan','edit');
 delete from gdap_private.permissions where subject='ecececec-ecec-4ece-8ece-ececececec01' and module='jaringan' and action='lihat';
 foreach method in array array['updateIPAM','updateVLAN'] loop
  denied:=false;begin perform public.gdap_session_rpc(repeat('6',64),method,'{}');exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'Logical write accepted without read permission';end if;
 end loop;
 if has_function_privilege('anon','public.gdap_write_ipam(text,jsonb)','execute') or has_function_privilege('authenticated','public.gdap_write_ipam(text,jsonb)','execute') then raise exception 'IPAM direct client access exposed';end if;
 if has_function_privilege('anon','public.gdap_write_vlan(text,jsonb)','execute') or has_function_privilege('authenticated','public.gdap_write_vlan(text,jsonb)','execute') then raise exception 'VLAN direct client access exposed';end if;
end $$;
rollback;
select 'PASS: 4 logical permission regression checks; all changes rolled back' as result;
