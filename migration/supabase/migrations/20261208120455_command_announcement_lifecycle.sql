begin;

alter table gdap_private.command_announcements
 add column expires_at timestamptz,
 add column deleted_at timestamptz,
 add column deleted_by uuid references gdap_private.accounts(subject);
alter table gdap_private.push_deliveries add column reminder_day date;

drop index if exists gdap_private.push_deliveries_announcement_idx;
create unique index push_deliveries_announcement_idx on gdap_private.push_deliveries(device_id,announcement_id)
 where announcement_id is not null and reminder_day is null;
create unique index push_deliveries_announcement_reminder_idx on gdap_private.push_deliveries(device_id,announcement_id,reminder_day)
 where announcement_id is not null and reminder_day is not null;
create index command_announcements_active_expiry_idx on gdap_private.command_announcements(expires_at)
 where deleted_at is null and expires_at is not null;

create or replace function gdap_private.command_detail(subject_input uuid,id_input uuid,admin_input boolean) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',a.id,'title',a.title,'body',a.body,'priority',a.priority,'author',a.author_name,
 'at',a.published_at,'expiresAt',a.expires_at,'canDelete',admin_input,'canEdit',admin_input,
 'recipient',r.subject is not null,'readAt',r.read_at,'confirmedAt',r.confirmed_at,
 'recipients',case when admin_input then (select jsonb_agg(jsonb_build_object('name',rr.display_name,'role',rr.role_name,'readAt',rr.read_at,'confirmedAt',rr.confirmed_at) order by rr.display_name,rr.subject) from gdap_private.command_recipients rr where rr.announcement_id=a.id) else null end)
 from gdap_private.command_announcements a
 left join gdap_private.command_recipients r on r.announcement_id=a.id and r.subject=subject_input
 where a.id=id_input and a.deleted_at is null and (a.expires_at is null or a.expires_at>now())
 and (admin_input or r.subject is not null);
$$;

create function gdap_private.command_push_delivery_visible(subject_input uuid,id_input uuid,reminder_day_input date) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from gdap_private.command_recipients r
  join gdap_private.command_announcements c on c.id=r.announcement_id
  join gdap_private.accounts a on a.subject=r.subject and a.active
  where r.subject=subject_input and c.id=id_input and c.deleted_at is null
   and (c.expires_at is null or c.expires_at>now())
   and ((reminder_day_input is null and r.read_at is null)
    or (reminder_day_input is not null and reminder_day_input=(now() at time zone 'Asia/Jakarta')::date
     and c.priority in ('important','urgent')))
 );
$$;

create function gdap_private.enqueue_command_reminders() returns integer
language plpgsql security definer set search_path='' as $$
declare reminder_day_value date:=(clock_timestamp() at time zone 'Asia/Jakarta')::date; inserted_count integer;
begin
 if not coalesce((select (value->>'enabled')::boolean from gdap_private.configuration where key='work_push'),false) then return 0;end if;
 insert into gdap_private.push_deliveries(device_id,device_version,announcement_id,reminder_day,subject,ready_at)
 select d.id,d.version,c.id,reminder_day_value,r.subject,clock_timestamp()
 from gdap_private.command_announcements c
 join gdap_private.command_recipients r on r.announcement_id=c.id
 join gdap_private.accounts a on a.subject=r.subject and a.active
 join gdap_private.push_devices d on d.subject=r.subject and d.enabled
 where c.priority in ('important','urgent') and c.deleted_at is null and (c.expires_at is null or c.expires_at>clock_timestamp())
  and c.published_at<(reminder_day_value::timestamp at time zone 'Asia/Jakarta')
  and gdap_private.push_session_valid(d.session_hash,d.subject)
 on conflict do nothing;
 get diagnostics inserted_count=row_count;
 return inserted_count;
end $$;

revoke all on function gdap_private.command_push_delivery_visible(uuid,uuid,date),gdap_private.enqueue_command_reminders() from public,anon,authenticated;
grant execute on function gdap_private.enqueue_command_reminders() to postgres;

