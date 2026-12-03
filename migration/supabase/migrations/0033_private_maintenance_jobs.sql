begin;
alter table gdap_private.backup_runs add column logical_day date not null default (now() at time zone 'Asia/Jakarta')::date;
create unique index backup_daily_once on gdap_private.backup_runs(logical_day) where kind='daily' and state in ('running','verified');
create table gdap_private.maintenance_runs (
 id uuid primary key default gen_random_uuid(),
 actor uuid not null references gdap_private.accounts(subject),
 kind text not null check(kind in ('manual','clock')),
 logical_day date not null default (now() at time zone 'Asia/Jakarta')::date,
 state text not null default 'running' check(state in ('running','verified','failed')),
 created_at timestamptz not null default now(),finished_at timestamptz,
 result integer,error_code text
);
create unique index attendance_clock_once on gdap_private.maintenance_runs(logical_day) where kind='clock' and state in ('running','verified');
create index maintenance_runs_actor_idx on gdap_private.maintenance_runs(actor);
create table gdap_private.maintenance_plans (
 id uuid primary key default gen_random_uuid(),actor uuid not null references gdap_private.accounts(subject),
 session_hash text not null,fingerprint text not null,created_at timestamptz not null default now(),used_at timestamptz
);
create index maintenance_plans_actor_idx on gdap_private.maintenance_plans(actor);
alter table gdap_private.maintenance_runs enable row level security;
alter table gdap_private.maintenance_plans enable row level security;
revoke all on gdap_private.maintenance_runs,gdap_private.maintenance_plans from public,anon,authenticated;
insert into gdap_private.accounts(subject,username,display_name,role_name,active,original_asset)
 values(gen_random_uuid(),'gdap-maintenance','Pemeliharaan terjadwal','Administrator',false,'{"technicalActor":true}'::jsonb);
-- Fixed dispatcher: a clock capability can only invoke these two private jobs.
create function gdap_private.dispatch_maintenance(job_input text) returns bigint
language plpgsql security definer set search_path='' as $$
declare cfg jsonb; token_value text;
begin
 if job_input not in ('backup','attendance') or job_input is null then raise exception 'Job tidak diizinkan.';end if;
 select value into cfg from gdap_private.configuration where key='maintenance_config';
 select decrypted_secret into token_value from vault.decrypted_secrets where id=(cfg->>'clockKeyId')::uuid;
 return net.http_post(url:=cfg->>'endpoint',headers:=jsonb_build_object('Content-Type','application/json'),
 body:=jsonb_build_object('method','maintenanceTick','args',jsonb_build_array(job_input,token_value)),timeout_milliseconds:=60000);
end;
$$;
do $$ declare token_value text; secret_uuid uuid; backup_job bigint; attendance_job bigint;
begin
 if coalesce(current_setting('cron.timezone',true),'GMT') not in ('GMT','UTC') then raise exception 'Zona waktu Cron harus diverifikasi.';end if;
 token_value:=encode(extensions.gen_random_bytes(32),'hex');
 select vault.create_secret(token_value,null,'GDAP scoped maintenance clock capability') into secret_uuid;
 select cron.schedule('gdap-daily-backup','0,15,30,45 16 * * *','select gdap_private.dispatch_maintenance(''backup'');') into backup_job;
 select cron.schedule('gdap-attendance-close','0,15,30,45 22 * * *','select gdap_private.dispatch_maintenance(''attendance'');') into attendance_job;
 perform cron.alter_job(backup_job,active:=false);perform cron.alter_job(attendance_job,active:=false);
 insert into gdap_private.configuration(key,value) values('maintenance_config',jsonb_build_object('clockKeyId',secret_uuid,'clockHash',encode(extensions.digest(token_value,'sha256'),'hex'),
 'endpoint','https://ynfqolxzidbjvrujkbda.supabase.co/functions/v1/gdap-compatible','backupJobId',backup_job,'attendanceJobId',attendance_job,'version',1));
