begin;
set local lock_timeout='3s';

-- Android WebView and VoiceRoomService use different session tokens for the
-- same account. Bind the short-lived, one-time grant to the user, room and
-- random request ID so it survives that native handoff.
delete from gdap_private.voice_room_password_grants;
alter table gdap_private.voice_room_password_grants drop constraint voice_room_password_grants_pkey;
alter table gdap_private.voice_room_password_grants drop column session_hash;
alter table gdap_private.voice_room_password_grants add primary key(room_id,subject,request_id);

do $patch$
declare definition text;old_fragment text;
begin
 definition:=pg_get_functiondef('public.gdap_voice_room_rpc(text,text,jsonb)'::regprocedure);

 old_fragment:='g.session_hash=token_hash_input and g.request_id=req';
 if position(old_fragment in definition)=0 then raise exception 'Inspect Voice Room grant lookup before patching.';end if;
 definition:=replace(definition,old_fragment,'g.request_id=req');

 old_fragment:='room_id,subject,session_hash,request_id,expires_at';
 if position(old_fragment in definition)=0 then raise exception 'Inspect Voice Room grant insert before patching.';end if;
 definition:=replace(definition,old_fragment,'room_id,subject,request_id,expires_at');

 old_fragment:='values(rid,a.subject,token_hash_input,req,clock_timestamp()+interval ''2 minutes'')';
 if position(old_fragment in definition)=0 then raise exception 'Inspect Voice Room grant values before patching.';end if;
 definition:=replace(definition,old_fragment,'values(rid,a.subject,req,clock_timestamp()+interval ''2 minutes'')');

 old_fragment:='on conflict(room_id,subject,session_hash,request_id)';
 if position(old_fragment in definition)=0 then raise exception 'Inspect Voice Room grant conflict key before patching.';end if;
 definition:=replace(definition,old_fragment,'on conflict(room_id,subject,request_id)');

 old_fragment:='where room_id=rid and subject=a.subject and session_hash=token_hash_input and request_id=req';
 if length(definition)-length(replace(definition,old_fragment,''))<>2*length(old_fragment) then raise exception 'Inspect Voice Room grant cleanup before patching.';end if;
 definition:=replace(definition,old_fragment,'where room_id=rid and subject=a.subject and request_id=req');
 execute definition;
end $patch$;

commit;
