begin;
set local lock_timeout='3s';

create function gdap_private.voice_room_password_matches(password_input text,password_hash_input text)
returns boolean language sql immutable strict security definer set search_path='' as $$
 select case when left(password_hash_input,7)='sha256$'
  then 'sha256$'||extensions.crypt(encode(extensions.digest(password_input,'sha256'),'hex'),substring(password_hash_input from 8))=password_hash_input
  else extensions.crypt(password_input,password_hash_input)=password_hash_input
 end
$$;
revoke all on function gdap_private.voice_room_password_matches(text,text) from public,anon,authenticated,service_role;

do $patch$
declare definition text;old_fragment text;new_fragment text;
begin
 definition:=pg_get_functiondef('public.gdap_voice_room_rpc(text,text,jsonb)'::regprocedure);

 old_fragment:=$old$if input ? 'password' and (password_value is null or octet_length(password_value)>72 or password_value~'[[:cntrl:]]') then
   raise exception 'Sandi ruang harus diisi dan maksimal 72 byte tanpa karakter kontrol.' using errcode='22023';
  end if;$old$;
 new_fragment:=$new$if input ? 'password' and (password_value is null or password_value~'[[:cntrl:]]') then
   raise exception 'Sandi ruang harus diisi tanpa karakter kontrol.' using errcode='22023';
  end if;$new$;
 if length(definition)-length(replace(definition,old_fragment,''))<>2*length(old_fragment) then raise exception 'Inspect Voice Room password validation before patching.';end if;
 definition:=replace(definition,old_fragment,new_fragment);

 old_fragment:='extensions.crypt(password_value,r.password_hash)';
 if length(definition)-length(replace(definition,old_fragment,''))<>2*length(old_fragment) then raise exception 'Inspect Voice Room password verification before patching.';end if;
 definition:=replace(definition,old_fragment,'gdap_private.voice_room_password_matches(password_value,r.password_hash)');

 old_fragment:='extensions.crypt(password_value,extensions.gen_salt(''bf'',12))';
 new_fragment:='''sha256$''||extensions.crypt(encode(extensions.digest(password_value,''sha256''),''hex''),extensions.gen_salt(''bf'',12))';
 if position(old_fragment in definition)=0 then raise exception 'Inspect Voice Room password hashing before patching.';end if;
 definition:=replace(definition,old_fragment,new_fragment);
 execute definition;
end $patch$;

commit;
