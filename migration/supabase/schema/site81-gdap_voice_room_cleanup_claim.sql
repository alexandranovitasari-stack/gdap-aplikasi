CREATE OR REPLACE FUNCTION public.gdap_voice_room_cleanup_claim()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare jobs jsonb; credential jsonb;
begin
 perform gdap_private.require_server();
 if not pg_try_advisory_xact_lock(hashtextextended('gdap-voice-lifecycle',0)) then return jsonb_build_object('jobs','[]'::jsonb);end if;
 perform gdap_private.voice_room_expire();
 with next as (select id from gdap_private.voice_room_seats where left_at is not null and not cleanup_done and (cleanup_attempt_at is null or cleanup_attempt_at<clock_timestamp()-interval '20 seconds') order by left_at limit 20),
 claimed as (update gdap_private.voice_room_seats s set cleanup_lease=gen_random_uuid(),cleanup_attempt_at=clock_timestamp() from next n where s.id=n.id returning s.*)
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'room',room_id,'identity',id,'lease',cleanup_lease,'tokenAt',extract(epoch from token_at)::bigint)),'[]'::jsonb) into jobs from claimed;
 if jsonb_array_length(jobs)>0 then select decrypted_secret::jsonb into credential from vault.decrypted_secrets where name='gdap_livekit_config';end if;
 return jsonb_build_object('jobs',jobs,'credentials',credential);
end $function$

