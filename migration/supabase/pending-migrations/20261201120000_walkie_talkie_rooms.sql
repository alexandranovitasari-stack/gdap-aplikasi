-- SUPERSEDED: do not apply. This candidate grants publisher rights on join.
-- Use the reviewed walkie_provider_floor_v2 migration instead.
begin;
set local lock_timeout='3s';
set local statement_timeout='15s';

alter table gdap_private.voice_rooms
 add column room_mode text not null default 'voice' check(room_mode in('voice','walkie'));

alter function gdap_private.voice_room_view(uuid,text) rename to voice_room_view_before_walkie;
create function gdap_private.voice_room_view(subject_input uuid,token_input text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 result:=gdap_private.voice_room_view_before_walkie(subject_input,token_input);
 return jsonb_set(result,'{rooms}',coalesce((
  select jsonb_agg(jsonb_set(item.room,'{roomMode}',to_jsonb(r.room_mode)) order by item.ordinality)
  from jsonb_array_elements(coalesce(result->'rooms','[]'::jsonb)) with ordinality item(room,ordinality)
  join gdap_private.voice_rooms r on r.id=(item.room->>'id')::uuid
  where r.room_mode='voice'
 ),'[]'::jsonb));
end $$;
revoke all on function gdap_private.voice_room_view(uuid,text) from public,anon,authenticated;
revoke all on function gdap_private.voice_room_view_before_walkie(uuid,text) from public,anon,authenticated;

create table gdap_private.voice_walkie_floor(
 room_id uuid primary key references gdap_private.voice_rooms(id) on delete cascade,
 seat_id uuid not null unique references gdap_private.voice_room_seats(id) on delete cascade,
 expires_at timestamptz not null
);
alter table gdap_private.voice_walkie_floor enable row level security;
revoke all on gdap_private.voice_walkie_floor from public,anon,authenticated;

create function gdap_private.voice_walkie_view(subject_input uuid,token_input text) returns jsonb
language sql security definer set search_path='' as $$
 select jsonb_build_object(
  'me',subject_input,
  'ready',gdap_private.voice_media_ready() and gdap_private.voice_room_can_use(subject_input),
  'canCreate',gdap_private.voice_room_can_use(subject_input),
  'rooms',(select coalesce(jsonb_agg(jsonb_build_object(
   'id',r.id,'title',r.title,'roomMode','walkie','capacity',r.capacity,
   'owner',r.creator=subject_input,'canClose',r.creator=subject_input or gdap_private.command_can_publish(subject_input),
   'participants',(select coalesce(jsonb_agg(jsonb_build_object(
    'subject',s.subject,'identity',s.id,'name',a.display_name,'connected',s.connected_at is not null,
    'speaking',f.seat_id=s.id and f.expires_at>clock_timestamp()
   ) order by a.display_name),'[]'::jsonb)
   from gdap_private.voice_room_seats s
   join gdap_private.accounts a on a.subject=s.subject
   left join gdap_private.voice_walkie_floor f on f.room_id=r.id
   where s.room_id=r.id and s.left_at is null),
   'speaker',(select jsonb_build_object('identity',s.id,'name',a.display_name)
    from gdap_private.voice_walkie_floor f
    join gdap_private.voice_room_seats s on s.id=f.seat_id and s.left_at is null
    join gdap_private.accounts a on a.subject=s.subject
    where f.room_id=r.id and f.expires_at>clock_timestamp()),
   'mySeat',(select jsonb_build_object('requestId',s.request_id,'mine',s.session_hash=token_input)
    from gdap_private.voice_room_seats s
    where s.room_id=r.id and s.subject=subject_input and s.left_at is null)
  ) order by r.created_at desc),'[]'::jsonb)
  from gdap_private.voice_rooms r where r.room_mode='walkie' and r.closed_at is null
  and gdap_private.voice_room_can_use(subject_input))
 );
$$;
revoke all on function gdap_private.voice_walkie_view(uuid,text) from public,anon,authenticated;

create function public.gdap_walkie_room_rpc(token_hash_input text,operation_input text,input jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 a gdap_private.accounts;
 r gdap_private.voice_rooms;
 s gdap_private.voice_room_seats;
 rid uuid;
 req uuid;
 title_value text;
 enabled_value boolean;
 floor_seat_id uuid;
 floor_name text;
 result jsonb;
begin
 perform gdap_private.require_server();
 a:=gdap_private.session_account(token_hash_input);
 if input is null or jsonb_typeof(input)<>'object' or operation_input is null
  or operation_input not in('list','create','join','pulse','talk','leave','close') then
  raise exception 'Permintaan Walkie Talkie tidak valid.' using errcode='22023';
 end if;
 if not gdap_private.voice_room_can_use(a.subject) then
  raise exception 'Akses Pusat Komando tidak tersedia.' using errcode='42501';
 end if;
 if not pg_try_advisory_xact_lock(hashtextextended('gdap-voice-lifecycle',0)) then
  raise exception 'Layanan audio sedang sibuk. Coba lagi.' using errcode='PT409';
 end if;
 perform gdap_private.voice_room_expire();
 delete from gdap_private.voice_walkie_floor where expires_at<=clock_timestamp()
  or not exists(select 1 from gdap_private.voice_room_seats stale_seat where stale_seat.id=voice_walkie_floor.seat_id and stale_seat.left_at is null);

 if operation_input='list' then
  return gdap_private.voice_walkie_view(a.subject,token_hash_input);
 end if;
 if operation_input='create' then
  req:=(input->>'requestId')::uuid;
  title_value:=btrim(input->>'title');
  if req is null or title_value is null or char_length(title_value) not between 1 and 80 then
   raise exception 'Periksa nama ruang.' using errcode='22023';
  end if;
  if not gdap_private.voice_media_ready() then raise exception 'Audio belum siap.' using errcode='55000';end if;
  select * into r from gdap_private.voice_rooms where creator=a.subject and request_id=req;
  if found then
   if r.room_mode<>'walkie' or r.title<>title_value then raise exception 'Permintaan sudah digunakan.' using errcode='40001';end if;
   return gdap_private.voice_walkie_view(a.subject,token_hash_input);
  end if;
  if (select count(*) from gdap_private.voice_rooms where closed_at is null)>=20
   or (select count(*) from gdap_private.voice_rooms where creator=a.subject and created_at>clock_timestamp()-interval '1 minute')>=3 then
   raise exception 'Batas ruang aktif tercapai.' using errcode='PT409';
  end if;
  insert into gdap_private.voice_rooms(title,capacity,speaker_seats,creator,request_id,room_mode)
   values(title_value,50,1,a.subject,req,'walkie') returning * into r;
  insert into gdap_private.voice_room_members(room_id,subject) values(r.id,a.subject) on conflict do nothing;
  return gdap_private.voice_walkie_view(a.subject,token_hash_input);
 end if;

 rid:=(input->>'roomId')::uuid;
 if rid is null then raise exception 'Ruang tidak valid.' using errcode='22023';end if;
 select * into r from gdap_private.voice_rooms where id=rid and room_mode='walkie';
 if not found then
  raise exception 'Ruang Walkie Talkie tidak tersedia.' using errcode='42501';
 end if;
 if r.closed_at is not null then
  if operation_input='leave' then return public.gdap_voice_room_rpc_v81(token_hash_input,'leave',input);end if;
  raise exception 'Ruang Walkie Talkie tidak tersedia.' using errcode='42501';
 end if;

 if operation_input='join' then
  req:=(input->>'requestId')::uuid;
  if req is null then raise exception 'Sesi tidak valid.' using errcode='22023';end if;
  insert into gdap_private.voice_room_members(room_id,subject) values(rid,a.subject) on conflict do nothing;
  result:=public.gdap_voice_room_rpc_v81(token_hash_input,'join',input);
  return result||jsonb_build_object('canPublish',true,'speakerSeat',null);
 end if;
 if operation_input='close' then
  if r.creator<>a.subject and not gdap_private.command_can_publish(a.subject) then
   raise exception 'Hanya pembuat ruang atau administrator yang dapat menutup.' using errcode='42501';
  end if;
  delete from gdap_private.voice_walkie_floor where room_id=rid;
  update gdap_private.voice_rooms set closed_at=clock_timestamp() where id=rid;
  update gdap_private.voice_room_seats set left_at=clock_timestamp() where room_id=rid and left_at is null;
  delete from gdap_private.voice_room_requests where room_id=rid;
  return jsonb_build_object('closed',true);
 end if;

 req:=(input->>'requestId')::uuid;
 select * into s from gdap_private.voice_room_seats
  where room_id=rid and subject=a.subject and request_id=req and session_hash=token_hash_input and left_at is null;
 if not found then
  if operation_input='leave' then return public.gdap_voice_room_rpc_v81(token_hash_input,'leave',input);end if;
  raise exception 'Sesi ruang sudah berakhir.' using errcode='PT409';
 end if;

 if operation_input='pulse' then
  result:=public.gdap_voice_room_rpc_v81(token_hash_input,'pulse',input);
  enabled_value:=coalesce((input->>'talking')::boolean,false);
  if enabled_value then
   update gdap_private.voice_walkie_floor set expires_at=clock_timestamp()+interval '20 seconds'
    where room_id=rid and seat_id=s.id;
  else
   delete from gdap_private.voice_walkie_floor where room_id=rid and seat_id=s.id;
  end if;
  return gdap_private.voice_walkie_view(a.subject,token_hash_input);
 elsif operation_input='talk' then
  if jsonb_typeof(input->'enabled') is distinct from 'boolean' then
   raise exception 'Status mikrofon tidak valid.' using errcode='22023';
  end if;
  enabled_value:=(input->>'enabled')::boolean;
  if not enabled_value then
   delete from gdap_private.voice_walkie_floor where room_id=rid and seat_id=s.id;
   return jsonb_build_object('granted',false,'released',true);
  end if;
  perform pg_advisory_xact_lock(hashtextextended('gdap-walkie:'||rid::text,0));
  delete from gdap_private.voice_walkie_floor where room_id=rid and expires_at<=clock_timestamp();
  insert into gdap_private.voice_walkie_floor(room_id,seat_id,expires_at)
   values(rid,s.id,clock_timestamp()+interval '20 seconds') on conflict(room_id) do nothing;
  select floor_participant.id,a.display_name into floor_seat_id,floor_name
   from gdap_private.voice_walkie_floor f
   join gdap_private.voice_room_seats floor_participant on floor_participant.id=f.seat_id
   join gdap_private.accounts a on a.subject=floor_participant.subject
   where f.room_id=rid and f.expires_at>clock_timestamp();
  if floor_seat_id=s.id then
   update gdap_private.voice_walkie_floor set expires_at=clock_timestamp()+interval '20 seconds' where room_id=rid;
   return jsonb_build_object('granted',true,'speaker',floor_name);
  end if;
  return jsonb_build_object('granted',false,'speaker',floor_name);
 elsif operation_input='leave' then
  delete from gdap_private.voice_walkie_floor where room_id=rid and seat_id=s.id;
  return public.gdap_voice_room_rpc_v81(token_hash_input,'leave',input);
 end if;
 raise exception 'Permintaan Walkie Talkie tidak valid.' using errcode='22023';
end $$;
revoke all on function public.gdap_walkie_room_rpc(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.gdap_walkie_room_rpc(text,text,jsonb) to service_role;

commit;
