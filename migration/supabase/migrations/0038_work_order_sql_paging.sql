begin;
-- Keep the existing row store as the source of truth. These private helpers
-- project the production response contract without exporting whole sheets.
create function gdap_private.wo_truth(v jsonb) returns boolean language sql immutable set search_path='' as $$
 select v is not null and v not in ('null'::jsonb,'false'::jsonb,'0'::jsonb,'""'::jsonb)
$$;
create function gdap_private.wo_text(v jsonb) returns text language sql immutable set search_path='' as $$
 select case when v is null or v='null'::jsonb then '' else v#>>'{}' end
$$;
create function gdap_private.wo_value(v jsonb) returns jsonb language plpgsql immutable set search_path='' as $$
begin
 if v->>'__gdapType'='Date' then return to_jsonb(to_char((v->>'value')::timestamptz at time zone 'Asia/Jakarta','DD/MM/YYYY HH24:MI'));
 elsif v->>'__gdapType'='DateOnly' then return to_jsonb(to_char((v->>'value')::date,'DD/MM/YYYY')||' 00:00');
 elsif v->>'__gdapType'='Time' then return to_jsonb('01/01/2000 '||left(v->>'value',5));
 elsif v->>'__gdapType'='Duration' then return to_jsonb((v->>'seconds')::double precision/86400);
 end if;return coalesce(v,'""'::jsonb);
end $$;
create function gdap_private.wo_record(headers jsonb,source jsonb,project boolean,width integer) returns jsonb language plpgsql immutable set search_path='' as $$
declare r jsonb; output jsonb:='{}'; i integer; team text;
begin
 select jsonb_agg(gdap_private.wo_value(source->i) order by i) into r from generate_series(0,greatest(width,jsonb_array_length(headers))-1) i;
 if not project then
  for i in 0..greatest(jsonb_array_length(headers),width)-1 loop
   output:=output||jsonb_build_object(coalesce(headers->>i,''),coalesce(r->i,'""'::jsonb));
  end loop;return output;
 end if;
 team:=btrim(gdap_private.wo_text(r->7));if lower(team) in ('bebas','-') then team:='';end if;
 return jsonb_build_object('ID_WO',r->0,'Tanggal_Dibuat',r->1,'Nama_Pelanggan',r->2,'Wilayah',r->3,'Alamat',r->4,'No_ODP',r->5,'Jenis_Masalah',r->6,'Nama_Teknisi',team,
 'Keterangan_Admin',r->8,'Catatan_Tugas',case when gdap_private.wo_truth(r->8) then r->8 else '""'::jsonb end,
 'Bukti_Foto_Pekerjaan',case when gdap_private.wo_truth(r->9) then r->9 else '""'::jsonb end,
 'Status_Pengerjaan',case when gdap_private.wo_truth(r->10) then r->10 else '"Baru"'::jsonb end,
 'Waktu_Selesai',case when gdap_private.wo_truth(r->11) then r->11 else '""'::jsonb end,
 'Material_Digunakan',case when gdap_private.wo_truth(r->12) then r->12 else '""'::jsonb end,
 'Koordinat_Aktual',case when gdap_private.wo_truth(r->13) then r->13 else '""'::jsonb end,
 'No_WhatsApp',case when gdap_private.wo_truth(r->14) then r->14 else '""'::jsonb end,
 'Koordinat_Awal',case when gdap_private.wo_truth(r->15) then r->15 else '""'::jsonb end,'Paket_Layanan','Infrastruktur','Tipe_Tiket','PROYEK');
end $$;
create function gdap_private.wo_facts(r jsonb) returns jsonb language plpgsql immutable set search_path='' as $$
declare id text:=coalesce(r->>'ID_WO',''); status text:=lower(coalesce(nullif(r->>'Status_Pengerjaan',''),nullif(r->>'Status',''),'Baru')); team text:=btrim(coalesce(nullif(r->>'Nama_Teknisi',''),r->>'Teknisi','')); date_text text:=coalesce(nullif(r->>'Waktu',''),r->>'Tanggal_Dibuat',''); iso text:=''; parts text[]; category text; free boolean;
begin
 free:=team='' or lower(team)='bebas';parts:=regexp_match(date_text,'^(\d{1,2})/(\d{1,2})/(\d{4})');
 if parts is not null then iso:=parts[3]||'-'||lpad(parts[2],2,'0')||'-'||lpad(parts[1],2,'0');elsif date_text ~ '^\d{4}-\d{2}-\d{2}' then iso:=left(date_text,10);end if;
 category:=coalesce(nullif(r->>'Kategori',''),nullif(r->>'Paket_Layanan',''),'Infrastruktur')||' '||coalesce(nullif(r->>'Detail_Masalah',''),nullif(r->>'Jenis_Masalah',''),nullif(r->>'Detail_Keluhan',''),'-')||' '||left(coalesce(nullif(r->>'Catatan_Laporan',''),nullif(r->>'Keterangan_Admin',''),nullif(r->>'Catatan_Tugas',''),nullif(r->>'Laporan_Teknisi',''),nullif(r->>'Solusi',''),''),300);
 return jsonb_build_object('id',id,'status',status,'team',team,'free',free,'closed',position('selesai' in status)>0 or position('batal' in status)>0,
 'project',coalesce(r->>'Tipe_Tiket'='PROYEK',false) or left(lower(id),4)='prj-','priority',position('darurat' in status)>0 or position('pending' in status)>0 or free,'date',iso,'category',lower(category),
 'search',lower(id||' '||date_text||' '||coalesce(r->>'Nama_Pelanggan','')||' '||coalesce(nullif(r->>'Lokasi',''),r->>'Alamat','')||' '||category||' '||status||' '||team));
