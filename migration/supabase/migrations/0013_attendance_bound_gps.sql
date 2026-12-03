begin;
create table gdap_private.gps_positions (
 subject uuid primary key references gdap_private.accounts(subject) on delete restrict,
 session_hash text not null references gdap_private.sessions(token_hash) on delete restrict,
 received_at timestamptz not null default now(),
 payload jsonb not null check(jsonb_typeof(payload)='object')
);
create index gps_positions_session_idx on gdap_private.gps_positions(session_hash);
alter table gdap_private.gps_positions enable row level security;
revoke all on gdap_private.gps_positions from public,anon,authenticated;

create function public.gdap_android_position(token_hash_input text,operation_input text,expected_revision uuid,work_input jsonb,location_input jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare account gdap_private.accounts; current_revision uuid; previous gdap_private.gps_positions; current_ms numeric; captured numeric; lat numeric; lon numeric; accuracy numeric;
begin
 perform gdap_private.require_server();account:=gdap_private.session_account(token_hash_input);
 if not exists(select 1 from gdap_private.sessions where token_hash=token_hash_input and channel='android') then raise exception 'Sesi APK diperlukan.' using errcode='42501';end if;
 if operation_input not in ('status','location') then raise exception 'Operasi GPS tidak valid.';end if;
 -- Checkout takes this same metadata lock before removing the current position.
 select revision into current_revision from gdap_private.business_tables where name='Absensi' for share;
 if current_revision is distinct from expected_revision then raise exception 'Absensi berubah. Periksa kembali status kerja.' using errcode='40001';end if;
 if account.role_name='Administrator' or work_input->'working' is distinct from 'true'::jsonb then
  delete from gdap_private.gps_positions where subject=account.subject;
  if operation_input='status' then return work_input;end if;
  return jsonb_build_object('ok',false,'code',case when account.role_name='Administrator' then 'ROLE_EXCLUDED' else 'NOT_WORKING' end,'message','GPS berhenti karena sesi kerja tidak aktif.');
 end if;
 if operation_input='status' then return work_input;end if;
 if jsonb_typeof(location_input->'lat') is distinct from 'number' or jsonb_typeof(location_input->'lon') is distinct from 'number' or jsonb_typeof(location_input->'capturedAt') is distinct from 'number' then raise exception 'Lokasi tidak valid.';end if;
 lat:=(location_input->>'lat')::numeric;lon:=(location_input->>'lon')::numeric;captured:=(location_input->>'capturedAt')::numeric;current_ms:=floor(extract(epoch from clock_timestamp())*1000);
 if abs(lat)>90 or abs(lon)>180 or captured<current_ms-120000 or captured>current_ms+60000 or captured<(work_input->>'startedAt')::numeric or coalesce((work_input->>'startedAt')::numeric,0)<=0 then raise exception 'Lokasi tidak valid atau kedaluwarsa.';end if;
 -- Per-account locking avoids a global GPS queue and prevents throttle races.
 perform 1 from gdap_private.accounts where subject=account.subject for update;
 select * into previous from gdap_private.gps_positions where subject=account.subject;
 if found and previous.received_at>now()-interval '10 seconds' and previous.session_hash=token_hash_input then return jsonb_build_object('ok',true,'throttled',true);end if;
 if jsonb_typeof(location_input->'accuracy')='number' and (location_input->>'accuracy')::numeric>=0 then accuracy:=(location_input->>'accuracy')::numeric;end if;
 insert into gdap_private.gps_positions(subject,session_hash,received_at,payload)
 values(account.subject,token_hash_input,clock_timestamp(),jsonb_build_object('nama',account.display_name,'role',account.role_name,'lat',lat,'lon',lon,'akurasi',accuracy,'waktu',least(current_ms,captured),'diterima',current_ms,'status_sensor','AKTIF','sumber','ANDROID','kerja_aktif',true,'sesi_kerja',work_input->>'shiftKey'))
 on conflict(subject) do update set session_hash=excluded.session_hash,received_at=excluded.received_at,payload=excluded.payload;
 return jsonb_build_object('ok',true,'receivedAt',current_ms);
end;
$$;

create function public.gdap_radar_read(token_hash_input text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare account gdap_private.accounts; result jsonb;
begin
 perform gdap_private.require_server();account:=gdap_private.session_account(token_hash_input);
 perform set_config('request.jwt.claim.sub',account.subject::text,true);perform gdap_private.require_permission('radar','lihat');
 select coalesce(jsonb_object_agg('android_'||a.subject::text,p.payload),'{}'::jsonb) into result
 from gdap_private.gps_positions p join gdap_private.accounts a on a.subject=p.subject join gdap_private.credentials c on c.subject=a.subject join gdap_private.sessions s on s.token_hash=p.session_hash
 where a.active and a.role_name not in ('Administrator','NOC') and s.revoked_at is null and s.expires_at>now() and s.credential_version=c.version and s.original_name=a.display_name and s.original_role=a.role_name and p.received_at>now()-interval '2 minutes';
 return result;
end;
$$;
revoke all on function public.gdap_android_position(text,text,uuid,jsonb,jsonb),public.gdap_radar_read(text) from public,anon,authenticated;
grant execute on function public.gdap_android_position(text,text,uuid,jsonb,jsonb),public.gdap_radar_read(text) to service_role;
commit;
