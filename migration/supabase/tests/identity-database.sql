begin;
select set_config('request.jwt.claim.role','service_role',true);
insert into gdap_private.accounts(subject,username,display_name,role_name) values
 ('88888888-8888-4888-8888-888888888888','migration-admin-fixture','Migration Admin Fixture','Administrator'),
 ('99999999-9999-4999-8999-999999999999','migration-tech-fixture','Migration Tech Fixture','Teknisi');
insert into gdap_private.credentials(subject,password_hash) values
 ('88888888-8888-4888-8888-888888888888','$gdap$pbkdf2-sha256$1$600000$'||repeat('a',64)||'$'||repeat('b',64)),
 ('99999999-9999-4999-8999-999999999999','$gdap$pbkdf2-sha256$1$600000$'||repeat('a',64)||'$'||repeat('b',64));
insert into gdap_private.permissions(subject,module,action) select '88888888-8888-4888-8888-888888888888','jaringan',v from unnest(array['lihat','tambah','edit','hapus']) v;
do $$
declare attempt jsonb; result jsonb; qr jsonb; attempts integer; rejected boolean; count_checks integer:=0;
begin
 attempt:=public.gdap_login_begin('migration-admin-fixture','web');
 result:=public.gdap_login_finish((attempt->>'attempt')::uuid,false,repeat('1',64));
 if result->>'ok'<>'false' then raise exception 'Wrong verification accepted';end if;count_checks:=count_checks+1;
 attempt:=public.gdap_login_begin('migration-admin-fixture','web');
 result:=public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('1',64));
 if result->>'ok'<>'true' then raise exception 'Admin login failed';end if;count_checks:=count_checks+1;
 result:=public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('2',64));
 if result->>'ok'<>'false' then raise exception 'Attempt replay accepted';end if;count_checks:=count_checks+1;
 result:=public.gdap_session_rpc(repeat('1',64),'getSesiAkses');
 if result->>'role'<>'Administrator' then raise exception 'Session role failed';end if;count_checks:=count_checks+1;
 attempt:=public.gdap_login_begin('migration-tech-fixture','web');
 result:=public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('3',64));
 if result->>'requiresQr'<>'true' then raise exception 'Staff direct web login accepted';end if;count_checks:=count_checks+1;
 attempt:=public.gdap_login_begin('migration-tech-fixture','android');
 result:=public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('3',64));
 if result->>'ok'<>'true' then raise exception 'Android login failed';end if;count_checks:=count_checks+1;
 perform public.gdap_qr_create(repeat('a',64),repeat('b',64),'Chrome Test','123456');
 result:=public.gdap_qr_browser(repeat('a',64),repeat('b',64),repeat('4',64),'status');
 if result->>'state'<>'PENDING' then raise exception 'Pending QR failed';end if;count_checks:=count_checks+1;
 rejected:=false;begin perform public.gdap_qr_browser(repeat('a',64),repeat('c',64),repeat('4',64),'status');exception when insufficient_privilege then rejected:=true;end;
 if not rejected then raise exception 'Wrong browser proof accepted';end if;count_checks:=count_checks+1;
 rejected:=false;begin perform public.gdap_qr_android(repeat('3',64),repeat('a',64),'approve','999999');exception when raise_exception then rejected:=true;end;
 if not rejected then raise exception 'Wrong match code accepted';end if;count_checks:=count_checks+1;
 result:=public.gdap_qr_android(repeat('3',64),repeat('a',64),'approve','123456');
 if result->>'approved'<>'true' then raise exception 'Approval failed';end if;count_checks:=count_checks+1;
 result:=public.gdap_qr_browser(repeat('a',64),repeat('b',64),repeat('4',64),'status');
 if result->>'state'<>'APPROVED' then raise exception 'QR redemption failed';end if;count_checks:=count_checks+1;
 result:=public.gdap_qr_browser(repeat('a',64),repeat('b',64),repeat('4',64),'status');
 if result->>'state'<>'APPROVED' or (select count(*) from gdap_private.sessions where token_hash=repeat('4',64))<>1 then raise exception 'QR retry duplicated session';end if;count_checks:=count_checks+1;
 perform public.gdap_session_rpc(repeat('3',64),'logoutSesiWeb');
 rejected:=false;begin perform public.gdap_session_rpc(repeat('4',64),'getSesiAkses');exception when invalid_authorization_specification then rejected:=true;end;
 if not rejected then raise exception 'Revoked parent session accepted';end if;count_checks:=count_checks+1;
 update gdap_private.credentials set version=gen_random_uuid() where subject='88888888-8888-4888-8888-888888888888';
 rejected:=false;begin perform public.gdap_session_rpc(repeat('1',64),'getSesiAkses');exception when invalid_authorization_specification then rejected:=true;end;
 if not rejected then raise exception 'Old credential session accepted';end if;count_checks:=count_checks+1;
 for attempts in 1..11 loop result:=public.gdap_login_begin('migration-unknown-fixture','web');end loop;
 if result->>'limited'<>'true' then raise exception 'Account rate limit failed';end if;count_checks:=count_checks+1;
 perform set_config('request.jwt.claim.role','authenticated',true);
 rejected:=false;begin perform public.gdap_login_begin('migration-admin-fixture','web');exception when insufficient_privilege then rejected:=true;end;
 if not rejected then raise exception 'Non-server login RPC accepted';end if;count_checks:=count_checks+1;
 raise notice 'Identity database checks passed: %',count_checks;
end;
$$;
rollback;
select 'PASS: 16 identity/QR checks; all fixtures rolled back' as result;
