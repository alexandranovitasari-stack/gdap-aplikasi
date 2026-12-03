begin;
alter table gdap_private.push_devices add column if not exists voice_capable boolean not null default false;
create table if not exists gdap_private.voice_deliveries(
 id uuid primary key default gen_random_uuid(),call_id uuid not null references gdap_private.voice_calls(id) on delete cascade,
 device_id uuid not null references gdap_private.push_devices(id) on delete cascade,device_version uuid not null,
 subject uuid not null references gdap_private.accounts(subject),kind text not null check(kind in('ring','clear')),
 expires_at timestamptz not null,state text not null default 'pending' check(state in('pending','leased','sent','cancelled','failed')),
 attempts integer not null default 0,lease uuid,leased_at timestamptz,ready_at timestamptz not null default clock_timestamp(),
 unique(call_id,device_id,kind)
);
create index if not exists voice_deliveries_ready on gdap_private.voice_deliveries(ready_at) where state in('pending','leased');
alter table gdap_private.voice_deliveries enable row level security;
revoke all on gdap_private.voice_deliveries from public,anon,authenticated;
create or replace function public.gdap_voice_device(token_hash_input text,installation_input uuid,enabled_input boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a gdap_private.accounts;
begin
 perform gdap_private.require_server();a:=gdap_private.session_account(token_hash_input);
 if enabled_input is null or not exists(select 1 from gdap_private.sessions where token_hash=token_hash_input and channel='android') then raise exception 'Perangkat tidak valid.' using errcode='42501';end if;
 update gdap_private.push_devices set voice_capable=enabled_input where installation=installation_input and subject=a.subject and session_hash=token_hash_input and platform='android' and enabled;
 if not found then raise exception 'Daftarkan notifikasi perangkat terlebih dahulu.' using errcode='22023';end if;
 return jsonb_build_object('registered',true);
end $$;
create or replace function gdap_private.voice_capability_reset() returns trigger language plpgsql set search_path='' as $$
begin
 if new.subject<>old.subject or new.session_hash<>old.session_hash or new.version<>old.version then new.voice_capable:=false;end if;return new;
end $$;
drop trigger if exists voice_capability_reset on gdap_private.push_devices;
create trigger voice_capability_reset before update on gdap_private.push_devices for each row execute function gdap_private.voice_capability_reset();

create or replace function gdap_private.enqueue_voice_push() returns trigger language plpgsql security definer set search_path='' as $$
declare kind_value text;
begin
 if tg_op='INSERT' then
  if new.state<>'ringing' or not gdap_private.voice_media_ready() or not coalesce((select (value->>'incomingPushEnabled')::boolean from gdap_private.configuration where key='voice_calls'),false) then return new;end if;kind_value:='ring';
 else
  if old.state<>'ringing' or new.state='ringing' then return new;end if;kind_value:='clear';
 end if;
 insert into gdap_private.voice_deliveries(call_id,device_id,device_version,subject,kind,expires_at)
 select new.id,d.id,d.version,new.callee,kind_value,case when kind_value='ring' then new.ring_until else clock_timestamp()+interval '60 seconds' end
 from gdap_private.push_devices d where d.subject=new.callee and d.platform='android' and d.voice_capable and d.enabled and gdap_private.push_session_valid(d.session_hash,d.subject)
 and (kind_value='ring' or exists(select 1 from gdap_private.voice_deliveries q where q.call_id=new.id and q.device_id=d.id and q.kind='ring')) on conflict do nothing;
 return new;
end $$;
drop trigger if exists voice_incoming_enqueue on gdap_private.voice_calls;
create trigger voice_incoming_enqueue after insert or update of state on gdap_private.voice_calls for each row execute function gdap_private.enqueue_voice_push();

create or replace function public.gdap_voice_push_claim() returns jsonb language plpgsql security definer set search_path='' as $$
declare jobs jsonb;
begin
 perform gdap_private.require_server();perform gdap_private.voice_expire();
 update gdap_private.voice_deliveries q set state='cancelled',lease=null where q.state in('pending','leased') and (
 q.expires_at<=clock_timestamp() or not exists(select 1 from gdap_private.push_devices d where d.id=q.device_id and d.version=q.device_version and d.subject=q.subject and d.enabled and d.voice_capable and d.platform='android' and gdap_private.push_session_valid(d.session_hash,d.subject))
 or not exists(select 1 from gdap_private.voice_calls c where c.id=q.call_id and c.callee=q.subject and (q.kind='clear' and c.state<>'ringing' or q.kind='ring' and c.state='ringing' and c.ring_until>clock_timestamp() and gdap_private.voice_media_ready() and coalesce((select (value->>'incomingPushEnabled')::boolean from gdap_private.configuration where key='voice_calls'),false))));
 with picked as(select id from gdap_private.voice_deliveries where expires_at>clock_timestamp() and ready_at<=clock_timestamp() and (state='pending' or state='leased' and leased_at<clock_timestamp()-interval '10 seconds') order by case when kind='clear' then 0 else 1 end,ready_at,id limit 20 for update skip locked),
 leased as(update gdap_private.voice_deliveries q set state='leased',lease=gen_random_uuid(),leased_at=clock_timestamp(),attempts=attempts+1 from picked where q.id=picked.id returning q.*)
 select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'lease',q.lease,'callId',q.call_id,'kind',q.kind,'expiresAt',floor(extract(epoch from q.expires_at)*1000)::bigint,'platform','android','token',d.token,'sessionTag',encode(extensions.digest(d.session_hash,'sha256'),'hex'))),'[]'::jsonb) into jobs from leased q join gdap_private.push_devices d on d.id=q.device_id;
 return jobs;
