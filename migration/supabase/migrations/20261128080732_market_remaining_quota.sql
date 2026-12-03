begin;
do $migration$ declare definition text; needle text;
begin
 definition:=pg_get_functiondef('gdap_private.market_state(uuid,gdap_private.wo_events)'::regprocedure);
 needle:=$old$e.source_table='WorkOrders' and current_status='DARURAT'$old$;
 if position(needle in definition)=0 then raise exception 'Inspect remaining-quota predicate';end if;
 execute replace(definition,needle,$new$e.source_table='WorkOrders' and current_status in ('BARU','PROSES','DARURAT')$new$);
 definition:=pg_get_functiondef('public.gdap_market_tickets(text,text)'::regprocedure);
 needle:=$old$gdap_private.wo_timeline_state(w.record->>'Status_Pengerjaan')='DARURAT'$old$;
 if position(needle in definition)=0 then raise exception 'Inspect marketplace listing predicate';end if;
 execute replace(definition,needle,$new$(w.source_name='WorkOrders' and gdap_private.wo_timeline_state(w.record->>'Status_Pengerjaan') in ('BARU','PROSES','DARURAT'))$new$);
end $migration$;
commit;
