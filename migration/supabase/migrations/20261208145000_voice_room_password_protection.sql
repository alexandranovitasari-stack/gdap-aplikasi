begin;
set local lock_timeout='3s';

alter table gdap_private.voice_rooms add column password_hash text;

create table gdap_private.voice_room_password_grants(
 room_id uuid not null references gdap_private.voice_rooms(id),
 subject uuid not null references gdap_private.accounts(subject),
 session_hash text not null,
 request_id uuid not null,
 expires_at timestamptz not null,
 primary key(room_id,subject,session_hash,request_id)
);
create index voice_room_password_grants_expiry_idx on gdap_private.voice_room_password_grants(expires_at);
create table gdap_private.voice_room_password_attempts(
 room_id uuid not null references gdap_private.voice_rooms(id),
 subject uuid not null references gdap_private.accounts(subject),
 window_started_at timestamptz not null,
 attempts integer not null check(attempts between 1 and 5),
 blocked_until timestamptz,
 primary key(room_id,subject)
);
alter table gdap_private.voice_room_password_grants enable row level security;
alter table gdap_private.voice_room_password_attempts enable row level security;
revoke all on gdap_private.voice_room_password_grants,gdap_private.voice_room_password_attempts from public,anon,authenticated,service_role;

alter function gdap_private.voice_room_view(uuid,text) rename to voice_room_view_before_password_protection;
create function gdap_private.voice_room_view(subject_input uuid,token_input text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;rooms_value jsonb;
begin
 result:=gdap_private.voice_room_view_before_password_protection(subject_input,token_input);
 select coalesce(jsonb_agg(
  case when r.password_hash is not null and coalesce(r.owner_subject,r.creator)<>subject_input
    and not exists(select 1 from gdap_private.voice_room_seats s where s.room_id=r.id and s.subject=subject_input and s.session_hash=token_input and s.left_at is null)
   then (item.room-array['ownerName','ownerSubject','participants','chairs','requests','blocks','lockedSeats','approvedSeat','mySeat']::text[])
    || jsonb_build_object('passwordProtected',true,'privatePreview',true,'owner',false,'participants','[]'::jsonb,'chairs','[]'::jsonb,'requests','[]'::jsonb,'blocks','[]'::jsonb,'lockedSeats','[]'::jsonb,'approvedSeat',null)
   else item.room||jsonb_build_object('passwordProtected',r.password_hash is not null,'privatePreview',false)
  end order by item.ordinality),'[]'::jsonb)
 into rooms_value
 from jsonb_array_elements(coalesce(result->'rooms','[]'::jsonb)) with ordinality item(room,ordinality)
 join gdap_private.voice_rooms r on r.id=(item.room->>'id')::uuid;
 return jsonb_set(result,'{rooms}',rooms_value);
end $$;
revoke all on function gdap_private.voice_room_view_before_password_protection(uuid,text),gdap_private.voice_room_view(uuid,text) from public,anon,authenticated;

alter function public.gdap_voice_room_rpc(text,text,jsonb) rename to gdap_voice_room_rpc_before_password_protection;
create function public.gdap_voice_room_rpc(token_hash_input text,operation_input text,input jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 a gdap_private.accounts;r gdap_private.voice_rooms;rid uuid;req uuid;
 password_value text;password_matches boolean;existing_grant boolean;result jsonb;
begin
 perform gdap_private.require_server();
 a:=gdap_private.session_account(token_hash_input);
 if operation_input='create' then
  if input is null or jsonb_typeof(input)<>'object'
   or input-array['title','speakerSeats','requestId','layout','password']<>'{}'::jsonb
   or input ? 'password' and jsonb_typeof(input->'password') is distinct from 'string' then
   raise exception 'Permintaan ruang tidak valid.' using errcode='22023';
  end if;
  password_value:=nullif(input->>'password','');
  if input ? 'password' and (password_value is null or octet_length(password_value)>72 or password_value~'[[:cntrl:]]') then
   raise exception 'Sandi ruang harus diisi dan maksimal 72 byte tanpa karakter kontrol.' using errcode='22023';
  end if;
  req:=(input->>'requestId')::uuid;
  select * into r from gdap_private.voice_rooms where creator=a.subject and request_id=req;
  if found then
   if r.title is distinct from btrim(input->>'title')
    or r.speaker_seats is distinct from (input->>'speakerSeats')::integer
    or r.layout_mode is distinct from coalesce(input->>'layout','spotlight')
    or (r.password_hash is null)<>(password_value is null)
    or r.password_hash is not null and extensions.crypt(password_value,r.password_hash) is distinct from r.password_hash then
    raise exception 'Permintaan ruang berubah.' using errcode='40001';
   end if;
   return gdap_private.voice_room_view(a.subject,token_hash_input);
  end if;
  result:=public.gdap_voice_room_rpc_before_password_protection(token_hash_input,'create',input-'password');
  if password_value is not null then
   update gdap_private.voice_rooms set password_hash=extensions.crypt(password_value,extensions.gen_salt('bf',12))
    where creator=a.subject and request_id=req;
   if not found then raise exception 'Ruang tidak tersedia.' using errcode='40001';end if;
  end if;
  return gdap_private.voice_room_view(a.subject,token_hash_input);
 elsif operation_input in('join','authorizeJoin') then
  if input is null or jsonb_typeof(input)<>'object'
   or operation_input='join' and input-array['roomId','requestId','password']<>'{}'::jsonb
   or operation_input='authorizeJoin' and (input-array['roomId','requestId','password']<>'{}'::jsonb or jsonb_typeof(input->'password') is distinct from 'string') then
   raise exception 'Permintaan bergabung tidak valid.' using errcode='22023';
  end if;
  rid:=(input->>'roomId')::uuid;req:=(input->>'requestId')::uuid;
  password_value:=nullif(input->>'password','');
  if req is null then raise exception 'Sesi ruang tidak valid.' using errcode='22023';end if;
  if input ? 'password' and (password_value is null or octet_length(password_value)>72 or password_value~'[[:cntrl:]]') then
   raise exception 'Sandi ruang harus diisi dan maksimal 72 byte tanpa karakter kontrol.' using errcode='22023';
  end if;
  if not pg_try_advisory_xact_lock(hashtextextended('gdap-voice-lifecycle',0)) then raise exception 'Layanan audio sedang sibuk.' using errcode='PT409';end if;
  select * into r from gdap_private.voice_rooms where id=rid and closed_at is null for update;
  if not found then
   if operation_input='authorizeJoin' then return jsonb_build_object('passwordRequired',true);end if;
   return public.gdap_voice_room_rpc_before_password_protection(token_hash_input,'join',input-'password');
  end if;
  delete from gdap_private.voice_room_password_grants where room_id=rid and expires_at<=clock_timestamp();
  delete from gdap_private.voice_room_password_attempts where room_id=rid
   and window_started_at<clock_timestamp()-interval '1 minute' and coalesce(blocked_until,window_started_at)<=clock_timestamp();
  if r.password_hash is not null then
   select exists(select 1 from gdap_private.voice_room_password_grants g where g.room_id=rid and g.subject=a.subject
    and g.session_hash=token_hash_input and g.request_id=req and g.expires_at>clock_timestamp()) into existing_grant;
   if password_value is not null then
    if exists(select 1 from gdap_private.voice_room_password_attempts x where x.room_id=rid and x.subject=a.subject and x.blocked_until>clock_timestamp()) then
     return jsonb_build_object('passwordRejected',true);
    end if;
    password_matches:=extensions.crypt(password_value,r.password_hash)=r.password_hash;
    if not password_matches then
     insert into gdap_private.voice_room_password_attempts(room_id,subject,window_started_at,attempts,blocked_until)
      values(rid,a.subject,clock_timestamp(),1,null)
     on conflict(room_id,subject) do update set
      window_started_at=case when gdap_private.voice_room_password_attempts.window_started_at<clock_timestamp()-interval '1 minute' then clock_timestamp() else gdap_private.voice_room_password_attempts.window_started_at end,
      attempts=case when gdap_private.voice_room_password_attempts.window_started_at<clock_timestamp()-interval '1 minute' then 1 else least(gdap_private.voice_room_password_attempts.attempts+1,5) end,
      blocked_until=case when gdap_private.voice_room_password_attempts.window_started_at<clock_timestamp()-interval '1 minute' then null
       when gdap_private.voice_room_password_attempts.attempts+1>=5 then clock_timestamp()+interval '1 minute' else gdap_private.voice_room_password_attempts.blocked_until end;
     return jsonb_build_object('passwordRejected',true);
    end if;
    delete from gdap_private.voice_room_password_attempts where room_id=rid and subject=a.subject;
    insert into gdap_private.voice_room_password_grants(room_id,subject,session_hash,request_id,expires_at)
     values(rid,a.subject,token_hash_input,req,clock_timestamp()+interval '2 minutes')
     on conflict(room_id,subject,session_hash,request_id) do update set expires_at=excluded.expires_at;
    existing_grant:=true;
   end if;
   if not existing_grant then return jsonb_build_object('passwordRequired',true);end if;
  end if;
  if operation_input='authorizeJoin' then return jsonb_build_object('authorized',true);end if;
  result:=public.gdap_voice_room_rpc_before_password_protection(token_hash_input,'join',input-'password');
  delete from gdap_private.voice_room_password_grants where room_id=rid and subject=a.subject and session_hash=token_hash_input and request_id=req;
  return result;
 elsif operation_input='leave' then
  rid:=(input->>'roomId')::uuid;req:=(input->>'requestId')::uuid;
  delete from gdap_private.voice_room_password_grants where room_id=rid and subject=a.subject and session_hash=token_hash_input and request_id=req;
 elsif operation_input='close' then
  rid:=(input->>'roomId')::uuid;
  result:=public.gdap_voice_room_rpc_before_password_protection(token_hash_input,operation_input,input);
  delete from gdap_private.voice_room_password_grants where room_id=rid;
  delete from gdap_private.voice_room_password_attempts where room_id=rid;
  return result;
 end if;
 return public.gdap_voice_room_rpc_before_password_protection(token_hash_input,operation_input,input);
end $$;
revoke all on function public.gdap_voice_room_rpc_before_password_protection(text,text,jsonb) from public,anon,authenticated,service_role;
revoke all on function public.gdap_voice_room_rpc(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.gdap_voice_room_rpc(text,text,jsonb) to service_role;

commit;
