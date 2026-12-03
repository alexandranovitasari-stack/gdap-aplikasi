begin;
create table gdap_private.notification_limits (
 subject uuid primary key references gdap_private.accounts(subject),
 window_start timestamptz not null,
 request_count integer not null
);
alter table gdap_private.notification_limits enable row level security;
revoke all on gdap_private.notification_limits from public,anon,authenticated;
create function gdap_private.notification_actor(token_hash_input text,method_input text) returns gdap_private.accounts
language plpgsql stable security definer set search_path='' as $$
declare actor gdap_private.accounts;
begin
 perform gdap_private.require_server();actor:=gdap_private.session_account(token_hash_input);
 if method_input not in ('kirimPengumumanAdministrator','sendTelegramMessage') or method_input is null then raise exception 'Operasi tidak diizinkan.' using errcode='42501';end if;
 perform set_config('request.jwt.claim.sub',actor.subject::text,true);
 perform gdap_private.require_permission('komando','tambah');return actor;
end;
$$;
create function public.gdap_notification_context(token_hash_input text,method_input text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare context jsonb;
begin
 perform gdap_private.notification_actor(token_hash_input,method_input);
 context:=public.gdap_operational_context(token_hash_input,'getSesiAkses');
 return jsonb_set(context,'{tables}',(context->'tables')||jsonb_build_object('Data_Settings',gdap_private.business_read('Data_Settings')));
end;
$$;
create function public.gdap_notification_commit(token_hash_input text,method_input text,settings_revision uuid,notifications_input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor gdap_private.accounts; current_revision uuid; notification jsonb; count_input integer; attempts integer; change_uuid uuid; message_data jsonb;
begin
 actor:=gdap_private.notification_actor(token_hash_input,method_input);
 select revision into current_revision from gdap_private.business_tables where name='Data_Settings' for share;
 if current_revision is distinct from settings_revision then raise exception 'Pengaturan berubah.' using errcode='40001';end if;
 if jsonb_typeof(notifications_input) is distinct from 'array' then raise exception 'Notifikasi tidak valid.';end if;
 count_input:=jsonb_array_length(notifications_input);
 if count_input<1 or count_input>4 then raise exception 'Tujuan notifikasi belum dikonfigurasi.';end if;
 for notification in select value from jsonb_array_elements(notifications_input) loop
  if coalesce(notification->>'url','') !~ '^https://api\.telegram\.org/bot[0-9]+:[A-Za-z0-9_-]+/sendMessage$' or notification#>>'{options,method}' is distinct from 'post' then raise exception 'Tujuan notifikasi tidak diizinkan.' using errcode='42501';end if;
  message_data:=(notification#>>'{options,payload}')::jsonb;
  if length(message_data->>'text') not between 1 and 4096 or coalesce(message_data->>'chat_id','')='' then raise exception 'Isi notifikasi tidak valid.';end if;
 end loop;
 insert into gdap_private.notification_limits(subject,window_start,request_count) values(actor.subject,now(),1)
 on conflict(subject) do update set window_start=case when gdap_private.notification_limits.window_start<=now()-interval '1 minute' then now() else gdap_private.notification_limits.window_start end,
 request_count=case when gdap_private.notification_limits.window_start<=now()-interval '1 minute' then 1 else gdap_private.notification_limits.request_count+1 end returning request_count into attempts;
 if attempts>10 then raise exception 'Batas notifikasi tercapai.' using errcode='53300';end if;
 insert into gdap_private.business_changes(actor,method,previous_tables) values(actor.subject,method_input,'{}'::jsonb) returning id into change_uuid;
 insert into gdap_private.integration_outbox(change_id,payload,state) select change_uuid,value,'migration_hold' from jsonb_array_elements(notifications_input);
 return jsonb_build_object('queued',count_input,'delivered',false,'state','migration_hold');
end;
$$;
revoke all on function gdap_private.notification_actor(text,text),public.gdap_notification_context(text,text),public.gdap_notification_commit(text,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.gdap_notification_context(text,text),public.gdap_notification_commit(text,text,uuid,jsonb) to service_role;
commit;
