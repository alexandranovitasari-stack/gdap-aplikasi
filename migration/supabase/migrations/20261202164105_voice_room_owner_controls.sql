begin;
set local lock_timeout='2s';
alter table gdap_private.voice_rooms add column owner_subject uuid references gdap_private.accounts(subject),add column chat_revision bigint check(chat_revision>=0);
create index voice_rooms_owner_idx on gdap_private.voice_rooms(owner_subject) where owner_subject is not null;
alter table gdap_private.voice_room_messages add column deleted_at timestamptz,add column deleted_by uuid references gdap_private.accounts(subject);
create index voice_room_messages_deleted_by_idx on gdap_private.voice_room_messages(deleted_by) where deleted_by is not null;
create table gdap_private.voice_room_locked_chairs(
 room_id uuid not null references gdap_private.voice_rooms(id),seat_no integer not null check(seat_no between 1 and 20),
 updated_by uuid not null references gdap_private.accounts(subject),created_at timestamptz not null default clock_timestamp(),primary key(room_id,seat_no)
);
create index voice_room_locked_chairs_actor_idx on gdap_private.voice_room_locked_chairs(updated_by);
create table gdap_private.voice_room_blocks(
 room_id uuid not null references gdap_private.voice_rooms(id),subject uuid not null references gdap_private.accounts(subject),
 blocked_by uuid not null references gdap_private.accounts(subject),created_at timestamptz not null default clock_timestamp(),primary key(room_id,subject)
);
create index voice_room_blocks_subject_idx on gdap_private.voice_room_blocks(subject);
create index voice_room_blocks_actor_idx on gdap_private.voice_room_blocks(blocked_by);
create table gdap_private.voice_room_owner_events(
 room_id uuid not null references gdap_private.voice_rooms(id),request_id uuid not null,actor uuid not null references gdap_private.accounts(subject),
 target uuid not null references gdap_private.accounts(subject),created_at timestamptz not null default clock_timestamp(),primary key(room_id,request_id)
);
create index voice_room_owner_events_actor_idx on gdap_private.voice_room_owner_events(actor);
create index voice_room_owner_events_target_idx on gdap_private.voice_room_owner_events(target);
alter table gdap_private.voice_room_locked_chairs enable row level security;
alter table gdap_private.voice_room_blocks enable row level security;
alter table gdap_private.voice_room_owner_events enable row level security;
revoke all on gdap_private.voice_room_locked_chairs,gdap_private.voice_room_blocks,gdap_private.voice_room_owner_events from public,anon,authenticated,service_role;