do $command_patch$
declare definition text; needle text;
begin
 definition:=pg_get_functiondef('public.gdap_command(text,text,jsonb)'::regprocedure);

 needle:=$n$coalesce(input->>'priority','') not in ('normal','important','urgent') or coalesce(input->>'scope','') not in ('all','roles','users')$n$;
 if position(needle in definition)=0 then raise exception 'Inspect command publication validation before adding retention';end if;
 definition:=replace(definition,needle,$n$coalesce(input->>'priority','') not in ('normal','important','urgent') or coalesce(input->>'retention','week') not in ('1day','2days','3days','week','month','forever') or coalesce(input->>'scope','') not in ('all','roles','users')$n$);

 needle:=$n$insert into gdap_private.command_announcements(author_id,author_name,title,body,priority,audience,request_id,request_body)
   values(a.subject,a.display_name,btrim(input->>'title'),btrim(input->>'body'),input->>'priority',jsonb_build_object('scope',scope_value,'roles',role_values,'users',user_values),id_value,input) returning id into id_value;$n$;
 if position(needle in definition)=0 then raise exception 'Inspect command publication insert before adding expiry';end if;
 definition:=replace(definition,needle,$n$insert into gdap_private.command_announcements(author_id,author_name,title,body,priority,audience,request_id,request_body,expires_at)
   values(a.subject,a.display_name,btrim(input->>'title'),btrim(input->>'body'),input->>'priority',jsonb_build_object('scope',scope_value,'roles',role_values,'users',user_values),id_value,input,
    case coalesce(input->>'retention','week') when '1day' then clock_timestamp()+interval '1 day' when '2days' then clock_timestamp()+interval '2 days' when '3days' then clock_timestamp()+interval '3 days' when 'week' then clock_timestamp()+interval '7 days' when 'month' then clock_timestamp()+interval '1 month' else null end) returning id into id_value;$n$);

 needle:=$n$ elsif operation_input in ('detail','confirm') then$n$;
 if position(needle in definition)=0 then raise exception 'Inspect command operations before adding editing and deletion';end if;
 definition:=replace(definition,needle,$n$ elsif operation_input='edit' then
  if not admin_access then raise exception 'Akses ditolak.' using errcode='42501';end if;
  id_value:=(input->>'id')::uuid;
  if jsonb_typeof(input->'title') is distinct from 'string' or jsonb_typeof(input->'body') is distinct from 'string'
   or length(btrim(coalesce(input->>'title',''))) not between 1 and 180 or length(btrim(coalesce(input->>'body',''))) not between 1 and 6000 then
   raise exception 'Lengkapi judul dan isi pengumuman.' using errcode='22023';
  end if;
  update gdap_private.command_announcements set title=btrim(input->>'title'),body=btrim(input->>'body')
   where id=id_value and deleted_at is null and (expires_at is null or expires_at>clock_timestamp()) returning * into existing;
  if not found then raise exception 'Pengumuman tidak tersedia.' using errcode='42501';end if;
  return jsonb_build_object('id',id_value,'updated',true);
 elsif operation_input='delete' then
  if not admin_access then raise exception 'Akses ditolak.' using errcode='42501';end if;
  id_value:=(input->>'id')::uuid;
  update gdap_private.command_announcements set deleted_at=coalesce(deleted_at,clock_timestamp()),deleted_by=case when deleted_at is null then a.subject else deleted_by end
   where id=id_value returning * into existing;
  if not found then raise exception 'Pengumuman tidak tersedia.' using errcode='42501';end if;
  update gdap_private.push_deliveries set state='cancelled',lease=null,error_code='ANNOUNCEMENT_DELETED'
   where announcement_id=id_value and state in ('pending','leased');
  return jsonb_build_object('id',id_value,'deleted',true);
 elsif operation_input in ('detail','confirm') then$n$);

 needle:=$n$if not exists(select 1 from gdap_private.command_announcements c where c.id=id_value and (admin_access or exists(select 1 from gdap_private.command_recipients r where r.announcement_id=c.id and r.subject=a.subject))) then$n$;
 if position(needle in definition)=0 then raise exception 'Inspect command detail authorization before adding lifecycle checks';end if;
 definition:=replace(definition,needle,$n$if not exists(select 1 from gdap_private.command_announcements c where c.id=id_value and c.deleted_at is null and (c.expires_at is null or c.expires_at>now()) and (admin_access or exists(select 1 from gdap_private.command_recipients r where r.announcement_id=c.id and r.subject=a.subject))) then$n$);

 needle:=$n$where c.id=id_value and (admin_access or exists(select 1 from gdap_private.command_recipients r where r.announcement_id=c.id and r.subject=a.subject));if not found then$n$;
 if position(needle in definition)=0 then raise exception 'Inspect command cursor authorization before adding lifecycle checks';end if;
 definition:=replace(definition,needle,$n$where c.id=id_value and c.deleted_at is null and (c.expires_at is null or c.expires_at>now()) and (admin_access or exists(select 1 from gdap_private.command_recipients r where r.announcement_id=c.id and r.subject=a.subject));if not found then$n$);

 needle:=$n$where (coalesce(input->>'mode','received')='published' or r.subject is not null) and (id_value is null or (c.published_at,c.id)<(cursor_at,id_value))$n$;
 if position(needle in definition)=0 then raise exception 'Inspect command listing before adding lifecycle filters';end if;
 definition:=replace(definition,needle,$n$where c.deleted_at is null and (c.expires_at is null or c.expires_at>now())
    and (coalesce(input->>'mode','received')='published' or r.subject is not null) and (id_value is null or (c.published_at,c.id)<(cursor_at,id_value))$n$);

 needle:=$n$'confirmedAt',c.confirmed_at,$n$;
 if position(needle in definition)=0 then raise exception 'Inspect command list output before exposing expiry';end if;
 definition:=replace(definition,needle,$n$'confirmedAt',c.confirmed_at,'expiresAt',c.expires_at,$n$);

 needle:=$n$select count(*) into unread_count from gdap_private.command_recipients where subject=a.subject and confirmed_at is null;$n$;
 if position(needle in definition)=0 then raise exception 'Inspect command unread count before adding lifecycle filters';end if;
 definition:=replace(definition,needle,$n$select count(*) into unread_count from gdap_private.command_recipients r
   join gdap_private.command_announcements c on c.id=r.announcement_id
   where r.subject=a.subject and r.confirmed_at is null and c.deleted_at is null and (c.expires_at is null or c.expires_at>now());$n$);
 execute definition;
