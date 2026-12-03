begin;
-- Bursa is explicitly available to every active account. Other module permissions
-- are unchanged: this grants a narrow listing/claim operation, not generic edits.
create or replace function gdap_private.market_recipient(subject_input uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from gdap_private.accounts where subject=subject_input and active);
$$;
do $migration$
declare definition text; needle text;
begin
 definition:=pg_get_functiondef('gdap_private.inbox_visible(uuid)'::regprocedure);
 definition:=replace(definition,$old$ and a.role_name<>'Sales Utama'$old$,'');
 needle:=$old$(gdap_private.inbox_topic(e)='market_open' and gdap_private.market_recipient(a.subject)
   and not exists(select 1 from regexp_split_to_table(e.team,'\s*,\s*') member where lower(btrim(member))=lower(btrim(a.display_name))))$old$;
 if position(needle in definition)=0 then raise exception 'Inspect marketplace recipient predicate';end if;
 definition:=replace(definition,needle,$new$(gdap_private.inbox_topic(e)='market_open' and gdap_private.market_recipient(a.subject))$new$);
 definition:=replace(definition,$old$c.actor=a.subject and exists(select 1 from gdap_private.permissions p where p.subject=a.subject and p.module='tugas' and p.action='lihat')$old$,'c.actor=a.subject');
 definition:=replace(definition,$old$gdap_private.inbox_topic(e) not in ('market_open','claimed') and ($old$,$new$gdap_private.inbox_topic(e) not in ('market_open','claimed') and a.role_name<>'Sales Utama' and ($new$);
 execute definition;
 -- Keep targeted push checks and the inbox on exactly the same audience rules.
 definition:=replace(definition,'inbox_visible(subject_input uuid)','push_event_visible(subject_input uuid, event_input uuid)');
 definition:=replace(definition,'where e.happened_at >=',$new$where e.id=event_input and (gdap_private.inbox_topic(e)<>'market_open' or gdap_private.market_state(subject_input,e) in ('available','assigned')) and e.happened_at >=$new$);
 execute definition;
end $migration$;

-- The receipt is covered by the existing private backup, audit and restore path.
do $migration$ declare definition text;
begin
 select pg_get_constraintdef(oid) into definition from pg_constraint where conrelid='gdap_private.wo_requests'::regclass and conname='wo_requests_method_check';
 if position('ARRAY[' in definition)=0 then raise exception 'Inspect receipt constraint';end if;
 alter table gdap_private.wo_requests drop constraint wo_requests_method_check;
 execute 'alter table gdap_private.wo_requests add constraint wo_requests_method_check '||replace(definition,'ARRAY[',$new$ARRAY['claimMarketTicket'::text, $new$);
end $migration$;

create function public.gdap_market_tickets(token_hash_input text,after_input text default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare account gdap_private.accounts; result jsonb;
begin
 perform gdap_private.require_server();account:=gdap_private.session_account(token_hash_input);
 if after_input is not null and (length(after_input)>150 or btrim(after_input)='') then raise exception 'Halaman bursa tidak valid.' using errcode='22023';end if;
 with candidates as (
  select w.*,gdap_private.market_state(account.subject,jsonb_populate_record(null::gdap_private.wo_events,jsonb_build_object('source_table',w.source_name,'wo_key',lower(btrim(w.record->>'ID_WO'))))) availability
  from gdap_private.wo_records() w
  where gdap_private.wo_timeline_state(w.record->>'Status_Pengerjaan') not in ('SELESAI','BATAL','CLOSED','DELETED')
   and (lower(btrim(coalesce(w.record->>'Nama_Teknisi',''))) in ('','bebas','-') or gdap_private.wo_timeline_state(w.record->>'Status_Pengerjaan')='DARURAT')
   and (after_input is null or w.record->>'ID_WO'>after_input)
 ), page as (select * from candidates where availability in ('available','assigned') order by record->>'ID_WO' limit 51),
 shown as (select * from page order by record->>'ID_WO' limit 50)
 select jsonb_build_object('items',coalesce(jsonb_agg(jsonb_build_object('woId',record->>'ID_WO','project',source_name='WO_Proyek','title',record->>'Nama_Pelanggan','area',record->>'Wilayah','status',record->>'Status_Pengerjaan','marketState',availability) order by record->>'ID_WO'),'[]'::jsonb),
 'nextCursor',case when (select count(*) from page)>50 then (select record->>'ID_WO' from shown order by record->>'ID_WO' desc limit 1) else null end) into result from shown;
 return result;
end $$;

create function public.gdap_market_claim(token_hash_input text,id_input text,request_id_input uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare account gdap_private.accounts; source_name text; row_number integer; h jsonb; r jsonb; record_data jsonb; e gdap_private.wo_events;
 team_index integer; status_index integer; team text; team_count integer; quota integer; before_data jsonb; result_data jsonb; receipt gdap_private.wo_requests; fingerprint_data text;
begin
 perform gdap_private.require_server();account:=gdap_private.session_account(token_hash_input);
 perform set_config('request.jwt.claim.sub',account.subject::text,true);
 if id_input is null or btrim(id_input)='' or length(id_input)>150 then raise exception 'ID tiket tidak valid.' using errcode='22023';end if;
 if btrim(account.display_name)='' or account.display_name like '%,%' then raise exception 'Nama akun belum valid untuk penugasan.' using errcode='22023';end if;
 fingerprint_data:=encode(sha256(convert_to(lower(btrim(id_input)),'UTF8')),'hex');
 if request_id_input is not null then
  perform pg_advisory_xact_lock(hashtextextended(account.subject::text||':'||request_id_input::text,0));
  select * into receipt from gdap_private.wo_requests where actor=account.subject and request_id=request_id_input;
  if found then
   if receipt.method<>'claimMarketTicket' or receipt.fingerprint<>fingerprint_data then raise exception 'ID permintaan sudah dipakai.' using errcode='22023';end if;
   return receipt.result||jsonb_build_object('replayed',true);
  end if;
 end if;
 select b.table_name,b.ordinal into source_name,row_number from gdap_private.business_rows b where b.table_name in ('WorkOrders','WO_Proyek') and lower(btrim(b.data->>0))=lower(btrim(id_input));
 if not found then raise exception 'Tiket tidak tersedia.' using errcode='22023';end if;
 if (select count(*) from gdap_private.business_rows b where b.table_name in ('WorkOrders','WO_Proyek') and lower(btrim(b.data->>0))=lower(btrim(id_input)))<>1 then raise exception 'ID tiket tidak unik.' using errcode='22023';end if;
 -- All workbook writers lock this revision row. Re-read under it before checking
 -- occupancy so concurrent claimants cannot exceed the remaining capacity.
 select headers into h from gdap_private.business_tables where name=source_name for update;
 select data into r from gdap_private.business_rows where table_name=source_name and ordinal=row_number and lower(btrim(data->>0))=lower(btrim(id_input)) for update;
 if not found then raise exception 'Tiket berubah. Muat ulang bursa.' using errcode='40001';end if;
 record_data:=gdap_private.wo_record(h,r,source_name='WO_Proyek',jsonb_array_length(h));
 e.source_table:=source_name;e.wo_key:=lower(btrim(id_input));
 result_data:=jsonb_build_object('id',r->>0,'message','Tiket berhasil Anda ambil.','alreadyClaimed',false);
 if gdap_private.market_state(account.subject,e)='assigned' then
  result_data:=result_data||jsonb_build_object('message','Anda sudah bergabung pada tiket ini.','alreadyClaimed',true);
 elsif gdap_private.market_state(account.subject,e)<>'available' then raise exception 'Tiket sudah diambil, kuota penuh, atau ditutup.' using errcode='22023';
 else
  select n-1 into team_index from jsonb_array_elements_text(h) with ordinality x(v,n) where v=case when source_name='WO_Proyek' then 'Tim_Teknisi' else 'Nama_Teknisi' end;
  select n-1 into status_index from jsonb_array_elements_text(h) with ordinality x(v,n) where v='Status_Pengerjaan';
  if team_index is null or status_index is null then raise exception 'Struktur tiket belum siap.' using errcode='22023';end if;
  before_data:=jsonb_build_object(source_name,gdap_private.business_read(source_name));
  team:=btrim(coalesce(record_data->>'Nama_Teknisi',''));if lower(team) in ('bebas','-') then team:='';end if;
  team:=case when team='' then account.display_name else team||', '||account.display_name end;
  while jsonb_array_length(r)<=greatest(team_index,status_index) loop r:=r||jsonb_build_array(''::text);end loop;
  r:=jsonb_set(r,array[team_index::text],to_jsonb(team));
  if source_name='WorkOrders' and gdap_private.wo_timeline_state(record_data->>'Status_Pengerjaan')='DARURAT' then
   quota:=case when coalesce(record_data->>'Kuota_Teknisi','') ~ '^[0-9]{1,6}$' then greatest(1,(record_data->>'Kuota_Teknisi')::integer) else 1 end;
   select count(*) into team_count from regexp_split_to_table(team,'\s*,\s*') member where btrim(member)<>'';
   if team_count>=quota then r:=jsonb_set(r,array[status_index::text],to_jsonb('Pending'::text));end if;
  end if;
  update gdap_private.business_rows set data=r where table_name=source_name and ordinal=row_number;
  update gdap_private.business_tables set revision=gen_random_uuid() where name=source_name;
  insert into gdap_private.business_changes(actor,method,previous_tables) values(account.subject,'claimTicket',before_data);
 end if;
 if request_id_input is not null then insert into gdap_private.wo_requests(actor,request_id,method,fingerprint,result) values(account.subject,request_id_input,'claimMarketTicket',fingerprint_data,result_data);end if;
 return result_data;
end $$;
revoke all on function public.gdap_market_tickets(text,text),public.gdap_market_claim(text,text,uuid) from public,anon,authenticated;
grant execute on function public.gdap_market_tickets(text,text),public.gdap_market_claim(text,text,uuid) to service_role;
commit;
