begin;
-- Vault retains the FCM credential encrypted, independently from the public
-- application and from portable business-data backup exports.
create function public.gdap_push_sender_config(clock_hash_input text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare settings jsonb; account_json jsonb;
begin
 perform gdap_private.require_server();
 select value into settings from gdap_private.configuration where key='work_push';
 if clock_hash_input is null or clock_hash_input !~ '^[0-9a-f]{64}$' or settings->>'clockHash' is null or settings->>'clockHash'<>clock_hash_input then return null;end if;
 select decrypted_secret::jsonb into account_json from vault.decrypted_secrets where name='gdap_fcm_service_account';
 if account_json is null then return jsonb_build_object('configured',false);end if;
 return jsonb_build_object('configured',true,'serviceAccount',account_json);
end $$;
revoke all on function public.gdap_push_sender_config(text) from public,anon,authenticated;
grant execute on function public.gdap_push_sender_config(text) to service_role;

create function gdap_private.push_clock_tick() returns bigint
language plpgsql security definer set search_path='' as $$
declare secret_value text; request_id bigint;
begin
 if not coalesce((select (value->>'enabled')::boolean from gdap_private.configuration where key='work_push'),false) then return null;end if;
 if not exists(select 1 from gdap_private.push_deliveries where (state='pending' and ready_at<=now()) or (state='leased' and leased_at<now()-interval '2 minutes')) then return null;end if;
 select decrypted_secret into secret_value from vault.decrypted_secrets where name='gdap_push_dispatch_secret';
 if secret_value is null then return null;end if;
 select net.http_post(url:='https://ynfqolxzidbjvrujkbda.supabase.co/functions/v1/gdap-push',headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||secret_value),body:='{}'::jsonb,timeout_milliseconds:=60000) into request_id;
 return request_id;
end $$;
revoke all on function gdap_private.push_clock_tick() from public,anon,authenticated;
do $$ declare job_id bigint;
begin
 if not exists(select 1 from cron.job where jobname='gdap-work-push') then
  select cron.schedule('gdap-work-push','* * * * *','select gdap_private.push_clock_tick();') into job_id;
  perform cron.alter_job(job_id,active:=false);
 end if;
end $$;
commit;
