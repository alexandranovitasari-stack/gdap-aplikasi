begin;
select set_config('request.jwt.claim.role','service_role',true);
insert into gdap_private.accounts(subject,username,display_name,role_name) values('dededede-dede-4ede-8ede-dededededede','migration-notification-fixture','Migration Notification Fixture','Administrator');
insert into gdap_private.credentials(subject,password_hash) values('dededede-dede-4ede-8ede-dededededede','$gdap$pbkdf2-sha256$1$600000$'||repeat('a',64)||'$'||repeat('b',64));
insert into gdap_private.permissions(subject,module,action) values('dededede-dede-4ede-8ede-dededededede','komando','tambah');
do $$
declare attempt jsonb; context jsonb; result jsonb; rejected boolean; payload jsonb; checks integer:=0;
begin
 attempt:=public.gdap_login_begin('migration-notification-fixture','web');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('d',64));
 context:=public.gdap_notification_context(repeat('d',64),'sendTelegramMessage');
 payload:=jsonb_build_array(jsonb_build_object('url','https://api.telegram.org/bot12345:TEST_ONLY/sendMessage','options',jsonb_build_object('method','post','payload',jsonb_build_object('chat_id','-100000','text','Synthetic fixture; held')::text)));
 result:=public.gdap_notification_commit(repeat('d',64),'sendTelegramMessage',(context#>>'{tables,Data_Settings,revision}')::uuid,payload);
 if result->>'state'<>'migration_hold' or (result->>'delivered')::boolean then raise exception 'Notification falsely delivered';end if;checks:=checks+1;
 if (select count(*) from gdap_private.integration_outbox o join gdap_private.business_changes c on c.id=o.change_id where c.actor='dededede-dede-4ede-8ede-dededededede' and o.state='migration_hold')<>1 then raise exception 'Held outbox not recorded';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_notification_commit(repeat('d',64),'sendTelegramMessage',gen_random_uuid(),payload);exception when serialization_failure then rejected:=true;end;
 if not rejected then raise exception 'Stale integration settings accepted';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_notification_commit(repeat('d',64),'sendTelegramMessage',(context#>>'{tables,Data_Settings,revision}')::uuid,jsonb_set(payload,'{0,url}','"https://evil.example/collect"'));exception when insufficient_privilege then rejected:=true;end;
 if not rejected then raise exception 'Unexpected outbound target accepted';end if;checks:=checks+1;
 delete from gdap_private.permissions where subject='dededede-dede-4ede-8ede-dededededede';
 rejected:=false;begin perform public.gdap_notification_commit(repeat('d',64),'sendTelegramMessage',(context#>>'{tables,Data_Settings,revision}')::uuid,payload);exception when insufficient_privilege then rejected:=true;end;
 if not rejected then raise exception 'Revoked permission accepted';end if;checks:=checks+1;
 if has_function_privilege('anon','public.gdap_notification_commit(text,text,uuid,jsonb)','EXECUTE') then raise exception 'Client RPC exposed';end if;checks:=checks+1;
 raise notice 'Notification checks passed: %',checks;
end;
$$;
rollback;
select 'PASS: 6 notification checks; fixture and held outbox rolled back' as result;
