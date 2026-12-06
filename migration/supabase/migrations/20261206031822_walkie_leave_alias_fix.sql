begin;
do $fix$
declare definition text;
begin
 definition:=pg_get_functiondef('public.gdap_walkie_room_rpc_before_call_priority(text,text,jsonb)'::regprocedure);
 if position('update gdap_private.voice_walkie_floor f set state=''releasing'' from gdap_private.voice_room_seats s' in definition)=0
 or position('where f.seat_id=s.id and s.subject=a.subject and s.session_hash=token_hash_input and s.request_id=req and s.room_id=rid;' in definition)=0 then raise exception 'Inspect Walkie leave implementation before changing alias';end if;
 definition:=replace(definition,'update gdap_private.voice_walkie_floor f set state=''releasing'' from gdap_private.voice_room_seats s','update gdap_private.voice_walkie_floor pending_floor set state=''releasing'' from gdap_private.voice_room_seats s');
 definition:=replace(definition,'where f.seat_id=s.id and s.subject=a.subject and s.session_hash=token_hash_input and s.request_id=req and s.room_id=rid;','where pending_floor.seat_id=s.id and s.subject=a.subject and s.session_hash=token_hash_input and s.request_id=req and s.room_id=rid;');
 execute definition;
end $fix$;
commit;
