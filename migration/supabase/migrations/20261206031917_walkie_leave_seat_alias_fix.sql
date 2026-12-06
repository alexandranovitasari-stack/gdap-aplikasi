begin;
do $fix$
declare definition text;
begin
 definition:=pg_get_functiondef('public.gdap_walkie_room_rpc_before_call_priority(text,text,jsonb)'::regprocedure);
 if position('update gdap_private.voice_walkie_floor pending_floor set state=''releasing'' from gdap_private.voice_room_seats s' in definition)=0 then raise exception 'Inspect Walkie leave query before changing seat alias';end if;
 definition:=replace(definition,'update gdap_private.voice_walkie_floor pending_floor set state=''releasing'' from gdap_private.voice_room_seats s','update gdap_private.voice_walkie_floor pending_floor set state=''releasing'' from gdap_private.voice_room_seats leaving_seat');
 definition:=replace(definition,'where pending_floor.seat_id=s.id and s.subject=a.subject and s.session_hash=token_hash_input and s.request_id=req and s.room_id=rid;','where pending_floor.seat_id=leaving_seat.id and leaving_seat.subject=a.subject and leaving_seat.session_hash=token_hash_input and leaving_seat.request_id=req and leaving_seat.room_id=rid;');
 execute definition;
end $fix$;
commit;
