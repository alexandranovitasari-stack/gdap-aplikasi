create or replace function public.gdap_work_order_timeline(token_hash_input text,id_input text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare account gdap_private.accounts; source_name text; row_data jsonb; headers_data jsonb; record_data jsonb; allowed boolean; events_data jsonb; total_count integer; as_of_time timestamptz:=clock_timestamp();
begin
 perform gdap_private.require_server();account:=gdap_private.session_account(token_hash_input);
 if id_input is null or btrim(id_input)='' or length(id_input)>150 then raise exception 'ID WO tidak valid.' using errcode='22023';end if;
 select b.table_name,b.data,t.headers into source_name,row_data,headers_data from gdap_private.business_rows b join gdap_private.business_tables t on t.name=b.table_name where b.table_name in ('WorkOrders','WO_Proyek') and coalesce(btrim(b.data->>0),'')<>'' and lower(btrim(b.data->>0))=lower(btrim(id_input));
 if not found then raise exception 'WO tidak ditemukan.' using errcode='22023';end if;
 record_data:=gdap_private.wo_record(headers_data,row_data,source_name='WO_Proyek',jsonb_array_length(headers_data));
 if account.role_name='Administrator' then
  select exists(select 1 from gdap_private.permissions where subject=account.subject and module=case when source_name='WO_Proyek' then 'proyek' else 'tiket' end and action='lihat') into allowed;
 else
  select exists(select 1 from gdap_private.permissions where subject=account.subject and action='lihat' and (module='tugas' or source_name='WO_Proyek' and module='proyek')) and exists(select 1 from regexp_split_to_table(coalesce(record_data->>'Nama_Teknisi',''),'\s*,\s*') member where btrim(member)<>'' and lower(btrim(member))=lower(btrim(account.display_name))) into allowed;
 end if;
 if not allowed then raise exception 'Riwayat WO tidak tersedia untuk akun ini.' using errcode='42501';end if;
 select count(*) into total_count from gdap_private.wo_events where source_table=source_name and wo_key=lower(btrim(id_input));
 select coalesce(jsonb_agg(jsonb_build_object('step',step,'at',happened_at,'kind',kind,'from',from_status,'to',to_status,'actor',actor_name,'team',team,'note',note) order by step),'[]'::jsonb) into events_data from (select * from gdap_private.wo_events where source_table=source_name and wo_key=lower(btrim(id_input)) order by step desc limit 100) latest;
 return jsonb_build_object('id',row_data->>0,'status',record_data->>'Status_Pengerjaan','events',events_data,'totalEvents',total_count,'truncated',total_count>100,'recordedStart',coalesce(record_data->>'Waktu_Mulai',''),'recordedFinish',coalesce(record_data->>'Waktu_Selesai',''),'duration',gdap_private.wo_duration(source_name,lower(btrim(id_input)),record_data->>'Status_Pengerjaan',as_of_time));
end $$;
