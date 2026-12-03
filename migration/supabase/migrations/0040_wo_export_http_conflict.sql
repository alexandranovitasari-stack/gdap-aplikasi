begin;
-- An export revision mismatch is an application conflict, not a database
-- serialization failure. Use PostgREST's explicit HTTP status convention.
do $$ declare definition text; begin
 definition:=pg_get_functiondef('public.gdap_work_order_page(text,jsonb)'::regprocedure);
 if position('errcode=''40001''' in definition)=0 then raise exception 'Inspect WO page revision guard before changing it';end if;
 execute replace(definition,'errcode=''40001''','errcode=''PT409''');
end $$;
commit;
