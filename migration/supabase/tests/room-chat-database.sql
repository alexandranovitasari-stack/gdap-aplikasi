-- Run inside a transaction, with the migration loaded; every fixture rolls back.
select set_config('request.jwt.claim.role','service_role',true);
insert into gdap_private.accounts(subject,username,display_name,role_name) values
 ('fafa0000-0000-4000-8000-000000000021','community-a','Community Owner','Teknisi'),
 ('fafa0000-0000-4000-8000-000000000022','community-b','Community Listener','Teknisi'),
 ('fafa0000-0000-4000-8000-000000000023','community-c','Community Other','Teknisi');
insert into gdap_private.credentials(subject,password_hash) select subject,'$gdap$pbkdf2-sha256$1$600000$'||repeat('a',64)||'$'||repeat('b',64) from gdap_private.accounts where username like 'community-%';
create function pg_temp.c_check(v boolean,label text) returns void language plpgsql as $$begin if v is distinct from true then raise exception 'Check failed: %',label;end if;end $$;
create function pg_temp.c_reject(stmt text,expected text) returns void language plpgsql as $$declare code text;begin begin execute stmt;exception when others then get stacked diagnostics code=returned_sqlstate;end;if code is distinct from expected then raise exception 'Expected %, got %: %',expected,code,stmt;end if;end $$;
create temp table chat_checks(checks int) on commit drop;
do $test$
declare a text:=repeat('a3',32);b text:=repeat('b3',32);c text:=repeat('c3',32);child text:=repeat('d3',32);other_device text:=repeat('e3',32);rid uuid;req uuid:=gen_random_uuid();reqc uuid:=gen_random_uuid();cid uuid:=gen_random_uuid();r jsonb;msg jsonb;details jsonb;n int:=0;i int;
begin
 r:=public.gdap_login_begin('community-a','android');perform public.gdap_login_finish((r->>'attempt')::uuid,true,a);
 r:=public.gdap_login_begin('community-b','android');perform public.gdap_login_finish((r->>'attempt')::uuid,true,b);
 r:=public.gdap_login_begin('community-c','android');perform public.gdap_login_finish((r->>'attempt')::uuid,true,c);
 insert into gdap_private.sessions(token_hash,subject,channel,credential_version,parent_hash,expires_at,original_name,original_role) select child,subject,'web',credential_version,token_hash,expires_at,original_name,original_role from gdap_private.sessions where token_hash=b;
 insert into gdap_private.sessions(token_hash,subject,channel,credential_version,expires_at,original_name,original_role) select other_device,subject,'web',credential_version,expires_at,original_name,original_role from gdap_private.sessions where token_hash=b;
 r:=public.gdap_voice_room_rpc(a,'create',jsonb_build_object('title','Chat authorization test','speakerSeats',5,'requestId',gen_random_uuid()));
 select (x->>'id')::uuid into rid from jsonb_array_elements(r->'rooms') x where x->>'title'='Chat authorization test';
 details:=jsonb_build_object('roomId',rid,'requestId',req,'before','0');
 perform pg_temp.c_reject(format('select public.gdap_voice_room_chat(%L,''messages'',%L)',b,details),'42501');n:=n+1;
 perform public.gdap_voice_room_rpc(b,'join',details-'before');
 perform pg_temp.c_reject(format('select public.gdap_voice_room_chat(%L,''messages'',%L)',b,details),'42501');n:=n+1;
 perform public.gdap_voice_room_rpc(b,'confirm',details-'before');
 perform public.gdap_voice_room_rpc(b,'pulse',details-'before');
 r:=public.gdap_voice_room_chat(b,'messages',details);perform pg_temp.c_check(r->'messages'='[]'::jsonb,'listener reads empty chat');n:=n+1;
 r:=public.gdap_voice_room_chat(child,'messages',details);perform pg_temp.c_check(r->'messages'='[]'::jsonb,'own WebView child authorized');n:=n+1;
 perform pg_temp.c_reject(format('select public.gdap_voice_room_chat(%L,''messages'',%L)',other_device,details),'42501');n:=n+1;
 perform pg_temp.c_reject(format('select public.gdap_voice_room_chat(%L,''messages'',%L)',c,details),'42501');n:=n+1;
 perform pg_temp.c_reject(format('select public.gdap_voice_room_chat(%L,''messages'',%L)',a,details),'42501');n:=n+1;
 details:=details-'before'||jsonb_build_object('clientId',cid,'body','<b>Literal chat</b>');
 msg:=public.gdap_voice_room_chat(child,'sendMessage',details);perform pg_temp.c_check(msg->>'body'='<b>Literal chat</b>' and msg->>'name'='Community Listener' and msg->>'mine'='true','server author and literal text');n:=n+1;
 r:=public.gdap_voice_room_chat(b,'sendMessage',details);perform pg_temp.c_check(r->>'id'=msg->>'id','response loss retry idempotent across parent child');n:=n+1;
 perform pg_temp.c_reject(format('select public.gdap_voice_room_chat(%L,''sendMessage'',%L)',b,details||'{"body":"Changed"}'),'40001');n:=n+1;
 perform pg_temp.c_reject(format('select public.gdap_voice_room_chat(%L,''sendMessage'',%L)',b,details||'{"subject":"fafa0000-0000-4000-8000-000000000021"}'),'22023');n:=n+1;
 perform pg_temp.c_reject(format('select public.gdap_voice_room_chat(%L,''sendMessage'',%L)',b,details||'{"body":"   "}'),'22023');n:=n+1;
 perform pg_temp.c_reject(format('select public.gdap_voice_room_chat(%L,''sendMessage'',%L)',b,details||jsonb_build_object('body',repeat('a',2001))),'22023');n:=n+1;
 perform public.gdap_voice_room_rpc(c,'join',jsonb_build_object('roomId',rid,'requestId',reqc));perform public.gdap_voice_room_rpc(c,'confirm',jsonb_build_object('roomId',rid,'requestId',reqc));perform public.gdap_voice_room_rpc(c,'pulse',jsonb_build_object('roomId',rid,'requestId',reqc));
 r:=public.gdap_voice_room_chat(c,'messages',jsonb_build_object('roomId',rid,'requestId',reqc,'before','0'));perform pg_temp.c_check(r#>>'{messages,0,body}'='<b>Literal chat</b>' and r#>>'{messages,0,mine}'='false','other participant reads public room chat');n:=n+1;
 r:=public.gdap_voice_room_chat(c,'messages',jsonb_build_object('roomId',rid,'requestId',reqc,'before',msg->>'id'));perform pg_temp.c_check(r->'messages'='[]'::jsonb,'exclusive pagination cursor');n:=n+1;
 for i in 1..9 loop perform public.gdap_voice_room_chat(b,'sendMessage',details||jsonb_build_object('clientId',gen_random_uuid()));end loop;
 perform pg_temp.c_reject(format('select public.gdap_voice_room_chat(%L,''sendMessage'',%L)',b,details||jsonb_build_object('clientId',gen_random_uuid())),'53300');n:=n+1;
 update gdap_private.voice_room_seats set seen_at=clock_timestamp()-interval '30 seconds' where room_id=rid and subject='fafa0000-0000-4000-8000-000000000022';
 perform pg_temp.c_reject(format('select public.gdap_voice_room_chat(%L,''sendMessage'',%L)',child,details),'42501');n:=n+1;
 perform public.gdap_voice_room_rpc(c,'leave',jsonb_build_object('roomId',rid,'requestId',reqc));
 perform pg_temp.c_reject(format('select public.gdap_voice_room_chat(%L,''messages'',%L)',c,jsonb_build_object('roomId',rid,'requestId',reqc,'before','0')),'42501');n:=n+1;
 perform pg_temp.c_check(not has_function_privilege('anon','public.gdap_voice_room_chat(text,text,jsonb)','EXECUTE') and not has_function_privilege('authenticated','public.gdap_voice_room_chat(text,text,jsonb)','EXECUTE') and not has_table_privilege('service_role','gdap_private.voice_room_messages','SELECT'),'no direct table or client bypass');n:=n+1;
 perform pg_temp.c_check((select relrowsecurity from pg_class where oid='gdap_private.voice_room_messages'::regclass),'RLS enabled');n:=n+1;
 perform pg_temp.c_check(position('voice_room_messages' in pg_get_functiondef('gdap_private.backup_payload()'::regprocedure))>0,'messages included in encrypted backup');n:=n+1;
 insert into chat_checks values(n);
end $test$;
select 'PASS' as result,checks from chat_checks;
rollback;
