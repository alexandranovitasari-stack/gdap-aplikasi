begin;
-- Preserve two legacy HEIC/AVIF originals without recompressing their content.
update storage.buckets set allowed_mime_types=array['image/jpeg','image/png','image/webp','image/heic','image/avif'] where id='gdap-private' and not public;
alter table gdap_private.files drop constraint files_mime_type_check;
alter table gdap_private.files add constraint files_mime_type_check check(mime_type in ('image/jpeg','image/png','image/webp','image/heic','image/avif'));
create table gdap_migration.legacy_files (
 source_id text primary key check(source_id ~ '^[A-Za-z0-9_-]{15,}$'),
 file_id uuid not null unique references gdap_private.files(id) on delete restrict,
 source_sha256 text not null check(source_sha256 ~ '^[0-9a-f]{64}$'),
 occurrences jsonb not null check(jsonb_typeof(occurrences)='array')
);
alter table gdap_migration.legacy_files enable row level security;
revoke all on gdap_migration.legacy_files from public,anon,authenticated;
create function public.gdap_legacy_file_import(token_hash_input text,id_input uuid,complete_input boolean default false) returns jsonb
language plpgsql security definer set search_path='' as $$
declare account gdap_private.accounts; config jsonb; item gdap_private.files;
begin
 perform gdap_private.require_server();account:=gdap_private.session_account(token_hash_input);
 select value into config from gdap_private.configuration where key='legacy_file_import';
 if account.role_name<>'Administrator' or account.subject::text is distinct from config->>'fixtureSubject' or config->'enabled' is distinct from 'true'::jsonb or coalesce((config->>'expiresAt')::timestamptz,now())<=now() then raise exception 'Importir migrasi tidak aktif.' using errcode='42501';end if;
 select f.* into item from gdap_private.files f join gdap_migration.legacy_files l on l.file_id=f.id where f.id=id_input;
 if not found then raise exception 'Berkas bukan rencana migrasi.' using errcode='42501';end if;
 if complete_input then
  if not exists(select 1 from storage.objects where bucket_id='gdap-private' and name=item.object_path) then raise exception 'Berkas belum tersimpan.';end if;
  update gdap_private.files set ready=true where id=item.id;item.ready:=true;
 end if;
 return jsonb_build_object('path',item.object_path,'hash',item.content_hash,'bytes',item.byte_length,'mime',item.mime_type,'ready',item.ready);
end;
$$;
revoke all on function public.gdap_legacy_file_import(text,uuid,boolean) from public,anon,authenticated;
grant execute on function public.gdap_legacy_file_import(text,uuid,boolean) to service_role;
commit;
