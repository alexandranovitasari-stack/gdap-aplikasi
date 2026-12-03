begin;
-- Device tokens and delivery leases are ephemeral. They are not included in
-- portable backups; clients register again after recovery or login.
create table gdap_private.push_devices (
 id uuid primary key default gen_random_uuid(),
 installation uuid not null unique,
 subject uuid not null references gdap_private.accounts(subject) on delete cascade,
 session_hash text not null references gdap_private.sessions(token_hash) on delete cascade,
 platform text not null check(platform in ('android','web')),
 token text not null unique check(length(token) between 20 and 4096),
 version uuid not null default gen_random_uuid(),
 enabled boolean not null default true,
 updated_at timestamptz not null default now()
);
create index push_devices_subject_idx on gdap_private.push_devices(subject);
create index push_devices_session_idx on gdap_private.push_devices(session_hash);
create table gdap_private.push_deliveries (
 id uuid primary key default gen_random_uuid(),
 device_id uuid not null references gdap_private.push_devices(id) on delete cascade,
 device_version uuid not null,
 event_id uuid not null references gdap_private.wo_events(id) on delete cascade,
 subject uuid not null references gdap_private.accounts(subject) on delete cascade,
 state text not null default 'pending' check(state in ('pending','leased','sent','cancelled','failed')),
 attempts integer not null default 0,
 ready_at timestamptz not null default now(),
 lease uuid, leased_at timestamptz, sent_at timestamptz, error_code text,
 created_at timestamptz not null default now(),unique(device_id,event_id)
);
create index push_deliveries_pending_idx on gdap_private.push_deliveries(ready_at,created_at) where state in ('pending','leased');
create index push_deliveries_event_idx on gdap_private.push_deliveries(event_id);
create index push_deliveries_subject_idx on gdap_private.push_deliveries(subject);
alter table gdap_private.push_devices enable row level security;
alter table gdap_private.push_deliveries enable row level security;
revoke all on gdap_private.push_devices,gdap_private.push_deliveries from public,anon,authenticated;
insert into gdap_private.configuration(key,value) values('work_push','{"enabled":false}'::jsonb);

create function gdap_private.push_session_valid(hash_input text,subject_input uuid) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare a gdap_private.accounts;
begin a:=gdap_private.session_account(hash_input);return a.subject=subject_input;
exception when invalid_authorization_specification then return false;
end $$;

