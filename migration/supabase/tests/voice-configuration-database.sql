begin;
select set_config('request.jwt.claim.role','service_role',true);
insert into gdap_private.accounts(subject,username,display_name,role_name) values('bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbc01','voice-config-test-admin','Voice Config Test Admin','Administrator'),('bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbc02','voice-config-test-tech','Voice Config Test Tech','Teknisi');
insert into gdap_private.credentials(subject,password_hash) select subject,'$gdap$pbkdf2-sha256$1$600000$'||repeat('a',64)||'$'||repeat('b',64) from gdap_private.accounts where username like 'voice-config-test-%';
create temp table voice_configuration_result(checks integer) on commit drop;
do $test$
declare attempt jsonb; data jsonb; result jsonb; secret_count integer; rejected boolean; checks integer:=0;
begin
 attempt:=public.gdap_login_begin('voice-config-test-admin','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('a',64));
 attempt:=public.gdap_login_begin('voice-config-test-tech','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('b',64));
 result:=public.gdap_voice_configuration(repeat('a',64));
 if result ? 'apiSecret' or result ? 'apiKey' or (result->>'enabled')::boolean then raise exception 'Unsafe initial configuration status';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_voice_configuration(repeat('b',64));exception when insufficient_privilege then rejected:=true;end;if not rejected then raise exception 'Nonadmin can inspect config';end if;checks:=checks+1;
 data:=jsonb_build_object('serverUrl','wss://gdap-team-dev-enwiygsx.livekit.cloud','apiKey','APISYNTHETICKEY123','apiSecret','SYNTHETIC-'||repeat('x',40),'revision',result->>'revision');
 rejected:=false;begin perform public.gdap_voice_configuration(repeat('a',64),data||jsonb_build_object('apiSecret',repeat('•',40)));exception when invalid_parameter_value then rejected:=true;end;if not rejected then raise exception 'Masked secret accepted';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_voice_configuration(repeat('b',64),data);exception when insufficient_privilege then rejected:=true;end;if not rejected then raise exception 'Nonadmin can write config';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_voice_configuration(repeat('a',64),data||'{"serverUrl":"wss://evil.example"}');exception when invalid_parameter_value then rejected:=true;end;if not rejected then raise exception 'Unapproved project host accepted';end if;checks:=checks+1;
 result:=public.gdap_voice_configuration(repeat('a',64),data);
 if not(result->>'configured')::boolean or(result->>'enabled')::boolean or(result->>'verified')::boolean or result::text like '%SYNTHETIC%' then raise exception 'Secret exposed or calls activated before verification';end if;checks:=checks+1;
 if not exists(select 1 from vault.decrypted_secrets where name='gdap_livekit_config' and decrypted_secret::jsonb->>'apiSecret'=data->>'apiSecret') or exists(select 1 from vault.secrets where name='gdap_livekit_config' and secret like '%SYNTHETIC%') then raise exception 'Vault encryption/save failed';end if;checks:=checks+1;
 if (select value::text from gdap_private.configuration where key='voice_provider') like '%SYNTHETIC%' then raise exception 'Credential copied into ordinary configuration';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_voice_configuration(repeat('a',64),data);exception when serialization_failure then rejected:=true;end;if not rejected then raise exception 'Stale config revision overwritten';end if;checks:=checks+1;
 data:=data||jsonb_build_object('revision',result->>'revision','apiSecret','SYNTHETIC-ROTATION-'||repeat('y',40));result:=public.gdap_voice_configuration(repeat('a',64),data);
 if (select count(*) from vault.secrets where name='gdap_livekit_config')<>1 or result::text like '%SYNTHETIC%' then raise exception 'Secret rotation duplicates or exposes credentials';end if;checks:=checks+1;
 if has_function_privilege('anon','public.gdap_voice_configuration(text,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.gdap_voice_configuration(text,jsonb)','EXECUTE') then raise exception 'Public credential endpoint exposed';end if;checks:=checks+1;
 insert into voice_configuration_result values(checks);
end $test$;
select checks,'Voice configuration guards, encryption, rotation and no-secret response checks passed; rolled back' as result from voice_configuration_result;
rollback;
