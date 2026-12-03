begin;
lock table gdap_private.business_tables,gdap_private.business_rows in share row exclusive mode;
do $$ declare actor_id uuid; headers jsonb; row_data jsonb:='[]'::jsonb; name text; fields jsonb; begin
 select subject into strict actor_id from gdap_private.accounts where display_name='Zainul' and active and role_name='Teknisi';
 if exists(select 1 from gdap_private.business_rows where data->>0='WO-UJI-HP-20261122') then raise exception 'Physical retail fixture exists';end if;
 insert into gdap_private.configuration(key,value) values('physical_retail_checkpoint_20261122',jsonb_build_object('actor',actor_id,'saved',gdap_private.business_read('WorkOrders'),'filesBefore',(select coalesce(jsonb_agg(id),'[]'::jsonb) from gdap_private.files),'changesBefore',(select coalesce(jsonb_agg(id),'[]'::jsonb) from gdap_private.business_changes),'requestsBefore',(select coalesce(jsonb_agg(request_id),'[]'::jsonb) from gdap_private.wo_requests where actor=actor_id),'createdAt',now()));
 fields:=jsonb_build_object('ID_WO','WO-UJI-HP-20261122','Tanggal_Dibuat',to_char(now() at time zone 'Asia/Jakarta','DD/MM/YYYY HH24:MI:SS'),'Nama_Pelanggan','UJI HP - Laporan WO','No_WhatsApp','0000000000','Alamat','SIMULASI - lokasi uji sendiri','Jenis_Masalah','Pengujian Migrasi','Keterangan_Admin','Data uji kandidat. Gunakan foto benda biasa dan jangan hubungi nomor pelanggan.','Status_Pengerjaan','Proses','Nama_Teknisi','Zainul','Kuota_Teknisi',1);
 select t.headers into headers from gdap_private.business_tables t where t.name='WorkOrders';
 for name in select jsonb_array_elements_text(headers) loop row_data:=row_data||jsonb_build_array(coalesce(fields->name,'""'::jsonb));end loop;
 insert into gdap_private.business_rows(table_name,ordinal,data) values('WorkOrders',(select coalesce(max(ordinal),0)+1 from gdap_private.business_rows where table_name='WorkOrders'),row_data);
 update gdap_private.business_tables set revision=gen_random_uuid() where business_tables.name='WorkOrders';
end $$;
commit;
select 'WO-UJI-HP-20261122 assigned to Zainul; original rows checkpointed' as result;
