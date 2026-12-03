begin;
do $$
declare target_subject uuid; headers_data jsonb; new_row jsonb:='[]'::jsonb; fields jsonb; field_name text; fixture_id text:='WO-UJI-FOTO-ULANG-20261124'; original_rows jsonb;
begin
 select subject into strict target_subject from gdap_private.accounts where display_name='Zainul' and role_name='Teknisi' and active;
 select headers into headers_data from gdap_private.business_tables where name='WorkOrders' for update;
 if exists(select 1 from gdap_private.business_rows where table_name='WorkOrders' and lower(btrim(data->>0))=lower(fixture_id)) then raise exception 'Fixture already exists; inspect instead of duplicating';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',data->>0,'digest',encode(sha256(convert_to(data::text,'UTF8')),'hex')) order by ordinal),'[]'::jsonb) into original_rows from gdap_private.business_rows where table_name='WorkOrders';
 insert into gdap_private.configuration(key,value) values('retail_photo_retry_hp_20261124',jsonb_build_object('id',fixture_id,'assignedSubject',target_subject,'createdAt',clock_timestamp(),'state','prepared','originalRows',original_rows));
 fields:=jsonb_build_object('ID_WO',fixture_id,'Tanggal_Dibuat',to_char(clock_timestamp() at time zone 'Asia/Jakarta','DD/MM/YYYY HH24:MI:SS'),'Nama_Pelanggan','UJI FOTO KIRIM ULANG - 24 NOVEMBER','No_WhatsApp','0000000000','Alamat','DATA UJI - lokasi pengujian sendiri','Jenis_Masalah','Pengujian aplikasi','Keterangan_Admin','WO KHUSUS UJI FOTO. Setelah muat ulang aplikasi saat online, tekan Mulai dan buka laporan. Pilih Selesai; isi GPS, redaman -20, catatan Uji foto kirim ulang HP, material uji jumlah 1 dan satu foto benda biasa. Matikan internet sebelum Kirim. Setelah pesan gagal koneksi, aktifkan internet lalu kirim lagi TANPA memilih ulang foto atau memuat ulang formulir. Jangan menghubungi nomor pelanggan.','Status_Pengerjaan','Baru','Nama_Teknisi','Zainul','Kuota_Teknisi',1);
 for field_name in select jsonb_array_elements_text(headers_data) loop new_row:=new_row||jsonb_build_array(coalesce(fields->field_name,'""'::jsonb));end loop;
 insert into gdap_private.business_rows(table_name,ordinal,data) values('WorkOrders',(select coalesce(max(ordinal),0)+1 from gdap_private.business_rows where table_name='WorkOrders'),new_row);
 update gdap_private.business_tables set revision=gen_random_uuid() where name='WorkOrders';
end $$;
commit;
select 'Prepared WO-UJI-FOTO-ULANG-20261124; attendance and existing work orders unchanged' as result;


