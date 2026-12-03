begin;
set local lock_timeout='2s';
create table gdap_private.voice_room_messages (
 id bigint generated always as identity primary key,
 room_id uuid not null references gdap_private.voice_rooms(id),
 subject uuid not null references gdap_private.accounts(subject),
 client_id uuid not null,
 body text not null check(char_length(body) between 1 and 2000),
 created_at timestamptz not null default clock_timestamp(),
 unique(room_id,subject,client_id)
);
create index voice_room_messages_page_idx on gdap_private.voice_room_messages(room_id,id desc);
create index voice_room_messages_sender_idx on gdap_private.voice_room_messages(subject,created_at desc);
alter table gdap_private.voice_room_messages enable row level security;
revoke all on gdap_private.voice_room_messages from public,anon,authenticated,service_role;
revoke all on sequence gdap_private.voice_room_messages_id_seq from public,anon,authenticated,service_role;
create function public.gdap_voice_room_chat(token_hash_input text,operation_input text,input jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a gdap_private.accounts;s gdap_private.voice_room_seats;m gdap_private.voice_room_messages;
 rid uuid;req uuid;cid uuid;body_input text;before_id bigint;parent text;result jsonb;
begin
 perform gdap_private.require_server();a:=gdap_private.session_account(token_hash_input);
 if operation_input is null or operation_input not in('messages','sendMessage') or input is null or jsonb_typeof(input)<>'object' then raise exception 'Permintaan tidak valid.' using errcode='22023';end if;
 if input-array['roomId','requestId','clientId','body','before']<>'{}'::jsonb then raise exception 'Permintaan tidak valid.' using errcode='22023';end if;
 rid:=(input->>'roomId')::uuid;req:=(input->>'requestId')::uuid;
 if rid is null or req is null then raise exception 'Permintaan tidak valid.' using errcode='22023';end if;
 select parent_hash into parent from gdap_private.sessions where token_hash=token_hash_input;
 -- A WebView may read/chat for its own Android parent reservation, never another device.
 select seat.* into s from gdap_private.voice_room_seats seat join gdap_private.voice_rooms r on r.id=seat.room_id
 where seat.room_id=rid and seat.request_id=req and seat.subject=a.subject and seat.left_at is null
 and seat.connected_at is not null and seat.seen_at>clock_timestamp()-interval '25 seconds'
 and (seat.session_hash=token_hash_input or seat.session_hash=parent) and r.closed_at is null;
 if s.id is null or not gdap_private.voice_room_can_use(a.subject) then raise exception 'Masuk ke ruang terlebih dahulu.' using errcode='42501';end if;
 perform gdap_private.session_account(s.session_hash);
 if operation_input='sendMessage' then
  if input ? 'before' or jsonb_typeof(input->'body') is distinct from 'string' then raise exception 'Permintaan tidak valid.' using errcode='22023';end if;
  cid:=(input->>'clientId')::uuid;body_input:=btrim(input->>'body');
  if cid is null or char_length(body_input) not between 1 and 2000 then raise exception 'Permintaan tidak valid.' using errcode='22023';end if;
  if not pg_try_advisory_xact_lock(hashtextextended('gdap-room-chat:'||a.subject::text,0)) then raise exception 'Tunggu sebelum mengirim pesan.' using errcode='53300';end if;
  select * into m from gdap_private.voice_room_messages where room_id=rid and subject=a.subject and client_id=cid;
  if found then
   if m.body<>body_input then raise exception 'Pesan sudah digunakan.' using errcode='40001';end if;
  else
   if (select count(*) from gdap_private.voice_room_messages where subject=a.subject and created_at>clock_timestamp()-interval '10 seconds')>=10 then raise exception 'Tunggu sebelum mengirim pesan.' using errcode='53300';end if;
   insert into gdap_private.voice_room_messages(room_id,subject,client_id,body) values(rid,a.subject,cid,body_input) returning * into m;
  end if;
  return jsonb_build_object('id',m.id::text,'clientId',m.client_id,'body',m.body,'name',a.display_name,'mine',true,'createdAt',m.created_at);
 end if;
 if input ? 'clientId' or input ? 'body' then raise exception 'Permintaan tidak valid.' using errcode='22023';end if;
 before_id:=nullif(input->>'before','0')::bigint;
 if before_id is not null and before_id<1 then raise exception 'Permintaan tidak valid.' using errcode='22023';end if;
 select coalesce(jsonb_agg(x.item order by x.id),'[]'::jsonb) into result from (
  select msg.id,jsonb_build_object('id',msg.id::text,'clientId',msg.client_id,'body',msg.body,'name',sender.display_name,'mine',msg.subject=a.subject,'createdAt',msg.created_at) item
  from gdap_private.voice_room_messages msg join gdap_private.accounts sender on sender.subject=msg.subject
  where msg.room_id=rid and (before_id is null or msg.id<before_id) order by msg.id desc limit 50
 ) x;
 return jsonb_build_object('messages',result,'hasMore',jsonb_array_length(result)=50);
end $$;
revoke all on function public.gdap_voice_room_chat(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.gdap_voice_room_chat(text,text,jsonb) to service_role;
-- Chat is durable application data, included alongside room definitions in encrypted backups.
do $backup$ declare definition text;needle text;begin
 definition:=pg_get_functiondef('gdap_private.backup_payload()'::regprocedure);
 needle:=$n$'voice_rooms','voice_room_members']$n$;
 if position(needle in definition)=0 then raise exception 'Inspect backup room coverage';end if;
 execute replace(definition,needle,$n$'voice_rooms','voice_room_members','voice_room_messages']$n$);
end $backup$;
commit;
