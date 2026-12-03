begin;
set local lock_timeout='3s';
alter table gdap_private.voice_rooms drop constraint voice_rooms_capacity_check;
alter table gdap_private.voice_rooms add constraint voice_rooms_capacity_check check(capacity between 2 and 50);
alter table gdap_private.voice_rooms add column speaker_seats integer not null default 5 check(speaker_seats between 1 and 20);
alter table gdap_private.voice_room_seats add column speaker_seat integer check(speaker_seat between 1 and 20);
-- Old publisher credentials must not become listener credentials by relabelling.
update gdap_private.voice_room_seats set left_at=clock_timestamp() where left_at is null;
update gdap_private.voice_rooms set capacity=50 where closed_at is null;
create table gdap_private.voice_room_speakers(
 room_id uuid not null references gdap_private.voice_rooms(id),subject uuid not null references gdap_private.accounts(subject),
 seat_no integer not null check(seat_no between 1 and 20),approved_by uuid not null references gdap_private.accounts(subject),
 expires_at timestamptz not null default clock_timestamp()+interval '90 seconds',primary key(room_id,subject),unique(room_id,seat_no)
);
create table gdap_private.voice_room_requests(
 room_id uuid not null references gdap_private.voice_rooms(id),subject uuid not null references gdap_private.accounts(subject),
 requested_at timestamptz not null default clock_timestamp(),primary key(room_id,subject)
);
alter table gdap_private.voice_room_speakers enable row level security;
alter table gdap_private.voice_room_requests enable row level security;
revoke all on gdap_private.voice_room_speakers,gdap_private.voice_room_requests from public,anon,authenticated;
create or replace function gdap_private.voice_room_can_use(subject_input uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from gdap_private.accounts where subject=subject_input and active);
$$;
alter function gdap_private.voice_room_expire() rename to voice_room_expire_v81;
create function gdap_private.voice_room_expire() returns void language plpgsql security definer set search_path='' as $$
begin
 perform gdap_private.voice_room_expire_v81();
 delete from gdap_private.voice_room_speakers where expires_at<clock_timestamp() or not gdap_private.voice_room_can_use(subject);
 update gdap_private.voice_room_seats s set left_at=clock_timestamp() where left_at is null and speaker_seat is not null and not exists(select 1 from gdap_private.voice_room_speakers g where g.room_id=s.room_id and g.subject=s.subject and g.seat_no=s.speaker_seat);
 delete from gdap_private.voice_room_requests r where not exists(select 1 from gdap_private.voice_room_seats s where s.room_id=r.room_id and s.subject=r.subject and s.left_at is null);
end $$;
create or replace function gdap_private.voice_room_view(subject_input uuid,token_input text) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('me',subject_input,'ready',gdap_private.voice_media_ready() and gdap_private.voice_room_can_use(subject_input),'canCreate',gdap_private.voice_room_can_use(subject_input),'contacts','[]'::jsonb,
 'rooms',(select coalesce(jsonb_agg(jsonb_build_object(
 'id',r.id,'title',r.title,'capacity',r.capacity,'speakerSeats',r.speaker_seats,'owner',r.creator=subject_input,
 'canClose',r.creator=subject_input or gdap_private.command_can_publish(subject_input),
 'participants',(select coalesce(jsonb_agg(jsonb_build_object('subject',s.subject,'identity',s.id,'name',a.display_name,'connected',s.connected_at is not null,'speakerSeat',s.speaker_seat) order by a.display_name),'[]'::jsonb) from gdap_private.voice_room_seats s join gdap_private.accounts a on a.subject=s.subject where s.room_id=r.id and s.left_at is null),
 'chairs',(select coalesce(jsonb_agg(jsonb_build_object('seat',g.seat_no,'subject',g.subject,'name',a.display_name) order by g.seat_no),'[]'::jsonb) from gdap_private.voice_room_speakers g join gdap_private.accounts a on a.subject=g.subject where g.room_id=r.id),
 'requests',case when r.creator=subject_input or gdap_private.command_can_publish(subject_input) then (select coalesce(jsonb_agg(jsonb_build_object('subject',q.subject,'name',a.display_name) order by q.requested_at,q.subject),'[]'::jsonb) from gdap_private.voice_room_requests q join gdap_private.accounts a on a.subject=q.subject where q.room_id=r.id) else '[]'::jsonb end,
 'requested',exists(select 1 from gdap_private.voice_room_requests q where q.room_id=r.id and q.subject=subject_input),
 'approvedSeat',(select g.seat_no from gdap_private.voice_room_speakers g where g.room_id=r.id and g.subject=subject_input),
 'mySeat',(select jsonb_build_object('requestId',s.request_id,'mine',s.session_hash=token_input,'speakerSeat',s.speaker_seat) from gdap_private.voice_room_seats s where s.room_id=r.id and s.subject=subject_input and s.left_at is null)
 ) order by r.created_at desc),'[]'::jsonb) from gdap_private.voice_rooms r where r.closed_at is null and gdap_private.voice_room_can_use(subject_input)));
