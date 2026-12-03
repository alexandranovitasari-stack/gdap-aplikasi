begin;
-- Metadata lives in the existing row store and is covered by existing backups.
create function public.gdap_work_order_start(token_hash_input text,id_input text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare account gdap_private.accounts; source_name text; row_number integer; headers_data jsonb; row_data jsonb;
 status_index integer; team_index integer; start_index integer; actor_index integer; old_status text; started text; starter text;
 before_data jsonb; change_id uuid;
begin
 perform gdap_private.require_server();account:=gdap_private.session_account(token_hash_input);
 perform set_config('request.jwt.claim.sub',account.subject::text,true);
 perform gdap_private.require_permission('tugas','lihat');perform gdap_private.require_permission('tugas','edit');
 if id_input is null or btrim(id_input)='' or length(id_input)>150 then raise exception 'ID WO tidak valid.' using errcode='22023';end if;
 select b.table_name,b.ordinal into source_name,row_number from gdap_private.business_rows b where b.table_name in ('WorkOrders','WO_Proyek') and coalesce(btrim(b.data->>0),'')<>'' and lower(btrim(b.data->>0))=lower(btrim(id_input));
 if not found then raise exception 'WO tidak ditemukan.' using errcode='22023';end if;
 -- Coordinate with all other workbook writers, then re-read under the lock.
 select t.headers into headers_data from gdap_private.business_tables t where t.name=source_name for update;
 select b.data into row_data from gdap_private.business_rows b where b.table_name=source_name and b.ordinal=row_number and lower(btrim(b.data->>0))=lower(btrim(id_input)) for update;
 if not found then raise exception 'WO berubah. Muat ulang.' using errcode='40001';end if;
 select n-1 into status_index from jsonb_array_elements_text(headers_data) with ordinality h(v,n) where v='Status_Pengerjaan';
 select n-1 into team_index from jsonb_array_elements_text(headers_data) with ordinality h(v,n) where v=case when source_name='WO_Proyek' then 'Tim_Teknisi' else 'Nama_Teknisi' end;
 if status_index is null or team_index is null then raise exception 'Struktur WO belum siap.' using errcode='22023';end if;
 if not exists(select 1 from regexp_split_to_table(coalesce(row_data->>team_index,''),'\s*,\s*') member where lower(btrim(member))=lower(btrim(account.display_name)) and btrim(member)<>'') then raise exception 'WO bukan penugasan Anda.' using errcode='42501';end if;
 old_status:=upper(btrim(coalesce(nullif(row_data->>status_index,''),'Baru')));
 if old_status not in ('BARU','DARURAT','PROSES','DIKERJAKAN','IN PROGRESS') then raise exception 'Status WO tidak bisa dimulai.' using errcode='22023';end if;
 select n-1 into start_index from jsonb_array_elements_text(headers_data) with ordinality h(v,n) where v='Waktu_Mulai';
 select n-1 into actor_index from jsonb_array_elements_text(headers_data) with ordinality h(v,n) where v='Dimulai_Oleh';
 started:=nullif(btrim(row_data->>start_index),'');starter:=nullif(row_data->>actor_index,'');
 if started is not null and old_status in ('PROSES','DIKERJAKAN','IN PROGRESS') then
  return jsonb_build_object('id',row_data->>0,'status',row_data->>status_index,'startedAt',started,'startedBy',starter,'alreadyStarted',true);
 end if;
 before_data:=jsonb_build_object(source_name,gdap_private.business_read(source_name));
 if start_index is null then start_index:=jsonb_array_length(headers_data);headers_data:=headers_data||jsonb_build_array('Waktu_Mulai');end if;
 if actor_index is null then actor_index:=jsonb_array_length(headers_data);headers_data:=headers_data||jsonb_build_array('Dimulai_Oleh');end if;
 while jsonb_array_length(row_data)<jsonb_array_length(headers_data) loop row_data:=row_data||jsonb_build_array(''::text);end loop;
 if started is null then
  started:=to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');starter:=account.display_name;
  row_data:=jsonb_set(jsonb_set(row_data,array[start_index::text],to_jsonb(started)),array[actor_index::text],to_jsonb(starter));
 end if;
 row_data:=jsonb_set(row_data,array[status_index::text],to_jsonb('Proses'::text));
 update gdap_private.business_rows set data=row_data where table_name=source_name and ordinal=row_number;
 update gdap_private.business_tables set headers=headers_data,revision=gen_random_uuid() where name=source_name;
 insert into gdap_private.business_changes(actor,method,previous_tables) values(account.subject,'startWorkOrder',before_data) returning id into change_id;
 return jsonb_build_object('id',row_data->>0,'status','Proses','startedAt',started,'startedBy',starter,'alreadyStarted',false);
end $$;
revoke all on function public.gdap_work_order_start(text,text) from public,anon,authenticated;
grant execute on function public.gdap_work_order_start(text,text) to service_role;

create or replace function gdap_private.wo_record(headers jsonb,source jsonb,project boolean,width integer) returns jsonb language plpgsql immutable set search_path='' as $$
declare r jsonb; output jsonb:='{}'; i integer; team text;
begin
 select jsonb_agg(gdap_private.wo_value(source->i) order by i) into r from generate_series(0,greatest(width,jsonb_array_length(headers))-1) i;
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
  if headers->>i in ('Waktu_Mulai','Dimulai_Oleh') then output:=output||jsonb_build_object(headers->>i,coalesce(r->i,'""'::jsonb));end if;
 end loop;return output;
end $$;

commit;
