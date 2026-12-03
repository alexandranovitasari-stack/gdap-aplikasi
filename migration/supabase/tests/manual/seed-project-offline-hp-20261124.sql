begin;
do $$
declare target_subject uuid; headers_data jsonb; new_row jsonb:='[]'::jsonb; fields jsonb; field_name text; fixture_id text:='PRJ-UJI-OFFLINE-20261124'; original_rows jsonb;
begin
 select subject into strict target_subject from gdap_private.accounts where display_name='Zainul' and role_name='Teknisi' and active;
 select headers into headers_data from gdap_private.business_tables where name='WO_Proyek' for update;
 if exists(select 1 from gdap_private.business_rows where table_name='WO_Proyek' and lower(btrim(data->>0))=lower(fixture_id)) then raise exception 'Project fixture already exists; inspect rather than duplicate';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',data->>0,'digest',encode(sha256(convert_to(data::text,'UTF8')),'hex')) order by ordinal),'[]'::jsonb) into original_rows from gdap_private.business_rows where table_name='WO_Proyek';
 insert into gdap_private.configuration(key,value) values('project_offline_hp_20261124',jsonb_build_object('id',fixture_id,'assignedSubject',target_subject,'createdAt',clock_timestamp(),'state','prepared','originalRows',original_rows));
 fields:=jsonb_build_object('ID_Proyek',fixture_id,'Tanggal_Dibuat',to_char(clock_timestamp() at time zone 'Asia/Jakarta','DD/MM/YYYY HH24:MI:SS'),'Judul_Pekerjaan','UJI KONEKSI PUTUS - 24 NOVEMBER','Wilayah','AREA UJI','Lokasi_Kerja','DATA UJI - lokasi pengujian sendiri','Area_Terdampak','SIMULASI','Jenis_Pekerjaan','Pengujian aplikasi','Tim_Teknisi','Zainul','Catatan_Tugas','PROYEK KHUSUS UJI OFFLINE. Muat formulir saat online, isi catatan, GPS, material dan foto benda biasa. Matikan internet sebelum simpan. Jangan tutup atau muat ulang formulir. Aktifkan internet dan kirim ulang isian yang sama. Jangan menghubungi nomor pelanggan.','Status_Pengerjaan','Baru','No_WhatsApp','0000000000');
 for field_name in select jsonb_array_elements_text(headers_data) loop new_row:=new_row||jsonb_build_array(coalesce(fields->field_name,'""'::jsonb));end loop;
 insert into gdap_private.business_rows(table_name,ordinal,data) values('WO_Proyek',(select coalesce(max(ordinal),0)+1 from gdap_private.business_rows where table_name='WO_Proyek'),new_row);
 update gdap_private.business_tables set revision=gen_random_uuid() where name='WO_Proyek';
end $$;
commit;
select 'Prepared PRJ-UJI-OFFLINE-20261124; existing projects, permissions and attendance unchanged' as result;

