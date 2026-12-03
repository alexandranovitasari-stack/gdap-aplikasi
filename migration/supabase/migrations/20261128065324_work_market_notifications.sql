begin;
-- Only new transitions produce marketplace notifications; no historical blast.
update gdap_private.configuration set value=value||jsonb_build_object('marketEnabledFrom',clock_timestamp()) where key='work_inbox';
create function gdap_private.inbox_topic(e gdap_private.wo_events) returns text
language sql stable security definer set search_path='' as $$
 select case when e.happened_at >= (select (value->>'marketEnabledFrom')::timestamptz from gdap_private.configuration where key='work_inbox') then
  case when c.method='claimTicket' then 'claimed'
   when e.kind in ('created','assigned','status_changed','reopened') and e.to_status not in ('SELESAI','BATAL','CLOSED','DELETED')
    and (lower(btrim(e.team)) in ('','bebas','-') or e.to_status='DARURAT') then 'market_open'
   else e.kind end else e.kind end
 from gdap_private.business_changes c where c.id=e.change_id;
$$;
create function gdap_private.market_recipient(subject_input uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from gdap_private.accounts a where a.subject=subject_input and a.active and a.role_name not in ('Administrator','Super Admin','Admin','Sales Utama')
 and exists(select 1 from gdap_private.permissions p where p.subject=a.subject and p.module='tugas' and p.action='lihat')
 and exists(select 1 from gdap_private.permissions p where p.subject=a.subject and p.module='tugas' and p.action='edit'));
$$;
create function gdap_private.market_state(subject_input uuid,e gdap_private.wo_events) returns text
language plpgsql stable security definer set search_path='' as $$
declare r jsonb; who text; team text; current_status text; members integer; quota integer;
begin
 select gdap_private.wo_record(t.headers,b.data,b.table_name='WO_Proyek',jsonb_array_length(t.headers)) into r
 from gdap_private.business_rows b join gdap_private.business_tables t on t.name=b.table_name
 where b.table_name=e.source_table and lower(btrim(b.data->>0))=e.wo_key;
 if r is null then return 'unavailable';end if;
 current_status:=gdap_private.wo_timeline_state(r->>'Status_Pengerjaan');
 if current_status in ('SELESAI','BATAL','CLOSED','DELETED') then return 'closed';end if;
 select display_name into who from gdap_private.accounts where subject=subject_input and active;
 team:=btrim(coalesce(r->>'Nama_Teknisi',''));if lower(team) in ('bebas','-') then team:='';end if;
 if exists(select 1 from regexp_split_to_table(team,'\s*,\s*') member where lower(btrim(member))=lower(btrim(who))) then return 'assigned';end if;
 if team='' then return 'available';end if;
 if e.source_table='WorkOrders' and current_status='DARURAT' then
  quota:=case when coalesce(r->>'Kuota_Teknisi','') ~ '^[0-9]{1,6}$' then greatest(1,(r->>'Kuota_Teknisi')::integer) else 1 end;
  select count(*) into members from regexp_split_to_table(team,'\s*,\s*') member where btrim(member)<>'';
  if members<quota then return 'available';end if;
 end if;
 return 'unavailable';
end $$;
revoke all on function gdap_private.inbox_topic(gdap_private.wo_events),gdap_private.market_recipient(uuid),gdap_private.market_state(uuid,gdap_private.wo_events) from public,anon,authenticated;
create or replace function gdap_private.inbox_visible(subject_input uuid) returns setof gdap_private.wo_events
language sql stable security definer set search_path='' as $$
 select e.* from gdap_private.wo_events e
 join gdap_private.business_changes c on c.id=e.change_id
 join gdap_private.accounts a on a.subject=subject_input and a.active and a.role_name<>'Sales Utama'
 join gdap_private.business_rows b on b.table_name=e.source_table and lower(btrim(b.data->>0))=e.wo_key
 join gdap_private.business_tables t on t.name=b.table_name
 cross join lateral (select gdap_private.wo_record(t.headers,b.data,b.table_name='WO_Proyek',jsonb_array_length(t.headers)) as data) r
 where e.happened_at >= (select (value->>'enabledFrom')::timestamptz from gdap_private.configuration where key='work_inbox')
 and (
  (gdap_private.inbox_topic(e)='market_open' and gdap_private.market_recipient(a.subject)
   and not exists(select 1 from regexp_split_to_table(e.team,'\s*,\s*') member where lower(btrim(member))=lower(btrim(a.display_name))))
  or (gdap_private.inbox_topic(e)='claimed' and (
   (c.actor=a.subject and exists(select 1 from gdap_private.permissions p where p.subject=a.subject and p.module='tugas' and p.action='lihat')
    and exists(select 1 from regexp_split_to_table(coalesce(r.data->>'Nama_Teknisi',''),'\s*,\s*') member where lower(btrim(member))=lower(btrim(a.display_name))))
   or (a.role_name in ('Administrator','Super Admin','Admin') and c.actor<>a.subject
    and exists(select 1 from gdap_private.permissions p where p.subject=a.subject and p.module=case when e.source_table='WO_Proyek' then 'proyek' else 'tiket' end and p.action='lihat'))))
  or (gdap_private.inbox_topic(e) not in ('market_open','claimed') and (
  (e.kind in ('created','assigned')
   and exists(select 1 from gdap_private.permissions p where p.subject=a.subject and p.module='tugas' and p.action='lihat')
   and exists(select 1 from regexp_split_to_table(e.team,'\s*,\s*') member where lower(btrim(member))=lower(btrim(a.display_name)))
   and exists(select 1 from regexp_split_to_table(coalesce(r.data->>'Nama_Teknisi',''),'\s*,\s*') member where lower(btrim(member))=lower(btrim(a.display_name))))
  or
  (e.kind in ('pending','completed','cancelled','report_updated')
   and a.role_name in ('Administrator','Super Admin','Admin')
   and exists(select 1 from gdap_private.permissions p where p.subject=a.subject and p.module=case when e.source_table='WO_Proyek' then 'proyek' else 'tiket' end and p.action='lihat')
   and not exists(select 1 from gdap_private.business_changes c where c.id=e.change_id and c.actor=a.subject))
 ))
 );
