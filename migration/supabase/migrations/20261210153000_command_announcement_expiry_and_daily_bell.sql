begin;
set local lock_timeout='3s';

alter table gdap_private.command_announcements
 add column expires_at timestamptz,
 add constraint command_announcements_expiry_after_publish check(expires_at is null or expires_at>published_at);
create index command_announcements_active_expiry_idx on gdap_private.command_announcements(expires_at) where expires_at is not null;

-- Existing announcements keep their current lifetime. New ones receive an
-- explicit expiry selected by the publisher (default 30 days for older clients).
do $patch$
declare definition text;old_fragment text;new_fragment text;
begin
 definition:=pg_get_functiondef('gdap_private.command_detail(uuid,uuid,boolean)'::regprocedure);
 old_fragment:='''revision'',a.revision';new_fragment:='''expiresAt'',a.expires_at,''revision'',a.revision';
 if position(old_fragment in definition)=0 then raise exception 'Inspect command detail fields before patching.';end if;
 definition:=replace(definition,old_fragment,new_fragment);
 old_fragment:='where a.id=id_input and (admin_input or (r.subject is not null and a.withdrawn_at is null));';
 new_fragment:='where a.id=id_input and (admin_input or (r.subject is not null and a.withdrawn_at is null and (a.expires_at is null or a.expires_at>now())));';
 if position(old_fragment in definition)=0 then raise exception 'Inspect command detail access before patching.';end if;
 definition:=replace(definition,old_fragment,new_fragment);
 execute definition;

 definition:=pg_get_functiondef('gdap_private.command_push_visible(uuid,uuid)'::regprocedure);
 old_fragment:='c.withdrawn_at is null where r.subject=subject_input';
 new_fragment:='c.withdrawn_at is null and (c.expires_at is null or c.expires_at>now()) where r.subject=subject_input';
 if position(old_fragment in definition)=0 then raise exception 'Inspect command push visibility before patching.';end if;
 definition:=replace(definition,old_fragment,new_fragment);
 execute definition;

 definition:=pg_get_functiondef('public.gdap_command(text,text,jsonb)'::regprocedure);
 old_fragment:='scope_value text; role_values text[]; user_values uuid[];';
 new_fragment:='scope_value text; role_values text[]; user_values uuid[]; retention_value integer; retention_unit text;';
 if position(old_fragment in definition)=0 then raise exception 'Inspect command retention variables before patching.';end if;
 definition:=replace(definition,old_fragment,new_fragment);

 old_fragment:='if input->>''requestId'' is null or jsonb_typeof(input->''title'') is distinct from ''string'' or jsonb_typeof(input->''body'') is distinct from ''string'' or length(btrim(input->>''title'')) not between 1 and 180 or length(btrim(input->>''body'')) not between 1 and 6000 or coalesce(input->>''priority'','''') not in (''normal'',''important'',''urgent'') or coalesce(input->>''scope'','''') not in (''all'',''roles'',''users'') then raise exception ''Lengkapi judul, pesan, prioritas dan penerima.'' using errcode=''22023'';end if;';
 new_fragment:=old_fragment||E'\n  if input ? ''retentionValue'' and (jsonb_typeof(input->''retentionValue'') is distinct from ''number'' or input->>''retentionValue'' !~ ''^[0-9]{1,3}$'') then raise exception ''Masa tampil pengumuman tidak valid.'' using errcode=''22023'';end if;\n  if input ? ''retentionUnit'' and coalesce(input->>''retentionUnit'','''') not in (''day'',''week'',''month'') then raise exception ''Satuan masa tampil tidak valid.'' using errcode=''22023'';end if;\n  retention_value:=coalesce((input->>''retentionValue'')::integer,30);retention_unit:=coalesce(input->>''retentionUnit'',''day'');\n  if not ((retention_unit=''day'' and retention_value between 1 and 365) or (retention_unit=''week'' and retention_value between 1 and 52) or (retention_unit=''month'' and retention_value between 1 and 12)) then raise exception ''Masa tampil maksimal 365 hari, 52 minggu, atau 12 bulan.'' using errcode=''22023'';end if;';
 if position(old_fragment in definition)=0 then raise exception 'Inspect command publish validation before patching.';end if;
 definition:=replace(definition,old_fragment,new_fragment);

 old_fragment:='insert into gdap_private.command_announcements(author_id,author_name,title,body,priority,audience,request_id,request_body)';
 new_fragment:='insert into gdap_private.command_announcements(author_id,author_name,title,body,priority,audience,request_id,request_body,expires_at)';
 if position(old_fragment in definition)=0 then raise exception 'Inspect command insert columns before patching.';end if;
 definition:=replace(definition,old_fragment,new_fragment);
 old_fragment:='values(a.subject,a.display_name,btrim(input->>''title''),btrim(input->>''body''),input->>''priority'',jsonb_build_object(''scope'',scope_value,''roles'',role_values,''users'',user_values),id_value,input) returning id into id_value;';
 new_fragment:='values(a.subject,a.display_name,btrim(input->>''title''),btrim(input->>''body''),input->>''priority'',jsonb_build_object(''scope'',scope_value,''roles'',role_values,''users'',user_values),id_value,input,clock_timestamp()+case retention_unit when ''day'' then make_interval(days=>retention_value) when ''week'' then make_interval(days=>retention_value*7) else make_interval(months=>retention_value) end) returning id into id_value;';
 if position(old_fragment in definition)=0 then raise exception 'Inspect command insert values before patching.';end if;
 definition:=replace(definition,old_fragment,new_fragment);

 old_fragment:='and (admin_access or (c.withdrawn_at is null and exists(select 1 from gdap_private.command_recipients r where r.announcement_id=c.id and r.subject=a.subject)))';
 new_fragment:='and (admin_access or (c.withdrawn_at is null and (c.expires_at is null or c.expires_at>now()) and exists(select 1 from gdap_private.command_recipients r where r.announcement_id=c.id and r.subject=a.subject)))';
 if position(old_fragment in definition)=0 then raise exception 'Inspect command detail authorization before patching.';end if;
 definition:=replace(definition,old_fragment,new_fragment);

 old_fragment:='''editedAt'',c.edited_at,''withdrawnAt'',c.withdrawn_at,''readAt'',c.read_at';
 new_fragment:='''editedAt'',c.edited_at,''expiresAt'',c.expires_at,''withdrawnAt'',c.withdrawn_at,''readAt'',c.read_at';
 if position(old_fragment in definition)=0 then raise exception 'Inspect command list fields before patching.';end if;
 definition:=replace(definition,old_fragment,new_fragment);

 old_fragment:='(r.subject is not null and c.withdrawn_at is null)';
 new_fragment:='(r.subject is not null and c.withdrawn_at is null and (c.expires_at is null or c.expires_at>now()))';
 if position(old_fragment in definition)=0 then raise exception 'Inspect active command list filter before patching.';end if;
 definition:=replace(definition,old_fragment,new_fragment);

 old_fragment:='where r.subject=a.subject and r.confirmed_at is null and c.withdrawn_at is null;';
 new_fragment:='where r.subject=a.subject and r.confirmed_at is null and c.withdrawn_at is null and (c.expires_at is null or c.expires_at>now());';
 if position(old_fragment in definition)=0 then raise exception 'Inspect unconfirmed count before patching.';end if;
 definition:=replace(definition,old_fragment,new_fragment);
 execute definition;
end $patch$;

create or replace function gdap_private.unified_inbox(subject_input uuid)
returns table(id uuid,happened_at timestamptz,read_at timestamptz,item jsonb)
language sql stable security definer set search_path='' as $function$
 with announcement_items as (
  select c.id,c.published_at,c.title,c.priority,r.confirmed_at,
   case when c.priority='normal' then case when r.confirmed_at is null then null else r.read_at end
        when c.priority in('important','urgent') and r.read_at<(date_trunc('day',now() at time zone 'Asia/Jakarta') at time zone 'Asia/Jakarta') then null else r.read_at end as bell_read_at
  from gdap_private.command_recipients r
  join gdap_private.command_announcements c on c.id=r.announcement_id
  join gdap_private.accounts a on a.subject=r.subject and a.active
  where r.subject=subject_input and c.withdrawn_at is null and (c.expires_at is null or c.expires_at>now())
   and (c.priority<>'normal' or r.confirmed_at is null)
 )
 select e.id,e.happened_at,r.read_at,jsonb_build_object('id',e.id,'woId',e.wo_id,'project',e.source_table='WO_Proyek','kind',gdap_private.inbox_topic(e),'marketState',case when gdap_private.inbox_topic(e)='market_open' then gdap_private.market_state(subject_input,e) end,'at',e.happened_at,'status',e.to_status,'read',r.read_at is not null)
 from gdap_private.inbox_visible(subject_input) e left join gdap_private.inbox_reads r on r.subject=subject_input and r.event_id=e.id
 union all
 select id,published_at,bell_read_at,jsonb_build_object('id',id,'woId',title,'project',null,'kind','announcement','at',published_at,'status',priority,'read',bell_read_at is not null,'confirmed',confirmed_at is not null)
 from announcement_items;
$function$;

revoke all on function gdap_private.unified_inbox(uuid) from public,anon,authenticated;
commit;
