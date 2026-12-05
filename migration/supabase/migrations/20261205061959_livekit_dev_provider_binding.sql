-- DEV only: target ynfqolxzidbjvrujkbda through the owner workflow.
-- Bind the existing, session-authorized configuration function to DEV.
-- No credential, call/room flag, job or provider verification is inserted here.
do $migration$
declare definition text;
begin
 select pg_get_functiondef('public.gdap_voice_configuration(text,jsonb)'::regprocedure) into definition;
 if position('gdap_private.require_server()' in definition)=0 or position('gdap_private.session_account(token_hash_input)' in definition)=0 then
  raise exception 'Unexpected voice configuration authorization';
 end if;
 if position('gdap-team-dev-enwiygsx.livekit.cloud' in definition)=0 and position('gdap-workspace-calls-i88svlr5.livekit.cloud' in definition)=0 and position('gdap-dev-unconfigured.livekit.cloud' in definition)=0 then
  raise exception 'Unexpected voice provider binding';
 end if;
 definition:=replace(replace(replace(definition,'gdap-workspace-calls-i88svlr5.livekit.cloud','gdap-team-dev-enwiygsx.livekit.cloud'),'gdap-dev-unconfigured.livekit.cloud','gdap-team-dev-enwiygsx.livekit.cloud'),'p_171rj3qblbw','p_249iwgxh0bu');
 execute definition;
end $migration$;
