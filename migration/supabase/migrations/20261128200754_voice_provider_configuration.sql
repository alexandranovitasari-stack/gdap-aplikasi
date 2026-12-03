begin;
create function public.gdap_voice_configuration(token_hash_input text,input jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a gdap_private.accounts; secret_id uuid; meta jsonb; new_revision uuid;
begin
 perform gdap_private.require_server();a:=gdap_private.session_account(token_hash_input);
 if a.role_name<>'Administrator' then raise exception 'Khusus Administrator.' using errcode='42501';end if;
 if input is not null then perform pg_advisory_xact_lock(hashtextextended('gdap-livekit-settings',0));end if;
 select value into meta from gdap_private.configuration where key='voice_provider';
 select id into secret_id from vault.secrets where name='gdap_livekit_config';
 if input is not null then
  if jsonb_typeof(input) is distinct from 'object' or input->>'serverUrl' is distinct from 'wss://gdap-dev-unconfigured.livekit.cloud' or coalesce(input->>'apiKey','') !~ '^API[A-Za-z0-9_-]{5,197}$' or length(coalesce(input->>'apiSecret','')) not between 20 and 512 or input->>'apiSecret' ~ '\s' then raise exception 'Konfigurasi LiveKit tidak valid.' using errcode='22023';end if;
  if coalesce(input->>'revision','')<>coalesce(meta->>'revision','') then raise exception 'Konfigurasi berubah. Periksa ulang.' using errcode='40001';end if;
  if secret_id is null then
   secret_id:=vault.create_secret(jsonb_build_object('serverUrl',input->>'serverUrl','apiKey',input->>'apiKey','apiSecret',input->>'apiSecret')::text,'gdap_livekit_config','Server-only LiveKit credential for GDAP voice');
  else perform vault.update_secret(secret_id,jsonb_build_object('serverUrl',input->>'serverUrl','apiKey',input->>'apiKey','apiSecret',input->>'apiSecret')::text);end if;
  new_revision:=gen_random_uuid();meta:=jsonb_build_object('serverUrl',input->>'serverUrl','projectId','p_171rj3qblbw','revision',new_revision,'updatedAt',clock_timestamp(),'updatedBy',a.subject,'verified',false,'enabled',false);
  insert into gdap_private.configuration(key,value) values('voice_provider',meta) on conflict(key) do update set value=excluded.value;
 end if;
 -- Never return API key, secret, Vault IDs, or a provider token to clients.
 return jsonb_build_object('configured',secret_id is not null,'serverUrl','wss://gdap-dev-unconfigured.livekit.cloud','projectId','p_171rj3qblbw','revision',meta->>'revision','verified',false,'enabled',false,'updatedAt',meta->>'updatedAt');
end $$;
revoke all on function public.gdap_voice_configuration(text,jsonb) from public,anon,authenticated;
grant execute on function public.gdap_voice_configuration(text,jsonb) to service_role;
commit;
