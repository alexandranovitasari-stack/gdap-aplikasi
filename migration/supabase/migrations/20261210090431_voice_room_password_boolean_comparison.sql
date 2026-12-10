do $patch$
declare definition text;
begin
 definition:=pg_get_functiondef('public.gdap_voice_room_rpc(text,text,jsonb)'::regprocedure);
 if position('gdap_private.voice_room_password_matches(password_value,r.password_hash) is distinct from r.password_hash' in definition)=0 or position('gdap_private.voice_room_password_matches(password_value,r.password_hash)=r.password_hash' in definition)=0 then raise exception 'Inspect password comparison before patch';end if;
 definition:=replace(definition,'gdap_private.voice_room_password_matches(password_value,r.password_hash) is distinct from r.password_hash','not gdap_private.voice_room_password_matches(password_value,r.password_hash)');
 definition:=replace(definition,'gdap_private.voice_room_password_matches(password_value,r.password_hash)=r.password_hash','gdap_private.voice_room_password_matches(password_value,r.password_hash)');
 execute definition;
end $patch$;

