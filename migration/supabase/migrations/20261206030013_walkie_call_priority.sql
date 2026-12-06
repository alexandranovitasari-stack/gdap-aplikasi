-- DEV only. Coordinate call audio with an existing Walkie listener.
begin;
set local lock_timeout='3s';
set local statement_timeout='20s';

create function gdap_private.walkie_call_active(subject_input uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from gdap_private.voice_calls where state in('ringing','accepted') and subject_input in(caller,callee));
$$;

create or replace function gdap_private.voice_room_call_guard() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from gdap_private.voice_room_seats s join gdap_private.voice_rooms r on r.id=s.room_id
  where s.subject in(new.caller,new.callee) and (s.left_at is null or not s.cleanup_done) and r.room_mode<>'walkie') then
  raise exception 'Peserta sedang berada di Voice Room. Keluar dari ruang terlebih dahulu.' using errcode='PT409';
 end if;
 -- The floor remains fenced until the provider acknowledges revocation.
 update gdap_private.voice_walkie_floor f set state='releasing'
 from gdap_private.voice_room_seats s where f.seat_id=s.id and s.subject in(new.caller,new.callee);
 return new;
end $$;

alter function public.gdap_walkie_room_rpc(text,text,jsonb) rename to gdap_walkie_room_rpc_before_call_priority;
create function public.gdap_walkie_room_rpc(token_hash_input text,operation_input text,input jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a gdap_private.accounts;paused boolean;result jsonb;safe_input jsonb:=input;
begin
 perform gdap_private.require_server();a:=gdap_private.session_account(token_hash_input);
 if not pg_try_advisory_xact_lock(hashtextextended('gdap-voice-lifecycle',0)) then raise exception 'Layanan audio sedang sibuk.' using errcode='PT409';end if;
 perform gdap_private.voice_expire();paused:=gdap_private.walkie_call_active(a.subject);
 if paused and (operation_input in('join','confirm') or operation_input='talk' and input->'enabled'='true'::jsonb) then
  raise exception 'Panggilan mendapat prioritas. Walkie dijeda.' using errcode='PT409';
 end if;
 if paused and operation_input='pulse' and jsonb_typeof(input->'talking')='boolean' then safe_input:=jsonb_set(input,'{talking}','false'::jsonb);end if;
 if paused then
  update gdap_private.voice_walkie_floor f set state='releasing'
  from gdap_private.voice_room_seats s where f.seat_id=s.id and s.subject=a.subject;
 end if;
 result:=public.gdap_walkie_room_rpc_before_call_priority(token_hash_input,operation_input,safe_input);
 return result||jsonb_build_object('pausedForCall',paused);
end $$;

create function public.gdap_voice_walkie_prepare(token_hash_input text,id_input uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a gdap_private.accounts;c gdap_private.voice_calls;
begin
 perform gdap_private.require_server();a:=gdap_private.session_account(token_hash_input);
 if not pg_try_advisory_xact_lock(hashtextextended('gdap-voice-lifecycle',0)) then raise exception 'Layanan audio sedang sibuk.' using errcode='PT409';end if;
 perform gdap_private.voice_expire();
 select * into c from gdap_private.voice_calls where id=id_input and state='accepted' and a.subject in(caller,callee);
 if not found or (case when c.caller=a.subject then c.caller_session<>token_hash_input else c.callee_session is distinct from token_hash_input end) then
  raise exception 'Panggilan tidak tersedia.' using errcode='42501';
 end if;
 update gdap_private.voice_walkie_floor f set state='releasing'
 from gdap_private.voice_room_seats s where f.seat_id=s.id and s.subject in(c.caller,c.callee);
 return jsonb_build_object('pending',exists(select 1 from gdap_private.voice_walkie_floor f
  join gdap_private.voice_room_seats s on s.id=f.seat_id where s.subject in(c.caller,c.callee)));
end $$;

alter function public.gdap_voice_token_context(text,uuid) rename to gdap_voice_token_context_before_walkie_priority;
create function public.gdap_voice_token_context(token_hash_input text,id_input uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare status jsonb;
begin
 status:=public.gdap_voice_walkie_prepare(token_hash_input,id_input);
 if (status->>'pending')::boolean then raise exception 'Audio Walkie sedang dihentikan. Coba lagi.' using errcode='PT409';end if;
 -- Authorization and floor check share this transaction's lifecycle lock.
 return public.gdap_voice_token_context_before_walkie_priority(token_hash_input,id_input);
end $$;

revoke all on function gdap_private.walkie_call_active(uuid),gdap_private.voice_room_call_guard() from public,anon,authenticated;
revoke all on function public.gdap_walkie_room_rpc_before_call_priority(text,text,jsonb),public.gdap_voice_token_context_before_walkie_priority(text,uuid) from public,anon,authenticated,service_role;
revoke all on function public.gdap_walkie_room_rpc(text,text,jsonb),public.gdap_voice_walkie_prepare(text,uuid),public.gdap_voice_token_context(text,uuid) from public,anon,authenticated;
grant execute on function public.gdap_walkie_room_rpc(text,text,jsonb),public.gdap_voice_walkie_prepare(text,uuid),public.gdap_voice_token_context(text,uuid) to service_role;
commit;
