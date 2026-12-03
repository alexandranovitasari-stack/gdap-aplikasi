CREATE OR REPLACE FUNCTION public.gdap_voice_room_cleanup_finish(id_input uuid, lease_input uuid, success_input boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 perform gdap_private.require_server();
 update gdap_private.voice_room_seats set cleanup_done=success_input,cleanup_lease=null
 where id=id_input and cleanup_lease=lease_input and left_at is not null and not cleanup_done;
end $function$

