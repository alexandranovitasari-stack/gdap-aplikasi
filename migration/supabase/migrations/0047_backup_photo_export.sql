begin;
create function public.gdap_backup_photo_paths(token_hash_input text,ids_input uuid[]) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform gdap_private.backup_admin(token_hash_input);
 if cardinality(ids_input) is null or cardinality(ids_input)<1 or cardinality(ids_input)>40 then raise exception 'Batch foto backup tidak valid.';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',id,'path',object_path,'bytes',byte_length,'mime',mime_type,'hash',content_hash) order by id) from gdap_private.files where id=any(ids_input) and ready),'[]'::jsonb);
end;
$$;
revoke all on function public.gdap_backup_photo_paths(text,uuid[]) from public,anon,authenticated;
grant execute on function public.gdap_backup_photo_paths(text,uuid[]) to service_role;
commit;
