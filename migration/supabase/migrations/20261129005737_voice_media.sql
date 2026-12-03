begin;
create table if not exists gdap_private.voice_media(
 call_id uuid primary key references gdap_private.voice_calls(id),
 room_id uuid not null default gen_random_uuid(),caller_identity uuid not null default gen_random_uuid(),callee_identity uuid not null default gen_random_uuid(),
 provider_revision text not null,caller_issued_at timestamptz,callee_issued_at timestamptz,
 cleanup_pending boolean not null default false,cleanup_done boolean not null default false,
 lease uuid,leased_at timestamptz,attempts integer not null default 0,ready_at timestamptz not null default clock_timestamp()
);
alter table gdap_private.voice_media enable row level security;
revoke all on gdap_private.voice_media from public,anon,authenticated;
create index if not exists voice_media_cleanup on gdap_private.voice_media(ready_at) where cleanup_pending and not cleanup_done;
create or replace function gdap_private.voice_queue_cleanup() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.state not in('ringing','accepted') then update gdap_private.voice_media set cleanup_pending=true where call_id=new.id and not cleanup_done;end if;
 return new;
end $$;
drop trigger if exists voice_call_cleanup on gdap_private.voice_calls;
create trigger voice_call_cleanup after update of state on gdap_private.voice_calls for each row execute function gdap_private.voice_queue_cleanup();

create or replace function gdap_private.voice_expire() returns integer language plpgsql security definer set search_path='' as $$
declare expired_count integer;clock_value timestamptz;
begin
 perform pg_advisory_xact_lock(hashtextextended('gdap-voice-lifecycle',0));clock_value:=clock_timestamp();
 update gdap_private.voice_calls c set state='expired',ended_at=clock_value,end_reason=case
 when c.state='ringing' and c.ring_until<=clock_value then 'unanswered'
 when c.accepted_at<=clock_value-interval '1 hour' then 'duration_limit'
 else 'connection_lost' end
 where c.state in('ringing','accepted') and (
 not gdap_private.push_session_valid(c.caller_session,c.caller) or c.callee_session is not null and not gdap_private.push_session_valid(c.callee_session,c.callee)
 or not exists(select 1 from gdap_private.accounts where subject=c.callee and active)
 or c.state='ringing' and c.ring_until<=clock_value
 or c.state='accepted' and (least(c.caller_seen_at,c.callee_seen_at)<=clock_value-interval '45 seconds' or c.accepted_at<=clock_value-interval '1 hour')
 or exists(select 1 from gdap_private.voice_media m where m.call_id=c.id and (m.provider_revision is distinct from (select value->>'revision' from gdap_private.configuration where key='voice_provider') or not coalesce((select (value->>'verified')::boolean from gdap_private.configuration where key='voice_provider'),false) or not coalesce((select (value->>'mediaEnabled')::boolean from gdap_private.configuration where key='voice_calls'),false))));
 get diagnostics expired_count=row_count;return expired_count;
end $$;

create or replace function gdap_private.voice_media_ready() returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select (value->>'mediaEnabled')::boolean and (value->>'signallingEnabled')::boolean from gdap_private.configuration where key='voice_calls'),false)
 and coalesce((select (value->>'verified')::boolean from gdap_private.configuration where key='voice_provider'),false);
