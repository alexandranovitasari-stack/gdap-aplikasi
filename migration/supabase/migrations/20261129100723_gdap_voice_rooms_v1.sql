-- Independent room service. No existing call RPC or media configuration is replaced.
set local lock_timeout = '1500ms';
set local statement_timeout = '12s';

create table gdap_private.voice_rooms (
 id uuid primary key default gen_random_uuid(),
 title text not null check(char_length(title) between 1 and 80),
 capacity integer not null check(capacity between 2 and 10),
 creator uuid not null references gdap_private.accounts(subject),
 request_id uuid not null,
 created_at timestamptz not null default clock_timestamp(),
 closed_at timestamptz,
 unique(creator,request_id)
);
create table gdap_private.voice_room_members (
 room_id uuid not null references gdap_private.voice_rooms(id),
 subject uuid not null references gdap_private.accounts(subject),
 primary key(room_id,subject)
);
create index voice_room_members_subject_idx on gdap_private.voice_room_members(subject,room_id);
create table gdap_private.voice_room_seats (
 id uuid primary key default gen_random_uuid(),
 room_id uuid not null references gdap_private.voice_rooms(id),
 subject uuid not null references gdap_private.accounts(subject),
 session_hash text not null,
 request_id uuid not null,
 provider_revision text not null,
 joined_at timestamptz not null default clock_timestamp(),
 seen_at timestamptz not null default clock_timestamp(),
 connected_at timestamptz,
 token_at timestamptz not null default clock_timestamp(),
 left_at timestamptz,
 cleanup_done boolean not null default false,
 cleanup_lease uuid,
 cleanup_attempt_at timestamptz,
 unique(subject,request_id)
);
create unique index voice_room_single_seat on gdap_private.voice_room_seats(subject) where left_at is null;
create index voice_room_active_idx on gdap_private.voice_room_seats(room_id) where left_at is null;
create index voice_room_cleanup_idx on gdap_private.voice_room_seats(subject) where left_at is not null and not cleanup_done;
alter table gdap_private.voice_rooms enable row level security;
alter table gdap_private.voice_room_members enable row level security;
alter table gdap_private.voice_room_seats enable row level security;
revoke all on gdap_private.voice_rooms,gdap_private.voice_room_members,gdap_private.voice_room_seats from public,anon,authenticated;

-- Room eligibility is separate from the two-account private-call pilot.
create function gdap_private.voice_room_can_use(subject_input uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from gdap_private.accounts a join gdap_private.permissions p on p.subject=a.subject
 where a.subject=subject_input and a.active and p.module='komando' and p.action='lihat')
$$;
revoke all on function gdap_private.voice_room_can_use(uuid) from public,anon,authenticated;

-- Fast expiration; only callers holding the existing voice lifecycle lock may run this.
create function gdap_private.voice_room_expire() returns void language sql security definer set search_path='' as $$
 update gdap_private.voice_room_seats s set left_at=clock_timestamp()
 where s.left_at is null and (
 s.seen_at < clock_timestamp()-interval '45 seconds'
 or s.joined_at < clock_timestamp()-interval '2 hours'
 or not gdap_private.push_session_valid(s.session_hash,s.subject)
 or not gdap_private.voice_media_ready()
 or not gdap_private.voice_room_can_use(s.subject)
 or s.provider_revision is distinct from (select value->>'revision' from gdap_private.configuration where key='voice_provider')
 or exists(select 1 from gdap_private.voice_rooms r where r.id=s.room_id and r.closed_at is not null));
$$;
revoke all on function gdap_private.voice_room_expire() from public,anon,authenticated;

-- New calls already acquire this same lock before INSERT. A room reservation is
-- mutually exclusive with private calls, including those started from the APK.
create function gdap_private.voice_room_call_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from gdap_private.voice_room_seats s
 where s.subject in (new.caller,new.callee) and (s.left_at is null or not s.cleanup_done)) then
 raise exception 'Peserta sedang berada di Voice Room. Keluar dari ruang terlebih dahulu.' using errcode='PT409';
 end if;
 return new;
end $$;
revoke all on function gdap_private.voice_room_call_guard() from public,anon,authenticated;
create trigger gdap_voice_room_call_guard before insert on gdap_private.voice_calls for each row execute function gdap_private.voice_room_call_guard();

