begin;
set local statement_timeout='12s';
set local lock_timeout='2s';
select set_config('gdap.voice_wake','isolated-rollback-test',true);
select set_config('request.jwt.claim.role','service_role',true);
-- Establish the disabled baseline locally, regardless of production feature flags.
-- The final rollback restores the real settings and removes every fixture.
update gdap_private.configuration set value=value||'{"signallingEnabled":false,"mediaEnabled":false}'::jsonb where key='voice_calls';
update gdap_private.configuration set value=value-'pilotSubjects' where key='voice_calls';
insert into gdap_private.accounts(subject,username,display_name,role_name) values
 ('caca0000-0000-4000-8000-000000000001','voice-flow-test-a','Voice A','Teknisi'),
 ('caca0000-0000-4000-8000-000000000002','voice-flow-test-b','Voice B','Administrator'),
 ('caca0000-0000-4000-8000-000000000003','voice-flow-test-c','Voice C','Teknisi');
insert into gdap_private.accounts(subject,username,display_name,role_name,active) values
 ('caca0000-0000-4000-8000-000000000004','voice-flow-test-inactive','Inactive Voice User','Teknisi',false);
insert into gdap_private.credentials(subject,password_hash) select subject,'$gdap$pbkdf2-sha256$1$600000$'||repeat('a',64)||'$'||repeat('b',64) from gdap_private.accounts where username like 'voice-flow-test-%';
create function pg_temp.check_true(v boolean,label text) returns void language plpgsql as $$begin if v is distinct from true then raise exception 'Check failed: %',label;end if;end $$;
create function pg_temp.reject_sql(stmt text,expected text) returns void language plpgsql as $$declare code text;begin begin execute stmt;exception when others then get stacked diagnostics code=returned_sqlstate;end;if code is distinct from expected then raise exception 'Expected %, got %: %',expected,code,stmt;end if;end $$;
create temp table voice_flow_checks(checks int) on commit drop;
do $test$
declare a constant text:=repeat('c',64);b constant text:=repeat('d',64);c constant text:=repeat('e',64);b2 constant text:=repeat('f',64);attempt jsonb;result jsonb;id_value uuid;other_id uuid;req uuid;checks int:=0;
begin
 attempt:=public.gdap_login_begin('voice-flow-test-a','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,a);
 attempt:=public.gdap_login_begin('voice-flow-test-b','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,b);
 attempt:=public.gdap_login_begin('voice-flow-test-c','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,c);
 attempt:=public.gdap_login_begin('voice-flow-test-b','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,b2);
 -- Login may revoke an older Android session: explicitly keep both valid in this rolled-back fixture.
 update gdap_private.sessions set revoked_at=null where token_hash in(a,b,c,b2);
 result:=public.gdap_voice_call(a,'context');perform pg_temp.check_true(result->>'mediaEnabled'='false' and result->>'signallingEnabled'='false','default disabled');checks:=checks+1;
 perform pg_temp.reject_sql(format('select public.gdap_voice_call(%L,''context'')',repeat('0',64)),'28000');checks:=checks+1;
 perform pg_temp.reject_sql(format('select public.gdap_voice_call(%L,''start'',%L)',a,jsonb_build_object('target','caca0000-0000-4000-8000-000000000002','requestId',gen_random_uuid())),'55000');checks:=checks+1;
 update gdap_private.configuration set value=value||'{"signallingEnabled":true}' where key='voice_calls';
 update gdap_private.configuration set value=value||'{"verified":false}' where key='voice_provider';
 perform pg_temp.reject_sql(format('select public.gdap_voice_call(%L,''start'',%L)',a,jsonb_build_object('target','caca0000-0000-4000-8000-000000000002','requestId',gen_random_uuid())),'55000');checks:=checks+1;
 update gdap_private.configuration set value=value||'{"verified":true}' where key='voice_provider';
 result:=public.gdap_voice_call(a,'context');perform pg_temp.check_true(result->>'signallingEnabled'='true' and result::text not like '%apiSecret%' and result::text not like '%token_hash%','context safe');checks:=checks+1;
 perform pg_temp.check_true(
  (select count(*) from jsonb_array_elements(result->'contacts'))=(select count(*)-1 from gdap_private.accounts where active)
  and exists(select 1 from jsonb_array_elements(result->'contacts') item where item->>'id'='caca0000-0000-4000-8000-000000000002' and item->>'availability'='offline')
   and exists(select 1 from jsonb_array_elements(result->'contacts') item where item->>'id'='caca0000-0000-4000-8000-000000000003' and item->>'availability'='offline')
   and not exists(select 1 from jsonb_array_elements(result->'contacts') item where item->>'id'='caca0000-0000-4000-8000-000000000004'),
  'active accounts without a live call endpoint are offline');checks:=checks+1;
  perform pg_temp.reject_sql(format('select public.gdap_voice_call(%L,''start'',%L)',a,jsonb_build_object('target','caca0000-0000-4000-8000-000000000004','requestId',gen_random_uuid())),'55000');checks:=checks+1;
 perform pg_temp.reject_sql(format('select public.gdap_voice_call(%L,''start'',%L)',a,jsonb_build_object('target','caca0000-0000-4000-8000-000000000001','requestId',gen_random_uuid())),'22023');checks:=checks+1;
 perform pg_temp.reject_sql(format('select public.gdap_voice_call(%L,''context'',''{"caller":"forged"}'')',a),'22023');checks:=checks+1;
 update gdap_private.configuration set value=value||'{"mediaEnabled":true}' where key='voice_calls';
 perform public.gdap_voice_call(b,'context');
 result:=public.gdap_voice_call(a,'context');
 perform pg_temp.check_true(
  (select item->>'availability' from jsonb_array_elements(result->'contacts') item where item->>'id'='caca0000-0000-4000-8000-000000000002')='reachable'
  and (select item->>'availability' from jsonb_array_elements(result->'contacts') item where item->>'id'='caca0000-0000-4000-8000-000000000003')='offline',
  'a fresh telephony session alone is reachable');
 perform pg_temp.reject_sql(format('select public.gdap_voice_call(%L,''start'',%L)',a,jsonb_build_object('target','caca0000-0000-4000-8000-000000000003','requestId',gen_random_uuid())),'PT410');checks:=checks+1;
 req:=gen_random_uuid();result:=public.gdap_voice_call(a,'start',jsonb_build_object('target','caca0000-0000-4000-8000-000000000002','requestId',req));id_value:=(result->>'id')::uuid;
 perform pg_temp.check_true(result->>'state'='ringing' and result->>'direction'='outgoing' and not(result ? 'caller_session') and not(result ? 'room') and result::text not like '%'||a||'%','safe ringing');checks:=checks+1;
 result:=public.gdap_voice_call(c,'context');perform pg_temp.check_true(
  (select item->>'availability' from jsonb_array_elements(result->'contacts') item where item->>'id'='caca0000-0000-4000-8000-000000000002')='busy',
  'directory marks an active call without exposing call details');checks:=checks+1;
 result:=public.gdap_voice_call(a,'start',jsonb_build_object('target','caca0000-0000-4000-8000-000000000002','requestId',req));perform pg_temp.check_true(result->>'id'=id_value::text and (select count(*)=1 from gdap_private.voice_calls where caller='caca0000-0000-4000-8000-000000000001'),'start retry deduplicated');checks:=checks+1;
 perform pg_temp.reject_sql(format('select public.gdap_voice_call(%L,''start'',%L)',a,jsonb_build_object('target','caca0000-0000-4000-8000-000000000003','requestId',req)),'40001');checks:=checks+1;
 perform pg_temp.reject_sql(format('select public.gdap_voice_call(%L,''start'',%L)',c,jsonb_build_object('target','caca0000-0000-4000-8000-000000000002','requestId',gen_random_uuid())),'PT409');checks:=checks+1;
 perform pg_temp.reject_sql(format('select public.gdap_voice_call(%L,''detail'',%L)',c,jsonb_build_object('id',id_value)),'42501');checks:=checks+1;
 perform pg_temp.reject_sql(format('select public.gdap_voice_call(%L,''accept'',%L)',a,jsonb_build_object('id',id_value)),'42501');checks:=checks+1;
 perform pg_temp.reject_sql(format('select public.gdap_voice_call(%L,''end'',%L)',b,jsonb_build_object('id',id_value)),'22023');checks:=checks+1;
 perform pg_temp.reject_sql(format('select public.gdap_voice_call(%L,''heartbeat'',%L)',a,jsonb_build_object('id',id_value)),'40001');checks:=checks+1;
 result:=public.gdap_voice_call(b,'poll');perform pg_temp.check_true(result->'calls'->0->>'direction'='incoming','callee receives incoming');checks:=checks+1;
 result:=public.gdap_voice_call(c,'poll');perform pg_temp.check_true(jsonb_array_length(result->'calls')=0,'outsider poll isolated');checks:=checks+1;
 result:=public.gdap_voice_call(b,'accept',jsonb_build_object('id',id_value));perform pg_temp.check_true(result->>'state'='accepted','callee accepts');checks:=checks+1;
 result:=public.gdap_voice_call(b,'accept',jsonb_build_object('id',id_value));perform pg_temp.check_true(result->>'state'='accepted','accept retry stable');checks:=checks+1;
 perform pg_temp.reject_sql(format('select public.gdap_voice_call(%L,''accept'',%L)',b2,jsonb_build_object('id',id_value)),'42501');checks:=checks+1;
 perform pg_temp.reject_sql(format('select public.gdap_voice_call(%L,''end'',%L)',b2,jsonb_build_object('id',id_value)),'42501');checks:=checks+1;
 perform public.gdap_voice_call(a,'heartbeat',jsonb_build_object('id',id_value));perform public.gdap_voice_call(b,'heartbeat',jsonb_build_object('id',id_value));checks:=checks+1;
 perform pg_temp.reject_sql(format('select public.gdap_voice_call(%L,''decline'',%L)',b,jsonb_build_object('id',id_value)),'40001');checks:=checks+1;
 result:=public.gdap_voice_call(b,'end',jsonb_build_object('id',id_value));perform pg_temp.check_true(result->>'state'='ended' and result->>'endReason'='hangup','hangup');checks:=checks+1;
 result:=public.gdap_voice_call(b,'end',jsonb_build_object('id',id_value));perform pg_temp.check_true(result->>'state'='ended','hangup retry stable');checks:=checks+1;
 result:=public.gdap_voice_call(a,'start',jsonb_build_object('target','caca0000-0000-4000-8000-000000000002','requestId',req));perform pg_temp.check_true(result->>'state'='ended','old retry never rerings');checks:=checks+1;
 result:=public.gdap_voice_call(a,'start',jsonb_build_object('target','caca0000-0000-4000-8000-000000000002','requestId',gen_random_uuid()));other_id:=(result->>'id')::uuid;
 result:=public.gdap_voice_call(b,'decline',jsonb_build_object('id',other_id));perform pg_temp.check_true(result->>'state'='declined','decline');checks:=checks+1;
 result:=public.gdap_voice_call(a,'start',jsonb_build_object('target','caca0000-0000-4000-8000-000000000002','requestId',gen_random_uuid()));other_id:=(result->>'id')::uuid;
 result:=public.gdap_voice_call(a,'end',jsonb_build_object('id',other_id));perform pg_temp.check_true(result->>'state'='cancelled','cancel');checks:=checks+1;
 result:=public.gdap_voice_call(a,'start',jsonb_build_object('target','caca0000-0000-4000-8000-000000000002','requestId',gen_random_uuid()));other_id:=(result->>'id')::uuid;
 update gdap_private.voice_calls set ring_until=clock_timestamp()-interval '1 second' where id=other_id;
 result:=public.gdap_voice_call(b,'accept',jsonb_build_object('id',other_id));perform pg_temp.check_true(result->>'state'='expired' and result->>'endReason'='unanswered','late accept expired');checks:=checks+1;
 result:=public.gdap_voice_call(a,'start',jsonb_build_object('target','caca0000-0000-4000-8000-000000000002','requestId',gen_random_uuid()));other_id:=(result->>'id')::uuid;
 perform public.gdap_voice_call(b,'accept',jsonb_build_object('id',other_id));
 update gdap_private.voice_calls set caller_seen_at=clock_timestamp()-interval '46 seconds' where id=other_id;
 result:=public.gdap_voice_call(b,'heartbeat',jsonb_build_object('id',other_id));perform pg_temp.check_true(result->>'state'='expired' and result->>'endReason'='connection_lost','stale heartbeat cannot revive');checks:=checks+1;
 perform pg_temp.reject_sql(format('select public.gdap_voice_call(%L,''start'',%L)',a,jsonb_build_object('target','caca0000-0000-4000-8000-000000000002','requestId',gen_random_uuid())),'53300');checks:=checks+1;
 result:=public.gdap_voice_call(c,'start',jsonb_build_object('target','caca0000-0000-4000-8000-000000000002','requestId',gen_random_uuid()));other_id:=(result->>'id')::uuid;
 perform public.gdap_voice_call(b,'accept',jsonb_build_object('id',other_id));
 update gdap_private.sessions set revoked_at=clock_timestamp() where token_hash=c;
 result:=public.gdap_voice_call(b,'detail',jsonb_build_object('id',other_id));perform pg_temp.check_true(result->>'state'='expired' and result->>'endReason'='session_ended','logout expires peer leg');checks:=checks+1;
 result:=public.gdap_voice_call(b,'history','{}');perform pg_temp.check_true(jsonb_array_length(result->'items')=6,'participant history');checks:=checks+1;
 perform pg_temp.reject_sql(format('select public.gdap_voice_call(%L,''history'',%L)',a,jsonb_build_object('before',other_id)),'42501');checks:=checks+1;
 perform pg_temp.check_true(not has_function_privilege('anon','public.gdap_voice_call(text,text,jsonb)','execute') and not has_function_privilege('authenticated','public.gdap_voice_call(text,text,jsonb)','execute'),'RPC server only');checks:=checks+1;
 perform pg_temp.check_true((select relrowsecurity from pg_class where oid='gdap_private.voice_calls'::regclass) and not has_table_privilege('anon','gdap_private.voice_calls','select'),'RLS and no public table grant');checks:=checks+1;
 insert into voice_flow_checks values(checks);
end $test$;
select checks,'Voice lifecycle checks passed; fixtures and feature flag rolled back' as result from voice_flow_checks;
rollback;
