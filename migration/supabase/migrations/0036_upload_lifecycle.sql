begin;
alter table gdap_private.files add column cleanup_claim uuid;
alter table gdap_private.files add column cleanup_at timestamptz;
create index files_cleanup_age_idx on gdap_private.files(created_at,id);

-- Row locks serialize attachment with collection; a claimed file cannot later
-- be attached by a delayed commit or finalized by an old upload worker.
create function gdap_private.guard_file_attachments() returns trigger
language plpgsql security definer set search_path='' as $$
declare ids uuid[]; found_count integer;
begin
 select array_agg(distinct (m[1])::uuid) into ids from regexp_matches(new.data::text,'gdap-file:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})','g') m;
 if ids is null then return new;end if;
 perform id from gdap_private.files where id=any(ids) order by id for share;
 select count(*) into found_count from gdap_private.files where id=any(ids) and ready and cleanup_claim is null;
 if found_count<>cardinality(ids) then raise exception 'Foto belum tersedia. Unggah ulang sebelum menyimpan.' using errcode='23514';end if;
 return new;
end $$;
create trigger guard_file_attachments before insert or update of data on gdap_private.business_rows for each row execute function gdap_private.guard_file_attachments();
create function gdap_private.guard_collected_file() returns trigger
language plpgsql set search_path='' as $$ begin
 if new.ready and new.cleanup_claim is not null then raise exception 'Unggahan sudah masuk pembersihan.' using errcode='23514';end if;return new;
end $$;
create trigger guard_collected_file before update on gdap_private.files for each row execute function gdap_private.guard_collected_file();

create function gdap_private.file_referenced(id_input uuid) returns boolean
language sql stable set search_path='' as $$
 select exists(select 1 from gdap_migration.legacy_files where file_id=id_input)
 or exists(select 1 from gdap_private.business_rows where position('gdap-file:'||id_input::text in data::text)>0)
 or exists(select 1 from gdap_private.business_changes where position('gdap-file:'||id_input::text in previous_tables::text)>0)
 or exists(select 1 from gdap_private.network_rows where position('gdap-file:'||id_input::text in data::text)>0)
 or exists(select 1 from gdap_private.network_changes where position('gdap-file:'||id_input::text in before_snapshot::text)>0);
$$;
create function public.gdap_upload_cleanup_claim(token_hash_input text default null,clock_hash_input text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor gdap_private.accounts; item gdap_private.files; claim uuid:=gen_random_uuid(); selected jsonb:='[]'::jsonb;
begin
 actor:=gdap_private.maintenance_actor(token_hash_input,clock_hash_input,'backup');
 for item in select * from gdap_private.files f where created_at<now()-interval '24 hours'
 and (cleanup_at is null or cleanup_at<now()-interval '5 minutes')
 and not exists(select 1 from gdap_migration.legacy_files l where l.file_id=f.id)
 and not gdap_private.file_referenced(f.id)
 order by created_at,id limit 20 for update skip locked loop
  if not gdap_private.file_referenced(item.id) then
   update gdap_private.files set ready=false,cleanup_claim=claim,cleanup_at=clock_timestamp() where id=item.id;
   selected:=selected||jsonb_build_array(jsonb_build_object('id',item.id,'path',item.object_path,'claim',claim));
  end if;
 end loop;
 return selected;
end $$;
create function public.gdap_upload_cleanup_finish(token_hash_input text,clock_hash_input text,id_input uuid,claim_input uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor gdap_private.accounts; item gdap_private.files;
begin
 actor:=gdap_private.maintenance_actor(token_hash_input,clock_hash_input,'backup');
 select * into item from gdap_private.files where id=id_input for update;
 if item.id is null or item.cleanup_claim is distinct from claim_input or item.ready or gdap_private.file_referenced(item.id) then raise exception 'Pembersihan tidak berlaku.' using errcode='42501';end if;
 if exists(select 1 from storage.objects where bucket_id='gdap-private' and name=item.object_path) then raise exception 'Objek belum dihapus melalui Storage API.';end if;
 delete from gdap_private.files where id=item.id;
 insert into gdap_private.business_changes(actor,method,previous_tables) values(actor.subject,'cleanupUnusedUploads',jsonb_build_object('fileId',item.id,'bytes',item.byte_length));
 return jsonb_build_object('ok',true);
end $$;
revoke all on function gdap_private.guard_file_attachments(),gdap_private.guard_collected_file(),gdap_private.file_referenced(uuid) from public,anon,authenticated;
revoke all on function public.gdap_upload_cleanup_claim(text,text),public.gdap_upload_cleanup_finish(text,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.gdap_upload_cleanup_claim(text,text),public.gdap_upload_cleanup_finish(text,text,uuid,uuid) to service_role;
commit;