create function gdap_private.voice_room_view(subject_input uuid,token_input text) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
 'me',subject_input,
 'ready',gdap_private.voice_media_ready() and gdap_private.voice_room_can_use(subject_input),
 'canCreate',gdap_private.command_can_publish(subject_input),
 'contacts',case when gdap_private.command_can_publish(subject_input) then (select coalesce(jsonb_agg(jsonb_build_object('id',subject,'name',display_name,'role',role_name) order by display_name),'[]'::jsonb) from gdap_private.accounts where active and gdap_private.voice_room_can_use(subject)) else '[]'::jsonb end,
 'rooms',(select coalesce(jsonb_agg(jsonb_build_object(
 'id',r.id,'title',r.title,'capacity',r.capacity,'canClose',r.creator=subject_input and gdap_private.command_can_publish(subject_input),
 'participants',(select coalesce(jsonb_agg(jsonb_build_object('identity',s.id,'name',a.display_name,'connected',s.connected_at is not null) order by a.display_name),'[]'::jsonb) from gdap_private.voice_room_seats s join gdap_private.accounts a on a.subject=s.subject where s.room_id=r.id and s.left_at is null),
 'mySeat',(select jsonb_build_object('requestId',s.request_id,'mine',s.session_hash=token_input) from gdap_private.voice_room_seats s where s.room_id=r.id and s.subject=subject_input and s.left_at is null)
 ) order by r.created_at desc),'[]'::jsonb)
 from gdap_private.voice_rooms r join gdap_private.voice_room_members m on m.room_id=r.id and m.subject=subject_input where r.closed_at is null));
$$;
revoke all on function gdap_private.voice_room_view(uuid,text) from public,anon,authenticated;

create function public.gdap_voice_room_rpc(token_hash_input text, operation_input text, input jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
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
end $$;
revoke all on function public.gdap_voice_room_rpc(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.gdap_voice_room_rpc(text,text,jsonb) to service_role;

-- Separate cleanup queue, so no modification to the existing call cleanup worker.
create function public.gdap_voice_room_cleanup_claim() returns jsonb language plpgsql security definer set search_path='' as $$
declare jobs jsonb; credential jsonb;
begin
 perform gdap_private.require_server();
 if not pg_try_advisory_xact_lock(hashtextextended('gdap-voice-lifecycle',0)) then return jsonb_build_object('jobs','[]'::jsonb);end if;
 perform gdap_private.voice_room_expire();
 with next as (select id from gdap_private.voice_room_seats where left_at is not null and not cleanup_done and (cleanup_attempt_at is null or cleanup_attempt_at<clock_timestamp()-interval '20 seconds') order by left_at limit 20),
 claimed as (update gdap_private.voice_room_seats s set cleanup_lease=gen_random_uuid(),cleanup_attempt_at=clock_timestamp() from next n where s.id=n.id returning s.*)
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'room',room_id,'identity',id,'lease',cleanup_lease,'tokenAt',extract(epoch from token_at)::bigint)),'[]'::jsonb) into jobs from claimed;
 if jsonb_array_length(jobs)>0 then select decrypted_secret::jsonb into credential from vault.decrypted_secrets where name='gdap_livekit_config';end if;
 return jsonb_build_object('jobs',jobs,'credentials',credential);
end $$;
revoke all on function public.gdap_voice_room_cleanup_claim() from public,anon,authenticated;
grant execute on function public.gdap_voice_room_cleanup_claim() to service_role;

create function public.gdap_voice_room_cleanup_finish(id_input uuid,lease_input uuid,success_input boolean) returns void language plpgsql security definer set search_path='' as $$
begin
 perform gdap_private.require_server();
 update gdap_private.voice_room_seats set cleanup_done=success_input,cleanup_lease=null
 where id=id_input and cleanup_lease=lease_input and left_at is not null and not cleanup_done;
end $$;
revoke all on function public.gdap_voice_room_cleanup_finish(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.gdap_voice_room_cleanup_finish(uuid,uuid,boolean) to service_role;

create function public.gdap_voice_room_clock_auth(token_input text) returns boolean language plpgsql security definer set search_path='' as $$
declare secret_value text;
begin
 perform gdap_private.require_server();
 select decrypted_secret into secret_value from vault.decrypted_secrets where name='gdap_push_dispatch_secret';
 return secret_value is not null and token_input=encode(sha256(convert_to(secret_value,'UTF8')),'hex');
end $$;
revoke all on function public.gdap_voice_room_clock_auth(text) from public,anon,authenticated;
grant execute on function public.gdap_voice_room_clock_auth(text) to service_role;

create function gdap_private.voice_room_clock() returns void language plpgsql security definer set search_path='' as $$
declare secret_value text;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('gdap-voice-lifecycle',0)) then return;end if;
 perform gdap_private.voice_room_expire();
 if not exists(select 1 from gdap_private.voice_room_seats where left_at is not null and not cleanup_done) then return;end if;
 select decrypted_secret into secret_value from vault.decrypted_secrets where name='gdap_push_dispatch_secret';
 if secret_value is null then return;end if;
 perform net.http_post(url:='https://ynfqolxzidbjvrujkbda.supabase.co/functions/v1/gdap-voice-rooms',headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||secret_value),body:='{"operation":"cleanup"}'::jsonb,timeout_milliseconds:=30000);
end $$;
revoke all on function gdap_private.voice_room_clock() from public,anon,authenticated;
-- Schedule separately from private-call cleanup.
select cron.schedule('gdap-voice-room-cleanup','* * * * *','select gdap_private.voice_room_clock()');

