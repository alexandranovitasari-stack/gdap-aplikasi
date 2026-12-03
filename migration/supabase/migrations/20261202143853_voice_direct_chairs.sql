begin;
set local lock_timeout='2s';
alter table gdap_private.voice_room_seats
 add column chair_transition text check(chair_transition in('claimSeat','dropSeat')),
 add column chair_target integer check(chair_target between 0 and 20);
alter function public.gdap_voice_room_rpc(text,text,jsonb) rename to gdap_voice_room_rpc_before_direct_chairs;
create function public.gdap_voice_room_rpc(token_hash_input text,operation_input text,input jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a gdap_private.accounts;r gdap_private.voice_rooms;s gdap_private.voice_room_seats;rid uuid;req uuid;n integer;
begin
 perform gdap_private.require_server();a:=gdap_private.session_account(token_hash_input);
 if operation_input is null then raise exception 'Permintaan tidak valid.' using errcode='22023';end if;
 if operation_input in('requestSeat','cancelSeat','approveSeat','rejectSeat','reseat') then
  raise exception 'Muat ulang halaman untuk memilih kursi langsung.' using errcode='PT409';
 end if;
 if operation_input not in('claimSeat','dropSeat') then
  return public.gdap_voice_room_rpc_before_direct_chairs(token_hash_input,operation_input,input);
 end if;
 if not pg_try_advisory_xact_lock(hashtextextended('gdap-voice-lifecycle',0)) then raise exception 'Layanan audio sedang sibuk.' using errcode='PT409';end if;
 perform gdap_private.voice_room_expire();
 if not gdap_private.voice_room_can_use(a.subject) then raise exception 'Akses ditolak.' using errcode='42501';end if;
 if input is null or jsonb_typeof(input)<>'object' or input-array['roomId','requestId','seat']<>'{}'::jsonb then raise exception 'Permintaan tidak valid.' using errcode='22023';end if;
 rid:=(input->>'roomId')::uuid;req:=(input->>'requestId')::uuid;
 select * into r from gdap_private.voice_rooms where id=rid and closed_at is null;
 if not found then raise exception 'Ruang tidak tersedia.' using errcode='42501';end if;
 select * into s from gdap_private.voice_room_seats where room_id=rid and subject=a.subject and request_id=req and session_hash=token_hash_input;
 if not found then raise exception 'Sesi ruang tidak dimiliki perangkat ini.' using errcode='42501';end if;
 n:=0;
 if operation_input='claimSeat' then
  n:=(input->>'seat')::int;
  if jsonb_typeof(input->'seat') is distinct from 'number' or n is null or n not between 1 and r.speaker_seats or input->>'seat'<>n::text then raise exception 'Kursi tidak valid.' using errcode='22023';end if;
 elsif input ? 'seat' then raise exception 'Permintaan tidak valid.' using errcode='22023';end if;
 -- A lost response may be retried, but it cannot restore a released grant.
 if s.chair_transition is not null then
  if s.chair_transition<>operation_input or s.chair_target<>n then raise exception 'Permintaan kursi berubah.' using errcode='40001';end if;
  return jsonb_build_object('transition',true,'speakerSeat',nullif(n,0));
 end if;
 if s.left_at is not null then raise exception 'Sesi ruang sudah berakhir.' using errcode='42501';end if;
 if operation_input='claimSeat' then
  if s.speaker_seat is not null then raise exception 'Turun dari kursi terlebih dahulu.' using errcode='PT409';end if;
  if exists(select 1 from gdap_private.voice_room_speakers where room_id=rid and (seat_no=n and subject<>a.subject or subject=a.subject and seat_no<>n)) then raise exception 'Kursi sudah digunakan.' using errcode='PT409';end if;
  if exists(select 1 from gdap_private.voice_room_seats where room_id=rid and speaker_seat=n and subject<>a.subject and (left_at is null or not cleanup_done)) then raise exception 'Kursi sudah digunakan. Menunggu audio sebelumnya berhenti.' using errcode='PT409';end if;
  insert into gdap_private.voice_room_speakers(room_id,subject,seat_no,approved_by)
   values(rid,a.subject,n,a.subject)
   on conflict(room_id,subject) do update set expires_at=clock_timestamp()+interval '90 seconds';
 else
  if not exists(select 1 from gdap_private.voice_room_speakers where room_id=rid and subject=a.subject) then raise exception 'Anda sudah menjadi pendengar.' using errcode='PT409';end if;
  delete from gdap_private.voice_room_speakers where room_id=rid and subject=a.subject;
 end if;
 delete from gdap_private.voice_room_requests where room_id=rid and subject=a.subject;
 update gdap_private.voice_room_seats set left_at=clock_timestamp(),chair_transition=operation_input,chair_target=n where id=s.id;
 return jsonb_build_object('transition',true,'speakerSeat',nullif(n,0));
end $$;
revoke all on function public.gdap_voice_room_rpc_before_direct_chairs(text,text,jsonb) from public,anon,authenticated,service_role;
revoke all on function public.gdap_voice_room_rpc(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.gdap_voice_room_rpc(text,text,jsonb) to service_role;
-- Pending requests are ephemeral; current occupants and room settings are preserved.
delete from gdap_private.voice_room_requests;
commit;
