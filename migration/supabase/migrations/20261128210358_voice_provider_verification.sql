begin;
create function public.gdap_voice_verify_begin(token_hash_input text) returns jsonb language plpgsql security definer set search_path='' as $$
declare a gdap_private.accounts; meta jsonb; credential jsonb; attempt uuid;
begin
 perform gdap_private.require_server();a:=gdap_private.session_account(token_hash_input);
 if a.role_name<>'Administrator' then raise exception 'Khusus Administrator.' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended('gdap-livekit-settings',0));
 select value into meta from gdap_private.configuration where key='voice_provider';
 if meta->>'revision' is null then raise exception 'Konfigurasi belum tersedia.' using errcode='22023';end if;
 if (meta->>'lastVerifyAt')::timestamptz>clock_timestamp()-interval '30 seconds' then raise exception 'Tunggu sebelum mengulang pemeriksaan.' using errcode='53300';end if;
 select decrypted_secret::jsonb into credential from vault.decrypted_secrets where name='gdap_livekit_config';
 if credential is null then raise exception 'Konfigurasi belum tersedia.' using errcode='22023';end if;
 attempt:=gen_random_uuid();update gdap_private.configuration set value=value||jsonb_build_object('lastVerifyAt',clock_timestamp(),'verifyAttempt',attempt) where key='voice_provider';
 return jsonb_build_object('revision',meta->>'revision','attempt',attempt,'credentials',credential);
end $$;
create function public.gdap_voice_verify_finish(token_hash_input text,revision_input uuid,attempt_input uuid,outcome_input text) returns jsonb language plpgsql security definer set search_path='' as $$
declare a gdap_private.accounts; meta jsonb;
begin
 perform gdap_private.require_server();a:=gdap_private.session_account(token_hash_input);
 if a.role_name<>'Administrator' then raise exception 'Khusus Administrator.' using errcode='42501';end if;
 if outcome_input is null or outcome_input not in ('ok','credentials_rejected','provider_busy','unreachable','invalid_configuration','invalid_response') then raise exception 'Hasil pemeriksaan tidak valid.' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('gdap-livekit-settings',0));select value into meta from gdap_private.configuration where key='voice_provider';
 if revision_input is null or attempt_input is null or meta->>'revision' is distinct from revision_input::text or meta->>'verifyAttempt' is distinct from attempt_input::text or (meta->>'lastVerifyAt')::timestamptz<clock_timestamp()-interval '1 minute' then raise exception 'Konfigurasi berubah. Ulangi pemeriksaan.' using errcode='40001';end if;
 update gdap_private.configuration set value=(value-'verifyAttempt')||jsonb_build_object('verified',outcome_input='ok','verificationCode',outcome_input,'verifiedAt',clock_timestamp(),'enabled',false) where key='voice_provider';
 return public.gdap_voice_configuration(token_hash_input);
end $$;
revoke all on function public.gdap_voice_verify_begin(text),public.gdap_voice_verify_finish(text,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.gdap_voice_verify_begin(text),public.gdap_voice_verify_finish(text,uuid,uuid,text) to service_role;
do $adapt$ declare definition text;needle text;begin
 definition:=pg_get_functiondef('public.gdap_voice_configuration(text,jsonb)'::regprocedure);
 needle:=$n$'verified',false,'enabled',false,'updatedAt',meta->>'updatedAt'$n$;
 if position(needle in definition)=0 then raise exception 'Inspect current voice configuration response';end if;
 execute replace(definition,needle,$n$'verified',coalesce((meta->>'verified')::boolean,false),'verificationCode',meta->>'verificationCode','verifiedAt',meta->>'verifiedAt','enabled',false,'updatedAt',meta->>'updatedAt'$n$);
end $adapt$;
commit;
