with task as (
 select gdap_private.wo_record(t.headers,r.data,false,jsonb_array_length(t.headers)) as record_data
 from gdap_private.business_rows r join gdap_private.business_tables t on t.name=r.table_name
 where r.table_name='WorkOrders' and r.data->>0='WO-UJI-ALUR-20261124'
), history as (
 select coalesce(jsonb_agg(jsonb_build_object('kind',kind,'at',happened_at,'from',from_status,'to',to_status,'actor',actor_name) order by step),'[]'::jsonb) as events
 from gdap_private.wo_events where source_table='WorkOrders' and wo_key='wo-uji-alur-20261124'
)
select jsonb_build_object('id',record_data->>'ID_WO','status',record_data->>'Status_Pengerjaan','startedAt',record_data->>'Waktu_Mulai','resumedAt',record_data->>'Waktu_Dilanjutkan','completedAt',record_data->>'Waktu_Selesai','hasPhoto',coalesce(record_data->>'Bukti_Foto_Pekerjaan','') like '%gdap-file:%','hasGps',coalesce(record_data->>'Lokasi_Aktual_GPS','')<>'','events',history.events,'duration',gdap_private.wo_duration('WorkOrders','wo-uji-alur-20261124',record_data->>'Status_Pengerjaan',clock_timestamp())) as test_result from task cross join history;
