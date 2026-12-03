begin;
-- Base64 ciphertext stays below the existing 32 MiB private Storage object cap.
do $$ declare definition text; begin
 definition:=pg_get_functiondef('gdap_private.backup_start(gdap_private.accounts,text)'::regprocedure);
 if position('12582912' in definition)=0 then raise exception 'Backup size guard changed; review before applying';end if;
 execute replace(definition,'12582912','20971520');
end $$;
commit;