end $$;
create or replace function public.gdap_voice_push_finish(id_input uuid,lease_input uuid,outcome_input text) returns boolean
language plpgsql security definer set search_path='' as $$
declare q gdap_private.voice_deliveries;
begin
 perform gdap_private.require_server();
 if outcome_input is null or outcome_input not in('sent','retry','unregistered','failed','expired') then raise exception 'Hasil tidak valid.' using errcode='22023';end if;
 select * into q from gdap_private.voice_deliveries where id=id_input and lease=lease_input and state='leased' for update;
 if not found then return false;end if;
 if outcome_input='unregistered' then update gdap_private.push_devices set enabled=false where id=q.device_id and version=q.device_version;end if;
 update gdap_private.voice_deliveries set state=case when expires_at<=clock_timestamp() or outcome_input='expired' then 'cancelled' when outcome_input='sent' then 'sent' when outcome_input='retry' and attempts<4 then 'pending' else 'failed' end,lease=null,ready_at=clock_timestamp()+interval '2 seconds' where id=q.id;
 return true;
end $$;
-- No new credential: reuse the private dispatch capability already in Vault.
create or replace function gdap_private.voice_incoming_tick() returns bigint language plpgsql security definer set search_path='' as $$
declare secret_value text;request_id bigint;
begin
 if not exists(select 1 from gdap_private.voice_deliveries where expires_at>clock_timestamp() and ready_at<=clock_timestamp() and (state='pending' or state='leased' and leased_at<clock_timestamp()-interval '10 seconds')) then return null;end if;
 select decrypted_secret into secret_value from vault.decrypted_secrets where name='gdap_push_dispatch_secret';if secret_value is null then return null;end if;
 select net.http_post(url:='https://ynfqolxzidbjvrujkbda.supabase.co/functions/v1/gdap-push',headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||secret_value),body:='{}'::jsonb,timeout_milliseconds:=30000) into request_id;
 return request_id;
end $$;
create or replace function gdap_private.voice_push_wake() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from voice_new_deliveries) or nullif(current_setting('gdap.voice_wake',true),'') is not null then return null;end if;
 begin
  perform gdap_private.voice_incoming_tick();perform set_config('gdap.voice_wake','1',true);
 exception when others then return null;end;
 return null;
end $$;
drop trigger if exists voice_push_wake on gdap_private.voice_deliveries;
create trigger voice_push_wake after insert on gdap_private.voice_deliveries referencing new table as voice_new_deliveries for each statement execute function gdap_private.voice_push_wake();
revoke all on function public.gdap_voice_device(text,uuid,boolean),public.gdap_voice_push_claim(),public.gdap_voice_push_finish(uuid,uuid,text),gdap_private.voice_capability_reset(),gdap_private.enqueue_voice_push(),gdap_private.voice_incoming_tick(),gdap_private.voice_push_wake() from public,anon,authenticated;
grant execute on function public.gdap_voice_device(text,uuid,boolean),public.gdap_voice_push_claim(),public.gdap_voice_push_finish(uuid,uuid,text) to service_role;
update gdap_private.configuration set value=value||'{"incomingPushEnabled":false}'::jsonb where key='voice_calls' and not(value ? 'incomingPushEnabled');
select cron.schedule('gdap-voice-incoming','5 seconds','select gdap_private.voice_incoming_tick();');
select cron.alter_job((select jobid from cron.job where jobname='gdap-voice-incoming'),active:=false);
commit;