$$;
create or replace function gdap_private.push_event_visible(subject_input uuid, event_input uuid) returns setof gdap_private.wo_events
language sql stable security definer set search_path='' as $$
 select e.* from gdap_private.wo_events e
 join gdap_private.business_changes c on c.id=e.change_id
 join gdap_private.accounts a on a.subject=subject_input and a.active and a.role_name<>'Sales Utama'
 join gdap_private.business_rows b on b.table_name=e.source_table and lower(btrim(b.data->>0))=e.wo_key
 join gdap_private.business_tables t on t.name=b.table_name
 cross join lateral (select gdap_private.wo_record(t.headers,b.data,b.table_name='WO_Proyek',jsonb_array_length(t.headers)) as data) r
 where e.id=event_input and (gdap_private.inbox_topic(e)<>'market_open' or gdap_private.market_state(subject_input,e)='available') and e.happened_at >= (select (value->>'enabledFrom')::timestamptz from gdap_private.configuration where key='work_inbox')
 and (
  (gdap_private.inbox_topic(e)='market_open' and gdap_private.market_recipient(a.subject)
   and not exists(select 1 from regexp_split_to_table(e.team,'\s*,\s*') member where lower(btrim(member))=lower(btrim(a.display_name))))
  or (gdap_private.inbox_topic(e)='claimed' and (
   (c.actor=a.subject and exists(select 1 from gdap_private.permissions p where p.subject=a.subject and p.module='tugas' and p.action='lihat')
    and exists(select 1 from regexp_split_to_table(coalesce(r.data->>'Nama_Teknisi',''),'\s*,\s*') member where lower(btrim(member))=lower(btrim(a.display_name))))
   or (a.role_name in ('Administrator','Super Admin','Admin') and c.actor<>a.subject
    and exists(select 1 from gdap_private.permissions p where p.subject=a.subject and p.module=case when e.source_table='WO_Proyek' then 'proyek' else 'tiket' end and p.action='lihat'))))
  or (gdap_private.inbox_topic(e) not in ('market_open','claimed') and (
  (e.kind in ('created','assigned')
   and exists(select 1 from gdap_private.permissions p where p.subject=a.subject and p.module='tugas' and p.action='lihat')
   and exists(select 1 from regexp_split_to_table(e.team,'\s*,\s*') member where lower(btrim(member))=lower(btrim(a.display_name)))
   and exists(select 1 from regexp_split_to_table(coalesce(r.data->>'Nama_Teknisi',''),'\s*,\s*') member where lower(btrim(member))=lower(btrim(a.display_name))))
  or
  (e.kind in ('pending','completed','cancelled','report_updated')
   and a.role_name in ('Administrator','Super Admin','Admin')
   and exists(select 1 from gdap_private.permissions p where p.subject=a.subject and p.module=case when e.source_table='WO_Proyek' then 'proyek' else 'tiket' end and p.action='lihat')
   and not exists(select 1 from gdap_private.business_changes c where c.id=e.change_id and c.actor=a.subject))
 ))
 );
$$;
create or replace function public.gdap_work_inbox(token_hash_input text,before_input uuid default null,unread_only_input boolean default false) returns jsonb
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
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'woId',wo_id,'project',source_table='WO_Proyek','kind',gdap_private.inbox_topic((select ev from gdap_private.wo_events ev where ev.id=shown.id)),'marketState',case when gdap_private.inbox_topic((select ev from gdap_private.wo_events ev where ev.id=shown.id))='market_open' then gdap_private.market_state(account.subject,(select ev from gdap_private.wo_events ev where ev.id=shown.id)) else null end,'at',happened_at,'status',to_status,'read',read_at is not null) order by happened_at desc,id desc),'[]'::jsonb),
 case when (select count(*) from page)>20 then (select id from shown order by happened_at,id limit 1) else null end into items,next_id from shown;
 return jsonb_build_object('items',items,'unread',unread_count,'nextCursor',next_id);
end $$;

create or replace function public.gdap_work_inbox_read(token_hash_input text,event_id_input uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare account gdap_private.accounts; unread_count integer; target gdap_private.wo_events;
begin
 perform gdap_private.require_server();account:=gdap_private.session_account(token_hash_input);
 if event_id_input is not null and not exists(select 1 from gdap_private.inbox_visible(account.subject) where id=event_id_input) then raise exception 'Notifikasi tidak tersedia untuk akun ini.' using errcode='42501';end if;
 insert into gdap_private.inbox_reads(subject,event_id) select account.subject,id from gdap_private.inbox_visible(account.subject) where event_id_input is null or id=event_id_input on conflict do nothing;
 select count(*) into unread_count from gdap_private.inbox_visible(account.subject) e where not exists(select 1 from gdap_private.inbox_reads r where r.subject=account.subject and r.event_id=e.id);
 if event_id_input is not null then select * into target from gdap_private.inbox_visible(account.subject) where id=event_id_input;end if;
 return jsonb_build_object('unread',unread_count,'kind',gdap_private.inbox_topic(target),'marketState',case when gdap_private.inbox_topic(target)='market_open' then gdap_private.market_state(account.subject,target) else null end);
end $$;
commit;
