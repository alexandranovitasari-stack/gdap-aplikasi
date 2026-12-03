begin;
create table gdap_private.wo_events (
 id uuid primary key default gen_random_uuid(),
 change_id uuid not null references gdap_private.business_changes(id) on delete cascade,
 source_table text not null check(source_table in ('WorkOrders','WO_Proyek')),
 wo_key text not null check(length(wo_key) between 1 and 150),
 wo_id text not null,
 step bigint not null check(step>0),
 happened_at timestamptz not null default clock_timestamp(),
 kind text not null check(kind in ('created','assigned','started','pending','resumed','completed','cancelled','reopened','report_updated','status_changed','deleted')),
 from_status text not null,to_status text not null,
 actor_name text not null,team text not null,note text not null,
 unique(source_table,wo_key,step),unique(change_id,source_table,wo_key)
);
create index wo_events_change_idx on gdap_private.wo_events(change_id);
alter table gdap_private.wo_events enable row level security;
revoke all on gdap_private.wo_events from public,anon,authenticated;

create function gdap_private.wo_timeline_state(value text) returns text language sql immutable set search_path='' as $$
 select case upper(btrim(coalesce(value,''))) when 'DIKERJAKAN' then 'PROSES' when 'IN PROGRESS' then 'PROSES' when 'CLOSED' then 'SELESAI' else upper(btrim(coalesce(value,''))) end;
$$;

