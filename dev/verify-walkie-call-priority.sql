-- DEV only. All fixtures and flag changes are rolled back; no provider requests.
begin;
set local request.jwt.claim.role='service_role';
set local statement_timeout='20s';
do $test$
declare a gdap_private.accounts;b gdap_private.accounts;sa text:=md5(gen_random_uuid()::text)||md5(gen_random_uuid()::text);sb text:=md5(gen_random_uuid()::text)||md5(gen_random_uuid()::text);
 rid uuid;seat uuid;request uuid:=gen_random_uuid();burst uuid:=gen_random_uuid();publisher uuid:=gen_random_uuid();call_id uuid;lease uuid:=gen_random_uuid();result jsonb;
begin
 select * into strict a from gdap_private.accounts where username='dev-admin' and active;
 select * into strict b from gdap_private.accounts where username='dev-magang' and active;
 if exists(select 1 from gdap_private.voice_room_seats where subject in(a.subject,b.subject) and (left_at is null or not cleanup_done))
  or exists(select 1 from gdap_private.voice_calls where state in('ringing','accepted') and (caller in(a.subject,b.subject) or callee in(a.subject,b.subject))) then
  raise exception 'DEV test accounts are busy; no fixture may replace their session';
 end if;
 insert into gdap_private.sessions(token_hash,subject,channel,credential_version,expires_at,original_name,original_role)
 select sa,a.subject,'web',version,now()+interval '5 minutes',a.display_name,a.role_name from gdap_private.credentials where subject=a.subject;
 insert into gdap_private.sessions(token_hash,subject,channel,credential_version,expires_at,original_name,original_role)
 select sb,b.subject,'web',version,now()+interval '5 minutes',b.display_name,b.role_name from gdap_private.credentials where subject=b.subject;
 update gdap_private.configuration set value=value||'{"enabled":true}'::jsonb where key='walkie_provider_floor_v2';
 insert into gdap_private.voice_rooms(title,capacity,speaker_seats,creator,request_id,room_mode)
 values('ROLLBACK call priority',50,1,a.subject,gen_random_uuid(),'walkie') returning id into rid;
 insert into gdap_private.voice_room_members(room_id,subject) values(rid,a.subject),(rid,b.subject);
 insert into gdap_private.voice_room_seats(room_id,subject,session_hash,request_id,provider_revision,connected_at)
 values(rid,a.subject,sa,request,(select value->>'revision' from gdap_private.configuration where key='voice_provider'),clock_timestamp()) returning id into seat;
 insert into gdap_private.voice_walkie_bursts(identity,room_id,seat_id,burst_id) values(publisher,rid,seat,burst);
 insert into gdap_private.voice_walkie_floor(room_id,identity,seat_id,burst_id,expires_at,max_until,token_expires_at)
 values(rid,publisher,seat,burst,clock_timestamp()+interval '6 seconds',clock_timestamp()+interval '30 seconds',clock_timestamp()+interval '6 seconds');
 insert into gdap_private.voice_calls(caller,callee,caller_session,request_id) values(a.subject,b.subject,sa,gen_random_uuid()) returning id into call_id;
 if (select state from gdap_private.voice_walkie_floor where identity=publisher)<>'releasing' then raise exception 'Incoming call must fence the floor';end if;
 result:=public.gdap_walkie_room_rpc(sa,'pulse',jsonb_build_object('roomId',rid,'requestId',request,'talking',true,'burstId',burst));
 if not (result->>'pausedForCall')::boolean or (result->>'floorHeld')::boolean then raise exception 'Pulse must pause without renewing publisher';end if;
 if not exists(select 1 from gdap_private.voice_room_seats where id=seat and left_at is null) then raise exception 'Listener reservation must survive call';end if;
 begin
  perform public.gdap_walkie_room_rpc(sa,'talk',jsonb_build_object('roomId',rid,'requestId',request,'enabled',true,'burstId',gen_random_uuid()));
  raise exception 'Talk must be denied during a call';
 exception when sqlstate 'PT409' then null;end;
 update gdap_private.voice_calls set state='accepted',accepted_at=clock_timestamp(),callee_session=sb,callee_seen_at=clock_timestamp() where id=call_id;
 if not (public.gdap_voice_walkie_prepare(sa,call_id)->>'pending')::boolean then raise exception 'Call must see revocation pending';end if;
 begin perform public.gdap_voice_token_context(sa,call_id);raise exception 'Call token must wait for revocation';exception when sqlstate 'PT409' then null;end;
 update gdap_private.voice_walkie_floor set cleanup_lease=lease where identity=publisher;
 perform public.gdap_walkie_cleanup_finish(publisher,lease,false);
 if not exists(select 1 from gdap_private.voice_walkie_floor where identity=publisher) then raise exception 'Failed cleanup must keep fence';end if;
 update gdap_private.voice_walkie_floor set cleanup_lease=lease where identity=publisher;
 perform public.gdap_walkie_cleanup_finish(publisher,lease,true);
 if exists(select 1 from gdap_private.voice_walkie_floor where identity=publisher) then raise exception 'Acknowledged cleanup must release fence';end if;
 result:=public.gdap_voice_token_context(sa,call_id);
 if result->>'identity' is null then raise exception 'Accepted call should receive context after cleanup';end if;
 update gdap_private.voice_calls set state='ended',ended_at=clock_timestamp(),end_reason='rollback-test' where id=call_id;
 result:=public.gdap_walkie_room_rpc(sa,'pulse',jsonb_build_object('roomId',rid,'requestId',request,'talking',false,'burstId',''));
 if (result->>'pausedForCall')::boolean then raise exception 'Ended call must clear pause';end if;
 result:=public.gdap_walkie_room_rpc(sa,'join',jsonb_build_object('roomId',rid,'requestId',request));
 if (result->>'canPublish')::boolean or (result->>'protocol')::integer<>2 then raise exception 'Resume must be listener-only';end if;
 perform public.gdap_walkie_room_rpc(sa,'leave',jsonb_build_object('roomId',rid,'requestId',request));
 update gdap_private.voice_room_seats set left_at=clock_timestamp(),cleanup_done=true where id=seat;
 insert into gdap_private.voice_rooms(title,capacity,speaker_seats,creator,request_id,room_mode)
 values('ROLLBACK ordinary room',50,1,a.subject,gen_random_uuid(),'voice') returning id into rid;
 insert into gdap_private.voice_room_seats(room_id,subject,session_hash,request_id,provider_revision)
 values(rid,a.subject,sa,gen_random_uuid(),(select value->>'revision' from gdap_private.configuration where key='voice_provider'));
 begin
  insert into gdap_private.voice_calls(caller,callee,caller_session,request_id) values(a.subject,b.subject,sa,gen_random_uuid());
  raise exception 'Ordinary Voice Room guard must remain';
 exception when sqlstate 'PT409' then null;end;
 if has_function_privilege('anon','public.gdap_voice_walkie_prepare(text,uuid)','EXECUTE') then raise exception 'Preparation must not be public';end if;
 if has_function_privilege('service_role','public.gdap_voice_token_context_before_walkie_priority(text,uuid)','EXECUTE') then raise exception 'Old token RPC must not bypass fence';end if;
end $test$;
rollback;
select jsonb_build_object('walkieCallPriorityChecks',15,'fixturesRolledBack',true,'providerCalled',false) as verification;
