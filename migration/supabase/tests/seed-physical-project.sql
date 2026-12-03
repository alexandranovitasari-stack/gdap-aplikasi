begin;
lock table gdap_private.business_tables,gdap_private.business_rows in share row exclusive mode;
do $$ declare actor_id uuid; begin
 select subject into strict actor_id from gdap_private.accounts where display_name='Zainul' and active and role_name='Teknisi';
 if exists(select 1 from gdap_private.business_rows where data->>0='PRJ-UJI-HP-20261122') then raise exception 'Physical project fixture already exists';end if;
 insert into gdap_private.configuration(key,value) values('physical_project_checkpoint_20261122',jsonb_build_object(
  'actor',actor_id,'saved',gdap_private.business_read('WO_Proyek'),
  'filesBefore',(select coalesce(jsonb_agg(id),'[]'::jsonb) from gdap_private.files),
  'changesBefore',(select coalesce(jsonb_agg(id),'[]'::jsonb) from gdap_private.business_changes),
  'requestsBefore',(select coalesce(jsonb_agg(request_id),'[]'::jsonb) from gdap_private.wo_requests where actor=actor_id),
  'createdAt',now()));
 insert into gdap_private.business_rows(table_name,ordinal,data)
 values('WO_Proyek',(select coalesce(max(ordinal),0)+1 from gdap_private.business_rows where table_name='WO_Proyek'),
  jsonb_build_array('PRJ-UJI-HP-20261122',to_char(now() at time zone 'Asia/Jakarta','DD/MM/YYYY HH24:MI:SS'),
  'UJI HP - Foto Laporan Proyek','SIMULASI','Lokasi uji sendiri','SIMULASI','Pengujian Migrasi','Zainul',
  'Data uji kandidat. Ambil foto benda biasa tanpa dokumen pribadi. Tulis Uji foto HP, pilih Pending, dan simpan. Akan dibersihkan setelah verifikasi.',
  '','Baru','','','','',''));
 update gdap_private.business_tables set revision=gen_random_uuid() where name='WO_Proyek';
end $$;
commit;
select data->>0 as id,data->>2 as title,data->>7 as assigned_to from gdap_private.business_rows where table_name='WO_Proyek' and data->>0='PRJ-UJI-HP-20261122';