create function gdap_private.capture_wo_timeline() returns trigger language plpgsql security definer set search_path='' as $$
declare source_name text; previous_map jsonb; current_map jsonb; old_raw jsonb; new_raw jsonb; old_record jsonb; new_record jsonb; old_headers jsonb; current_headers jsonb; pair record; old_state text; new_state text; event_kind text; event_note text; actor_label text; next_step bigint;
begin
 -- Only authenticated application transactions emit events. Archive import is
 -- not a new transition, and historic audit rows are never backdated as facts.
 if auth.uid() is distinct from new.actor or new.method not in ('createTicket','simpanWOProyek','updateTicket','updateTicketProyek','deleteTicket','deleteTicketProyek','closeTicket','updateLaporanProyek','claimTicket','eksekusiLemparBursa','startWorkOrder','resumeWorkOrder') then return new;end if;
 select display_name into actor_label from gdap_private.accounts where subject=new.actor;
 foreach source_name in array array['WorkOrders','WO_Proyek'] loop
  if not new.previous_tables ? source_name then continue;end if;
  old_headers:=new.previous_tables#>array[source_name,'headers'];
  select headers into current_headers from gdap_private.business_tables where name=source_name;
  select coalesce(jsonb_object_agg(lower(btrim(r->>0)),r),'{}'::jsonb) into previous_map from jsonb_array_elements(coalesce(new.previous_tables#>array[source_name,'rows'],'[]'::jsonb)) r where coalesce(btrim(r->>0),'')<>'';
  select coalesce(jsonb_object_agg(lower(btrim(data->>0)),data),'{}'::jsonb) into current_map from gdap_private.business_rows where table_name=source_name and coalesce(btrim(data->>0),'')<>'';
  for pair in select key from jsonb_each(previous_map||current_map) loop
   old_raw:=previous_map->pair.key;new_raw:=current_map->pair.key;
   if old_raw is not distinct from new_raw then continue;end if;
   old_record:=case when old_raw is null then '{}'::jsonb else gdap_private.wo_record(old_headers,old_raw,source_name='WO_Proyek',jsonb_array_length(old_headers)) end;
   new_record:=case when new_raw is null then '{}'::jsonb else gdap_private.wo_record(current_headers,new_raw,source_name='WO_Proyek',jsonb_array_length(current_headers)) end;
   old_state:=gdap_private.wo_timeline_state(old_record->>'Status_Pengerjaan');new_state:=gdap_private.wo_timeline_state(new_record->>'Status_Pengerjaan');
   if new_raw is null then event_kind:='deleted';new_state:='DELETED';
   elsif old_raw is null then event_kind:='created';
   elsif new.method='startWorkOrder' and nullif(new_record->>'Waktu_Mulai','') is not null and coalesce(new_record->>'Waktu_Mulai','')<>coalesce(old_record->>'Waktu_Mulai','') then event_kind:='started';
   elsif old_state<>new_state then
    event_kind:=case when new_state='PENDING' then 'pending' when new_state='SELESAI' then 'completed' when new_state='BATAL' then 'cancelled' when new_state='PROSES' and old_state='PENDING' and new.method='resumeWorkOrder' then 'resumed' when old_state in ('SELESAI','BATAL') then 'reopened' else 'status_changed' end;
   elsif coalesce(old_record->>'Nama_Teknisi','')<>coalesce(new_record->>'Nama_Teknisi','') then event_kind:='assigned';
   elsif new.method in ('closeTicket','updateLaporanProyek') and old_record is distinct from new_record then event_kind:='report_updated';
   else continue;end if;
   event_note:=left(coalesce(new_record->>'Catatan_Laporan',new_record->>'Catatan_Tugas',old_record->>'Catatan_Laporan',old_record->>'Catatan_Tugas',''),4000);
   select coalesce(max(step),0)+1 into next_step from gdap_private.wo_events where source_table=source_name and wo_key=pair.key;
   insert into gdap_private.wo_events(change_id,source_table,wo_key,wo_id,step,kind,from_status,to_status,actor_name,team,note)
   values(new.id,source_name,pair.key,coalesce(new_raw->>0,old_raw->>0),next_step,event_kind,old_state,new_state,coalesce(actor_label,''),coalesce(new_record->>'Nama_Teknisi',old_record->>'Nama_Teknisi',''),event_note)
   on conflict(change_id,source_table,wo_key) do nothing;
  end loop;
 end loop;
 return new;
end $$;
create trigger capture_wo_timeline after insert on gdap_private.business_changes for each row execute function gdap_private.capture_wo_timeline();

create function gdap_private.wo_duration(source_input text,key_input text,status_input text,as_of_input timestamptz) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare event gdap_private.wo_events; first_start timestamptz; previous_time timestamptz; stop_time timestamptz; previous_state text; complete boolean:=true; active_seconds numeric:=0; pending_seconds numeric:=0; elapsed numeric; delta numeric; last_step bigint;
begin
 for event in select * from gdap_private.wo_events where source_table=source_input and wo_key=key_input order by step loop
  if first_start is null then
   if event.kind<>'started' then continue;end if;
   first_start:=event.happened_at;previous_time:=event.happened_at;previous_state:=event.to_status;last_step:=event.step;
   if event.to_status<>'PROSES' then complete:=false;end if;continue;
  end if;
  delta:=extract(epoch from event.happened_at-previous_time);
  if delta<0 or event.from_status<>previous_state or event.step<>last_step+1 then complete:=false;end if;
  if previous_state='PROSES' then active_seconds:=active_seconds+greatest(0,delta);
  elsif previous_state='PENDING' then pending_seconds:=pending_seconds+greatest(0,delta);
  elsif previous_state not in ('SELESAI','BATAL') then complete:=false;end if;
  -- Reopening after completion requires a new measurement model; do not
  -- silently count its closed interval as active or pending time.
  if previous_state in ('SELESAI','BATAL') and event.to_status not in ('SELESAI','BATAL') then complete:=false;end if;
  previous_state:=event.to_status;previous_time:=event.happened_at;last_step:=event.step;
 end loop;
 if first_start is null then return jsonb_build_object('complete',false,'reason','NO_RECORDED_START','activeSeconds',null,'pendingSeconds',null,'elapsedSeconds',null,'asOf',as_of_input);end if;
 if previous_state<>gdap_private.wo_timeline_state(status_input) or previous_time>as_of_input then complete:=false;end if;
 if previous_state in ('SELESAI','BATAL') then
  -- Later corrections of a closed report do not extend its elapsed duration.
  select min(happened_at) into stop_time from gdap_private.wo_events where source_table=source_input and wo_key=key_input and step>=(select min(step) from gdap_private.wo_events where source_table=source_input and wo_key=key_input and kind='started') and to_status in ('SELESAI','BATAL');
 else
  stop_time:=as_of_input;delta:=greatest(0,extract(epoch from as_of_input-previous_time));
  if previous_state='PROSES' then active_seconds:=active_seconds+delta;elsif previous_state='PENDING' then pending_seconds:=pending_seconds+delta;else complete:=false;end if;
 end if;
 elapsed:=greatest(0,extract(epoch from stop_time-first_start));
 return jsonb_build_object('complete',complete,'reason',case when complete then null else 'INCOMPLETE_TRANSITIONS' end,'activeSeconds',case when complete then floor(active_seconds) else null end,'pendingSeconds',case when complete then floor(pending_seconds) else null end,'elapsedSeconds',case when complete then floor(elapsed) else null end,'startedAt',first_start,'endedAt',case when previous_state in ('SELESAI','BATAL') then stop_time else null end,'asOf',as_of_input);
end $$;

create function public.gdap_work_order_timeline(token_hash_input text,id_input text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare account gdap_private.accounts; source_name text; row_data jsonb; headers_data jsonb; record_data jsonb; allowed boolean; events_data jsonb; total_count integer; as_of_time timestamptz:=clock_timestamp();
begin
 perform gdap_private.require_server();account:=gdap_private.session_account(token_hash_input);
 if id_input is null or btrim(id_input)='' or length(id_input)>150 then raise exception 'ID WO tidak valid.' using errcode='22023';end if;
 select b.table_name,b.data,t.headers into source_name,row_data,headers_data from gdap_private.business_rows b join gdap_private.business_tables t on t.name=b.table_name where b.table_name in ('WorkOrders','WO_Proyek') and lower(btrim(b.data->>0))=lower(btrim(id_input));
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
revoke all on function gdap_private.wo_timeline_state(text),gdap_private.capture_wo_timeline(),gdap_private.wo_duration(text,text,text,timestamptz),public.gdap_work_order_timeline(text,text) from public,anon,authenticated;
grant execute on function public.gdap_work_order_timeline(text,text) to service_role;

do $migration$
declare definition text; needle text:=$needle$'wo_requests','wo_upload_intents']$needle$;
begin
 definition:=pg_get_functiondef('gdap_private.backup_payload()'::regprocedure);
 if position(needle in definition)=0 then raise exception 'Backup table list changed; inspect before migration';end if;
 execute replace(definition,needle,$replacement$'wo_requests','wo_upload_intents','wo_events']$replacement$);
end $migration$;
commit;
