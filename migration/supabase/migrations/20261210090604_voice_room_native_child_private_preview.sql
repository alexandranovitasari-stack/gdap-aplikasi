do $patch$
declare definition text; old_fragment text:='s.session_hash=token_input and s.left_at is null';
begin
 definition:=pg_get_functiondef('gdap_private.voice_room_view(uuid,text)'::regprocedure);
 if position(old_fragment in definition)=0 then raise exception 'Inspect private room preview ownership before patch';end if;
 definition:=replace(definition,old_fragment,'(s.session_hash=token_input or exists(select 1 from gdap_private.sessions child where child.token_hash=token_input and child.subject=subject_input and child.channel=''web'' and child.parent_hash=s.session_hash and child.revoked_at is null and child.expires_at>now())) and s.left_at is null');
 execute definition;
end $patch$;

