begin;

create table if not exists gdap_private.voice_call_presence(
 subject uuid primary key references gdap_private.accounts(subject) on delete cascade,
 session_hash text not null references gdap_private.sessions(token_hash) on delete cascade,
 seen_at timestamptz not null default clock_timestamp()
);
alter table gdap_private.voice_call_presence enable row level security;
revoke all on gdap_private.voice_call_presence from public,anon,authenticated,service_role;

create or replace function gdap_private.voice_contact_reachable(subject_input uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select gdap_private.voice_can_use(subject_input) and gdap_private.voice_media_ready() and (
  exists(
   select 1 from gdap_private.voice_call_presence p
   where p.subject=subject_input and p.seen_at>now()-interval '20 seconds'
    and gdap_private.push_session_valid(p.session_hash,p.subject)
  )
  or (
   coalesce((select (value->>'incomingPushEnabled')::boolean from gdap_private.configuration where key='voice_calls'),false)
   and exists(
    select 1 from gdap_private.push_devices d
    where d.subject=subject_input and d.platform='android' and d.voice_capable and d.enabled
     and gdap_private.push_session_valid(d.session_hash,d.subject)
   )
  )
 );
$$;

create or replace function gdap_private.voice_contact_availability(subject_input uuid)
returns text language sql stable security definer set search_path='' as $$
 select case
  when not gdap_private.voice_can_use(subject_input) then 'offline'
  when exists(
   select 1 from gdap_private.voice_calls c
   where c.state in('ringing','accepted') and subject_input in(c.caller,c.callee)
  ) then 'busy'
  when exists(
   select 1 from gdap_private.voice_room_seats s
   where s.subject=subject_input and (s.left_at is null or not s.cleanup_done)
  ) then 'busy'
  when gdap_private.voice_contact_reachable(subject_input) then 'reachable'
  else 'offline'
 end;
$$;

create or replace function public.gdap_voice_call(token_hash_input text,operation_input text,input jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a gdap_private.accounts;result jsonb;contacts_value jsonb;
begin
 perform gdap_private.require_server();
 a:=gdap_private.session_account(token_hash_input);
 perform gdap_private.voice_pilot_expire();
 if operation_input in('context','start','accept') and not gdap_private.voice_can_use(a.subject) then
  if operation_input='context' then
   return jsonb_build_object('providerVerified',false,'signallingEnabled',false,'mediaEnabled',false,'nativeAudioEnabled',false,'contacts','[]'::jsonb);
  end if;
  raise exception 'Telepon belum tersedia untuk akun ini.' using errcode='55000';
 end if;
 if operation_input='start' and not gdap_private.voice_can_use((input->>'target')::uuid) then
  raise exception 'Penerima belum memiliki akun aktif.' using errcode='55000';
 end if;
 if operation_input='start'
  and not exists(select 1 from gdap_private.voice_calls c where c.caller=a.subject and c.request_id::text=input->>'requestId')
  and exists(
   select 1 from gdap_private.voice_room_seats s
   where s.subject=(input->>'target')::uuid and (s.left_at is null or not s.cleanup_done)
  ) then
  raise exception 'Penerima sedang sibuk di Voice Room.' using errcode='PT410';
 end if;
 if operation_input='start'
  and not exists(select 1 from gdap_private.voice_calls c where c.caller=a.subject and c.request_id::text=input->>'requestId')
  and not exists(
   select 1 from gdap_private.voice_calls c
   where c.state in('ringing','accepted') and (c.caller=(input->>'target')::uuid or c.callee=(input->>'target')::uuid)
  )
  and not gdap_private.voice_contact_reachable((input->>'target')::uuid) then
  raise exception 'Penerima sedang tidak dapat dihubungi.' using errcode='PT410';
 end if;

 result:=public.gdap_voice_call_unscoped(token_hash_input,operation_input,input);
 if operation_input in('context','poll') and gdap_private.voice_media_ready() and gdap_private.voice_can_use(a.subject) then
  insert into gdap_private.voice_call_presence(subject,session_hash,seen_at)
  values(a.subject,token_hash_input,clock_timestamp())
  on conflict(subject) do update set session_hash=excluded.session_hash,seen_at=excluded.seen_at;
 end if;
 if operation_input='context' and result->>'signallingEnabled'='true'
  or operation_input='poll' and gdap_private.voice_media_ready() then
  select coalesce(jsonb_agg(jsonb_build_object(
   'id',contact.subject,'name',contact.display_name,'role',contact.role_name,
   'availability',gdap_private.voice_contact_availability(contact.subject)
  ) order by contact.display_name,contact.subject),'[]'::jsonb)
  into contacts_value
  from gdap_private.accounts contact
  where contact.subject<>a.subject and gdap_private.voice_can_use(contact.subject);
  result:=jsonb_set(result,'{contacts}',contacts_value,true)||jsonb_build_object('contactAvailabilityVersion',1);
 end if;
 return result;
end
$$;

revoke all on function gdap_private.voice_contact_reachable(uuid),gdap_private.voice_contact_availability(uuid),public.gdap_voice_call(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.gdap_voice_call(text,text,jsonb) to service_role;

commit;