$$;
alter function public.gdap_voice_room_rpc(text,text,jsonb) rename to gdap_voice_room_rpc_v81;
create function public.gdap_voice_room_rpc(token_hash_input text,operation_input text,input jsonb default '{}'::jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare a gdap_private.accounts;r gdap_private.voice_rooms;s gdap_private.voice_room_seats;rid uuid;target uuid;req uuid;n integer;result jsonb;manager boolean;
begin
 perform gdap_private.require_server();a:=gdap_private.session_account(token_hash_input);
 if not pg_try_advisory_xact_lock(hashtextextended('gdap-voice-lifecycle',0)) then raise exception 'Layanan audio sedang sibuk.' using errcode='PT409';end if;
 perform gdap_private.voice_room_expire();
 if input is null or jsonb_typeof(input)<>'object' or operation_input is null or operation_input not in('list','create','join','pulse','confirm','leave','close','requestSeat','cancelSeat','approveSeat','rejectSeat','demote','setSeats','reseat') then raise exception 'Permintaan tidak valid.' using errcode='22023';end if;
 if not gdap_private.voice_room_can_use(a.subject) then raise exception 'Akses ditolak.' using errcode='42501';end if;
 if operation_input='list' then return gdap_private.voice_room_view(a.subject,token_hash_input);end if;
 if operation_input='create' then
  req:=(input->>'requestId')::uuid;n:=(input->>'speakerSeats')::int;
  if req is null or jsonb_typeof(input->'title') is distinct from 'string' or length(btrim(input->>'title')) not between 1 and 80 or n is null or n not between 1 and 20 or input->>'speakerSeats'<>n::text then raise exception 'Periksa nama dan kursi.' using errcode='22023';end if;
  if not gdap_private.voice_media_ready() then raise exception 'Audio belum siap.' using errcode='55000';end if;
  select * into r from gdap_private.voice_rooms where creator=a.subject and request_id=req;
  if found then if r.title<>btrim(input->>'title') or r.speaker_seats<>n then raise exception 'Permintaan berubah.' using errcode='40001';end if;return gdap_private.voice_room_view(a.subject,token_hash_input);end if;
  if (select count(*) from gdap_private.voice_rooms where closed_at is null)>=20 or (select count(*) from gdap_private.voice_rooms where creator=a.subject and created_at>clock_timestamp()-interval '1 minute')>=3 then raise exception 'Batas ruang aktif tercapai.' using errcode='PT409';end if;
  insert into gdap_private.voice_rooms(title,capacity,speaker_seats,creator,request_id) values(btrim(input->>'title'),50,n,a.subject,req);
  return gdap_private.voice_room_view(a.subject,token_hash_input);
 end if;
 rid:=(input->>'roomId')::uuid;req:=(input->>'requestId')::uuid;
 select * into r from gdap_private.voice_rooms where id=rid and closed_at is null;
 if not found then
  if operation_input='leave' then return public.gdap_voice_room_rpc_v81(token_hash_input,'leave',input);end if;
  raise exception 'Ruang tidak tersedia.' using errcode='42501';
 end if;
 manager:=r.creator=a.subject or gdap_private.command_can_publish(a.subject);
 if operation_input in('close','setSeats','approveSeat','rejectSeat','demote') then
  if not manager then raise exception 'Hanya pemilik atau administrator.' using errcode='42501';end if;
  if operation_input='close' then
   update gdap_private.voice_rooms set closed_at=clock_timestamp() where id=rid;
   update gdap_private.voice_room_seats set left_at=clock_timestamp() where room_id=rid and left_at is null;
   delete from gdap_private.voice_room_speakers where room_id=rid;delete from gdap_private.voice_room_requests where room_id=rid;return jsonb_build_object('closed',true);
  elsif operation_input='setSeats' then
   n:=(input->>'speakerSeats')::int;if n is null or n not between 1 and 20 or input->>'speakerSeats'<>n::text then raise exception 'Kursi harus 1 sampai 20.' using errcode='22023';end if;
   if exists(select 1 from gdap_private.voice_room_speakers where room_id=rid and seat_no>n) then raise exception 'Kursi tinggi masih digunakan.' using errcode='PT409';end if;
   update gdap_private.voice_rooms set speaker_seats=n where id=rid;
  else
   target:=(input->>'subject')::uuid;if target is null then raise exception 'Peserta tidak valid.' using errcode='22023';end if;
   if operation_input='approveSeat' then
    n:=(input->>'seat')::int;
    if n is null or n not between 1 and r.speaker_seats then raise exception 'Kursi tidak valid.' using errcode='22023';end if;
    if not exists(select 1 from gdap_private.voice_room_requests where room_id=rid and subject=target) or not exists(select 1 from gdap_private.voice_room_seats where room_id=rid and subject=target and left_at is null) then raise exception 'Permintaan sudah berakhir.' using errcode='PT409';end if;
    if exists(select 1 from gdap_private.voice_room_speakers where room_id=rid and (seat_no=n or subject=target)) then raise exception 'Kursi sudah digunakan.' using errcode='PT409';end if;
    insert into gdap_private.voice_room_speakers(room_id,subject,seat_no,approved_by) values(rid,target,n,a.subject);
   elsif operation_input='demote' then
    delete from gdap_private.voice_room_speakers where room_id=rid and subject=target;
    update gdap_private.voice_room_seats set left_at=clock_timestamp() where room_id=rid and subject=target and speaker_seat is not null and left_at is null;
   end if;
   delete from gdap_private.voice_room_requests where room_id=rid and subject=target;
  end if;
  return gdap_private.voice_room_view(a.subject,token_hash_input);
 end if;
 if operation_input='join' then
  insert into gdap_private.voice_room_members(room_id,subject) values(rid,a.subject) on conflict do nothing;
  result:=public.gdap_voice_room_rpc_v81(token_hash_input,'join',input);
  select * into s from gdap_private.voice_room_seats where subject=a.subject and request_id=req;
  select seat_no into n from gdap_private.voice_room_speakers where room_id=rid and subject=a.subject;
  update gdap_private.voice_room_seats set speaker_seat=n where id=s.id;
  return result||jsonb_build_object('canPublish',n is not null,'speakerSeat',n);
 end if;
 select * into s from gdap_private.voice_room_seats where room_id=rid and subject=a.subject and session_hash=token_hash_input and request_id=req and left_at is null;
 if operation_input in('requestSeat','cancelSeat','reseat') and not found then raise exception 'Masuk ke ruang terlebih dahulu.' using errcode='42501';end if;
 if operation_input='requestSeat' then
  if not exists(select 1 from gdap_private.voice_room_speakers where room_id=rid and subject=a.subject) then insert into gdap_private.voice_room_requests(room_id,subject) values(rid,a.subject) on conflict do nothing;end if;
  return gdap_private.voice_room_view(a.subject,token_hash_input);
 elsif operation_input='cancelSeat' then
  delete from gdap_private.voice_room_requests where room_id=rid and subject=a.subject;return gdap_private.voice_room_view(a.subject,token_hash_input);
 elsif operation_input='reseat' then
  if not exists(select 1 from gdap_private.voice_room_speakers where room_id=rid and subject=a.subject) then raise exception 'Kursi belum disetujui.' using errcode='42501';end if;
  return public.gdap_voice_room_rpc_v81(token_hash_input,'leave',input);
 elsif operation_input='leave' then
  -- Only this device's live or terminal request may release its speaker grant.
  if exists(select 1 from gdap_private.voice_room_seats where room_id=rid and subject=a.subject and request_id=req and session_hash=token_hash_input and left_at is null) then delete from gdap_private.voice_room_speakers where room_id=rid and subject=a.subject;delete from gdap_private.voice_room_requests where room_id=rid and subject=a.subject;end if;
 elsif operation_input='pulse' then
  if s.id is not null then update gdap_private.voice_room_speakers set expires_at=clock_timestamp()+interval '90 seconds' where room_id=rid and subject=a.subject;end if;
 end if;
 return public.gdap_voice_room_rpc_v81(token_hash_input,operation_input,input);
end $$;
revoke all on function gdap_private.voice_room_expire_v81(),public.gdap_voice_room_rpc_v81(text,text,jsonb),public.gdap_voice_room_rpc(text,text,jsonb),gdap_private.voice_room_expire(),gdap_private.voice_room_view(uuid,text),gdap_private.voice_room_can_use(uuid) from public,anon,authenticated;
revoke all on function public.gdap_voice_room_rpc_v81(text,text,jsonb) from service_role;
grant execute on function public.gdap_voice_room_rpc(text,text,jsonb) to service_role;
-- Room definitions are durable; live sessions, requests and microphone grants
-- deliberately do not survive restore.
do $backup$ declare definition text;needle text;begin
 definition:=pg_get_functiondef('gdap_private.backup_payload()'::regprocedure);
 needle:=$n$'command_announcements','command_recipients']$n$;
 if position(needle in definition)=0 then raise exception 'Inspect backup room coverage';end if;
 execute replace(definition,needle,$n$'command_announcements','command_recipients','voice_rooms','voice_room_members']$n$);
end $backup$;
commit;
