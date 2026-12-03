begin;
select set_config('request.jwt.claim.role','service_role',true);
insert into gdap_private.accounts(subject,username,display_name,role_name) values('dddddddd-dddd-4ddd-8ddd-dddddddddddd','migration-handoff-fixture','Migration Handoff Fixture','Administrator');
insert into gdap_private.credentials(subject,password_hash) values('dddddddd-dddd-4ddd-8ddd-dddddddddddd','$gdap$pbkdf2-sha256$1$600000$'||repeat('a',64)||'$'||repeat('b',64));
do $$
declare attempt jsonb; result jsonb; rejected boolean; checks integer:=0;
begin
 attempt:=public.gdap_login_begin('migration-handoff-fixture','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('1',64));
 perform public.gdap_handoff_create(repeat('1',64),repeat('2',64),'android_claim',repeat('3',64));
 rejected:=false;begin perform public.gdap_handoff_redeem(repeat('2',64),'android_claim',repeat('4',64),repeat('1',64));exception when insufficient_privilege then rejected:=true;end;
 if not rejected then raise exception 'Wrong verifier accepted';end if;checks:=checks+1;
 result:=public.gdap_handoff_redeem(repeat('2',64),'android_claim',repeat('3',64),repeat('1',64));
 if result->>'username'<>'migration-handoff-fixture' then raise exception 'Wrong account';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_handoff_redeem(repeat('2',64),'android_claim',repeat('3',64),repeat('1',64));exception when invalid_authorization_specification then rejected:=true;end;
 if not rejected then raise exception 'Claim replay accepted';end if;checks:=checks+1;
 perform public.gdap_handoff_create(repeat('1',64),repeat('5',64),'web_ticket');
 perform public.gdap_handoff_redeem(repeat('5',64),'web_ticket',null,repeat('6',64));
 if not exists(select 1 from gdap_private.sessions where token_hash=repeat('6',64) and parent_hash=repeat('1',64) and channel='web') then raise exception 'Parent binding missing';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_handoff_create(repeat('6',64),repeat('7',64),'web_ticket');exception when insufficient_privilege then rejected:=true;end;
 if not rejected then raise exception 'Web session created APK ticket';end if;checks:=checks+1;
 update gdap_private.sessions set revoked_at=now() where token_hash=repeat('1',64);
 rejected:=false;begin perform gdap_private.session_account(repeat('6',64));exception when invalid_authorization_specification then rejected:=true;end;
 if not rejected then raise exception 'Revoked parent still works';end if;checks:=checks+1;
 raise notice 'Handoff checks passed: %',checks;
end;
$$;
rollback;
select 'PASS: 6 handoff checks; fixtures rolled back' as result;
