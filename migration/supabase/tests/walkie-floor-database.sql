-- Entire test, including synthetic credentials and accounts, rolls back.
begin;
select set_config('request.jwt.claim.role','service_role',true);
insert into gdap_private.configuration(key,value) values
 ('voice_calls','{"mediaEnabled":true,"signallingEnabled":true}'::jsonb),
 ('voice_provider','{"verified":true,"revision":"walkie-fixture-revision"}'::jsonb)
on conflict(key) do update set value=excluded.value;
update gdap_private.configuration set value='{"enabled":true,"protocol":2}'::jsonb where key='walkie_provider_floor_v2';
select vault.create_secret('{"serverUrl":"wss://gdap-team-dev-enwiygsx.livekit.cloud","apiKey":"APISYNTHETIC123","apiSecret":"SYNTHETIC-PRIVATE-SECRET-123456"}','gdap_livekit_config','Rollback-only Walkie fixture');
insert into gdap_private.accounts(subject,username,display_name,role_name) values
 ('fafa0000-0000-4000-8000-000000000091','walkie-fixture-a','Walkie A','Teknisi'),
 ('fafa0000-0000-4000-8000-000000000092','walkie-fixture-b','Walkie B','Teknisi');
insert into gdap_private.credentials(subject,password_hash) select subject,'$gdap$pbkdf2-sha256$1$600000$'||repeat('a',64)||'$'||repeat('b',64) from gdap_private.accounts where username like 'walkie-fixture-%';
create temp table walkie_checks(n int) on commit drop;
create function pg_temp.w_check(value boolean,label text) returns void language plpgsql as $$begin if value is distinct from true then raise exception 'Walkie failed: %',label;end if;insert into walkie_checks values(1);end $$;
create function pg_temp.w_reject(stmt text,expected text) returns void language plpgsql as $$declare code text;begin begin execute stmt;exception when others then get stacked diagnostics code=returned_sqlstate;end;if code is distinct from expected then raise exception 'Expected % got % for %',expected,code,stmt;end if;insert into walkie_checks values(1);end $$;
do $test$
declare a text:=repeat('a9',32);b text:=repeat('b9',32);ja uuid:=gen_random_uuid();jb uuid:=gen_random_uuid();r jsonb;g jsonb;rid uuid;identity_value uuid;lease uuid;burst_a uuid:=gen_random_uuid();burst_b uuid:=gen_random_uuid();canceled uuid:=gen_random_uuid();old_identity uuid;
begin
 r:=public.gdap_login_begin('walkie-fixture-a','android');perform public.gdap_login_finish((r->>'attempt')::uuid,true,a);
 r:=public.gdap_login_begin('walkie-fixture-b','android');perform public.gdap_login_finish((r->>'attempt')::uuid,true,b);
 r:=public.gdap_walkie_room_rpc(a,'create',jsonb_build_object('title','Fixture Walkie','requestId',gen_random_uuid()));
 rid:=(r->'rooms'->0->>'id')::uuid;
 perform pg_temp.w_check(rid is not null,'create walkie');
 r:=public.gdap_voice_room_rpc(a,'list','{}'::jsonb);perform pg_temp.w_check(jsonb_array_length(r->'rooms')=0,'voice list excludes walkie');
 perform pg_temp.w_reject(format('select public.gdap_voice_room_rpc(%L,''join'',%L::jsonb)',a,jsonb_build_object('roomId',rid,'requestId',ja)),'42501');
 r:=public.gdap_walkie_room_rpc(a,'join',jsonb_build_object('roomId',rid,'requestId',ja));perform pg_temp.w_check((r->>'canPublish')::boolean=false and (r->>'canTalk')::boolean,'listener cannot publish');
 perform public.gdap_walkie_room_rpc(a,'confirm',jsonb_build_object('roomId',rid,'requestId',ja));
 perform public.gdap_walkie_room_rpc(b,'join',jsonb_build_object('roomId',rid,'requestId',jb));perform public.gdap_walkie_room_rpc(b,'confirm',jsonb_build_object('roomId',rid,'requestId',jb));
 perform public.gdap_walkie_room_rpc(a,'pulse',jsonb_build_object('roomId',rid,'requestId',ja,'talking',false,'burstId',''));
 perform public.gdap_walkie_room_rpc(b,'pulse',jsonb_build_object('roomId',rid,'requestId',jb,'talking',false,'burstId',''));
 g:=public.gdap_walkie_room_rpc(a,'talk',jsonb_build_object('roomId',rid,'requestId',ja,'enabled',true,'burstId',burst_a));
 perform pg_temp.w_check((g->>'granted')::boolean and g->'publisher'->>'purpose'='walkie-publisher-v2','first claim');
 identity_value:=(g->'publisher'->>'identity')::uuid;old_identity:=identity_value;
 perform pg_temp.w_check(identity_value<>(select id from gdap_private.voice_room_seats where request_id=ja),'publisher identity separate from listener');
 r:=public.gdap_walkie_room_rpc(b,'talk',jsonb_build_object('roomId',rid,'requestId',jb,'enabled',true,'burstId',burst_b));perform pg_temp.w_check(not (r->>'granted')::boolean,'second participant denied');
 r:=public.gdap_walkie_room_rpc(a,'talk',jsonb_build_object('roomId',rid,'requestId',ja,'enabled',true,'burstId',burst_a));perform pg_temp.w_check(not (r->>'granted')::boolean and not (r?'publisher'),'retry never reissues token');
 perform public.gdap_walkie_room_rpc(a,'talk',jsonb_build_object('roomId',rid,'requestId',ja,'enabled',false,'burstId',burst_a));
 r:=public.gdap_walkie_room_rpc(b,'talk',jsonb_build_object('roomId',rid,'requestId',jb,'enabled',true,'burstId',burst_b));perform pg_temp.w_check(not (r->>'granted')::boolean,'release still fenced before provider acknowledgement');
 r:=public.gdap_walkie_cleanup_claim();lease:=(r->'jobs'->0->>'lease')::uuid;
 perform public.gdap_walkie_cleanup_finish(identity_value,gen_random_uuid(),true);perform pg_temp.w_check(exists(select 1 from gdap_private.voice_walkie_floor),'wrong cleanup lease ignored');
 perform public.gdap_walkie_cleanup_finish(identity_value,lease,false);perform pg_temp.w_check(exists(select 1 from gdap_private.voice_walkie_floor),'failed provider release fenced');
 update gdap_private.voice_walkie_floor set cleanup_lease_until=clock_timestamp()-interval '1 second';
 r:=public.gdap_walkie_cleanup_claim();lease:=(r->'jobs'->0->>'lease')::uuid;perform public.gdap_walkie_cleanup_finish(identity_value,lease,true);
 perform pg_temp.w_check(not exists(select 1 from gdap_private.voice_walkie_floor),'acknowledgement releases floor');
 r:=public.gdap_walkie_room_rpc(a,'talk',jsonb_build_object('roomId',rid,'requestId',ja,'enabled',true,'burstId',burst_a));perform pg_temp.w_check(not (r->>'granted')::boolean,'old burst cannot claim again');
 g:=public.gdap_walkie_room_rpc(b,'talk',jsonb_build_object('roomId',rid,'requestId',jb,'enabled',true,'burstId',burst_b));identity_value:=(g->'publisher'->>'identity')::uuid;
 perform pg_temp.w_check((g->>'granted')::boolean and identity_value<>old_identity,'new owner uses fresh identity');
 perform public.gdap_walkie_cleanup_finish(old_identity,lease,true);perform pg_temp.w_check(exists(select 1 from gdap_private.voice_walkie_floor where identity=identity_value),'stale cleanup cannot remove new floor');
 update gdap_private.voice_walkie_floor set expires_at=clock_timestamp()-interval '1 second';
 r:=public.gdap_walkie_room_rpc(b,'pulse',jsonb_build_object('roomId',rid,'requestId',jb,'talking',true,'burstId',burst_b));perform pg_temp.w_check(not (r->>'floorHeld')::boolean,'late heartbeat cannot resurrect expired floor');
 perform pg_temp.w_check((select state='releasing' from gdap_private.voice_walkie_floor),'expired floor remains fenced');
 r:=public.gdap_walkie_cleanup_claim();lease:=(r->'jobs'->0->>'lease')::uuid;perform public.gdap_walkie_cleanup_finish(identity_value,lease,true);
 perform public.gdap_walkie_room_rpc(a,'talk',jsonb_build_object('roomId',rid,'requestId',ja,'enabled',false,'burstId',canceled));
 r:=public.gdap_walkie_room_rpc(a,'talk',jsonb_build_object('roomId',rid,'requestId',ja,'enabled',true,'burstId',canceled));perform pg_temp.w_check(not (r->>'granted')::boolean,'release arriving before claim tombstones burst');
 perform pg_temp.w_reject(format('select public.gdap_walkie_room_rpc(%L,''talk'',%L::jsonb)',a,jsonb_build_object('roomId',rid,'requestId',jb,'enabled',true,'burstId',gen_random_uuid())),'PT409');
 perform pg_temp.w_reject(format('select public.gdap_walkie_room_rpc(%L,''pulse'',%L::jsonb)',a,jsonb_build_object('roomId',rid,'requestId',ja,'talking',true,'burstId','','spoof',true)),'22023');
 perform pg_temp.w_check(not has_function_privilege('anon','public.gdap_walkie_room_rpc(text,text,jsonb)','EXECUTE'),'anonymous cannot call RPC');
 perform pg_temp.w_check(not has_function_privilege('authenticated','public.gdap_walkie_cleanup_finish(uuid,uuid,boolean)','EXECUTE'),'ordinary auth cannot acknowledge cleanup');
end $test$;
select count(*) as walkie_checks_passed from walkie_checks;
rollback;
