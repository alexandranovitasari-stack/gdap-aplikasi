begin;
do $$ declare signature text; body text;begin
 foreach signature in array array['public.gdap_write_ipam(text,jsonb)','public.gdap_write_vlan(text,jsonb)'] loop
  select pg_get_functiondef(signature::regprocedure) into body;
  if position('errcode=''40001''' in body)=0 or position('perform gdap_private.require_permission(''jaringan'',action_name);' in body)=0 then raise exception 'Logical write source changed: %',signature;end if;
  body:=replace(body,'errcode=''40001''','errcode=''PT409''');
  body:=replace(body,'perform gdap_private.require_permission(''jaringan'',action_name);','perform gdap_private.require_permission(''jaringan'',''lihat'');perform gdap_private.require_permission(''jaringan'',action_name);');
  execute body;
 end loop;
end $$;
commit;
