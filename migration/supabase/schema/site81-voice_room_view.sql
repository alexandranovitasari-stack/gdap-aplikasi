CREATE OR REPLACE FUNCTION gdap_private.voice_room_view(subject_input uuid, token_input text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select jsonb_build_object(
 'me',subject_input,
 'ready',gdap_private.voice_media_ready() and gdap_private.voice_room_can_use(subject_input),
 'canCreate',gdap_private.command_can_publish(subject_input),
 'contacts',case when gdap_private.command_can_publish(subject_input) then (select coalesce(jsonb_agg(jsonb_build_object('id',subject,'name',display_name,'role',role_name) order by display_name),'[]'::jsonb) from gdap_private.accounts where active and gdap_private.voice_room_can_use(subject)) else '[]'::jsonb end,
 'rooms',(select coalesce(jsonb_agg(jsonb_build_object(
 'id',r.id,'title',r.title,'capacity',r.capacity,'canClose',r.creator=subject_input and gdap_private.command_can_publish(subject_input),
 'participants',(select coalesce(jsonb_agg(jsonb_build_object('identity',s.id,'name',a.display_name,'connected',s.connected_at is not null) order by a.display_name),'[]'::jsonb) from gdap_private.voice_room_seats s join gdap_private.accounts a on a.subject=s.subject where s.room_id=r.id and s.left_at is null),
 'mySeat',(select jsonb_build_object('requestId',s.request_id,'mine',s.session_hash=token_input) from gdap_private.voice_room_seats s where s.room_id=r.id and s.subject=subject_input and s.left_at is null)
 ) order by r.created_at desc),'[]'::jsonb)
 from gdap_private.voice_rooms r join gdap_private.voice_room_members m on m.room_id=r.id and m.subject=subject_input where r.closed_at is null));
$function$