end $$;
create function gdap_private.wo_records() returns table(source_name text,ordinal integer,record jsonb) language sql stable set search_path='' as $$
 with raw as materialized(select b.table_name,b.ordinal,b.data,t.headers,max(jsonb_array_length(b.data)) over(partition by b.table_name) width
 from gdap_private.business_rows b join gdap_private.business_tables t on t.name=b.table_name where b.table_name in ('WorkOrders','WO_Proyek'))
 select table_name,ordinal,gdap_private.wo_record(headers,data,table_name='WO_Proyek',width) from raw where gdap_private.wo_truth(data->0) and btrim(data->>0)<>''
$$;
create function gdap_private.wo_hours(r jsonb) returns double precision language plpgsql immutable set search_path='' as $$
declare item text; parts text[]; dates timestamp[]:='{}'; y integer; hours double precision;
begin
 foreach item in array array[r->>'Tanggal_Dibuat',r->>'Waktu_Selesai'] loop
  parts:=regexp_match(item,'^(\d{1,2})/(\d{1,2})/(\d{1,4}) (\d{1,2}):(\d{1,2})');if parts is null then return null;end if;
  y:=parts[3]::integer;if y between 0 and 99 then y:=1900+y;end if;
  dates:=array_append(dates,make_timestamp(y,1,1,0,0,0)+make_interval(months=>parts[2]::integer-1,days=>parts[1]::integer-1,hours=>parts[4]::integer,mins=>parts[5]::integer));
 end loop;
 hours:=extract(epoch from dates[2]-dates[1])/3600;return case when hours>0 and hours<720 then hours else null end;
exception when others then return null;
end $$;
create function gdap_private.wo_read_actor(token_hash_input text) returns void language plpgsql stable security definer set search_path='' as $$
declare account gdap_private.accounts;
begin
 perform gdap_private.require_server();account:=gdap_private.session_account(token_hash_input);perform set_config('request.jwt.claim.sub',account.subject::text,true);perform gdap_private.require_permission('tiket','lihat');
