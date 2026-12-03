CREATE OR REPLACE FUNCTION public.gdap_voice_room_rpc(token_hash_input text, operation_input text, input jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a gdap_private.accounts; r gdap_private.voice_rooms; s gdap_private.voice_room_seats;
 rid uuid; req uuid; title_value text; capacity_value integer; member_ids uuid[]; credential jsonb; revision_value text; ready boolean;
begin
 perform gdap_private.require_server();
 a:=gdap_private.session_account(token_hash_input);
 if input is null or jsonb_typeof(input)<>'object' or operation_input is null or operation_input not in('list','create','join','pulse','confirm','leave','close') then
 raise exception 'Permintaan Voice Room tidak valid.' using errcode='22023';end if;
 if not pg_try_advisory_xact_lock(hashtextextended('gdap-voice-lifecycle',0)) then raise exception 'Layanan audio sedang sibuk. Coba lagi.' using errcode='PT409';end if;
 perform gdap_private.voice_room_expire();
 ready:=gdap_private.voice_media_ready() and gdap_private.voice_room_can_use(a.subject);
 if operation_input<>'leave' and not gdap_private.voice_room_can_use(a.subject) then raise exception 'Akses Pusat Komando tidak tersedia.' using errcode='42501';end if;
 if operation_input='list' then return gdap_private.voice_room_view(a.subject,token_hash_input);end if;
 if operation_input='create' then
  if not gdap_private.command_can_publish(a.subject) or not ready then raise exception 'Tidak memiliki izin membuat ruang.' using errcode='42501';end if;
  req:=(input->>'requestId')::uuid;title_value:=btrim(input->>'title');capacity_value:=(input->>'capacity')::int;
  if req is null or title_value is null or char_length(title_value) not between 1 and 80 or capacity_value is null or capacity_value not between 2 and 10 or jsonb_typeof(input->'members') is distinct from 'array' then raise exception 'Periksa nama, kapasitas, dan anggota.' using errcode='22023';end if;
  if jsonb_array_length(input->'members')>50 then raise exception 'Maksimal 50 anggota terdaftar.' using errcode='22023';end if;
  select array_agg(distinct id order by id) into member_ids from (select value::uuid as id from jsonb_array_elements_text(input->'members') union select a.subject) x;
  if cardinality(member_ids)<2 or exists(select 1 from unnest(member_ids) u(id) where not gdap_private.voice_room_can_use(u.id)) then raise exception 'Pilih minimal satu rekan aktif.' using errcode='22023';end if;
  select * into r from gdap_private.voice_rooms where creator=a.subject and request_id=req;
  if found then
   if r.title<>title_value or r.capacity<>capacity_value or member_ids is distinct from (select array_agg(subject order by subject) from gdap_private.voice_room_members where room_id=r.id) then raise exception 'Permintaan sudah digunakan.' using errcode='40001';end if;
   return gdap_private.voice_room_view(a.subject,token_hash_input);
  end if;
  if (select count(*) from gdap_private.voice_rooms where closed_at is null)>=20 then raise exception 'Batas ruang aktif tercapai.' using errcode='PT409';end if;
  insert into gdap_private.voice_rooms(title,capacity,creator,request_id) values(title_value,capacity_value,a.subject,req) returning * into r;
  insert into gdap_private.voice_room_members(room_id,subject) select r.id,id from unnest(member_ids) u(id);
  return gdap_private.voice_room_view(a.subject,token_hash_input);
 end if;
 rid:=(input->>'roomId')::uuid;req:=(input->>'requestId')::uuid;
 if rid is null then raise exception 'Ruang tidak valid.' using errcode='22023';end if;
 if operation_input='leave' then
  -- A late leave cannot remove a new reservation, and no other session can leave it.
  update gdap_private.voice_room_seats set left_at=coalesce(left_at,clock_timestamp()) where room_id=rid and subject=a.subject and request_id=req and session_hash=token_hash_input;
  return jsonb_build_object('left',true);
 end if;
 select * into r from gdap_private.voice_rooms where id=rid and closed_at is null and exists(select 1 from gdap_private.voice_room_members where room_id=rid and subject=a.subject);
 if not found then raise exception 'Ruang tidak tersedia.' using errcode='42501';end if;
 if operation_input='close' then
  if r.creator<>a.subject or not gdap_private.command_can_publish(a.subject) then raise exception 'Hanya pembuat ruang yang berizin dapat menutup.' using errcode='42501';end if;
  update gdap_private.voice_rooms set closed_at=clock_timestamp() where id=rid;
  update gdap_private.voice_room_seats set left_at=clock_timestamp() where room_id=rid and left_at is null;
  return jsonb_build_object('closed',true);
 end if;
 if not ready or req is null then raise exception 'Voice Room belum tersedia.' using errcode='55000';end if;
 select * into s from gdap_private.voice_room_seats where subject=a.subject and request_id=req;
 if operation_input='join' then
  if found then
   if s.room_id<>rid or s.session_hash<>token_hash_input or s.left_at is not null then raise exception 'Sesi ruang sudah berakhir.' using errcode='PT409';end if;
  else
   -- An unfinished revocation still reserves the microphone for this account.
   if exists(select 1 from gdap_private.voice_room_seats where subject=a.subject and (left_at is null or not cleanup_done)) then raise exception 'Anda masih terhubung atau sedang keluar dari ruang lain. Coba lagi setelah beberapa saat.' using errcode='PT409';end if;
   if exists(select 1 from gdap_private.voice_calls where state in('ringing','accepted') and a.subject in(caller,callee)) then raise exception 'Akhiri panggilan pribadi terlebih dahulu.' using errcode='PT409';end if;
   if (select count(*) from gdap_private.voice_room_seats where room_id=rid and (left_at is null or not cleanup_done))>=r.capacity then raise exception 'Ruang penuh. Coba lagi nanti.' using errcode='PT409';end if;
   select value->>'revision' into revision_value from gdap_private.configuration where key='voice_provider';
   insert into gdap_private.voice_room_seats(room_id,subject,session_hash,request_id,provider_revision) values(rid,a.subject,token_hash_input,req,revision_value) returning * into s;
  end if;
  update gdap_private.voice_room_seats set seen_at=clock_timestamp(),token_at=clock_timestamp() where id=s.id returning * into s;
  select decrypted_secret::jsonb into credential from vault.decrypted_secrets where name='gdap_livekit_config';
  if credential is null then raise exception 'Audio belum dikonfigurasi.' using errcode='55000';end if;
  return jsonb_build_object('credentials',credential,'room',r.id,'identity',s.id,'issuedAt',floor(extract(epoch from s.token_at))::bigint);
 end if;
 if not found or s.room_id<>rid or s.session_hash<>token_hash_input or s.left_at is not null then raise exception 'Sesi ruang sudah berakhir.' using errcode='42501';end if;
 if operation_input='pulse' then
  update gdap_private.voice_room_seats set seen_at=clock_timestamp(),connected_at=coalesce(connected_at,clock_timestamp()) where id=s.id;
  return gdap_private.voice_room_view(a.subject,token_hash_input);
 end if;
 return jsonb_build_object('active',true); -- confirm after token signing
end $function$

