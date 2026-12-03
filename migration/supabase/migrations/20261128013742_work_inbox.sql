begin;
create table gdap_private.inbox_reads (
 subject uuid not null references gdap_private.accounts(subject) on delete cascade,
 event_id uuid not null references gdap_private.wo_events(id) on delete cascade,
 read_at timestamptz not null default now(), primary key(subject,event_id)
);
create index inbox_reads_event_idx on gdap_private.inbox_reads(event_id);
alter table gdap_private.inbox_reads enable row level security;
revoke all on gdap_private.inbox_reads from public,anon,authenticated;
create index wo_events_inbox_time_idx on gdap_private.wo_events(happened_at desc,id desc);
insert into gdap_private.configuration(key,value) values('work_inbox',jsonb_build_object('enabledFrom',clock_timestamp(),'externalDelivery',false));

-- Visibility is evaluated again on every read. Stored messages contain no
-- customer data, GPS, photos, tokens or copied report text.
create function gdap_private.inbox_visible(subject_input uuid) returns setof gdap_private.wo_events
language sql stable security definer set search_path='' as $$
 select e.* from gdap_private.wo_events e
 join gdap_private.accounts a on a.subject=subject_input and a.active and a.role_name<>'Sales Utama'
 join gdap_private.business_rows b on b.table_name=e.source_table and lower(btrim(b.data->>0))=e.wo_key
 join gdap_private.business_tables t on t.name=b.table_name
 cross join lateral (select gdap_private.wo_record(t.headers,b.data,b.table_name='WO_Proyek',jsonb_array_length(t.headers)) as data) r
 where e.happened_at >= (select (value->>'enabledFrom')::timestamptz from gdap_private.configuration where key='work_inbox')
 and (
  (e.kind in ('created','assigned')
   and exists(select 1 from gdap_private.permissions p where p.subject=a.subject and p.module='tugas' and p.action='lihat')
   and exists(select 1 from regexp_split_to_table(e.team,'\s*,\s*') member where lower(btrim(member))=lower(btrim(a.display_name)))
   and exists(select 1 from regexp_split_to_table(coalesce(r.data->>'Nama_Teknisi',''),'\s*,\s*') member where lower(btrim(member))=lower(btrim(a.display_name))))
  or
  (e.kind in ('pending','completed','cancelled','report_updated')
   and a.role_name in ('Administrator','Super Admin','Admin')
   and exists(select 1 from gdap_private.permissions p where p.subject=a.subject and p.module=case when e.source_table='WO_Proyek' then 'proyek' else 'tiket' end and p.action='lihat')
   and not exists(select 1 from gdap_private.business_changes c where c.id=e.change_id and c.actor=a.subject))
 );
$$;
revoke all on function gdap_private.inbox_visible(uuid) from public,anon,authenticated;

create function public.gdap_work_inbox(token_hash_input text,before_input uuid default null,unread_only_input boolean default false) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare account gdap_private.accounts; cursor_at timestamptz; items jsonb; unread_count integer; next_id uuid;
begin
 perform gdap_private.require_server();account:=gdap_private.session_account(token_hash_input);
 if unread_only_input is null then raise exception 'Filter notifikasi tidak valid.' using errcode='22023';end if;
 if before_input is not null then select happened_at into cursor_at from gdap_private.inbox_visible(account.subject) where id=before_input;
  if not found then raise exception 'Halaman notifikasi tidak tersedia. Muat ulang.' using errcode='22023';end if;
 end if;
 select count(*) into unread_count from gdap_private.inbox_visible(account.subject) e where not exists(select 1 from gdap_private.inbox_reads r where r.subject=account.subject and r.event_id=e.id);
 with page as (
  select e.*,r.read_at from gdap_private.inbox_visible(account.subject) e left join gdap_private.inbox_reads r on r.subject=account.subject and r.event_id=e.id
  where (before_input is null or (e.happened_at,e.id)<(cursor_at,before_input)) and (not unread_only_input or r.event_id is null)
  order by e.happened_at desc,e.id desc limit 21
 ), shown as(select * from page order by happened_at desc,id desc limit 20)
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'woId',wo_id,'project',source_table='WO_Proyek','kind',kind,'at',happened_at,'status',to_status,'read',read_at is not null) order by happened_at desc,id desc),'[]'::jsonb),
 case when (select count(*) from page)>20 then (select id from shown order by happened_at,id limit 1) else null end into items,next_id from shown;
 return jsonb_build_object('items',items,'unread',unread_count,'nextCursor',next_id);
end $$;

create function public.gdap_work_inbox_read(token_hash_input text,event_id_input uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare account gdap_private.accounts; unread_count integer;
begin
 perform gdap_private.require_server();account:=gdap_private.session_account(token_hash_input);
 if event_id_input is not null and not exists(select 1 from gdap_private.inbox_visible(account.subject) where id=event_id_input) then raise exception 'Notifikasi tidak tersedia untuk akun ini.' using errcode='42501';end if;
 insert into gdap_private.inbox_reads(subject,event_id) select account.subject,id from gdap_private.inbox_visible(account.subject) where event_id_input is null or id=event_id_input on conflict do nothing;
 select count(*) into unread_count from gdap_private.inbox_visible(account.subject) e where not exists(select 1 from gdap_private.inbox_reads r where r.subject=account.subject and r.event_id=e.id);
 return jsonb_build_object('unread',unread_count);
end $$;
revoke all on function public.gdap_work_inbox(text,uuid,boolean),public.gdap_work_inbox_read(text,uuid) from public,anon,authenticated;
grant execute on function public.gdap_work_inbox(text,uuid,boolean),public.gdap_work_inbox_read(text,uuid) to service_role;

do $migration$ declare definition text; needle text:=$needle$'wo_requests','wo_upload_intents','wo_events']$needle$;
begin
 definition:=pg_get_functiondef('gdap_private.backup_payload()'::regprocedure);
 if position(needle in definition)=0 then raise exception 'Inspect backup table list before adding inbox receipts';end if;
 execute replace(definition,needle,$replacement$'wo_requests','wo_upload_intents','wo_events','inbox_reads']$replacement$);
end $migration$;
commit;