end $$;
create function public.gdap_work_order_page(token_hash_input text,query_input jsonb) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare q jsonb:=query_input; result jsonb; started timestamptz:=clock_timestamp(); size integer; requested integer;
begin
 perform gdap_private.wo_read_actor(token_hash_input);
 if jsonb_typeof(q)<>'object' or q->>'tab' not in ('Aktif','Selesai') or q->>'mode' not in ('page','export') or q->>'status' not in ('','semua','darurat','pending','baru','proses') or jsonb_typeof(q->'project')<>'boolean' or jsonb_typeof(q->'metadata')<>'boolean' then raise exception 'Filter WO tidak valid.' using errcode='22023';end if;
 size:=(q->>'pageSize')::integer;requested:=(q->>'page')::integer;
 if size is null or size not in (10,25,50,100,500) or requested is null or requested<1 or requested>1000000 then raise exception 'Halaman WO tidak valid.' using errcode='22023';end if;
 if exists(select 1 from gdap_private.business_rows where table_name in ('WorkOrders','WO_Proyek') and gdap_private.wo_truth(data->0) and btrim(data->>0)<>'' group by lower(btrim(data->>0)) having count(*)>1) then raise exception 'Ditemukan ID WO duplikat.' using errcode='22023';end if;
 with records as materialized(select *,case source_name when 'WorkOrders' then 0 else 1 end source_order from gdap_private.wo_records()),
 facts as materialized(select *,gdap_private.wo_facts(record) f from records),
 base as materialized(select * from facts where (f->>'project')::boolean=(q->>'project')::boolean and (f->>'closed')::boolean=(q->>'tab'='Selesai')),
 matched as materialized(select * from base where
  (q->>'status' in ('','semua') or q->>'status'='darurat' and (position('darurat' in f->>'status')>0 or (f->>'free')::boolean)
   or q->>'status'='pending' and position('pending' in f->>'status')>0
   or q->>'status'='baru' and position('baru' in f->>'status')>0 and not (f->>'free')::boolean
   or q->>'status'='proses' and position('darurat' in f->>'status')=0 and not (f->>'free')::boolean and position('pending' in f->>'status')=0 and position('baru' in f->>'status')=0 and not (f->>'closed')::boolean)
  and (q->>'search'='' or position(q->>'search' in f->>'search')>0) and (q->>'category'='' or position(q->>'category' in f->>'category')>0)
  and (q->>'technician'='' or position(q->>'technician' in lower(f->>'team'))>0) and (q->>'month'='' or left(f->>'date',7)=q->>'month') and (q->>'date'='' or f->>'date'=q->>'date')),
 totals as (select count(*)::integer total,greatest(1,ceil(count(*)::numeric/size)::integer) pages from matched),
 bounds as (select *,least(requested,pages) page from totals),
 selected as (select * from matched order by (f->>'priority')::boolean desc,source_order desc,ordinal desc limit size offset (select (page-1)*size from bounds)),
 teams as (select distinct btrim(n) collate "C" name from base cross join lateral unnest(string_to_array(f->>'team',',')) n where btrim(n)<>'' and lower(btrim(n))<>'bebas'),
 completed as (select *,gdap_private.wo_hours(record) hours from records where coalesce(nullif(record->>'Status_Pengerjaan',''),record->>'Status','Baru')='Selesai'),
 kinerja as (select coalesce(nullif(btrim(n),''),'Tidak Terdata') name,count(*) selesai,coalesce(sum(hours order by source_order desc,ordinal desc),0) total_hours,count(hours) sla_count from completed cross join lateral unnest(string_to_array(coalesce(nullif(record->>'Nama_Teknisi',''),'Tim Gabungan'),',')) n group by 1)
 select jsonb_build_object('rows',coalesce((select jsonb_agg(record order by (f->>'priority')::boolean desc,source_order desc,ordinal desc) from selected),'[]'::jsonb),
 'total',b.total,'page',b.page,'pageSize',size,'pages',b.pages,'revision',case when q->>'mode'='export' then encode(extensions.digest(coalesce((select jsonb_agg(jsonb_build_array(source_name,ordinal,record) order by source_order,ordinal)::text from records),'[]'),'sha256'),'hex') else '' end,
 'performance',jsonb_build_object('serverMs',greatest(0,round(extract(epoch from clock_timestamp()-started)*1000)),'spreadsheetOpens',0,'rangeReads',0,'valuesReads',0,'displayReads',0,'scanned',(select count(*) from records),'returned',(select count(*) from selected),'sqlPaging',true))
 ||case when q->>'mode'='page' and (q->>'metadata')::boolean then jsonb_build_object('technicians',coalesce((select jsonb_agg(name order by name collate "C") from teams),'[]'::jsonb),
 'kinerja',coalesce((select jsonb_object_agg(name,jsonb_build_object('selesai',selesai,'totalJamSLA',total_hours,'tiketSLA',sla_count)) from kinerja),'{}'::jsonb),
 'mapRows',coalesce((select jsonb_agg((select jsonb_object_agg(key,value) from jsonb_each(record) where key=any(array['ID_WO','Nama_Pelanggan','Status_Pengerjaan','Status','Nama_Teknisi','Lokasi','Alamat','Detail_Masalah','Jenis_Masalah','Detail_Keluhan','Waktu','Tanggal_Dibuat','Lokasi_Aktual_GPS','Koordinat_Awal'])) order by (f->>'priority')::boolean desc,source_order desc,ordinal desc) from matched),'[]'::jsonb)) else '{}'::jsonb end into result from bounds b;
 if coalesce(q->>'revision','')<>'' and q->>'revision'<>result->>'revision' then raise exception 'Data WO berubah saat menyiapkan ekspor. Silakan ulangi.' using errcode='40001';end if;
 return result;
end $$;
create function public.gdap_work_order_detail(token_hash_input text,id_input text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; hits integer;
begin
 perform gdap_private.wo_read_actor(token_hash_input);
 if id_input is null or btrim(id_input)='' or length(id_input)>150 then raise exception 'ID WO tidak valid.' using errcode='22023';end if;
 -- Uses the existing partial unique index on normalized WO identity.
 select count(*) into hits from gdap_private.business_rows where table_name in ('WorkOrders','WO_Proyek') and coalesce(btrim(data->>0),'')<>'' and lower(btrim(data->>0))=lower(btrim(id_input));
 if hits<>1 then raise exception 'WO tidak ditemukan atau ID duplikat.' using errcode='22023';end if;
 select gdap_private.wo_record(t.headers,b.data,b.table_name='WO_Proyek',(select coalesce(max(jsonb_array_length(data)),0) from gdap_private.business_rows where table_name=b.table_name)) into result
 from gdap_private.business_rows b join gdap_private.business_tables t on t.name=b.table_name where b.table_name in ('WorkOrders','WO_Proyek') and coalesce(btrim(b.data->>0),'')<>'' and lower(btrim(b.data->>0))=lower(btrim(id_input));return result;
end $$;
revoke all on function gdap_private.wo_truth(jsonb),gdap_private.wo_text(jsonb),gdap_private.wo_value(jsonb),gdap_private.wo_record(jsonb,jsonb,boolean,integer),gdap_private.wo_facts(jsonb),gdap_private.wo_records(),gdap_private.wo_hours(jsonb),gdap_private.wo_read_actor(text) from public,anon,authenticated;
revoke all on function public.gdap_work_order_page(text,jsonb),public.gdap_work_order_detail(text,text) from public,anon,authenticated;
grant execute on function public.gdap_work_order_page(text,jsonb),public.gdap_work_order_detail(text,text) to service_role;
commit;
