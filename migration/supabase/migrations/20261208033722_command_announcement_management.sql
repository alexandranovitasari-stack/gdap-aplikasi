-- Manage published announcements without changing recipients or sending new pushes.
alter table gdap_private.command_announcements
 add column revision integer not null default 1 check (revision>0),
 add column edited_at timestamptz,
 add column withdrawn_at timestamptz;

-- Retain actor/time and a replay guard, never the removed title or body.
create table gdap_private.command_announcement_audit (
 id bigint generated always as identity primary key,
 announcement_id uuid not null,
 actor uuid not null,
 action text not null check(action in ('edit','withdraw','delete')),
 occurred_at timestamptz not null default clock_timestamp(),
 deleted_author uuid,
 deleted_request uuid,
 check ((deleted_author is not null and deleted_request is not null) = (action='delete'))
);
create unique index command_deleted_request_idx on gdap_private.command_announcement_audit(deleted_author,deleted_request) where deleted_request is not null;
alter table gdap_private.command_announcement_audit enable row level security;
revoke all on gdap_private.command_announcement_audit from public,anon,authenticated;

CREATE OR REPLACE FUNCTION gdap_private.command_detail(subject_input uuid, id_input uuid, admin_input boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select jsonb_build_object('id',a.id,'title',a.title,'body',a.body,'priority',a.priority,'author',a.author_name,'at',a.published_at,
 'revision',a.revision,'editedAt',a.edited_at,'withdrawnAt',a.withdrawn_at,'recipient',r.subject is not null,'readAt',r.read_at,'confirmedAt',r.confirmed_at,
 'recipients',case when admin_input then (select jsonb_agg(jsonb_build_object('name',rr.display_name,'role',rr.role_name,'readAt',rr.read_at,'confirmedAt',rr.confirmed_at) order by rr.display_name,rr.subject) from gdap_private.command_recipients rr where rr.announcement_id=a.id) else null end)
 from gdap_private.command_announcements a left join gdap_private.command_recipients r on r.announcement_id=a.id and r.subject=subject_input where a.id=id_input and (admin_input or (r.subject is not null and a.withdrawn_at is null));
$function$;

CREATE OR REPLACE FUNCTION gdap_private.command_push_visible(subject_input uuid, id_input uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select exists(select 1 from gdap_private.command_recipients r join gdap_private.accounts a on a.subject=r.subject and a.active join gdap_private.command_announcements c on c.id=r.announcement_id and c.withdrawn_at is null where r.subject=subject_input and r.announcement_id=id_input and r.read_at is null);
$function$;

CREATE OR REPLACE FUNCTION gdap_private.unified_inbox(subject_input uuid)
 RETURNS TABLE(id uuid, happened_at timestamp with time zone, read_at timestamp with time zone, item jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select e.id,e.happened_at,r.read_at,jsonb_build_object('id',e.id,'woId',e.wo_id,'project',e.source_table='WO_Proyek','kind',gdap_private.inbox_topic(e),'marketState',case when gdap_private.inbox_topic(e)='market_open' then gdap_private.market_state(subject_input,e) end,'at',e.happened_at,'status',e.to_status,'read',r.read_at is not null)
 from gdap_private.inbox_visible(subject_input) e left join gdap_private.inbox_reads r on r.subject=subject_input and r.event_id=e.id
 union all
 select c.id,c.published_at,r.read_at,jsonb_build_object('id',c.id,'woId',c.title,'project',null,'kind','announcement','at',c.published_at,'status',c.priority,'read',r.read_at is not null,'confirmed',r.confirmed_at is not null)
 from gdap_private.command_recipients r join gdap_private.command_announcements c on c.id=r.announcement_id join gdap_private.accounts a on a.subject=r.subject and a.active where r.subject=subject_input and c.withdrawn_at is null;
$function$;

CREATE OR REPLACE FUNCTION public.gdap_command(token_hash_input text, operation_input text, input jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a gdap_private.accounts; admin_access boolean; can_manage boolean; can_delete boolean; id_value uuid; existing gdap_private.command_announcements; recipients_count integer; cursor_at timestamptz; page_items jsonb; next_id uuid; unread_count integer; scope_value text; role_values text[]; user_values uuid[];
begin
 perform gdap_private.require_server();a:=gdap_private.session_account(token_hash_input);admin_access:=gdap_private.command_can_publish(a.subject);
 can_manage:=admin_access and exists(select 1 from gdap_private.permissions p where p.subject=a.subject and p.module='komando' and p.action='edit');
 can_delete:=admin_access and a.role_name='Administrator' and exists(select 1 from gdap_private.permissions p where p.subject=a.subject and p.module='komando' and p.action='hapus');
 if input is null or jsonb_typeof(input)<>'object' then raise exception 'Isian pengumuman tidak valid.' using errcode='22023';end if;
 if operation_input='context' then
  return jsonb_build_object('canPublish',admin_access,'canManage',can_manage,'canDelete',can_delete,'users',case when admin_access then (select coalesce(jsonb_agg(jsonb_build_object('id',subject,'name',display_name,'role',role_name) order by display_name,subject),'[]'::jsonb) from gdap_private.accounts where active) else '[]'::jsonb end);
 elsif operation_input='publish' then
  if not admin_access then raise exception 'Akses ditolak.' using errcode='42501';end if;
  if input->>'requestId' is null or jsonb_typeof(input->'title') is distinct from 'string' or jsonb_typeof(input->'body') is distinct from 'string' or length(btrim(input->>'title')) not between 1 and 180 or length(btrim(input->>'body')) not between 1 and 6000 or coalesce(input->>'priority','') not in ('normal','important','urgent') or coalesce(input->>'scope','') not in ('all','roles','users') then raise exception 'Lengkapi judul, pesan, prioritas dan penerima.' using errcode='22023';end if;
  id_value:=(input->>'requestId')::uuid;
  -- One logical publication is atomic and retryable even if its response is lost.
  perform pg_advisory_xact_lock(hashtextextended('gdap-command-'||a.subject::text||id_value::text,0));
  select * into existing from gdap_private.command_announcements where author_id=a.subject and request_id=id_value;
  if not found and exists(select 1 from gdap_private.command_announcement_audit h where h.deleted_author=a.subject and h.deleted_request=id_value) then
   raise exception 'Pengumuman ini sudah dihapus.' using errcode='22023';
  end if;
  if found then
   if existing.request_body<>input then raise exception 'ID permintaan sudah digunakan.' using errcode='22023';end if;
   return jsonb_build_object('id',existing.id,'published',true,'replayed',true,'recipients',(select count(*) from gdap_private.command_recipients where announcement_id=existing.id));
  end if;
  if (select count(*) from gdap_private.command_announcements where author_id=a.subject and published_at>now()-interval '1 minute')>=10 then raise exception 'Tunggu sebelum mengirim pengumuman lagi.' using errcode='53300';end if;
  scope_value:=input->>'scope';
  if scope_value='roles' then
   if jsonb_typeof(input->'roles') is distinct from 'array' or jsonb_array_length(input->'roles') not between 1 and 50 then raise exception 'Pilih role penerima.' using errcode='22023';end if;
   select array_agg(value) into role_values from jsonb_array_elements_text(input->'roles');
   if exists(select 1 from unnest(role_values) r where not exists(select 1 from gdap_private.accounts where active and role_name=r)) then raise exception 'Role penerima berubah.' using errcode='22023';end if;
  elsif scope_value='users' then
   if jsonb_typeof(input->'users') is distinct from 'array' or jsonb_array_length(input->'users') not between 1 and 500 then raise exception 'Pilih akun penerima.' using errcode='22023';end if;
   select array_agg(value::uuid) into user_values from jsonb_array_elements_text(input->'users');
   if exists(select 1 from unnest(user_values) u where not exists(select 1 from gdap_private.accounts where active and subject=u)) then raise exception 'Akun penerima berubah.' using errcode='22023';end if;
  end if;
  insert into gdap_private.command_announcements(author_id,author_name,title,body,priority,audience,request_id,request_body)
   values(a.subject,a.display_name,btrim(input->>'title'),btrim(input->>'body'),input->>'priority',jsonb_build_object('scope',scope_value,'roles',role_values,'users',user_values),id_value,input) returning id into id_value;
  insert into gdap_private.command_recipients(announcement_id,subject,display_name,role_name)
   select id_value,subject,display_name,role_name from gdap_private.accounts where active and (scope_value='all' or scope_value='roles' and role_name=any(role_values) or scope_value='users' and subject=any(user_values));
  get diagnostics recipients_count=row_count;
  if recipients_count=0 then raise exception 'Tidak ada penerima aktif.' using errcode='22023';end if;
  if coalesce((select (value->>'enabled')::boolean from gdap_private.configuration where key='work_push'),false) then
   insert into gdap_private.push_deliveries(device_id,device_version,announcement_id,subject)
    select d.id,d.version,id_value,d.subject from gdap_private.push_devices d join gdap_private.command_recipients r on r.subject=d.subject and r.announcement_id=id_value where d.enabled and gdap_private.push_session_valid(d.session_hash,d.subject) on conflict do nothing;
  end if;
  return jsonb_build_object('id',id_value,'published',true,'replayed',false,'recipients',recipients_count);
 elsif operation_input in ('edit','withdraw','delete') then
  if (operation_input='delete' and not can_delete) or (operation_input<>'delete' and not can_manage) then
   raise exception 'Akses ditolak.' using errcode='42501';
  end if;
  id_value:=(input->>'id')::uuid;
  select * into existing from gdap_private.command_announcements where id=id_value for update;
  if not found then raise exception 'Pengumuman tidak tersedia.' using errcode='42501';end if;
  if jsonb_typeof(input->'revision') is distinct from 'number' or input->>'revision' is distinct from existing.revision::text then
   raise exception 'Pengumuman sudah berubah. Buka ulang sebelum melanjutkan.' using errcode='40001';
  end if;
  if operation_input='delete' then
   if input->>'confirmation' is distinct from 'HAPUS' then raise exception 'Ketik HAPUS untuk mengonfirmasi.' using errcode='22023';end if;
   insert into gdap_private.command_announcement_audit(announcement_id,actor,action,deleted_author,deleted_request)
    values(id_value,a.subject,operation_input,existing.author_id,existing.request_id);
   delete from gdap_private.command_announcements where id=id_value;
  else
   if existing.withdrawn_at is not null then raise exception 'Pengumuman sudah ditarik.' using errcode='40001';end if;
   if operation_input='withdraw' then
    update gdap_private.command_announcements set withdrawn_at=clock_timestamp(),revision=revision+1 where id=id_value;
   else
    if jsonb_typeof(input->'title') is distinct from 'string' or jsonb_typeof(input->'body') is distinct from 'string'
     or length(btrim(input->>'title')) not between 1 and 180 or length(btrim(input->>'body')) not between 1 and 6000
     or coalesce(input->>'priority','') not in ('normal','important','urgent') then
     raise exception 'Lengkapi judul, isi, dan prioritas.' using errcode='22023';
    end if;
    if (existing.title,existing.body,existing.priority) is not distinct from (btrim(input->>'title'),btrim(input->>'body'),input->>'priority')
     then return jsonb_build_object('id',id_value,'changed',false);end if;
    update gdap_private.command_announcements set title=btrim(input->>'title'),body=btrim(input->>'body'),
     priority=input->>'priority',edited_at=clock_timestamp(),revision=revision+1 where id=id_value;
    update gdap_private.command_recipients set read_at=null,confirmed_at=null where announcement_id=id_value;
   end if;
   insert into gdap_private.command_announcement_audit(announcement_id,actor,action) values(id_value,a.subject,operation_input);
  end if;
  return jsonb_build_object('id',id_value,'changed',true);
 elsif operation_input in ('detail','confirm') then
  id_value:=(input->>'id')::uuid;
  select c.* into existing from gdap_private.command_announcements c where c.id=id_value
   and (admin_access or (c.withdrawn_at is null and exists(select 1 from gdap_private.command_recipients r where r.announcement_id=c.id and r.subject=a.subject))) for share;
  if not found then raise exception 'Pengumuman tidak tersedia.' using errcode='42501';end if;
  if operation_input='confirm' then
   if existing.withdrawn_at is not null then raise exception 'Pengumuman sudah ditarik.' using errcode='42501';end if;
   if (input ? 'revision' and (jsonb_typeof(input->'revision') is distinct from 'number' or input->>'revision' is distinct from existing.revision::text))
    or (not (input ? 'revision') and existing.revision<>1) then
    raise exception 'Pengumuman sudah berubah. Buka ulang sebelum mengonfirmasi.' using errcode='40001';
   end if;
   update gdap_private.command_recipients set read_at=coalesce(read_at,clock_timestamp()),confirmed_at=coalesce(confirmed_at,clock_timestamp()) where announcement_id=id_value and subject=a.subject;
   if not found then raise exception 'Hanya penerima yang dapat mengonfirmasi.' using errcode='42501';end if;
  elsif existing.withdrawn_at is null then update gdap_private.command_recipients set read_at=coalesce(read_at,clock_timestamp()) where announcement_id=id_value and subject=a.subject;end if;
  return gdap_private.command_detail(a.subject,id_value,admin_access)||jsonb_build_object('canManage',can_manage,'canDelete',can_delete);
 elsif operation_input='list' then
  if coalesce(input->>'mode','received') not in ('received','published') or input->>'mode'='published' and not admin_access then raise exception 'Akses ditolak.' using errcode='42501';end if;
  if length(coalesce(input->>'search',''))>80 or coalesce(input->>'priority','all') not in ('all','normal','important','urgent') then raise exception 'Filter tidak valid.' using errcode='22023';end if;
  id_value:=(input->>'before')::uuid;
  if id_value is not null then select published_at into cursor_at from gdap_private.command_announcements c where c.id=id_value and (admin_access or exists(select 1 from gdap_private.command_recipients r where r.announcement_id=c.id and r.subject=a.subject));if not found then raise exception 'Halaman tidak tersedia.' using errcode='42501';end if;end if;
  with page as (select c.*,r.read_at,r.confirmed_at from gdap_private.command_announcements c left join gdap_private.command_recipients r on r.announcement_id=c.id and r.subject=a.subject
   where (coalesce(input->>'mode','received')='published' or (r.subject is not null and c.withdrawn_at is null)) and (id_value is null or (c.published_at,c.id)<(cursor_at,id_value))
   and (coalesce(input->>'priority','all')='all' or c.priority=input->>'priority') and (coalesce(input->>'search','')='' or c.title ilike '%'||(input->>'search')||'%' or c.body ilike '%'||(input->>'search')||'%') order by c.published_at desc,c.id desc limit 21),shown as(select * from page order by published_at desc,id desc limit 20)
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'title',c.title,'priority',c.priority,'author',c.author_name,'at',c.published_at,'editedAt',c.edited_at,'withdrawnAt',c.withdrawn_at,'readAt',c.read_at,'confirmedAt',c.confirmed_at,
   'total',case when admin_access then (select count(*) from gdap_private.command_recipients rr where rr.announcement_id=c.id) else null end,
   'confirmed',case when admin_access then (select count(*) from gdap_private.command_recipients rr where rr.announcement_id=c.id and rr.confirmed_at is not null) else null end) order by c.published_at desc,c.id desc),'[]'::jsonb),case when (select count(*) from page)>20 then (select id from shown order by published_at,id limit 1) end into page_items,next_id from shown c;
  select count(*) into unread_count from gdap_private.command_recipients r
   join gdap_private.command_announcements c on c.id=r.announcement_id
   where r.subject=a.subject and r.confirmed_at is null and c.withdrawn_at is null;
  return jsonb_build_object('items',page_items,'nextCursor',next_id,'unconfirmed',unread_count,'canPublish',admin_access);
 end if;
 raise exception 'Operasi tidak tersedia.' using errcode='22023';
end $function$;

CREATE OR REPLACE FUNCTION public.gdap_work_inbox_read(token_hash_input text, event_id_input uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a gdap_private.accounts; result jsonb; unread_count integer;
begin
 perform gdap_private.require_server();a:=gdap_private.session_account(token_hash_input);
 if event_id_input is not null and exists(select 1 from gdap_private.command_announcements where id=event_id_input) then
  update gdap_private.command_recipients set read_at=coalesce(read_at,clock_timestamp()) where subject=a.subject and announcement_id=event_id_input and exists(select 1 from gdap_private.command_announcements c where c.id=event_id_input and c.withdrawn_at is null);
  if not found then raise exception 'Akses ditolak.' using errcode='42501';end if;result:='{"kind":"announcement"}'::jsonb;
 else
  result:=public.gdap_work_inbox_read_wo(token_hash_input,event_id_input);
  if event_id_input is null then update gdap_private.command_recipients set read_at=coalesce(read_at,clock_timestamp()) where subject=a.subject and exists(select 1 from gdap_private.command_announcements c where c.id=announcement_id and c.withdrawn_at is null);end if;
 end if;
 select count(*) into unread_count from gdap_private.unified_inbox(a.subject) where read_at is null;
 return result||jsonb_build_object('unread',unread_count);
end $function$;

revoke all on function public.gdap_command(text,text,jsonb),public.gdap_work_inbox_read(text,uuid) from public,anon,authenticated;
grant execute on function public.gdap_command(text,text,jsonb),public.gdap_work_inbox_read(text,uuid) to service_role;