end $command_patch$;

do $inbox_patch$
declare definition text; needle text;
begin
 definition:=pg_get_functiondef('gdap_private.unified_inbox(uuid)'::regprocedure);
 needle:=$n$where r.subject=subject_input;$n$;
 if position(needle in definition)=0 then raise exception 'Inspect unified inbox before applying announcement visibility';end if;
 execute replace(definition,needle,$n$where r.subject=subject_input and c.deleted_at is null and (c.expires_at is null or c.expires_at>now());$n$);
end $inbox_patch$;

create or replace function gdap_private.command_push_visible(subject_input uuid,id_input uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select gdap_private.command_push_delivery_visible(subject_input,id_input,null);
$$;

create or replace function public.gdap_push_claim() returns jsonb
language plpgsql security definer set search_path='' as $$
declare rows_out jsonb;
begin
 perform gdap_private.require_server();
 if not coalesce((select (value->>'enabled')::boolean from gdap_private.configuration where key='work_push'),false) then return '[]'::jsonb;end if;
 update gdap_private.push_deliveries q set state='cancelled',lease=null,error_code='STALE'
 where q.state in ('pending','leased') and (q.created_at<now()-interval '1 day' or q.attempts>=5 or not exists(
  select 1 from gdap_private.push_devices d where d.id=q.device_id and d.enabled and d.version=q.device_version and d.subject=q.subject
  and gdap_private.push_session_valid(d.session_hash,d.subject)
  and ((q.event_id is not null and exists(select 1 from gdap_private.push_event_visible(q.subject,q.event_id)) and not exists(select 1 from gdap_private.inbox_reads r where r.subject=q.subject and r.event_id=q.event_id))
   or (q.announcement_id is not null and gdap_private.command_push_delivery_visible(q.subject,q.announcement_id,q.reminder_day))));
 with candidates as (
  select q.id from gdap_private.push_deliveries q where q.attempts<5 and ((q.state='pending' and q.ready_at<=now()) or (q.state='leased' and q.leased_at<now()-interval '2 minutes')) order by q.created_at limit 20 for update skip locked
 ), claimed as (
  update gdap_private.push_deliveries q set state='leased',lease=gen_random_uuid(),leased_at=now(),attempts=attempts+1 from candidates c where q.id=c.id returning q.*
 ) select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'lease',c.lease,'eventId',coalesce(c.event_id,c.announcement_id),
  'kind',case when c.announcement_id is not null then 'announcement' else (select gdap_private.inbox_topic(ev) from gdap_private.wo_events ev where ev.id=c.event_id) end,
  'reminder',c.reminder_day is not null,'priority',case when c.announcement_id is not null then (select ca.priority from gdap_private.command_announcements ca where ca.id=c.announcement_id) end,
  'platform',d.platform,'token',d.token)),'[]'::jsonb) into rows_out
  from claimed c join gdap_private.push_devices d on d.id=c.device_id;
 return rows_out;
end $$;
revoke all on function gdap_private.command_detail(uuid,uuid,boolean),gdap_private.command_push_delivery_visible(uuid,uuid,date),gdap_private.enqueue_command_reminders(),public.gdap_push_claim() from public,anon,authenticated;
grant execute on function public.gdap_push_claim() to service_role;

do $reminder_cron$
declare job_id bigint;
begin
 if coalesce(current_setting('cron.timezone',true),'GMT') not in ('GMT','UTC') then raise exception 'Pengingat harian memerlukan zona waktu Cron UTC.';end if;
 select jobid into job_id from cron.job where jobname='gdap-command-reminders';
 if job_id is null then
  select cron.schedule('gdap-command-reminders','0 2 * * *','select gdap_private.enqueue_command_reminders();') into job_id;
 end if;
 perform cron.alter_job(job_id,active:=true);
end $reminder_cron$;

commit;
