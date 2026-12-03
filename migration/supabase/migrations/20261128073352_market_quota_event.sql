begin;
-- Quota-only changes on an already-open bursa are still a real marketplace
-- transition. They use the existing event/recipient/push path and backup format.
do $migration$ declare definition text; needle text:='   elsif old_state<>new_state then';
begin
 definition:=pg_get_functiondef('gdap_private.capture_wo_timeline()'::regprocedure);
 if position(needle in definition)=0 then raise exception 'Inspect timeline classification before adding quota transition';end if;
 execute replace(definition,needle,$new$   elsif new.method='eksekusiLemparBursa' and old_state=new_state and coalesce(old_record->>'Kuota_Teknisi','')<>coalesce(new_record->>'Kuota_Teknisi','') then event_kind:='status_changed';
   elsif old_state<>new_state then$new$);
 definition:=pg_get_functiondef('public.gdap_market_tickets(text,text)'::regprocedure);
 needle:=$old$'marketState',availability$old$;
 if position(needle in definition)=0 then raise exception 'Inspect marketplace projection before adding quota';end if;
 execute replace(definition,needle,$new$'marketState',availability,'quota',case when source_name='WO_Proyek' then 1 when coalesce(record->>'Kuota_Teknisi','') ~ '^[0-9]{1,6}$' then greatest(1,(record->>'Kuota_Teknisi')::integer) else 1 end,'occupied',(select count(*) from regexp_split_to_table(coalesce(record->>'Nama_Teknisi',''),'\s*,\s*') member where lower(btrim(member)) not in ('','bebas','-'))$new$);
end $migration$;
commit;
