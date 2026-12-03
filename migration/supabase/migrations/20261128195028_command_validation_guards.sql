begin;
do $guard$ declare definition text;needle text;begin
 definition:=pg_get_functiondef('public.gdap_command(text,text,jsonb)'::regprocedure);
 needle:=$n$jsonb_typeof(input->'title')<>'string' or jsonb_typeof(input->'body')<>'string'$n$;
 if position(needle in definition)=0 then raise exception 'Inspect command validation before updating';end if;
 execute replace(definition,needle,$n$jsonb_typeof(input->'title') is distinct from 'string' or jsonb_typeof(input->'body') is distinct from 'string'$n$);
end $guard$;
create index push_deliveries_announcement_fk_idx on gdap_private.push_deliveries(announcement_id) where announcement_id is not null;
commit;
