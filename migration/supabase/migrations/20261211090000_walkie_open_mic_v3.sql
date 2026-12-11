begin;
set local lock_timeout='3s';
set local statement_timeout='20s';

-- Walkie channels now rely on push-to-talk in the clients, not a server floor.
-- Every authorized listener receives a microphone-only publisher permission
-- when joining, so pressing PTT does not wait for a floor claim or new socket.
create or replace function gdap_private.walkie_ready() returns boolean
language sql stable security definer set search_path='' as $$
 select gdap_private.voice_media_ready();
$$;

alter function gdap_private.walkie_view(uuid,text) rename to walkie_view_before_open_mic_v3;
create function gdap_private.walkie_view(subject_input uuid,token_input text) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_set(gdap_private.walkie_view_before_open_mic_v3(subject_input,token_input),'{protocol}','3'::jsonb);
$$;

alter function public.gdap_walkie_room_rpc(text,text,jsonb) rename to gdap_walkie_room_rpc_before_open_mic_v3;
create function public.gdap_walkie_room_rpc(token_hash_input text,operation_input text,input jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 result:=public.gdap_walkie_room_rpc_before_open_mic_v3(token_hash_input,operation_input,input);
 if operation_input='join' then
  result:=result||jsonb_build_object('protocol',3,'canTalk',true,'canPublish',true,'canPublishCamera',false,'speakerSeat',null);
 end if;
 return result;
end $$;

revoke all on function gdap_private.walkie_view_before_open_mic_v3(uuid,text) from public,anon,authenticated,service_role;
revoke all on function gdap_private.walkie_view(uuid,text) from public,anon,authenticated,service_role;
revoke all on function public.gdap_walkie_room_rpc_before_open_mic_v3(text,text,jsonb) from public,anon,authenticated,service_role;
revoke all on function public.gdap_walkie_room_rpc(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.gdap_walkie_room_rpc(text,text,jsonb) to service_role;
commit;
