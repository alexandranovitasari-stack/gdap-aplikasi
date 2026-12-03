begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('gdap-private','gdap-private',false,5242880,array['image/jpeg','image/png','image/webp']);
create table gdap_private.files (
 id uuid primary key,
 owner_id uuid not null references gdap_private.accounts(subject) on delete restrict,
 object_path text not null unique,
 content_hash text not null check(content_hash ~ '^[0-9a-f]{64}$'),
 mime_type text not null check(mime_type in ('image/jpeg','image/png','image/webp')),
 byte_length integer not null check(byte_length between 64 and 5242880),
 ready boolean not null default false,
 created_at timestamptz not null default now()
);
create index files_owner_idx on gdap_private.files(owner_id);
alter table gdap_private.files enable row level security;
revoke all on gdap_private.files from public,anon,authenticated;
create function public.gdap_file_reserve(token_hash_input text,method_input text,id_input uuid,hash_input text,mime_input text,bytes_input integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare account gdap_private.accounts; path text;
begin
 account:=gdap_private.business_write_authorize(token_hash_input,method_input);
 if method_input not in ('createTicket','updateTicket','closeTicket','simpanWOProyek','updateTicketProyek','updateLaporanProyek','simpanDataAbsen') then raise exception 'Unggah tidak diizinkan.' using errcode='42501';end if;
 path:=account.subject::text||'/'||id_input::text||case mime_input when 'image/png' then '.png' when 'image/webp' then '.webp' else '.jpg' end;
 insert into gdap_private.files(id,owner_id,object_path,content_hash,mime_type,byte_length) values(id_input,account.subject,path,hash_input,mime_input,bytes_input);
 return jsonb_build_object('path',path,'reference','gdap-file:'||id_input::text);
end;
$$;
create function public.gdap_file_finalize(token_hash_input text,id_input uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare account gdap_private.accounts;
begin
 perform gdap_private.require_server();account:=gdap_private.session_account(token_hash_input);
 update gdap_private.files f set ready=true where f.id=id_input and f.owner_id=account.subject and exists(select 1 from storage.objects o where o.bucket_id='gdap-private' and o.name=f.object_path);
 if not found then raise exception 'Berkas belum tersimpan.';end if;
 return jsonb_build_object('ok',true);
end;
$$;
-- Only the trusted edge calls this, with references extracted from a response
-- already scoped by the original domain ACL. Never expose a raw lookup route.
create function public.gdap_file_lookup(token_hash_input text,ids_input uuid[]) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform gdap_private.require_server();perform gdap_private.session_account(token_hash_input);
 if cardinality(ids_input)>500 then raise exception 'Terlalu banyak berkas.';end if;
 return coalesce((select jsonb_object_agg(id::text,object_path) from gdap_private.files where id=any(ids_input) and ready),'{}'::jsonb);
end;
$$;
revoke all on function public.gdap_file_reserve(text,text,uuid,text,text,integer),public.gdap_file_finalize(text,uuid),public.gdap_file_lookup(text,uuid[]) from public,anon,authenticated;
grant execute on function public.gdap_file_reserve(text,text,uuid,text,text,integer),public.gdap_file_finalize(text,uuid),public.gdap_file_lookup(text,uuid[]) to service_role;
commit;
