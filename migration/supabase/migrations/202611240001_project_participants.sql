begin;
create or replace function gdap_private.wo_record(headers jsonb,source jsonb,project boolean,width integer) returns jsonb language plpgsql immutable set search_path='' as $$
declare r jsonb; output jsonb:='{}'; i integer; team text;
begin
 select jsonb_agg(gdap_private.wo_value(source->series.n) order by series.n) into r from generate_series(0,greatest(width,jsonb_array_length(headers))-1) as series(n);
 if not project then
  for i in 0..greatest(jsonb_array_length(headers),width)-1 loop
   output:=output||jsonb_build_object(coalesce(headers->>i,''),coalesce(r->i,'""'::jsonb));
  end loop;return output;
 end if;
 team:=btrim(gdap_private.wo_text(r->7));if lower(team) in ('bebas','-') then team:='';end if;
 output:=jsonb_build_object('ID_WO',r->0,'Tanggal_Dibuat',r->1,'Nama_Pelanggan',r->2,'Wilayah',r->3,'Alamat',r->4,'No_ODP',r->5,'Jenis_Masalah',r->6,'Nama_Teknisi',team,
 'Keterangan_Admin',r->8,'Catatan_Tugas',case when gdap_private.wo_truth(r->8) then r->8 else '""'::jsonb end,
 'Bukti_Foto_Pekerjaan',case when gdap_private.wo_truth(r->9) then r->9 else '""'::jsonb end,
 'Status_Pengerjaan',case when gdap_private.wo_truth(r->10) then r->10 else '"Baru"'::jsonb end,
 'Waktu_Selesai',case when gdap_private.wo_truth(r->11) then r->11 else '""'::jsonb end,
 'Material_Digunakan',case when gdap_private.wo_truth(r->12) then r->12 else '""'::jsonb end,
 'Koordinat_Aktual',case when gdap_private.wo_truth(r->13) then r->13 else '""'::jsonb end,
 'No_WhatsApp',case when gdap_private.wo_truth(r->14) then r->14 else '""'::jsonb end,
 'Koordinat_Awal',case when gdap_private.wo_truth(r->15) then r->15 else '""'::jsonb end,'Paket_Layanan','Infrastruktur','Tipe_Tiket','PROYEK');
 for i in 0..jsonb_array_length(headers)-1 loop
  if headers->>i in ('Waktu_Mulai','Dimulai_Oleh','Waktu_Dilanjutkan','Dilanjutkan_Oleh','Tim_Pelaksana') then output:=output||jsonb_build_object(headers->>i,coalesce(r->i,'""'::jsonb));end if;
 end loop;return output;
end $$;
commit;
