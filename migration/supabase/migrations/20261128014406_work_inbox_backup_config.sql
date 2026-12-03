do $migration$ declare definition text; needle text:=$needle$where key='role_policy'$needle$;
begin
 definition:=pg_get_functiondef('gdap_private.backup_payload()'::regprocedure);
 if position(needle in definition)=0 then raise exception 'Inspect backup configuration filter';end if;
 execute replace(definition,needle,$replacement$where key in ('role_policy','work_inbox')$replacement$);
end $migration$;
