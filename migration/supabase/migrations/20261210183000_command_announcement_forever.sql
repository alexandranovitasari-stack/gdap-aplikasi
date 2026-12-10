begin;
set local lock_timeout='3s';

do $patch$
declare definition text;old_fragment text;new_fragment text;
begin
 definition:=pg_get_functiondef('public.gdap_command(text,text,jsonb)'::regprocedure);

 old_fragment:='not in (''day'',''week'',''month'')';
 if position(old_fragment in definition)=0 then raise exception 'Inspect announcement retention units before patching.';end if;
 definition:=replace(definition,old_fragment,'not in (''day'',''week'',''month'',''forever'')');

 old_fragment:='if not ((retention_unit=''day'' and retention_value between 1 and 365) or (retention_unit=''week'' and retention_value between 1 and 52) or (retention_unit=''month'' and retention_value between 1 and 12)) then raise exception ''Masa tampil maksimal 365 hari, 52 minggu, atau 12 bulan.'' using errcode=''22023'';end if;';
 new_fragment:='if retention_unit<>''forever'' and not ((retention_unit=''day'' and retention_value between 1 and 365) or (retention_unit=''week'' and retention_value between 1 and 52) or (retention_unit=''month'' and retention_value between 1 and 12)) then raise exception ''Masa tampil maksimal 365 hari, 52 minggu, atau 12 bulan.'' using errcode=''22023'';end if;';
 if position(old_fragment in definition)=0 then raise exception 'Inspect announcement retention limits before patching.';end if;
 definition:=replace(definition,old_fragment,new_fragment);

 old_fragment:='clock_timestamp()+case retention_unit when ''day'' then make_interval(days=>retention_value) when ''week'' then make_interval(days=>retention_value*7) else make_interval(months=>retention_value) end';
 new_fragment:='case when retention_unit=''forever'' then null else clock_timestamp()+case retention_unit when ''day'' then make_interval(days=>retention_value) when ''week'' then make_interval(days=>retention_value*7) else make_interval(months=>retention_value) end end';
 if position(old_fragment in definition)=0 then raise exception 'Inspect announcement expiry expression before patching.';end if;
 definition:=replace(definition,old_fragment,new_fragment);

 execute definition;
end $patch$;

commit;
