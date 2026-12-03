begin;
select set_config('request.jwt.claim.role','service_role',true);
insert into gdap_private.accounts(subject,username,display_name,role_name) values
 ('cacacaca-caca-4aca-8aca-cacacacacaca','migration-credential-check','Migration Security Fixture','Administrator'),
 ('cbcbcbcb-cbcb-4bcb-8bcb-cbcbcbcbcbcb','migration-credential-tech','Migration Security Tech','Teknisi');
insert into gdap_private.credentials(subject,password_hash)
 select subject,'$gdap$pbkdf2-sha256$1$600000$'||repeat('a',64)||'$'||repeat('b',64) from gdap_private.accounts where username in ('migration-credential-check','migration-credential-tech');
do $$
declare attempt jsonb; result jsonb; rejected boolean; checks integer:=0; active_count integer;
begin
 attempt:=public.gdap_login_begin('migration-credential-check','web');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('c',64));
 attempt:=public.gdap_login_begin('migration-credential-tech','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('d',64));
 result:=public.gdap_credential_security(repeat('c',64),'status');
 select count(*) into active_count from gdap_private.accounts where active;
 if (result#>>'{counts,pbkdf2}')::integer<>active_count or (result->>'activationAvailable')::boolean then raise exception 'Invalid security status';end if;checks:=checks+1;
 if result::text like '%password_hash%' or result::text like '%$gdap$%' then raise exception 'Credential disclosed';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_credential_security(repeat('d',64),'status');exception when insufficient_privilege then rejected:=true;end;
 if not rejected then raise exception 'Technician accessed security status';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_credential_security(repeat('e',64),'test');exception when invalid_authorization_specification then rejected:=true;end;
 if not rejected then raise exception 'Missing session accepted';end if;checks:=checks+1;
 perform public.gdap_credential_security(repeat('c',64),'test');
 rejected:=false;begin perform public.gdap_credential_security(repeat('c',64),'test');exception when sqlstate '53300' then rejected:=true;end;
 if not rejected then raise exception 'Self-test rate limit bypassed';end if;checks:=checks+1;
 if has_function_privilege('anon','public.gdap_credential_security(text,text)','EXECUTE') or has_function_privilege('authenticated','public.gdap_credential_security(text,text)','EXECUTE') then raise exception 'Client RPC privilege exposed';end if;checks:=checks+1;
 raise notice 'Credential security checks passed: %',checks;
end;
$$;
rollback;
select 'PASS: 6 credential security checks; fixtures rolled back' as result;
