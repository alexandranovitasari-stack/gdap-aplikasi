begin;
create or replace function public.gdap_operational_context(token_hash_input text,method_input text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare account gdap_private.accounts; permissions jsonb; module_name text; required_tables text[]; table_name text; tables jsonb:='{}'::jsonb; source_headers jsonb; rows_data jsonb; policy jsonb;
begin
 perform gdap_private.require_server();account:=gdap_private.session_account(token_hash_input);
 perform set_config('request.jwt.claim.sub',account.subject::text,true);
 permissions:=gdap_private.effective_permissions(account.subject);
 module_name:=case
 when method_input in ('getDashboardData','getRekapHarian') then 'dashboard'
 when method_input in ('getWorkOrders','getWorkOrderPage','getWorkOrderDetail','getRiwayatPelanggan') then 'tiket'
 when method_input='getWorkOrderById' then 'proyek'
 when method_input='getRiwayatPekerjaanTeknisi' then 'tugas'
 when method_input='getOpticalWorkspace' then 'jaringan'
 when method_input='getUsersListFull' then 'akun'
 when method_input='getPendingLembur' then 'lembur'
 when method_input in ('getJadwalKehadiranKaryawan','getPusatJadwal','getJadwalMingguanKaryawan','getAturanOperasional') then 'jadwal'
 when method_input='cekStatusAbsenHariIni' then 'absensi'
 when method_input='getPengaturanSistem' then 'pengaturan'
 when method_input in ('getSalesPSB','getDaftarPelanggan') then 'pelanggan'
 when method_input in ('getSesiAkses','getIdentitasPerusahaan','getAturanAbsensi','getUsersListForDropdown','getAppUrl','getScriptAppUrl','getJadwalAbsensiSaya') then null
 else 'DENY' end;
 if module_name='DENY' then raise exception 'Metode baca tidak diizinkan.' using errcode='42501';end if;
 if method_input in ('getWorkOrders','getWorkOrderById','getRiwayatPelanggan') and permissions->'tugas'->'lihat'='true'::jsonb then null;
 elsif module_name is not null then perform gdap_private.require_permission(module_name,'lihat');end if;
 if method_input='getUsersListForDropdown' and not exists(select 1 from gdap_private.permissions where subject=account.subject and module in ('tiket','proyek','tugas') and action='lihat') then raise exception 'Akses daftar tim ditolak.' using errcode='42501';end if;
 if method_input='getPengaturanSistem' and account.role_name<>'Administrator' then raise exception 'Administrator diperlukan.' using errcode='42501';end if;
 required_tables:=case
 when method_input='getJadwalAbsensiSaya' then array['Data_Settings','Data_Tim_Jadwal','Data_Jadwal_Karyawan','Absensi']
 when method_input='getOpticalWorkspace' then array['OSS_OpticalWorkspace']
 when method_input='getDashboardData' then array['Data_Settings','WorkOrders','WO_Proyek','Absensi','Data_PSB']
 when method_input='getSesiAkses' then array['Data_Sales_PSB']
 when method_input='getRekapHarian' then array['WorkOrders']
 when method_input in ('getWorkOrders','getWorkOrderPage','getWorkOrderDetail','getRiwayatPelanggan','getWorkOrderById','getRiwayatPekerjaanTeknisi') then array['WorkOrders','WO_Proyek','Data_Settings']
 when method_input in ('getJadwalKehadiranKaryawan','getPusatJadwal','getJadwalMingguanKaryawan','getAturanOperasional','getAturanAbsensi') then array['Data_Settings','Data_Tim_Jadwal','Data_Jadwal_Karyawan','Absensi']
 when method_input in ('getPendingLembur','cekStatusAbsenHariIni') then array['Absensi']
 when method_input in ('getSalesPSB','getDaftarPelanggan') then array['Data_PSB','Data_Sales_PSB','WorkOrders']
 when method_input in ('getPengaturanSistem','getIdentitasPerusahaan') then array['Data_Settings']
 else array[]::text[] end;
 foreach table_name in array required_tables loop
  tables:=tables||jsonb_build_object(table_name,gdap_private.business_read(table_name));
 end loop;
 select jsonb_agg(jsonb_build_array(coalesce(a.original_asset->>'usernameOriginal',a.username),'',a.display_name,a.role_name,case when a.sales_utama then 'Ya' else 'Tidak' end) order by coalesce((a.original_asset->>'sourceRow')::integer,2147483647),a.username) into rows_data from gdap_private.accounts a where active;
 tables:=tables||jsonb_build_object('Users',jsonb_build_object('headers',jsonb_build_array('Username','Password','Nama','Role','Sales Utama Aktif'),'rows',coalesce(rows_data,'[]'::jsonb)));
 if method_input='getDashboardData' then
  foreach table_name in array array['GIS_Titik_Node','GIS_Jalur_Kabel'] loop
   select headers into source_headers from gdap_migration.sheet_snapshots where sheet_key=table_name limit 1;
   select jsonb_agg((select jsonb_agg(coalesce(n.data->h.key,'""'::jsonb) order by h.ordinality) from jsonb_array_elements_text(source_headers) with ordinality h(key,ordinality)) order by n.ordinal) into rows_data from gdap_private.network_rows n where kind=case table_name when 'GIS_Titik_Node' then 'nodes' else 'kabel' end;
   tables:=tables||jsonb_build_object(table_name,jsonb_build_object('headers',source_headers,'rows',coalesce(rows_data,'[]'::jsonb)));
  end loop;
 end if;
 select value into policy from gdap_private.configuration where key='role_policy';
 return jsonb_build_object('actor',jsonb_build_object('username',account.username,'nama',account.display_name,'role',account.role_name,'salesUtama',account.sales_utama),'permissions',permissions,'rolePolicy',policy,'tables',tables);
end;
$$;


commit;
