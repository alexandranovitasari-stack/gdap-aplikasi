begin;
-- Signalling only. Media/token issuance is deliberately unavailable until the
-- audio client and provider disconnect worker have been implemented and tested.
create table if not exists gdap_private.voice_calls(
 id uuid primary key default gen_random_uuid(),
 caller uuid not null references gdap_private.accounts(subject),
 callee uuid not null references gdap_private.accounts(subject),
 caller_session text not null references gdap_private.sessions(token_hash),
 callee_session text references gdap_private.sessions(token_hash),
 request_id uuid not null,
 state text not null default 'ringing' check(state in ('ringing','accepted','declined','cancelled','ended','expired')),
 created_at timestamptz not null default clock_timestamp(),
 ring_until timestamptz not null default clock_timestamp()+interval '45 seconds',
 accepted_at timestamptz, ended_at timestamptz, end_reason text,
 caller_seen_at timestamptz not null default clock_timestamp(),callee_seen_at timestamptz,
 check(caller<>callee),unique(caller,request_id),
 check((state in ('ringing','accepted'))=(ended_at is null)),
 check(state<>'accepted' or (accepted_at is not null and callee_session is not null))
);
create index if not exists voice_calls_caller_time on gdap_private.voice_calls(caller,created_at desc,id desc);
create index if not exists voice_calls_callee_time on gdap_private.voice_calls(callee,created_at desc,id desc);
create index if not exists voice_calls_active on gdap_private.voice_calls(state) where state in ('ringing','accepted');
alter table gdap_private.voice_calls enable row level security;
revoke all on gdap_private.voice_calls from public,anon,authenticated;

-- Public views never include session hashes, provider credentials or room IDs.
create or replace function gdap_private.voice_call_view(id_input uuid,subject_input uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',c.id,'direction',case when c.caller=subject_input then 'outgoing' else 'incoming' end,
 'peer',jsonb_build_object('id',a.subject,'name',a.display_name),'state',c.state,
 'createdAt',c.created_at,'ringUntil',c.ring_until,'acceptedAt',c.accepted_at,'endedAt',c.ended_at,'endReason',c.end_reason)
 from gdap_private.voice_calls c join gdap_private.accounts a on a.subject=case when c.caller=subject_input then c.callee else c.caller end
 where c.id=id_input and subject_input in(c.caller,c.callee);
$$;