create function public.gdap_push_register(token_hash_input text,installation_input uuid,platform_input text,device_token_input text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a gdap_private.accounts; result_id uuid;
begin
 perform gdap_private.require_server();a:=gdap_private.session_account(token_hash_input);
 if installation_input is null or platform_input not in ('android','web') or device_token_input is null or length(device_token_input) not between 20 and 4096 or device_token_input ~ '\s' then raise exception 'Perangkat notifikasi tidak valid.' using errcode='22023';end if;
 if platform_input='android' and not exists(select 1 from gdap_private.sessions where token_hash=token_hash_input and channel='android') then raise exception 'Sesi APK diperlukan.' using errcode='42501';end if;
 -- Serialise registrations for one token and one installation, including a
 -- token rotation/account switch. Never return another device's token.
 perform pg_advisory_xact_lock(hashtextextended('gdap-push-register',0));
 delete from gdap_private.push_devices where token=device_token_input and installation<>installation_input;
 if (select count(*) from gdap_private.push_devices where subject=a.subject and enabled and installation<>installation_input)>=20 then raise exception 'Batas perangkat notifikasi tercapai.' using errcode='22023';end if;
 insert into gdap_private.push_devices(installation,subject,session_hash,platform,token)
 values(installation_input,a.subject,token_hash_input,platform_input,device_token_input)
 on conflict(installation) do update set subject=excluded.subject,session_hash=excluded.session_hash,platform=excluded.platform,token=excluded.token,enabled=true,updated_at=now(),
 version=case when (push_devices.subject,push_devices.session_hash,push_devices.platform,push_devices.token,push_devices.enabled) is distinct from (excluded.subject,excluded.session_hash,excluded.platform,excluded.token,true) then gen_random_uuid() else push_devices.version end
 returning id into result_id;
 return jsonb_build_object('registered',true,'id',result_id);
end $$;
create function public.gdap_push_unregister(token_hash_input text,installation_input uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a gdap_private.accounts;
begin perform gdap_private.require_server();a:=gdap_private.session_account(token_hash_input);
 update gdap_private.push_devices set enabled=false,version=gen_random_uuid(),updated_at=now() where installation=installation_input and subject=a.subject;
 return '{"disabled":true}'::jsonb;
end $$;
create function gdap_private.enqueue_work_push() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if not coalesce((select (value->>'enabled')::boolean from gdap_private.configuration where key='work_push'),false) then return new;end if;
 insert into gdap_private.push_deliveries(device_id,device_version,event_id,subject)
 select d.id,d.version,new.id,d.subject from gdap_private.push_devices d
 where d.enabled and gdap_private.push_session_valid(d.session_hash,d.subject)
 and exists(select 1 from gdap_private.inbox_visible(d.subject) e where e.id=new.id)
 on conflict do nothing;
 return new;
end $$;
create trigger enqueue_work_push after insert on gdap_private.wo_events for each row execute function gdap_private.enqueue_work_push();

create function public.gdap_push_claim() returns jsonb
language plpgsql security definer set search_path='' as $$
declare rows_out jsonb;
begin
 perform gdap_private.require_server();
 if not coalesce((select (value->>'enabled')::boolean from gdap_private.configuration where key='work_push'),false) then return '[]'::jsonb;end if;
 update gdap_private.push_deliveries q set state='cancelled',lease=null,error_code='STALE'
 where q.state in ('pending','leased') and (q.created_at<now()-interval '1 day' or q.attempts>=5 or not exists(
  select 1 from gdap_private.push_devices d where d.id=q.device_id and d.enabled and d.version=q.device_version and d.subject=q.subject
  and gdap_private.push_session_valid(d.session_hash,d.subject)
  and exists(select 1 from gdap_private.inbox_visible(q.subject) e where e.id=q.event_id)
  and not exists(select 1 from gdap_private.inbox_reads r where r.subject=q.subject and r.event_id=q.event_id)));
 with candidates as (
  select q.id from gdap_private.push_deliveries q where q.attempts<5 and ((q.state='pending' and q.ready_at<=now()) or (q.state='leased' and q.leased_at<now()-interval '2 minutes')) order by q.created_at limit 20 for update skip locked
 ), claimed as (
  update gdap_private.push_deliveries q set state='leased',lease=gen_random_uuid(),leased_at=now(),attempts=attempts+1 from candidates c where q.id=c.id returning q.*
 ) select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'lease',c.lease,'eventId',c.event_id,'platform',d.platform,'token',d.token)),'[]'::jsonb) into rows_out from claimed c join gdap_private.push_devices d on d.id=c.device_id;
 return rows_out;
end $$;
create function public.gdap_push_finish(id_input uuid,lease_input uuid,outcome_input text) returns boolean
language plpgsql security definer set search_path='' as $$
declare q gdap_private.push_deliveries;
begin
 perform gdap_private.require_server();
 if outcome_input not in ('sent','unregistered','retry','failed') then raise exception 'Invalid outcome' using errcode='22023';end if;
 select * into q from gdap_private.push_deliveries where id=id_input and lease=lease_input and state='leased' for update;
 if not found then return false;end if;
 if outcome_input='unregistered' then update gdap_private.push_devices set enabled=false,version=gen_random_uuid() where id=q.device_id and version=q.device_version;end if;
 update gdap_private.push_deliveries set state=case when outcome_input='sent' then 'sent' when outcome_input='retry' and attempts<5 then 'pending' else 'failed' end,
 sent_at=case when outcome_input='sent' then now() else null end,ready_at=now()+make_interval(secs=>least(3600,30*(2^attempts)::integer)),lease=null,error_code=case when outcome_input='sent' then null else upper(outcome_input) end where id=q.id;
 return true;
end $$;
revoke all on function gdap_private.push_session_valid(text,uuid),gdap_private.enqueue_work_push(),public.gdap_push_register(text,uuid,text,text),public.gdap_push_unregister(text,uuid),public.gdap_push_claim(),public.gdap_push_finish(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.gdap_push_register(text,uuid,text,text),public.gdap_push_unregister(text,uuid),public.gdap_push_claim(),public.gdap_push_finish(uuid,uuid,text) to service_role;
commit;
