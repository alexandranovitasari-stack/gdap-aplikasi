begin;
set local statement_timeout='25s';
select set_config('request.jwt.claim.role','service_role',true);
create temp table gdap_load_results(result jsonb) on commit drop;
do $$ declare attempt jsonb; q jsonb; first_page jsonb; deep_page jsonb; base integer; begin
 attempt:=public.gdap_login_begin('migration-role-0','web');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('c',64));
 select coalesce(max(ordinal),0) into base from gdap_private.business_rows where table_name='WorkOrders';
 insert into gdap_private.business_rows(table_name,ordinal,data)
 select 'WorkOrders',base+n,jsonb_build_array('LOAD-FIXTURE-'||lpad(n::text,6,'0'),'22/11/2026 10:00','Synthetic load fixture','081200000000','Synthetic address','','','Fixture','Gangguan','','','Selesai','','','','','','','','','','') from generate_series(1,5000) n;
 q:='{"tab":"Selesai","mode":"page","status":"semua","project":false,"metadata":false,"pageSize":10,"page":1,"search":"load-fixture-","category":"","technician":"","month":"","date":""}'::jsonb;
 first_page:=public.gdap_work_order_page(repeat('c',64),q);
 deep_page:=public.gdap_work_order_page(repeat('c',64),q||'{"page":500}'::jsonb);
 if (first_page->>'total')::integer<>5000 or jsonb_array_length(first_page->'rows')<>10 or (deep_page->>'page')::integer<>500 or jsonb_array_length(deep_page->'rows')<>10 then raise exception 'Large page bounds differ';end if;
 if first_page->'rows'->0->>'ID_WO'<>'LOAD-FIXTURE-005000' or deep_page->'rows'->9->>'ID_WO'<>'LOAD-FIXTURE-000001' then raise exception 'Large page ordering differs';end if;
 if exists(select 1 from jsonb_array_elements(first_page->'rows') a join jsonb_array_elements(deep_page->'rows') b on a->>'ID_WO'=b->>'ID_WO') then raise exception 'Deep pages overlap';end if;
 insert into gdap_load_results values(jsonb_build_object('passed',true,'syntheticRows',5000,'deepPage',500,'pageSize',10,'firstServerMs',first_page->'performance'->'serverMs','deepServerMs',deep_page->'performance'->'serverMs','operationalRowsCommitted',0));
end $$;
select result from gdap_load_results;
rollback;
