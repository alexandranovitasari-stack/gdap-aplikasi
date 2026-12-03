CREATE OR REPLACE FUNCTION gdap_private.voice_room_can_use(subject_input uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select exists(select 1 from gdap_private.accounts a join gdap_private.permissions p on p.subject=a.subject
 where a.subject=subject_input and a.active and p.module='komando' and p.action='lihat')
$function$

