begin;
set local lock_timeout='3s';

alter table gdap_private.voice_rooms
 add column layout_mode text not null default 'spotlight'
 check(layout_mode in('grid','spotlight'));

alter function gdap_private.voice_room_view(uuid,text) rename to voice_room_view_before_layout_mode;
create function gdap_private.voice_room_view(subject_input uuid,token_input text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 result:=gdap_private.voice_room_view_before_layout_mode(subject_input,token_input);
 return jsonb_set(result,'{rooms}',coalesce((
  select jsonb_agg(item.room||jsonb_build_object('layout',r.layout_mode) order by item.ordinality)
  from jsonb_array_elements(coalesce(result->'rooms','[]'::jsonb)) with ordinality item(room,ordinality)
  join gdap_private.voice_rooms r on r.id=(item.room->>'id')::uuid
 ),'[]'::jsonb));
end $$;
revoke all on function gdap_private.voice_room_view(uuid,text) from public,anon,authenticated;

alter function public.gdap_voice_room_rpc(text,text,jsonb) rename to gdap_voice_room_rpc_before_layout_mode;
create function public.gdap_voice_room_rpc(token_hash_input text,operation_input text,input jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a gdap_private.accounts;r gdap_private.voice_rooms;req uuid;layout_value text;had_existing boolean;result jsonb;
begin
 if operation_input is distinct from 'create' then
  return public.gdap_voice_room_rpc_before_layout_mode(token_hash_input,operation_input,input);
 end if;
 perform gdap_private.require_server();
 a:=gdap_private.session_account(token_hash_input);
 if not pg_try_advisory_xact_lock(hashtextextended('gdap-voice-lifecycle',0)) then raise exception 'Layanan audio sedang sibuk.' using errcode='PT409';end if;
 if input is null or jsonb_typeof(input)<>'object'
  or input-array['title','speakerSeats','requestId','layout']<>'{}'::jsonb
  or (input ? 'layout' and jsonb_typeof(input->'layout') is distinct from 'string') then
  raise exception 'Permintaan tidak valid.' using errcode='22023';
 end if;
 layout_value:=coalesce(input->>'layout','spotlight');
 if layout_value not in('grid','spotlight') then raise exception 'Tata letak tidak valid.' using errcode='22023';end if;
 req:=(input->>'requestId')::uuid;
 select * into r from gdap_private.voice_rooms where creator=a.subject and request_id=req;
 had_existing:=found;
 if had_existing then
  if input ? 'layout' and r.layout_mode<>layout_value then raise exception 'Permintaan berubah.' using errcode='40001';end if;
  layout_value:=r.layout_mode;
 end if;
 result:=public.gdap_voice_room_rpc_before_layout_mode(token_hash_input,'create',input-'layout');
 if not had_existing then
  update gdap_private.voice_rooms set layout_mode=layout_value where creator=a.subject and request_id=req;
 end if;
 return gdap_private.voice_room_view(a.subject,token_hash_input);
end $$;
revoke all on function public.gdap_voice_room_rpc_before_layout_mode(text,text,jsonb) from public,anon,authenticated,service_role;
revoke all on function public.gdap_voice_room_rpc(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.gdap_voice_room_rpc(text,text,jsonb) to service_role;

commit;
