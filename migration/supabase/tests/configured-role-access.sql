-- Exercise current configured roles without keeping accounts or changing live grants.
begin;
select set_config('request.jwt.claim.role','service_role',true);
do $$
declare role_key text; actor_id uuid; actor_user text; token_key text;
 attempt jsonb; rights jsonb; context jsonb; route text; module_key text;
 expected boolean; denied boolean; checks integer:=0; roles integer:=0;
begin
 for role_key in select jsonb_object_keys(value->'roles') from gdap_private.configuration where key='role_policy' loop
  roles:=roles+1;actor_id:=gen_random_uuid();actor_user:='configured-role-test-'||replace(actor_id::text,'-','');
  token_key:=encode(extensions.digest(actor_user,'sha256'),'hex');
  insert into gdap_private.accounts(subject,username,display_name,role_name)
   values(actor_id,actor_user,'Configured Role Test '||roles,role_key);
  insert into gdap_private.credentials(subject,password_hash)
   values(actor_id,'$gdap$pbkdf2-sha256$1$600000$'||repeat('a',64)||'$'||repeat('b',64));
  perform gdap_private.refresh_account_permissions(actor_id);
  attempt:=public.gdap_login_begin(actor_user,case when role_key='Administrator' then 'web' else 'android' end);
  context:=public.gdap_login_finish((attempt->>'attempt')::uuid,true,token_key);
  if context->>'ok'<>'true' then raise exception 'Fixture login failed: %',role_key;end if;
  rights:=gdap_private.effective_permissions(actor_id);
  context:=public.gdap_operational_context(token_key,'getSesiAkses');
  if context->'actor'->>'role' is distinct from role_key then raise exception 'Wrong session role: %',role_key;end if;
  checks:=checks+1;
  foreach route in array array['getDashboardData','getWorkOrders','cekStatusAbsenHariIni','getPusatJadwal','getUsersListFull','getPengaturanSistem'] loop
   module_key:=case route when 'getDashboardData' then 'dashboard' when 'getWorkOrders' then 'tiket' when 'cekStatusAbsenHariIni' then 'absensi' when 'getPusatJadwal' then 'jadwal' when 'getUsersListFull' then 'akun' else 'pengaturan' end;
   expected:=coalesce((rights->module_key->>'lihat')::boolean,false);
   if route='getWorkOrders' then expected:=expected or coalesce((rights#>>'{tugas,lihat}')::boolean,false);end if;
   if route='getPengaturanSistem' then expected:=expected and role_key='Administrator';end if;
   denied:=false;
   begin perform public.gdap_operational_context(token_key,route);
   exception when insufficient_privilege then denied:=true;end;
   if denied=expected then raise exception 'Unexpected access for role %, route %, expected %',role_key,route,expected;end if;
   checks:=checks+1;
  end loop;
  delete from gdap_private.permissions where subject=actor_id;
  foreach route in array array['getDashboardData','getWorkOrders','cekStatusAbsenHariIni','getPusatJadwal','getUsersListFull','getPengaturanSistem'] loop
   denied:=false;
   begin perform public.gdap_operational_context(token_key,route);
   exception when insufficient_privilege then denied:=true;end;
   if not denied then raise exception 'Revoked permission accepted for role %, route %',role_key,route;end if;
   checks:=checks+1;
  end loop;
 end loop;
 if roles=0 or checks<>roles*13 then raise exception 'Incomplete role coverage';end if;
 raise notice 'PASS: % checks for % configured roles',checks,roles;
end $$;
rollback;
select 'PASS: all configured role routes and revoked grants checked; fixtures rolled back' as result;