create or replace function gdap_private.voice_room_view(subject_input uuid,token_input text) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('me',subject_input,'ready',gdap_private.voice_media_ready() and gdap_private.voice_room_can_use(subject_input),'canCreate',gdap_private.voice_room_can_use(subject_input),'contacts','[]'::jsonb,
 'rooms',(select coalesce(jsonb_agg(jsonb_build_object(
 'id',r.id,'title',r.title,'capacity',r.capacity,'speakerSeats',r.speaker_seats,'owner',coalesce(r.owner_subject,r.creator)=subject_input,
 'ownerSubject',coalesce(r.owner_subject,r.creator),'ownerName',(select display_name from gdap_private.accounts where subject=coalesce(r.owner_subject,r.creator)),
 'canClose',coalesce(r.owner_subject,r.creator)=subject_input or gdap_private.command_can_publish(subject_input),
 'blocked',exists(select 1 from gdap_private.voice_room_blocks b where b.room_id=r.id and b.subject=subject_input),
 'lockedSeats',(select coalesce(jsonb_agg(c.seat_no order by c.seat_no),'[]'::jsonb) from gdap_private.voice_room_locked_chairs c where c.room_id=r.id),
 'blocks',case when coalesce(r.owner_subject,r.creator)=subject_input or gdap_private.command_can_publish(subject_input) then (select coalesce(jsonb_agg(jsonb_build_object('subject',b.subject,'name',a.display_name) order by a.display_name),'[]'::jsonb) from gdap_private.voice_room_blocks b join gdap_private.accounts a on a.subject=b.subject where b.room_id=r.id) else '[]'::jsonb end,
 'participants',(select coalesce(jsonb_agg(jsonb_build_object('subject',s.subject,'identity',s.id,'name',a.display_name,'connected',s.connected_at is not null,'speakerSeat',s.speaker_seat) order by a.display_name),'[]'::jsonb) from gdap_private.voice_room_seats s join gdap_private.accounts a on a.subject=s.subject where s.room_id=r.id and s.left_at is null),
 'chairs',(select coalesce(jsonb_agg(jsonb_build_object('seat',g.seat_no,'subject',g.subject,'name',a.display_name) order by g.seat_no),'[]'::jsonb) from gdap_private.voice_room_speakers g join gdap_private.accounts a on a.subject=g.subject where g.room_id=r.id),
 'requests','[]'::jsonb,'requested',false,
 'approvedSeat',(select g.seat_no from gdap_private.voice_room_speakers g where g.room_id=r.id and g.subject=subject_input),
 'mySeat',(select jsonb_build_object('requestId',s.request_id,'mine',s.session_hash=token_input,'speakerSeat',s.speaker_seat) from gdap_private.voice_room_seats s where s.room_id=r.id and s.subject=subject_input and s.left_at is null)
 ) order by r.created_at desc),'[]'::jsonb) from gdap_private.voice_rooms r where r.closed_at is null and gdap_private.voice_room_can_use(subject_input)));
$$;
-- Preserve creator/request identity while updating all legacy authorization paths.
do $patch$ declare definition text;fname text;begin
 foreach fname in array array['public.gdap_voice_room_rpc_before_direct_chairs(text,text,jsonb)','public.gdap_voice_room_rpc_v81(text,text,jsonb)'] loop
  definition:=pg_get_functiondef(fname::regprocedure);
  if position('r.creator' in definition)=0 then raise exception 'Inspect room ownership authorization';end if;
  execute replace(definition,'r.creator','coalesce(r.owner_subject,r.creator)');
 end loop;
