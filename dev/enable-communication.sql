-- Owner-only operational configuration. Run ONLY on ynfqolxzidbjvrujkbda.
-- Does not activate Walkie or push delivery. No customer/device data is included.
do $enable$
declare job record;definition text;
begin
 if not exists(select 1 from gdap_private.configuration where key='voice_provider'
  and value->>'serverUrl'='wss://gdap-team-dev-enwiygsx.livekit.cloud'
  and value->>'projectId'='p_249iwgxh0bu' and (value->>'verified')::boolean) then
  raise exception 'Verified DEV LiveKit provider required';
 end if;
 foreach definition in array array[
  pg_get_functiondef('gdap_private.voice_clock_tick()'::regprocedure),
  pg_get_functiondef('gdap_private.voice_room_clock()'::regprocedure)
 ] loop
  if position('https://ynfqolxzidbjvrujkbda.supabase.co/' in definition)=0
   or position('jyhiiraqabfmsvvoqyqf' in definition)>0 then
   raise exception 'Cleanup endpoint must target DEV';
  end if;
 end loop;
 update gdap_private.configuration set value=value||jsonb_build_object(
  'signallingEnabled',true,'mediaEnabled',true,'nativeAudioEnabled',true,'incomingPushEnabled',false)
 where key='voice_calls';
 for job in select jobid from cron.job where jobname in('gdap-voice-cleanup','gdap-voice-room-cleanup') loop
  perform cron.alter_job(job.jobid,active:=true);
 end loop;
end $enable$;