end; $$;
create function gdap_private.maintenance_actor(token_hash_input text,clock_hash_input text,job_input text) returns gdap_private.accounts
language plpgsql stable security definer set search_path='' as $$
declare actor gdap_private.accounts; cfg jsonb; job_uuid bigint; expected_schedule text; expected_command text;
begin
 perform gdap_private.require_server();
 if token_hash_input is not null and clock_hash_input is null then return gdap_private.backup_admin(token_hash_input);end if;
 if token_hash_input is not null or clock_hash_input is null or job_input not in ('backup','attendance') then raise exception 'Pemicu tidak diizinkan.' using errcode='42501';end if;
 select value into cfg from gdap_private.configuration where key='maintenance_config';
 job_uuid:=(cfg->>case job_input when 'backup' then 'backupJobId' else 'attendanceJobId' end)::bigint;
 expected_schedule:=case job_input when 'backup' then '0,15,30,45 16 * * *' else '0,15,30,45 22 * * *' end;
 expected_command:='select gdap_private.dispatch_maintenance('''||job_input||''');';
 if cfg->>'clockHash' is distinct from clock_hash_input or not exists(select 1 from cron.job where jobid=job_uuid and active and schedule=expected_schedule and command=expected_command) then raise exception 'Pemicu tidak terdaftar.' using errcode='42501';end if;
 select * into actor from gdap_private.accounts where username='gdap-maintenance' and not active;
 if actor.subject is null then raise exception 'Identitas pemeliharaan tidak tersedia.' using errcode='42501';end if;return actor;
end;
$$;
-- Shared backup implementations are appended by prepare-maintenance-migration.mjs.
create function gdap_private.backup_start(actor gdap_private.accounts,kind_input text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare payload jsonb; payload_text text; digest_value text; key_uuid uuid; key_value text; run_uuid uuid:=gen_random_uuid(); path text; counts jsonb;
begin

 -- Only backup requests serialize; ordinary operations and GPS take no such lock.
 perform pg_advisory_xact_lock(hashtextextended('gdap-application-backup',0));
 if kind_input='daily' and exists(select 1 from gdap_private.backup_runs where kind='daily' and logical_day=(now() at time zone 'Asia/Jakarta')::date and state='verified') then return jsonb_build_object('skipped',true);end if;
 if exists(select 1 from gdap_private.backup_runs where created_at>now()-interval '1 minute') then raise exception 'Tunggu sebelum membuat backup lagi.' using errcode='53300';end if;
 update gdap_private.backup_runs set state='failed',error_code='LEASE_EXPIRED',finished_at=now() where state='running' and created_at<now()-interval '10 minutes';
 if exists(select 1 from gdap_private.backup_runs where state='running') then raise exception 'Backup sedang berjalan.' using errcode='53300';end if;
 select (value->>'keyId')::uuid into key_uuid from gdap_private.configuration where key='backup_config';
 select decrypted_secret into key_value from vault.decrypted_secrets where id=key_uuid;
 if key_value is null or key_value !~ '^[0-9a-f]{64}$' then raise exception 'Kunci backup tidak tersedia.';end if;
 payload:=gdap_private.backup_payload();payload_text:=payload::text;
 if octet_length(payload_text)>12582912 then raise exception 'Ukuran backup membutuhkan pekerja terpisah.';end if;
 digest_value:=encode(extensions.digest(payload_text,'sha256'),'hex');
 select jsonb_object_agg(key,jsonb_array_length(value)) into counts from jsonb_each(payload->'tables');
 path:=to_char(now() at time zone 'Asia/Jakarta','YYYY-MM-DD')||'/'||run_uuid::text||'.gdapbak';
 insert into gdap_private.backup_runs(id,actor,kind,object_path,key_id,plaintext_sha,counts) values(run_uuid,actor.subject,kind_input,path,key_uuid,digest_value,counts);
 return jsonb_build_object('id',run_uuid,'path',path,'keyId',key_uuid,'key',key_value,'payloadText',payload_text,'sha256',digest_value,'counts',counts);
end;
$$;
create function gdap_private.backup_finish(actor gdap_private.accounts,id_input uuid,ciphertext_sha_input text default null,bytes_input integer default null,error_input text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare entry gdap_private.backup_runs;
begin

 select * into entry from gdap_private.backup_runs where id=id_input for update;
 if entry.id is null or entry.actor<>actor.subject or entry.state<>'running' then raise exception 'Backup tidak sesuai sesi.' using errcode='42501';end if;
 if error_input is not null then
  update gdap_private.backup_runs set state='failed',error_code='UPLOAD_OR_VERIFY_FAILED',finished_at=now() where id=id_input;
 else
  if ciphertext_sha_input is null or ciphertext_sha_input !~ '^[0-9a-f]{64}$' or bytes_input not between 64 and 33554432
   or not exists(select 1 from storage.objects where bucket_id='gdap-backups' and name=entry.object_path)
  then raise exception 'Objek backup belum terverifikasi.';end if;
  update gdap_private.backup_runs set state='verified',ciphertext_sha=ciphertext_sha_input,byte_length=bytes_input,finished_at=now() where id=id_input;
 end if;
 return jsonb_build_object('ok',error_input is null);
end;
$$;

create or replace function public.gdap_backup_start(token_hash_input text) returns jsonb language sql security definer set search_path='' as $$ select gdap_private.backup_start(gdap_private.backup_admin(token_hash_input),'manual'); $$;
create or replace function public.gdap_backup_finish(token_hash_input text,id_input uuid,ciphertext_sha_input text default null,bytes_input integer default null,error_input text default null) returns jsonb language sql security definer set search_path='' as $$ select gdap_private.backup_finish(gdap_private.backup_admin(token_hash_input),id_input,ciphertext_sha_input,bytes_input,error_input); $$;
create function public.gdap_backup_clock_start(clock_hash_input text) returns jsonb language sql security definer set search_path='' as $$ select gdap_private.backup_start(gdap_private.maintenance_actor(null,clock_hash_input,'backup'),'daily'); $$;
create function public.gdap_backup_clock_finish(clock_hash_input text,id_input uuid,ciphertext_sha_input text default null,bytes_input integer default null,error_input text default null) returns jsonb language sql security definer set search_path='' as $$ select gdap_private.backup_finish(gdap_private.maintenance_actor(null,clock_hash_input,'backup'),id_input,ciphertext_sha_input,bytes_input,error_input); $$;
revoke all on function public.gdap_backup_clock_start(text),public.gdap_backup_clock_finish(text,uuid,text,integer,text) from public,anon,authenticated;
grant execute on function public.gdap_backup_clock_start(text),public.gdap_backup_clock_finish(text,uuid,text,integer,text) to service_role;

create function public.gdap_attendance_maintenance_context(token_hash_input text default null,clock_hash_input text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor gdap_private.accounts; run_uuid uuid; tables jsonb:='{}'::jsonb; name text; policy jsonb; rows_data jsonb;
begin
 actor:=gdap_private.maintenance_actor(token_hash_input,clock_hash_input,'attendance');
 perform pg_advisory_xact_lock(hashtextextended('gdap-attendance-maintenance',0));
 update gdap_private.maintenance_runs set state='failed',error_code='LEASE_EXPIRED',finished_at=now() where state='running' and created_at<now()-interval '10 minutes';
 if clock_hash_input is not null and exists(select 1 from gdap_private.maintenance_runs where kind='clock' and logical_day=(now() at time zone 'Asia/Jakarta')::date and state in ('running','verified')) then return jsonb_build_object('skipped',true);end if;
 if exists(select 1 from gdap_private.maintenance_runs where state='running' or created_at>now()-interval '1 minute') then raise exception 'Pemeliharaan sedang berjalan.' using errcode='53300';end if;
 insert into gdap_private.maintenance_runs(actor,kind) values(actor.subject,case when clock_hash_input is null then 'manual' else 'clock' end) returning id into run_uuid;
 foreach name in array array['Absensi','Data_Settings','Data_Tim_Jadwal','Data_Jadwal_Karyawan'] loop tables:=tables||jsonb_build_object(name,gdap_private.business_read(name));end loop;
 select value into policy from gdap_private.configuration where key='role_policy';
 select jsonb_agg(jsonb_build_array(username,'',display_name,role_name,case when sales_utama then 'Ya' else 'Tidak' end)) into rows_data from gdap_private.accounts where active;
 tables:=tables||jsonb_build_object('Users',jsonb_build_object('headers',jsonb_build_array('Username','Password','Nama','Role','Sales Utama Aktif'),'rows',rows_data));
 return jsonb_build_object('runId',run_uuid,'now',clock_timestamp(),'actor',jsonb_build_object('username',actor.username,'nama',actor.display_name,'role',actor.role_name),
 'tables',tables,'permissions','{}'::jsonb,'rolePolicy',policy);
end;
$$;
create function public.gdap_attendance_maintenance_commit(token_hash_input text,clock_hash_input text,id_input uuid,expected_revisions jsonb,changes_input jsonb,effects_input jsonb,result_input integer,error_input text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor gdap_private.accounts; run gdap_private.maintenance_runs; current_revision uuid; key text; entry jsonb; before_data jsonb;
begin
 actor:=gdap_private.maintenance_actor(token_hash_input,clock_hash_input,'attendance');
 select * into run from gdap_private.maintenance_runs where id=id_input for update;
 if run.id is null or run.actor<>actor.subject or run.state<>'running' then raise exception 'Pemeliharaan tidak sesuai sesi.' using errcode='42501';end if;
 if error_input is not null then update gdap_private.maintenance_runs set state='failed',error_code='PLANNING_OR_COMMIT_FAILED',finished_at=now() where id=id_input;return jsonb_build_object('ok',false);end if;
 if jsonb_typeof(changes_input) is distinct from 'object' or jsonb_typeof(effects_input) is distinct from 'array' or result_input is null or result_input<0 or result_input<>jsonb_array_length(effects_input)
 or exists(select 1 from jsonb_object_keys(changes_input) name where name<>'Absensi') then raise exception 'Kandidat penutupan tidak valid.';end if;
 foreach key in array array['Absensi','Data_Jadwal_Karyawan','Data_Settings','Data_Tim_Jadwal'] loop
  if key='Absensi' then select revision into current_revision from gdap_private.business_tables where name=key for update;
  else select revision into current_revision from gdap_private.business_tables where name=key for share;end if;
  if current_revision is distinct from (expected_revisions->>key)::uuid then raise exception 'Data absensi berubah.' using errcode='40001';end if;
 end loop;
 if changes_input?'Absensi' then
  entry:=changes_input->'Absensi';before_data:=gdap_private.business_read('Absensi');
  if entry->'headers' is distinct from before_data->'headers' or jsonb_typeof(entry->'formats') is distinct from 'object' or jsonb_array_length(entry->'rows')<>jsonb_array_length(before_data->'rows') then raise exception 'Struktur absensi berubah.';end if;
  update gdap_private.business_tables set formats=entry->'formats',revision=gen_random_uuid() where name='Absensi';
  delete from gdap_private.business_rows where table_name='Absensi';
  insert into gdap_private.business_rows(table_name,ordinal,data) select 'Absensi',ordinality::integer,value from jsonb_array_elements(entry->'rows') with ordinality;
  insert into gdap_private.business_changes(actor,method,previous_tables) values(actor.subject,'robotSapuBersihAbsensi',jsonb_build_object('Absensi',before_data));
 end if;
 for entry in select value from jsonb_array_elements(effects_input) loop
  if entry->>'kind' is distinct from 'stop-radar' then raise exception 'Efek tidak diizinkan.' using errcode='42501';end if;
  -- Closing yesterday must NOT stop a new shift that started today.
  delete from gdap_private.gps_positions p using gdap_private.accounts a where p.subject=a.subject and a.display_name=entry->>'nama'
   and p.payload->>'sesi_kerja' ~ '^\d{4}-\d{2}-\d{2}:' and left(p.payload->>'sesi_kerja',10)<to_char(now() at time zone 'Asia/Jakarta','YYYY-MM-DD');
 end loop;
 update gdap_private.maintenance_runs set state='verified',result=result_input,finished_at=now() where id=id_input;
 return jsonb_build_object('ok',true,'closed',result_input);
end;
$$;
create function gdap_private.maintenance_fingerprint() returns text language sql stable security definer set search_path='' as $$
 select encode(extensions.digest(coalesce(jsonb_agg(to_jsonb(j) order by j.jobid),'[]'::jsonb)::text,'sha256'),'hex')
 from cron.job j where j.jobid in (select (value->>'backupJobId')::bigint from gdap_private.configuration where key='maintenance_config' union all select (value->>'attendanceJobId')::bigint from gdap_private.configuration where key='maintenance_config');
$$;
create function public.gdap_maintenance_status(token_hash_input text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare cfg jsonb; jobs jsonb:='[]'::jsonb; kind text; job_uuid bigint; registered boolean; enabled boolean; window_text text; label_text text; last jsonb;
begin
 perform gdap_private.backup_admin(token_hash_input);select value into cfg from gdap_private.configuration where key='maintenance_config';
 foreach kind in array array['backup','attendance'] loop
  job_uuid:=(cfg->>case kind when 'backup' then 'backupJobId' else 'attendanceJobId' end)::bigint;
  select count(*)=1,coalesce(bool_and(active),false) into registered,enabled from cron.job where jobid=job_uuid
   and schedule=case kind when 'backup' then '0,15,30,45 16 * * *' else '0,15,30,45 22 * * *' end
   and command='select gdap_private.dispatch_maintenance('''||kind||''');';
  if kind='backup' then
   label_text:='Backup data dan manifest foto';window_text:='23.00–23.45 WIB';
   select jsonb_build_object('ok',state='verified','finished',finished_at) into last from gdap_private.backup_runs where state in ('verified','failed') order by created_at desc limit 1;
  else label_text:='Penutupan absensi tertinggal';window_text:='05.00–05.45 WIB';
   select jsonb_build_object('ok',state='verified','finished',finished_at) into last from gdap_private.maintenance_runs where state in ('verified','failed') order by created_at desc limit 1;end if;
  jobs:=jobs||jsonb_build_array(jsonb_build_object('key',kind,'label',label_text,'window',window_text,'secured',registered and enabled,'statusLabel',case when not registered then 'Perlu pemeriksaan' when enabled then 'Aktif · pemicu privat' else 'Siap · belum diaktifkan' end,'privateCount',case when registered then 1 else 0 end,'legacyCount',0,'lastRun',last));
 end loop;
 return jsonb_build_object('mode','supabase','jobs',jobs,'obsoleteCount',0,'timezone','Asia/Jakarta','capabilities',jsonb_build_object('manualBackup',true,'schedule',true,'sourceExport',false),
 'notice','Jadwal menggunakan UTC yang dikonversi ke WIB. Percobaan ulang dibatasi satu hasil berhasil per hari. Paket backup terenkripsi mencakup data dan manifest foto; foto asli/kode server belum termasuk. Simpan paket serta kunci terpisah di luar project.');
end;
$$;
create function public.gdap_maintenance_preview(token_hash_input text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor gdap_private.accounts; state jsonb; plan_uuid uuid; actions jsonb;
begin
 actor:=gdap_private.backup_admin(token_hash_input);state:=public.gdap_maintenance_status(token_hash_input);
 if exists(select 1 from jsonb_array_elements(state->'jobs') j where (j->>'privateCount')::integer<>1) then raise exception 'Registrasi Cron berubah. Periksa dahulu.';end if;
 select coalesce(jsonb_agg(jsonb_build_object('label',j->>'label','window',j->>'window')),'[]'::jsonb) into actions from jsonb_array_elements(state->'jobs') j where j->'secured'<>'true'::jsonb;
 delete from gdap_private.maintenance_plans where created_at<now()-interval '1 day';
 insert into gdap_private.maintenance_plans(actor,session_hash,fingerprint) values(actor.subject,token_hash_input,gdap_private.maintenance_fingerprint()) returning id into plan_uuid;
 return jsonb_build_object('plan',plan_uuid,'expiresAt',extract(epoch from now()+interval '10 minutes')*1000,'actions',actions,'retireObsolete',0,'notice','Mengaktifkan hanya dua jadwal Supabase yang ditampilkan. Jadwal GAS dan data produksi lama tidak diubah.');
end;
$$;
create function public.gdap_maintenance_apply(token_hash_input text,plan_input uuid,confirm_input text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor gdap_private.accounts; plan gdap_private.maintenance_plans; cfg jsonb;
begin
 actor:=gdap_private.backup_admin(token_hash_input);
 select * into plan from gdap_private.maintenance_plans where id=plan_input for update;
 if confirm_input is distinct from 'AMANKAN JADWAL' or plan.id is null or plan.actor<>actor.subject or plan.session_hash<>token_hash_input or plan.used_at is not null or plan.created_at<now()-interval '10 minutes' then raise exception 'Pratinjau tidak berlaku.' using errcode='42501';end if;
 if plan.fingerprint<>gdap_private.maintenance_fingerprint() then raise exception 'Jadwal berubah. Buat pratinjau ulang.' using errcode='40001';end if;
 update gdap_private.maintenance_plans set used_at=now() where id=plan.id;
 select value into cfg from gdap_private.configuration where key='maintenance_config' for update;
 perform cron.alter_job((cfg->>'backupJobId')::bigint,active:=true);perform cron.alter_job((cfg->>'attendanceJobId')::bigint,active:=true);
 insert into gdap_private.business_changes(actor,method,previous_tables) values(actor.subject,'applyMaintenanceSecurity',jsonb_build_object('cronFingerprint',plan.fingerprint));
 return public.gdap_maintenance_status(token_hash_input);
end;
$$;
revoke all on all functions in schema gdap_private from public,anon,authenticated;
revoke all on function public.gdap_attendance_maintenance_context(text,text),public.gdap_attendance_maintenance_commit(text,text,uuid,jsonb,jsonb,jsonb,integer,text),public.gdap_maintenance_status(text),public.gdap_maintenance_preview(text),public.gdap_maintenance_apply(text,uuid,text) from public,anon,authenticated;
grant execute on function public.gdap_attendance_maintenance_context(text,text),public.gdap_attendance_maintenance_commit(text,text,uuid,jsonb,jsonb,jsonb,integer,text),public.gdap_maintenance_status(text),public.gdap_maintenance_preview(text),public.gdap_maintenance_apply(text,uuid,text) to service_role;
commit;