end $patch$;
alter function public.gdap_voice_room_rpc(text,text,jsonb) rename to gdap_voice_room_rpc_before_owner_controls;
create function public.gdap_voice_room_rpc(token_hash_input text,operation_input text,input jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a gdap_private.accounts;r gdap_private.voice_rooms;rid uuid;target uuid;req uuid;n integer;mid bigint;manager boolean;e gdap_private.voice_room_owner_events;
begin
 perform gdap_private.require_server();a:=gdap_private.session_account(token_hash_input);
 if input is null or jsonb_typeof(input)<>'object' or operation_input is null then raise exception 'Permintaan tidak valid.' using errcode='22023';end if;
 if not pg_try_advisory_xact_lock(hashtextextended('gdap-voice-lifecycle',0)) then raise exception 'Layanan audio sedang sibuk.' using errcode='PT409';end if;
 if operation_input in('kick','unblock','lockSeat','transferOwner','deleteMessage') then perform gdap_private.voice_room_expire();end if;
 if operation_input in('list','create','leave') then return public.gdap_voice_room_rpc_before_owner_controls(token_hash_input,operation_input,input);end if;
 rid:=(input->>'roomId')::uuid;
 select * into r from gdap_private.voice_rooms where id=rid and closed_at is null;
 if r.id is null then raise exception 'Ruang tidak tersedia.' using errcode='42501';end if;
 if operation_input in('join','claimSeat','pulse','confirm') and exists(select 1 from gdap_private.voice_room_blocks where room_id=rid and subject=a.subject) then raise exception 'Akses ruang dibatasi pengelola.' using errcode='42501';end if;
 if operation_input='claimSeat' and exists(select 1 from gdap_private.voice_room_locked_chairs where room_id=rid and seat_no=(input->>'seat')::int) then raise exception 'Kursi dikunci pengelola.' using errcode='PT409';end if;
 if operation_input not in('kick','unblock','lockSeat','transferOwner','deleteMessage') then return public.gdap_voice_room_rpc_before_owner_controls(token_hash_input,operation_input,input);end if;
 if not gdap_private.voice_room_can_use(a.subject) then raise exception 'Akses ditolak.' using errcode='42501';end if;
 manager:=coalesce(r.owner_subject,r.creator)=a.subject or gdap_private.command_can_publish(a.subject);
 if input-array['roomId','subject','seat','locked','requestId','messageId']<>'{}'::jsonb then raise exception 'Permintaan tidak valid.' using errcode='22023';end if;
 if operation_input='transferOwner' then
  if input-array['roomId','subject','requestId']<>'{}'::jsonb then raise exception 'Permintaan tidak valid.' using errcode='22023';end if;
  req:=(input->>'requestId')::uuid;target:=(input->>'subject')::uuid;
  if req is null or target is null then raise exception 'Permintaan tidak valid.' using errcode='22023';end if;
  select * into e from gdap_private.voice_room_owner_events where room_id=rid and request_id=req;
  if found then
   if e.actor<>a.subject or e.target<>target then raise exception 'Permintaan berubah.' using errcode='40001';end if;
   return gdap_private.voice_room_view(a.subject,token_hash_input);
  end if;
  if coalesce(r.owner_subject,r.creator)<>a.subject then raise exception 'Hanya pemilik dapat menyerahkan ruang.' using errcode='42501';end if;
  if target=a.subject or not exists(select 1 from gdap_private.voice_room_seats s join gdap_private.accounts acc on acc.subject=s.subject where s.room_id=rid and s.subject=target and s.left_at is null and s.connected_at is not null and s.seen_at>clock_timestamp()-interval '25 seconds' and acc.active) then raise exception 'Peserta tujuan belum terhubung.' using errcode='PT409';end if;
  insert into gdap_private.voice_room_owner_events(room_id,request_id,actor,target) values(rid,req,a.subject,target);
  update gdap_private.voice_rooms set owner_subject=target where id=rid;
 elsif not manager then raise exception 'Hanya pengelola ruang.' using errcode='42501';
 elsif operation_input='lockSeat' then
  if input-array['roomId','seat','locked']<>'{}'::jsonb or jsonb_typeof(input->'locked') is distinct from 'boolean' or jsonb_typeof(input->'seat') is distinct from 'number' then raise exception 'Permintaan tidak valid.' using errcode='22023';end if;
  n:=(input->>'seat')::int;
  if n is null or n not between 1 and r.speaker_seats or input->>'seat'<>n::text then raise exception 'Kursi tidak valid.' using errcode='22023';end if;
  if (input->>'locked')::boolean then
   if exists(select 1 from gdap_private.voice_room_speakers where room_id=rid and seat_no=n) then raise exception 'Turunkan peserta sebelum mengunci kursi.' using errcode='PT409';end if;
   insert into gdap_private.voice_room_locked_chairs(room_id,seat_no,updated_by) values(rid,n,a.subject) on conflict do nothing;
  else delete from gdap_private.voice_room_locked_chairs where room_id=rid and seat_no=n;end if;
 elsif operation_input='deleteMessage' then
  if not pg_try_advisory_xact_lock(hashtextextended('gdap-room-chat-moderation:'||rid::text,0)) then raise exception 'Layanan audio sedang sibuk.' using errcode='PT409';end if;
  if input-array['roomId','messageId']<>'{}'::jsonb or jsonb_typeof(input->'messageId') is distinct from 'string' then raise exception 'Permintaan tidak valid.' using errcode='22023';end if;
  mid:=(input->>'messageId')::bigint;
  if mid is null or mid<1 or not exists(select 1 from gdap_private.voice_room_messages where room_id=rid and id=mid) then raise exception 'Pesan tidak tersedia.' using errcode='42501';end if;
  update gdap_private.voice_room_messages set deleted_at=clock_timestamp(),deleted_by=a.subject where room_id=rid and id=mid and deleted_at is null;
  if found then update gdap_private.voice_rooms set chat_revision=coalesce(chat_revision,0)+1 where id=rid;end if;
 else
  if input-array['roomId','subject']<>'{}'::jsonb then raise exception 'Permintaan tidak valid.' using errcode='22023';end if;
  target:=(input->>'subject')::uuid;
  if target is null or target=a.subject or target=coalesce(r.owner_subject,r.creator) or not exists(select 1 from gdap_private.accounts where subject=target) then raise exception 'Peserta tidak valid.' using errcode='22023';end if;
  if operation_input='kick' then
   if not exists(select 1 from gdap_private.voice_room_seats where room_id=rid and subject=target and left_at is null) and not exists(select 1 from gdap_private.voice_room_blocks where room_id=rid and subject=target) then raise exception 'Peserta tidak berada di ruang.' using errcode='42501';end if;
   insert into gdap_private.voice_room_blocks(room_id,subject,blocked_by) values(rid,target,a.subject) on conflict do nothing;
   update gdap_private.voice_room_seats set left_at=clock_timestamp() where room_id=rid and subject=target and left_at is null;
   delete from gdap_private.voice_room_speakers where room_id=rid and subject=target;
   delete from gdap_private.voice_room_requests where room_id=rid and subject=target;
  else delete from gdap_private.voice_room_blocks where room_id=rid and subject=target;end if;
 end if;
 return gdap_private.voice_room_view(a.subject,token_hash_input);
end $$;
revoke all on function public.gdap_voice_room_rpc_before_owner_controls(text,text,jsonb) from public,anon,authenticated,service_role;
revoke all on function public.gdap_voice_room_rpc(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.gdap_voice_room_rpc(text,text,jsonb) to service_role;

do $chat$ declare definition text;begin
 definition:=pg_get_functiondef('public.gdap_voice_room_chat(text,text,jsonb)'::regprocedure);
 if position($s$'body',msg.body$s$ in definition)=0 or position($s$'body',m.body$s$ in definition)=0 then raise exception 'Inspect chat tombstones';end if;
 if position('perform gdap_private.session_account(s.session_hash);' in definition)=0 then raise exception 'Inspect chat room serialization';end if;
 definition:=replace(definition,'perform gdap_private.session_account(s.session_hash);',$s$perform gdap_private.session_account(s.session_hash);
 if not pg_try_advisory_xact_lock_shared(hashtextextended('gdap-room-chat-moderation:'||rid::text,0)) then raise exception 'Tunggu sebelum membaca pesan.' using errcode='53300';end if;$s$);
 definition:=replace(definition,$s$'body',msg.body$s$,$s$'body',case when msg.deleted_at is null then msg.body else 'Pesan dihapus oleh pengelola.' end,'deleted',msg.deleted_at is not null$s$);
 definition:=replace(definition,$s$'body',m.body$s$,$s$'body',case when m.deleted_at is null then m.body else 'Pesan dihapus oleh pengelola.' end,'deleted',m.deleted_at is not null$s$);
 definition:=replace(definition,$s$return jsonb_build_object('messages',result,$s$,$s$return jsonb_build_object('revision',(select coalesce(chat_revision,0)::text from gdap_private.voice_rooms where id=rid),'canModerate',exists(select 1 from gdap_private.voice_rooms where id=rid and (coalesce(owner_subject,creator)=a.subject or gdap_private.command_can_publish(a.subject))),'messages',result,$s$);
 execute definition;
 definition:=pg_get_functiondef('gdap_private.backup_payload()'::regprocedure);
 if position($s$'voice_room_messages']$s$ in definition)=0 then raise exception 'Inspect moderation backup coverage';end if;
 execute replace(definition,$s$'voice_room_messages']$s$,$s$'voice_room_messages','voice_room_locked_chairs','voice_room_blocks','voice_room_owner_events']$s$);
end $chat$;
commit;
