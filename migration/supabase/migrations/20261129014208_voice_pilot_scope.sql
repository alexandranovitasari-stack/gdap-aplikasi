begin;
create or replace function gdap_private.voice_can_use(subject_input uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from gdap_private.accounts a where a.subject=subject_input and a.active) and
 coalesce((select not(value ? 'pilotSubjects') or exists(select 1 from jsonb_array_elements_text(case when jsonb_typeof(value->'pilotSubjects')='array' then value->'pilotSubjects' else '[]'::jsonb end) item where item=subject_input::text) from gdap_private.configuration where key='voice_calls'),false);
$$;
create or replace function gdap_private.voice_pilot_expire() returns void language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended('gdap-voice-lifecycle',0));
 update gdap_private.voice_calls set state='expired',ended_at=clock_timestamp(),end_reason='access_changed' where state in('ringing','accepted') and (not gdap_private.voice_can_use(caller) or not gdap_private.voice_can_use(callee));
end $$;
do $$ begin if to_regprocedure('public.gdap_voice_call_unscoped(text,text,jsonb)') is null then alter function public.gdap_voice_call(text,text,jsonb) rename to gdap_voice_call_unscoped;end if;end $$;
create or replace function public.gdap_voice_call(token_hash_input text,operation_input text,input jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a gdap_private.accounts;result jsonb;
begin
 perform gdap_private.require_server();a:=gdap_private.session_account(token_hash_input);perform gdap_private.voice_pilot_expire();
 if operation_input in('context','start','accept') and not gdap_private.voice_can_use(a.subject) then
  if operation_input='context' then return jsonb_build_object('providerVerified',false,'signallingEnabled',false,'mediaEnabled',false,'nativeAudioEnabled',false,'contacts','[]'::jsonb);end if;
  raise exception 'Telepon belum tersedia untuk akun ini.' using errcode='55000';
 end if;
 if operation_input='start' and not gdap_private.voice_can_use((input->>'target')::uuid) then raise exception 'Penerima belum termasuk uji telepon.' using errcode='55000';end if;
 result:=public.gdap_voice_call_unscoped(token_hash_input,operation_input,input);
 if operation_input='context' then result:=jsonb_set(result,'{contacts}',coalesce((select jsonb_agg(item) from jsonb_array_elements(result->'contacts') item where gdap_private.voice_can_use((item->>'id')::uuid)),'[]'::jsonb));end if;
 return result;
end $$;
-- Token and native attach authorization already call voice_expire. Apply the
-- pilot gate there as well, so cached call IDs cannot bypass the scoped UI.
do $adapt$ declare definition text;needle text;begin
 definition:=pg_get_functiondef('gdap_private.voice_expire()'::regprocedure);
 if position('voice_pilot_expire' in definition)>0 then return;end if;
 needle:=$n$perform pg_advisory_xact_lock(hashtextextended('gdap-voice-lifecycle',0));$n$;
 if position(needle in definition)=0 then raise exception 'Inspect current voice expiration';end if;
 execute replace(definition,needle,needle||'perform gdap_private.voice_pilot_expire();');
end $adapt$;
revoke all on function gdap_private.voice_can_use(uuid),gdap_private.voice_pilot_expire(),public.gdap_voice_call_unscoped(text,text,jsonb),public.gdap_voice_call(text,text,jsonb) from public,anon,authenticated;
revoke all on function public.gdap_voice_call_unscoped(text,text,jsonb) from service_role;
grant execute on function public.gdap_voice_call(text,text,jsonb) to service_role;
commit;
