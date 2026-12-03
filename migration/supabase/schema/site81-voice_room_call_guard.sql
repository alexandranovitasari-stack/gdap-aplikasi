CREATE OR REPLACE FUNCTION gdap_private.voice_room_call_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if exists(select 1 from gdap_private.voice_room_seats s
 where s.subject in (new.caller,new.callee) and (s.left_at is null or not s.cleanup_done)) then
 raise exception 'Peserta sedang berada di Voice Room. Keluar dari ruang terlebih dahulu.' using errcode='PT409';
 end if;
 return new;
end $function$

