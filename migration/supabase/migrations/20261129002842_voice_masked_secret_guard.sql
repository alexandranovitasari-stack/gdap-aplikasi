begin;
do $guard$ declare definition text;needle text;begin
 definition:=pg_get_functiondef('public.gdap_voice_configuration(text,jsonb)'::regprocedure);
 needle:=$n$or input->>'apiSecret' ~ '\s'$n$;
 if position(needle in definition)=0 then raise exception 'Inspect voice credential guard before updating';end if;
 execute replace(definition,needle,$n$or input->>'apiSecret' ~ '\s' or input->>'apiSecret' ~ '^[*•●·.]+$'$n$);
end $guard$;
commit;
