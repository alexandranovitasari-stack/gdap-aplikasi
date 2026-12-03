begin;
set local lock_timeout='3s';
set local statement_timeout='20s';

alter table gdap_private.voice_rooms add column room_mode text not null default 'voice' check(room_mode in('voice','walkie'));
insert into gdap_private.configuration(key,value) values('walkie_provider_floor_v2','{"enabled":false,"protocol":2}'::jsonb);

-- Generic Voice Room paths must never grant a Walkie participant a speaking chair.
alter function public.gdap_voice_room_rpc(text,text,jsonb) rename to gdap_voice_room_rpc_before_walkie_v2;
create function public.gdap_voice_room_rpc(token_hash_input text,operation_input text,input jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 perform gdap_private.require_server();
 perform gdap_private.session_account(token_hash_input);
 if input->>'roomId' ~* '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
 and exists(select 1 from gdap_private.voice_rooms where id=(input->>'roomId')::uuid and room_mode='walkie') then raise exception 'Gunakan kanal Walkie Talkie.' using errcode='42501';end if;
 return public.gdap_voice_room_rpc_before_walkie_v2(token_hash_input,operation_input,input);
end $$;
revoke all on function public.gdap_voice_room_rpc_before_walkie_v2(text,text,jsonb) from public,anon,authenticated,service_role;
revoke all on function public.gdap_voice_room_rpc(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.gdap_voice_room_rpc(text,text,jsonb) to service_role;

alter function gdap_private.voice_room_view(uuid,text) rename to voice_room_view_before_walkie_v2;
create function gdap_private.voice_room_view(subject_input uuid,token_input text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 result:=gdap_private.voice_room_view_before_walkie_v2(subject_input,token_input);
 return jsonb_set(result,'{rooms}',coalesce((select jsonb_agg(item.room order by item.ordinality)
 from jsonb_array_elements(coalesce(result->'rooms','[]'::jsonb)) with ordinality item(room,ordinality)
 join gdap_private.voice_rooms r on r.id=(item.room->>'id')::uuid where r.room_mode='voice'),'[]'::jsonb));
end $$;

create table gdap_private.voice_walkie_bursts(
 identity uuid primary key default gen_random_uuid(),room_id uuid not null references gdap_private.voice_rooms(id),
 seat_id uuid not null references gdap_private.voice_room_seats(id),burst_id uuid not null,
 created_at timestamptz not null default clock_timestamp(),released_at timestamptz,
 unique(seat_id,burst_id)
);
create table gdap_private.voice_walkie_floor(
 room_id uuid primary key references gdap_private.voice_rooms(id),
 identity uuid not null unique references gdap_private.voice_walkie_bursts(identity),
 seat_id uuid not null references gdap_private.voice_room_seats(id),burst_id uuid not null,
 state text not null default 'held' check(state in('held','releasing')),
 expires_at timestamptz not null,max_until timestamptz not null,token_expires_at timestamptz not null,
 cleanup_lease uuid,cleanup_lease_until timestamptz
);
alter table gdap_private.voice_walkie_bursts enable row level security;
alter table gdap_private.voice_walkie_floor enable row level security;
revoke all on gdap_private.voice_walkie_bursts,gdap_private.voice_walkie_floor from public,anon,authenticated;

create function gdap_private.walkie_ready() returns boolean language sql stable security definer set search_path='' as $$
 select gdap_private.voice_media_ready() and coalesce((select (value->>'enabled')::boolean from gdap_private.configuration where key='walkie_provider_floor_v2'),false);
$$;
create function gdap_private.walkie_expire() returns void language plpgsql security definer set search_path='' as $$
begin
 perform gdap_private.voice_room_expire();
 update gdap_private.voice_walkie_floor f set state='releasing'
 where state='held' and (expires_at<=clock_timestamp() or max_until<=clock_timestamp() or not gdap_private.walkie_ready()
 or not exists(select 1 from gdap_private.voice_room_seats s join gdap_private.voice_rooms r on r.id=s.room_id
 where s.id=f.seat_id and s.left_at is null and r.closed_at is null));
end $$;
create function gdap_private.walkie_view(subject_input uuid,token_input text) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('protocol',2,'me',subject_input,'ready',gdap_private.walkie_ready(),'canCreate',gdap_private.voice_room_can_use(subject_input),
 'rooms',(select coalesce(jsonb_agg(jsonb_build_object(
 'id',r.id,'title',r.title,'roomMode','walkie','capacity',r.capacity,'owner',r.creator=subject_input,
 'canClose',r.creator=subject_input or gdap_private.command_can_publish(subject_input),
 'participants',(select coalesce(jsonb_agg(jsonb_build_object('subject',s.subject,'identity',s.id,'name',a.display_name,'connected',s.connected_at is not null,
 'speaking',exists(select 1 from gdap_private.voice_walkie_floor f where f.seat_id=s.id and f.state='held' and f.expires_at>clock_timestamp())) order by a.display_name),'[]'::jsonb)
 from gdap_private.voice_room_seats s join gdap_private.accounts a on a.subject=s.subject where s.room_id=r.id and s.left_at is null),
 'speaker',(select jsonb_build_object('identity',f.identity,'name',a.display_name) from gdap_private.voice_walkie_floor f
 join gdap_private.voice_room_seats s on s.id=f.seat_id join gdap_private.accounts a on a.subject=s.subject
 where f.room_id=r.id and f.state='held' and f.expires_at>clock_timestamp()),
 'releasing',exists(select 1 from gdap_private.voice_walkie_floor f where f.room_id=r.id and f.state='releasing'),
 'mySeat',(select jsonb_build_object('requestId',s.request_id,'mine',s.session_hash=token_input) from gdap_private.voice_room_seats s where s.room_id=r.id and s.subject=subject_input and s.left_at is null)
 ) order by r.created_at desc),'[]'::jsonb) from gdap_private.voice_rooms r where r.room_mode='walkie' and r.closed_at is null and gdap_private.voice_room_can_use(subject_input)));
$$;

create function public.gdap_walkie_room_rpc(token_hash_input text,operation_input text,input jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a gdap_private.accounts;r gdap_private.voice_rooms;s gdap_private.voice_room_seats;f gdap_private.voice_walkie_floor;
 rid uuid;req uuid;burst uuid;identity_value uuid;title_value text;result jsonb;credential jsonb;issued bigint;enabled_value boolean;
begin
 perform gdap_private.require_server();a:=gdap_private.session_account(token_hash_input);
 if not gdap_private.voice_room_can_use(a.subject) then raise exception 'Akses Pusat Komando tidak tersedia.' using errcode='42501';end if;
 if input is null or jsonb_typeof(input)<>'object' or operation_input is null or operation_input not in('list','create','join','confirm','pulse','talk','leave','close') then raise exception 'Permintaan tidak valid.' using errcode='22023';end if;
 if not pg_try_advisory_xact_lock(hashtextextended('gdap-voice-lifecycle',0)) then raise exception 'Layanan audio sedang sibuk.' using errcode='PT409';end if;
 perform gdap_private.walkie_expire();
 if operation_input='list' then
  if input<>'{}'::jsonb then raise exception 'Isian tidak valid.' using errcode='22023';end if;
  return gdap_private.walkie_view(a.subject,token_hash_input);
 end if;
 if operation_input='create' then
  if input-array['title','requestId']<>'{}'::jsonb or jsonb_typeof(input->'title')<>'string' then raise exception 'Isian tidak valid.' using errcode='22023';end if;
  req:=(input->>'requestId')::uuid;title_value:=btrim(input->>'title');
  if req is null or title_value is null or char_length(title_value) not between 1 and 80 then raise exception 'Periksa nama ruang.' using errcode='22023';end if;
  if not gdap_private.walkie_ready() then raise exception 'Audio belum siap.' using errcode='55000';end if;
  select * into r from gdap_private.voice_rooms where creator=a.subject and request_id=req;
  if found then
   if r.room_mode<>'walkie' or r.title<>title_value then raise exception 'Permintaan sudah digunakan.' using errcode='40001';end if;
   return gdap_private.walkie_view(a.subject,token_hash_input);
  end if;
  if (select count(*) from gdap_private.voice_rooms where closed_at is null)>=20 or (select count(*) from gdap_private.voice_rooms where creator=a.subject and created_at>clock_timestamp()-interval '1 minute')>=3 then raise exception 'Batas ruang aktif tercapai.' using errcode='PT409';end if;
  insert into gdap_private.voice_rooms(title,capacity,speaker_seats,creator,request_id,room_mode) values(title_value,50,1,a.subject,req,'walkie') returning * into r;
  insert into gdap_private.voice_room_members(room_id,subject) values(r.id,a.subject);
  return gdap_private.walkie_view(a.subject,token_hash_input);
 end if;
 rid:=(input->>'roomId')::uuid;
 select * into r from gdap_private.voice_rooms where id=rid and room_mode='walkie';
 if not found then raise exception 'Ruang tidak tersedia.' using errcode='42501';end if;
 if operation_input='close' then
  if input-array['roomId']<>'{}'::jsonb then raise exception 'Isian tidak valid.' using errcode='22023';end if;
  if r.creator<>a.subject and not gdap_private.command_can_publish(a.subject) then raise exception 'Akses ditolak.' using errcode='42501';end if;
  update gdap_private.voice_rooms set closed_at=clock_timestamp() where id=rid;
  update gdap_private.voice_room_seats set left_at=clock_timestamp() where room_id=rid and left_at is null;
  update gdap_private.voice_walkie_floor set state='releasing' where room_id=rid;
  return jsonb_build_object('closed',true);
 end if;
 req:=(input->>'requestId')::uuid;
 if req is null then raise exception 'Sesi tidak valid.' using errcode='22023';end if;
 if operation_input in('join','confirm','leave') and input-array['roomId','requestId']<>'{}'::jsonb then raise exception 'Isian tidak valid.' using errcode='22023';end if;
 if operation_input='leave' then
  update gdap_private.voice_walkie_floor f set state='releasing' from gdap_private.voice_room_seats s
   where f.seat_id=s.id and s.subject=a.subject and s.session_hash=token_hash_input and s.request_id=req and s.room_id=rid;
  return public.gdap_voice_room_rpc_v81(token_hash_input,'leave',input);
 end if;
 if r.closed_at is not null then raise exception 'Ruang sudah ditutup.' using errcode='PT409';end if;
 if not gdap_private.walkie_ready() then raise exception 'Audio belum siap.' using errcode='55000';end if;
 if operation_input='join' then
  insert into gdap_private.voice_room_members(room_id,subject) values(rid,a.subject) on conflict do nothing;
  result:=public.gdap_voice_room_rpc_v81(token_hash_input,'join',input);
  return result||jsonb_build_object('protocol',2,'roomMode','walkie','canTalk',true,'canPublish',false,'speakerSeat',null);
 end if;
 select * into s from gdap_private.voice_room_seats where room_id=rid and subject=a.subject and request_id=req and session_hash=token_hash_input and left_at is null;
 if not found then raise exception 'Sesi ruang sudah berakhir.' using errcode='PT409';end if;
 if operation_input='confirm' then return public.gdap_voice_room_rpc_v81(token_hash_input,'confirm',input);end if;
 if operation_input='pulse' then
  if input-array['roomId','requestId','talking','burstId']<>'{}'::jsonb or jsonb_typeof(input->'talking') is distinct from 'boolean' or jsonb_typeof(input->'burstId') is distinct from 'string' then raise exception 'Isian tidak valid.' using errcode='22023';end if;
  perform public.gdap_voice_room_rpc_v81(token_hash_input,'pulse',jsonb_build_object('roomId',rid,'requestId',req));
  burst:=nullif(input->>'burstId','')::uuid;
  if (input->>'talking')::boolean then
   update gdap_private.voice_walkie_floor set expires_at=least(clock_timestamp()+interval '6 seconds',max_until)
   where room_id=rid and seat_id=s.id and burst_id=burst and state='held' and expires_at>clock_timestamp() and max_until>clock_timestamp();
  else update gdap_private.voice_walkie_floor set state='releasing' where room_id=rid and seat_id=s.id and burst_id=burst;
  end if;
  return gdap_private.walkie_view(a.subject,token_hash_input)||jsonb_build_object('floorHeld',exists(select 1 from gdap_private.voice_walkie_floor where room_id=rid and seat_id=s.id and burst_id=burst and state='held'),
  'floorExpiresAt',(select floor(extract(epoch from expires_at)*1000)::bigint from gdap_private.voice_walkie_floor where room_id=rid and seat_id=s.id and burst_id=burst and state='held'));
 end if;
 if input-array['roomId','requestId','enabled','burstId']<>'{}'::jsonb or jsonb_typeof(input->'enabled') is distinct from 'boolean' then raise exception 'Isian tidak valid.' using errcode='22023';end if;
 burst:=(input->>'burstId')::uuid;if burst is null then raise exception 'Permintaan tidak valid.' using errcode='22023';end if;
 enabled_value:=(input->>'enabled')::boolean;
 if not enabled_value then
  update gdap_private.voice_walkie_floor set state='releasing' where room_id=rid and seat_id=s.id and burst_id=burst;
  insert into gdap_private.voice_walkie_bursts(room_id,seat_id,burst_id,released_at) values(rid,s.id,burst,clock_timestamp()) on conflict(seat_id,burst_id) do nothing;
  return jsonb_build_object('granted',false,'released',true,'burstId',burst);
 end if;
 if s.connected_at is null then raise exception 'Sesi ruang belum terhubung.' using errcode='PT409';end if;
 select * into f from gdap_private.voice_walkie_floor where room_id=rid;
 if found then
  -- Never reissue publisher credentials, even for an idempotent retry. A lost grant must expire/revoke.
  return jsonb_build_object('granted',false,'burstId',burst,'speaker',(select display_name from gdap_private.accounts where subject=(select subject from gdap_private.voice_room_seats where id=f.seat_id)),'releasing',f.state='releasing');
 end if;
 if exists(select 1 from gdap_private.voice_walkie_bursts where seat_id=s.id and burst_id=burst) then return jsonb_build_object('granted',false,'burstId',burst,'ended',true);end if;
 if (select count(*) from gdap_private.voice_walkie_bursts where seat_id=s.id and created_at>clock_timestamp()-interval '1 minute')>=60 then raise exception 'Tunggu sebelum mencoba lagi.' using errcode='53300';end if;
 insert into gdap_private.voice_walkie_bursts(room_id,seat_id,burst_id) values(rid,s.id,burst) returning identity into identity_value;
 insert into gdap_private.voice_walkie_floor(room_id,identity,seat_id,burst_id,expires_at,max_until,token_expires_at)
 values(rid,identity_value,s.id,burst,clock_timestamp()+interval '6 seconds',clock_timestamp()+interval '30 seconds',clock_timestamp()+interval '6 seconds');
 select decrypted_secret::jsonb into credential from vault.decrypted_secrets where name='gdap_livekit_config';
 if credential is null then raise exception 'Audio belum siap.' using errcode='55000';end if;
 issued:=floor(extract(epoch from clock_timestamp()))::bigint;
 return jsonb_build_object('granted',true,'burstId',burst,'floorExpiresAt',floor(extract(epoch from clock_timestamp()+interval '6 seconds')*1000)::bigint,
 'publisher',jsonb_build_object('purpose','walkie-publisher-v2','room',rid,'identity',identity_value,'burstId',burst,'credentials',credential,'issuedAt',issued,'tokenExpiresAt',issued+6));
end $$;

create function public.gdap_walkie_cleanup_claim() returns jsonb language plpgsql security definer set search_path='' as $$
declare f gdap_private.voice_walkie_floor;jobs jsonb:='[]'::jsonb;credential jsonb;lease uuid;
begin
 perform gdap_private.require_server();
 perform gdap_private.walkie_expire();
 select decrypted_secret::jsonb into credential from vault.decrypted_secrets where name='gdap_livekit_config';
 if credential is null then return jsonb_build_object('jobs','[]'::jsonb);end if;
 for f in select * from gdap_private.voice_walkie_floor where state='releasing' and (cleanup_lease_until is null or cleanup_lease_until<clock_timestamp()) order by expires_at limit 4 for update skip locked loop
  lease:=gen_random_uuid();update gdap_private.voice_walkie_floor set cleanup_lease=lease,cleanup_lease_until=clock_timestamp()+interval '15 seconds' where identity=f.identity;
  jobs:=jobs||jsonb_build_array(jsonb_build_object('room',f.room_id,'identity',f.identity,'lease',lease));
 end loop;
 return jsonb_build_object('jobs',jobs,'credentials',credential);
end $$;
create function public.gdap_walkie_cleanup_finish(identity_input uuid,lease_input uuid,success_input boolean) returns void language plpgsql security definer set search_path='' as $$
declare f gdap_private.voice_walkie_floor;
begin
 perform gdap_private.require_server();
 select * into f from gdap_private.voice_walkie_floor where identity=identity_input and cleanup_lease=lease_input and state='releasing' for update;
 if not found then return;end if;
 if success_input then
  update gdap_private.voice_walkie_bursts set released_at=clock_timestamp() where identity=f.identity;
  delete from gdap_private.voice_walkie_floor where identity=f.identity and cleanup_lease=lease_input;
 else update gdap_private.voice_walkie_floor set cleanup_lease=null,cleanup_lease_until=clock_timestamp()+interval '2 seconds' where identity=f.identity;end if;
end $$;

revoke all on function gdap_private.voice_room_view(uuid,text),gdap_private.voice_room_view_before_walkie_v2(uuid,text),gdap_private.walkie_ready(),gdap_private.walkie_expire(),gdap_private.walkie_view(uuid,text) from public,anon,authenticated;
revoke all on function public.gdap_walkie_room_rpc(text,text,jsonb),public.gdap_walkie_cleanup_claim(),public.gdap_walkie_cleanup_finish(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.gdap_walkie_room_rpc(text,text,jsonb),public.gdap_walkie_cleanup_claim(),public.gdap_walkie_cleanup_finish(uuid,uuid,boolean) to service_role;
commit;
