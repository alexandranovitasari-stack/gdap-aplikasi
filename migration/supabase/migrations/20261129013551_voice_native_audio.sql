begin;
create or replace function public.gdap_voice_native_attach(token_hash_input text,id_input uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a gdap_private.accounts;c gdap_private.voice_calls;previous_hash text;issued_at timestamptz;
begin
 perform gdap_private.require_server();a:=gdap_private.session_account(token_hash_input);
 if not exists(select 1 from gdap_private.sessions where token_hash=token_hash_input and channel='android') then raise exception 'Khusus sesi APK.' using errcode='42501';end if;
 if not gdap_private.voice_media_ready() or not coalesce((select (value->>'nativeAudioEnabled')::boolean from gdap_private.configuration where key='voice_calls'),false) then raise exception 'Audio APK masih disiapkan.' using errcode='55000';end if;
 perform gdap_private.voice_expire();
 select * into c from gdap_private.voice_calls where id=id_input and a.subject in(caller,callee) and state='accepted';
 if not found then raise exception 'Panggilan tidak tersedia.' using errcode='42501';end if;
 previous_hash:=case when c.caller=a.subject then c.caller_session else c.callee_session end;
 if previous_hash=token_hash_input then return public.gdap_voice_call(token_hash_input,'detail',jsonb_build_object('id',id_input));end if;
 if not exists(select 1 from gdap_private.sessions where token_hash=previous_hash and parent_hash=token_hash_input and subject=a.subject and channel='web') then raise exception 'Panggilan milik sesi/perangkat lain.' using errcode='42501';end if;
 select case when c.caller=a.subject then m.caller_issued_at else m.callee_issued_at end into issued_at from gdap_private.voice_media m where m.call_id=c.id;
 -- Never transfer an already-issued web leg. Its cached JWT could otherwise
 -- reconnect and contend with the native participant identity.
 if issued_at is not null then raise exception 'Audio web sudah digunakan. Akhiri panggilan sebelum mengganti perangkat.' using errcode='40001';end if;
 update gdap_private.voice_calls set caller_session=case when caller=a.subject then token_hash_input else caller_session end,callee_session=case when callee=a.subject then token_hash_input else callee_session end,caller_seen_at=case when caller=a.subject then clock_timestamp() else caller_seen_at end,callee_seen_at=case when callee=a.subject then clock_timestamp() else callee_seen_at end where id=c.id;
 return public.gdap_voice_call(token_hash_input,'detail',jsonb_build_object('id',id_input));
end $$;
-- Keep the existing lifecycle/media response; add the explicit native gate.
do $adapt$ declare definition text;needle text;begin
 definition:=pg_get_functiondef('public.gdap_voice_call(text,text,jsonb)'::regprocedure);
 needle:=$n$result:=result||jsonb_build_object('mediaEnabled',gdap_private.voice_media_ready())$n$;
 if position('nativeAudioEnabled' in definition)>0 then return;end if;
 if position(needle in definition)=0 then raise exception 'Inspect voice wrapper before adding native gate';end if;
 execute replace(definition,needle,$n$result:=result||jsonb_build_object('mediaEnabled',gdap_private.voice_media_ready(),'nativeAudioEnabled',gdap_private.voice_media_ready() and coalesce((select (value->>'nativeAudioEnabled')::boolean from gdap_private.configuration where key='voice_calls'),false))$n$);
end $adapt$;
revoke all on function public.gdap_voice_native_attach(text,uuid) from public,anon,authenticated;
grant execute on function public.gdap_voice_native_attach(text,uuid) to service_role;
update gdap_private.configuration set value=value||'{"nativeAudioEnabled":false}'::jsonb where key='voice_calls' and not(value ? 'nativeAudioEnabled');
commit;
