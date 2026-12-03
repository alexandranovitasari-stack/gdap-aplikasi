begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('gdap-backups','gdap-backups',false,33554432,array['application/octet-stream']);
create table gdap_private.backup_runs (
 id uuid primary key default gen_random_uuid(),
 actor uuid not null references gdap_private.accounts(subject),
 kind text not null default 'manual' check(kind in ('manual','daily')),
 state text not null default 'running' check(state in ('running','verified','failed','deleted')),
 object_path text not null unique,
 key_id uuid not null,
 plaintext_sha text not null check(plaintext_sha ~ '^[0-9a-f]{64}$'),
 ciphertext_sha text,
 byte_length integer,
 counts jsonb not null,
 created_at timestamptz not null default now(),
 finished_at timestamptz,
 error_code text
);
create index backup_runs_actor_idx on gdap_private.backup_runs(actor);
create index backup_runs_created_idx on gdap_private.backup_runs(created_at desc);
alter table gdap_private.backup_runs enable row level security;
revoke all on gdap_private.backup_runs from public,anon,authenticated;
do $$ declare key_uuid uuid; begin
 select vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),null,'GDAP AES-256-GCM backup recovery key') into key_uuid;
 insert into gdap_private.configuration(key,value) values('backup_config',jsonb_build_object('keyId',key_uuid,'scheduled',false,'retention',14));
end; $$;
create function gdap_private.backup_admin(token_hash_input text) returns gdap_private.accounts
language plpgsql stable security definer set search_path='' as $$
declare actor gdap_private.accounts;
begin
 perform gdap_private.require_server();actor:=gdap_private.session_account(token_hash_input);
 if actor.role_name<>'Administrator' then raise exception 'Backup hanya untuk Administrator.' using errcode='42501';end if;return actor;
end;
$$;
-- STABLE keeps every table read on the caller statement's single MVCC snapshot.
-- Sessions, GPS leases and login capabilities are deliberately not restorable.
create function gdap_private.backup_payload() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare tables jsonb:='{}'::jsonb; name text; rows_data jsonb; headers_data jsonb;
begin
 foreach name in array array['accounts','credentials','permissions','ipam','vlan','network_state','network_rows','areas','area_state','business_tables','business_rows','files','business_changes','network_changes','area_changes','integration_outbox'] loop
  execute format('select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),''[]''::jsonb) from gdap_private.%I t',name) into rows_data;
  tables:=tables||jsonb_build_object(name,rows_data);
 end loop;
 select coalesce(jsonb_agg(to_jsonb(c)),'[]'::jsonb) into rows_data from gdap_private.configuration c where key='role_policy';
 tables:=tables||jsonb_build_object('configuration',rows_data);
 -- Vault IDs are project-specific. Restore imports these tokens into NEW secrets.
 select coalesce(jsonb_agg((to_jsonb(l)-'secret_id')||jsonb_build_object('token',s.decrypted_secret)),'[]'::jsonb) into rows_data
 from gdap_private.sales_links l join vault.decrypted_secrets s on s.id=l.secret_id;
 tables:=tables||jsonb_build_object('sales_links',rows_data);
 select coalesce(jsonb_object_agg(sheet_key,headers),'{}'::jsonb) into headers_data
 from gdap_migration.sheet_snapshots where sheet_key in ('GIS_Titik_Node','GIS_Jalur_Kabel','GIS_Slot_PON','GIS_Matriks_Core');
 return jsonb_build_object('format','gdap-application-backup','version',1,'createdAt',now(),'timezone','Asia/Jakarta',
 'coverage',jsonb_build_object('applicationData',true,'accountHashes',true,'photoManifest',true,'photoBinary',false,'serverSource',false,'sessions',false),
 'tables',tables,'gisHeaders',headers_data);
end;
$$;
create function public.gdap_backup_start(token_hash_input text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor gdap_private.accounts; payload jsonb; payload_text text; digest_value text; key_uuid uuid; key_value text; run_uuid uuid:=gen_random_uuid(); path text; counts jsonb;
begin
 actor:=gdap_private.backup_admin(token_hash_input);
 -- Only backup requests serialize; ordinary operations and GPS take no such lock.
 perform pg_advisory_xact_lock(hashtextextended('gdap-application-backup',0));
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
 insert into gdap_private.backup_runs(id,actor,object_path,key_id,plaintext_sha,counts) values(run_uuid,actor.subject,path,key_uuid,digest_value,counts);
 return jsonb_build_object('id',run_uuid,'path',path,'keyId',key_uuid,'key',key_value,'payloadText',payload_text,'sha256',digest_value,'counts',counts);
end;
$$;
create function public.gdap_backup_finish(token_hash_input text,id_input uuid,ciphertext_sha_input text default null,bytes_input integer default null,error_input text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor gdap_private.accounts; entry gdap_private.backup_runs;
begin
 actor:=gdap_private.backup_admin(token_hash_input);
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
create function public.gdap_backup_list(token_hash_input text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform gdap_private.backup_admin(token_hash_input);
 return coalesce((select jsonb_agg(jsonb_build_object('id',id,'kind',kind,'state',state,'createdAt',created_at,'finishedAt',finished_at,'bytes',byte_length,'sha256',plaintext_sha,'counts',counts,'error',error_code) order by created_at desc)
 from (select * from gdap_private.backup_runs order by created_at desc limit 30) r),'[]'::jsonb);
end;
$$;
create function public.gdap_backup_object(token_hash_input text,id_input uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare entry gdap_private.backup_runs;
begin
 perform gdap_private.backup_admin(token_hash_input);select * into entry from gdap_private.backup_runs where id=id_input and state='verified';
 if entry.id is null then raise exception 'Backup belum tersedia.';end if;
 return jsonb_build_object('path',entry.object_path,'sha256',entry.ciphertext_sha,'keyId',entry.key_id);
end;
$$;
create function public.gdap_backup_recovery_key(token_hash_input text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor gdap_private.accounts; key_uuid uuid; key_value text;
begin
 actor:=gdap_private.backup_admin(token_hash_input);
 select (value->>'keyId')::uuid into key_uuid from gdap_private.configuration where key='backup_config';
 select decrypted_secret into key_value from vault.decrypted_secrets where id=key_uuid;
 insert into gdap_private.business_changes(actor,method,previous_tables) values(actor.subject,'downloadBackupRecoveryKey',jsonb_build_object('keyId',key_uuid));
 return jsonb_build_object('format','gdap-backup-recovery-key','version',1,'keyId',key_uuid,'key',key_value);
end;
$$;
revoke all on function gdap_private.backup_admin(text),gdap_private.backup_payload(),public.gdap_backup_start(text),public.gdap_backup_finish(text,uuid,text,integer,text),public.gdap_backup_list(text),public.gdap_backup_object(text,uuid),public.gdap_backup_recovery_key(text) from public,anon,authenticated;
grant execute on function public.gdap_backup_start(text),public.gdap_backup_finish(text,uuid,text,integer,text),public.gdap_backup_list(text),public.gdap_backup_object(text,uuid),public.gdap_backup_recovery_key(text) to service_role;
commit;