create or replace function public.gdap_voice_call(token_hash_input text,operation_input text,input jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a gdap_private.accounts; c gdap_private.voice_calls; id_value uuid; target_value uuid; request_value uuid;
 meta jsonb; signalling_ready boolean; rows_value jsonb; cursor_time timestamptz; clock_value timestamptz:=clock_timestamp();
begin
 perform gdap_private.require_server();a:=gdap_private.session_account(token_hash_input);
 if input is null or jsonb_typeof(input)<>'object' or operation_input is null or operation_input not in('context','poll','history','start','accept','decline','end','heartbeat','detail') then
  raise exception 'Permintaan panggilan tidak valid.' using errcode='22023';end if;
 if exists(select 1 from jsonb_object_keys(input) k where k<>all(case when operation_input='start' then array['target','requestId'] when operation_input='history' then array['before'] when operation_input in('accept','decline','end','heartbeat','detail') then array['id'] else array[]::text[] end)) then
  raise exception 'Isian panggilan tidak valid.' using errcode='22023';end if;
 -- One short, voice-only lock closes the cross-caller race (A->B vs C->B).
 -- No HTTP/media/Sheets work occurs while this lock is held.
 perform pg_advisory_xact_lock(hashtextextended('gdap-voice-lifecycle',0));
 clock_value:=clock_timestamp();
 update gdap_private.voice_calls v set state='expired',ended_at=clock_value,end_reason=case
  when not gdap_private.push_session_valid(v.caller_session,v.caller) or v.callee_session is not null and not gdap_private.push_session_valid(v.callee_session,v.callee) or not exists(select 1 from gdap_private.accounts where subject=v.callee and active) then 'session_ended'
  when v.state='ringing' then 'unanswered'
  when v.accepted_at<=clock_value-interval '1 hour' then 'duration_limit' else 'connection_lost' end
 where v.state in('ringing','accepted') and (
  not gdap_private.push_session_valid(v.caller_session,v.caller) or v.callee_session is not null and not gdap_private.push_session_valid(v.callee_session,v.callee)
  or not exists(select 1 from gdap_private.accounts where subject=v.callee and active)
  or v.state='ringing' and v.ring_until<=clock_value
  or v.state='accepted' and (least(v.caller_seen_at,v.callee_seen_at)<=clock_value-interval '45 seconds' or v.accepted_at<=clock_value-interval '1 hour'));
 select value into meta from gdap_private.configuration where key='voice_provider';
 signalling_ready:=coalesce((meta->>'verified')::boolean,false) and coalesce((select (value->>'signallingEnabled')::boolean from gdap_private.configuration where key='voice_calls'),false);
 if operation_input='context' then
  return jsonb_build_object('providerVerified',coalesce((meta->>'verified')::boolean,false),'signallingEnabled',signalling_ready,'mediaEnabled',false,
   'contacts',case when signalling_ready then (select coalesce(jsonb_agg(jsonb_build_object('id',subject,'name',display_name,'role',role_name) order by display_name,subject),'[]'::jsonb) from gdap_private.accounts where active and subject<>a.subject) else '[]'::jsonb end);
 elsif operation_input='poll' then
  select coalesce(jsonb_agg(gdap_private.voice_call_view(id,a.subject) order by created_at desc),'[]'::jsonb) into rows_value from gdap_private.voice_calls where a.subject in(caller,callee) and state in('ringing','accepted');
  return jsonb_build_object('calls',rows_value,'mediaEnabled',false);
 elsif operation_input='history' then
  id_value:=(input->>'before')::uuid;
  if id_value is not null then select created_at into cursor_time from gdap_private.voice_calls where id=id_value and a.subject in(caller,callee);if not found then raise exception 'Panggilan tidak tersedia.' using errcode='42501';end if;end if;
  select coalesce(jsonb_agg(gdap_private.voice_call_view(id,a.subject) order by created_at desc,id desc),'[]'::jsonb) into rows_value from
   (select id,created_at from gdap_private.voice_calls where a.subject in(caller,callee) and (id_value is null or (created_at,id)<(cursor_time,id_value)) order by created_at desc,id desc limit 20) p;
  return jsonb_build_object('items',rows_value);
 elsif operation_input='start' then
  target_value:=(input->>'target')::uuid;request_value:=(input->>'requestId')::uuid;
  if target_value is null or request_value is null or target_value=a.subject then raise exception 'Pilih penerima lain.' using errcode='22023';end if;
  select * into c from gdap_private.voice_calls where caller=a.subject and request_id=request_value;
  if found then
   if c.callee<>target_value or c.caller_session<>token_hash_input then raise exception 'Permintaan sudah digunakan.' using errcode='40001';end if;
   return gdap_private.voice_call_view(c.id,a.subject);
  end if;
  if not signalling_ready then raise exception 'Telepon masih disiapkan.' using errcode='55000';end if;
  if not exists(select 1 from gdap_private.accounts where subject=target_value and active) then raise exception 'Penerima tidak tersedia.' using errcode='22023';end if;
  if exists(select 1 from gdap_private.voice_calls where state in('ringing','accepted') and (caller in(a.subject,target_value) or callee in(a.subject,target_value))) then raise exception 'Peserta sedang dalam panggilan.' using errcode='PT409';end if;
  if (select count(*) from gdap_private.voice_calls where caller=a.subject and created_at>clock_value-interval '1 minute')>=5 then raise exception 'Tunggu sebelum menelepon lagi.' using errcode='53300';end if;
  insert into gdap_private.voice_calls(caller,callee,caller_session,request_id) values(a.subject,target_value,token_hash_input,request_value) returning * into c;
  return gdap_private.voice_call_view(c.id,a.subject);
 end if;
 id_value:=(input->>'id')::uuid;
 select * into c from gdap_private.voice_calls where id=id_value and a.subject in(caller,callee);
 if not found then raise exception 'Panggilan tidak tersedia.' using errcode='42501';end if;
 if operation_input='detail' then return gdap_private.voice_call_view(c.id,a.subject);end if;
 -- Only the creating device controls the outgoing call; first accepting device
 -- binds the incoming leg. Another session cannot silently take it over.
 if a.subject=c.caller and c.caller_session<>token_hash_input or a.subject=c.callee and c.callee_session is not null and c.callee_session<>token_hash_input then raise exception 'Panggilan digunakan pada perangkat lain.' using errcode='42501';end if;
 if operation_input in('accept','decline') and a.subject<>c.callee then raise exception 'Hanya penerima panggilan.' using errcode='42501';end if;
 if operation_input='end' and c.state='ringing' and a.subject<>c.caller then raise exception 'Gunakan tolak panggilan.' using errcode='22023';end if;
 if c.state not in('ringing','accepted') then return gdap_private.voice_call_view(c.id,a.subject);end if;
 if operation_input='accept' then
  if not signalling_ready then raise exception 'Telepon masih disiapkan.' using errcode='55000';end if;
  if c.state='ringing' then update gdap_private.voice_calls set state='accepted',callee_session=token_hash_input,accepted_at=clock_value,caller_seen_at=clock_value,callee_seen_at=clock_value where id=c.id;end if;
 elsif operation_input='decline' then
  if c.state<>'ringing' then raise exception 'Panggilan sudah diterima.' using errcode='40001';end if;
  update gdap_private.voice_calls set state='declined',ended_at=clock_value,end_reason='declined' where id=c.id;
 elsif operation_input='end' then
  update gdap_private.voice_calls set state=case when state='ringing' then 'cancelled' else 'ended' end,ended_at=clock_value,end_reason=case when state='ringing' then 'cancelled' else 'hangup' end where id=c.id;
 elsif operation_input='heartbeat' then
  if c.state<>'accepted' then raise exception 'Panggilan belum diterima.' using errcode='40001';end if;
  update gdap_private.voice_calls set caller_seen_at=case when caller=a.subject then clock_value else caller_seen_at end,callee_seen_at=case when callee=a.subject then clock_value else callee_seen_at end where id=c.id;
 end if;
 return gdap_private.voice_call_view(c.id,a.subject);
end $$;
revoke all on function gdap_private.voice_call_view(uuid,uuid),public.gdap_voice_call(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.gdap_voice_call(text,text,jsonb) to service_role;
insert into gdap_private.configuration(key,value) values('voice_calls','{"signallingEnabled":false,"mediaEnabled":false}'::jsonb) on conflict(key) do nothing;
commit;
