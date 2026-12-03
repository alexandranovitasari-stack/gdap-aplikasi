begin;
create or replace function public.gdap_gis_context(token_hash_input text,method_input text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare account gdap_private.accounts; state gdap_private.network_state; area_data jsonb;
begin
 account:=gdap_private.network_authorize(token_hash_input,method_input);
 select * into state from gdap_private.network_state where id;
 select coalesce(jsonb_agg(jsonb_build_object('kode',code,'nama',name,'status',status,'diperbaruiPada',coalesce(original->>3,''),'diperbaruiOleh',coalesce(original->>4,'')) order by code),'[]'::jsonb) into area_data from gdap_private.areas;
 return jsonb_build_object('revision',state.revision,'sequences',state.sequences,'snapshot',gdap_private.network_snapshot(),'actor',account.username,'areas',area_data,'areaRevision',(select revision from gdap_private.area_state where id));
end;
$$;

commit;
