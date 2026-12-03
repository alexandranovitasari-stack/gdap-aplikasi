CREATE OR REPLACE FUNCTION gdap_private.voice_room_expire()
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
 update gdap_private.voice_room_seats s set left_at=clock_timestamp()
 where s.left_at is null and (
 s.seen_at < clock_timestamp()-interval '45 seconds'
 or s.joined_at < clock_timestamp()-interval '2 hours'
 or not gdap_private.push_session_valid(s.session_hash,s.subject)
 or not gdap_private.voice_media_ready()
 or not gdap_private.voice_room_can_use(s.subject)
 or s.provider_revision is distinct from (select value->>'revision' from gdap_private.configuration where key='voice_provider')
 or exists(select 1 from gdap_private.voice_rooms r where r.id=s.room_id and r.closed_at is not null));
$function$

