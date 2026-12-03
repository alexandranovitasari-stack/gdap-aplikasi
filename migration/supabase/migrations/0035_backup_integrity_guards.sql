begin;
create or replace function gdap_private.backup_payload() returns jsonb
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
 from gdap_migration.sheet_snapshots where sheet_key in ('GIS_Titik_Node','GIS_Jalur_Kabel','GIS_Slot_Modul','GIS_Matriks_Core');
 if not headers_data ?& array['GIS_Titik_Node','GIS_Jalur_Kabel','GIS_Slot_Modul','GIS_Matriks_Core'] then raise exception 'Skema GIS backup belum lengkap.';end if;
 return jsonb_build_object('format','gdap-application-backup','version',1,'createdAt',now(),'timezone','Asia/Jakarta',
 'coverage',jsonb_build_object('applicationData',true,'accountHashes',true,'photoManifest',true,'photoBinary',false,'serverSource',false,'sessions',false),
 'tables',tables,'gisHeaders',headers_data);
end;
$$;
create or replace function gdap_private.backup_finish(actor gdap_private.accounts,id_input uuid,ciphertext_sha_input text default null,bytes_input integer default null,error_input text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare entry gdap_private.backup_runs;
begin

 select * into entry from gdap_private.backup_runs where id=id_input for update;
 if entry.id is null or entry.actor<>actor.subject or entry.state<>'running' then raise exception 'Backup tidak sesuai sesi.' using errcode='42501';end if;
 if error_input is not null then
  update gdap_private.backup_runs set state='failed',error_code='UPLOAD_OR_VERIFY_FAILED',finished_at=now() where id=id_input;
 else
  if ciphertext_sha_input is null or ciphertext_sha_input !~ '^[0-9a-f]{64}$' or bytes_input is null or bytes_input not between 64 and 33554432
   or not exists(select 1 from storage.objects where bucket_id='gdap-backups' and name=entry.object_path)
  then raise exception 'Objek backup belum terverifikasi.';end if;
  update gdap_private.backup_runs set state='verified',ciphertext_sha=ciphertext_sha_input,byte_length=bytes_input,finished_at=now() where id=id_input;
 end if;
 return jsonb_build_object('ok',error_input is null);
end;
$$;
create or replace function public.gdap_attendance_maintenance_commit(token_hash_input text,clock_hash_input text,id_input uuid,expected_revisions jsonb,changes_input jsonb,effects_input jsonb,result_input integer,error_input text default null) returns jsonb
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
 if result_input>0 and not changes_input?'Absensi' then raise exception 'Perubahan absensi diperlukan.';end if;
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
commit;