$$;
-- Keep the tested lifecycle implementation, augment its presentation without
-- exposing any server-only media context through the generic signalling API.
do $$ begin if to_regprocedure('public.gdap_voice_call_state(text,text,jsonb)') is null then alter function public.gdap_voice_call(text,text,jsonb) rename to gdap_voice_call_state;end if;end $$;
create or replace function public.gdap_voice_call(token_hash_input text,operation_input text,input jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;item jsonb;items jsonb:='[]'::jsonb;a gdap_private.accounts;control boolean;
begin
 perform gdap_private.require_server();a:=gdap_private.session_account(token_hash_input);
 result:=public.gdap_voice_call_state(token_hash_input,operation_input,input);
 if operation_input in('context','poll') then result:=result||jsonb_build_object('mediaEnabled',gdap_private.voice_media_ready());end if;
 if operation_input='poll' then
  for item in select value from jsonb_array_elements(result->'calls') loop
   select case when caller=a.subject then caller_session=token_hash_input else callee_session is null or callee_session=token_hash_input end into control from gdap_private.voice_calls where id=(item->>'id')::uuid;
   items:=items||jsonb_build_array(item||jsonb_build_object('canControl',control));
  end loop;
  result:=jsonb_set(result,'{calls}',items);
 elsif result ? 'id' then
  select case when caller=a.subject then caller_session=token_hash_input else callee_session is null or callee_session=token_hash_input end into control from gdap_private.voice_calls where id=(result->>'id')::uuid;
  result:=result||jsonb_build_object('canControl',control);
 end if;
 return result;
end $$;

create or replace function public.gdap_voice_token_context(token_hash_input text,id_input uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a gdap_private.accounts;c gdap_private.voice_calls;m gdap_private.voice_media;credential jsonb;revision_value text;issued_at timestamptz:=clock_timestamp();
begin
 perform gdap_private.require_server();a:=gdap_private.session_account(token_hash_input);
 perform gdap_private.voice_expire();
 select * into c from gdap_private.voice_calls where id=id_input and a.subject in(caller,callee) and state='accepted';
 if not found or (case when c.caller=a.subject then c.caller_session<>token_hash_input else c.callee_session is distinct from token_hash_input end) then raise exception 'Panggilan tidak tersedia.' using errcode='42501';end if;
 if not gdap_private.voice_media_ready() then raise exception 'Audio belum aktif.' using errcode='55000';end if;
 select value->>'revision' into revision_value from gdap_private.configuration where key='voice_provider';
 insert into gdap_private.voice_media(call_id,provider_revision) values(c.id,revision_value) on conflict(call_id) do nothing;
 select * into m from gdap_private.voice_media where call_id=c.id;
 if m.cleanup_pending or m.provider_revision<>revision_value then raise exception 'Konfigurasi berubah.' using errcode='40001';end if;
 if (case when c.caller=a.subject then m.caller_issued_at else m.callee_issued_at end)>clock_timestamp()-interval '10 seconds' then raise exception 'Tunggu sebelum menyambung lagi.' using errcode='53300';end if;
 issued_at:=clock_timestamp();
 update gdap_private.voice_media set caller_issued_at=case when c.caller=a.subject then issued_at else caller_issued_at end,callee_issued_at=case when c.callee=a.subject then issued_at else callee_issued_at end where call_id=c.id;
 select decrypted_secret::jsonb into credential from vault.decrypted_secrets where name='gdap_livekit_config';
 if credential is null then raise exception 'Audio belum siap.' using errcode='55000';end if;
 return jsonb_build_object('credentials',credential,'room',m.room_id,'identity',case when c.caller=a.subject then m.caller_identity else m.callee_identity end,'issuedAt',floor(extract(epoch from issued_at))::bigint);
end $$;

create or replace function public.gdap_voice_cleanup_claim(id_input uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare jobs jsonb;credential jsonb;
begin
 perform gdap_private.require_server();perform gdap_private.voice_expire();
 with picked as(select call_id from gdap_private.voice_media where cleanup_pending and not cleanup_done and ready_at<=clock_timestamp() and (lease is null or leased_at<clock_timestamp()-interval '30 seconds') and (id_input is null or call_id=id_input) order by ready_at,call_id limit 10 for update skip locked),
 leased as(update gdap_private.voice_media m set lease=gen_random_uuid(),leased_at=clock_timestamp(),attempts=attempts+1 from picked where m.call_id=picked.call_id returning m.*)
 select coalesce(jsonb_agg(jsonb_build_object('id',call_id,'lease',lease,'room',room_id,'identities',jsonb_build_array(caller_identity,callee_identity))),'[]'::jsonb) into jobs from leased;
 if jsonb_array_length(jobs)=0 then return jsonb_build_object('jobs',jobs);end if;
 select decrypted_secret::jsonb into credential from vault.decrypted_secrets where name='gdap_livekit_config';
 return jsonb_build_object('jobs',jobs,'credentials',credential);
end $$;
create or replace function public.gdap_voice_cleanup_finish(id_input uuid,lease_input uuid,success_input boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform gdap_private.require_server();
 update gdap_private.voice_media set cleanup_done=coalesce(success_input,false),lease=null,leased_at=null,ready_at=clock_timestamp()+make_interval(secs=>least(300,attempts*10)) where call_id=id_input and lease=lease_input and cleanup_pending and not cleanup_done;
end $$;
-- Independent of work-notification enablement. The same private dispatcher
-- capability authorizes this server job; no credential is sent to a client.
create or replace function gdap_private.voice_clock_tick() returns bigint language plpgsql security definer set search_path='' as $$
declare secret_value text;request_id bigint;
begin
 perform gdap_private.voice_expire();
 if not exists(select 1 from gdap_private.voice_media where cleanup_pending and not cleanup_done and ready_at<=clock_timestamp()) then return null;end if;
 select decrypted_secret into secret_value from vault.decrypted_secrets where name='gdap_push_dispatch_secret';
 if secret_value is null then return null;end if;
 select net.http_post(url:='https://ynfqolxzidbjvrujkbda.supabase.co/functions/v1/gdap-push',headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||secret_value),body:='{}'::jsonb,timeout_milliseconds:=60000) into request_id;
 return request_id;
end $$;
revoke all on function gdap_private.voice_queue_cleanup(),gdap_private.voice_expire(),gdap_private.voice_media_ready(),gdap_private.voice_clock_tick(),public.gdap_voice_call_state(text,text,jsonb),public.gdap_voice_call(text,text,jsonb),public.gdap_voice_token_context(text,uuid),public.gdap_voice_cleanup_claim(uuid),public.gdap_voice_cleanup_finish(uuid,uuid,boolean) from public,anon,authenticated;
revoke all on function public.gdap_voice_call_state(text,text,jsonb) from service_role;
grant execute on function public.gdap_voice_call(text,text,jsonb),public.gdap_voice_token_context(text,uuid),public.gdap_voice_cleanup_claim(uuid),public.gdap_voice_cleanup_finish(uuid,uuid,boolean) to service_role;
select cron.schedule('gdap-voice-cleanup','* * * * *','select gdap_private.voice_clock_tick();');
commit;
