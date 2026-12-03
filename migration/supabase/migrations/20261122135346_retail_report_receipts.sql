begin;
alter table gdap_private.wo_requests drop constraint wo_requests_method_check;
alter table gdap_private.wo_requests add constraint wo_requests_method_check check(method in ('createTicket','simpanWOProyek','updateLaporanProyek','updateTicket','updateTicketProyek','deleteTicket','deleteTicketProyek','closeTicket'));
create or replace function gdap_private.wo_request_actor(token_hash_input text,method_input text) returns gdap_private.accounts language plpgsql stable security definer set search_path='' as $$
begin
 if method_input is null or method_input not in ('createTicket','simpanWOProyek','updateLaporanProyek','updateTicket','updateTicketProyek','deleteTicket','deleteTicketProyek','closeTicket') then raise exception 'Metode permintaan tidak diizinkan.' using errcode='42501';end if;
 return gdap_private.business_write_authorize(token_hash_input,method_input);
end $$;

-- Bind the body before uploading. Unlike completed receipts, pending intents
-- contain no photos, notes or tokens and cannot authorize a different body.
create table gdap_private.wo_upload_intents(
 actor uuid not null references gdap_private.accounts(subject),
 request_id uuid not null,
 fingerprint text not null check(fingerprint ~ '^[a-f0-9]{64}$'),
 created_at timestamptz not null default now(),
 primary key(actor,request_id)
);
alter table gdap_private.wo_upload_intents enable row level security;
revoke all on gdap_private.wo_upload_intents from public,anon,authenticated;
create function public.gdap_retail_request_begin(token_hash_input text,method_input text,request_id_input uuid,fingerprint_input text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare account gdap_private.accounts; receipt jsonb; intent gdap_private.wo_upload_intents;
begin
 if method_input is distinct from 'closeTicket' then raise exception 'Operasi tidak diizinkan.' using errcode='42501';end if;
 account:=gdap_private.wo_request_actor(token_hash_input,method_input);
 if request_id_input is null or fingerprint_input is null or fingerprint_input !~ '^[a-f0-9]{64}$' then raise exception 'ID permintaan wajib tersedia.' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended(account.subject::text||':'||request_id_input::text,0));
 receipt:=public.gdap_wo_request_lookup(token_hash_input,method_input,request_id_input,fingerprint_input);
 if receipt->'found'='true'::jsonb then return receipt;end if;
 insert into gdap_private.wo_upload_intents(actor,request_id,fingerprint) values(account.subject,request_id_input,fingerprint_input) on conflict(actor,request_id) do nothing;
 select * into intent from gdap_private.wo_upload_intents where actor=account.subject and request_id=request_id_input;
 if intent.fingerprint is distinct from fingerprint_input then raise exception 'ID permintaan dipakai untuk isi berbeda.' using errcode='22023';end if;
 return jsonb_build_object('found',false);
end $$;

create function public.gdap_retail_file_reserve(token_hash_input text,method_input text,request_id_input uuid,fingerprint_input text,hash_input text,mime_input text,bytes_input integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare account gdap_private.accounts; receipt jsonb; file_id uuid; target_path text; item gdap_private.files;
begin
 receipt:=public.gdap_retail_request_begin(token_hash_input,method_input,request_id_input,fingerprint_input);
 account:=gdap_private.wo_request_actor(token_hash_input,method_input);
 if hash_input is null or hash_input !~ '^[a-f0-9]{64}$' or mime_input is null or mime_input not in ('image/jpeg','image/png','image/webp') or bytes_input is null or bytes_input<64 or bytes_input>5242880 then raise exception 'Metadata foto tidak valid.' using errcode='23514';end if;
 file_id:=substr(encode(extensions.digest(account.subject::text||':'||request_id_input::text||':'||hash_input,'sha256'),'hex'),1,32)::uuid;
 target_path:=account.subject::text||'/'||file_id::text||case mime_input when 'image/png' then '.png' when 'image/webp' then '.webp' else '.jpg' end;
 if receipt->'found'='true'::jsonb and not exists(select 1 from gdap_private.files where id=file_id) then raise exception 'Laporan sudah selesai; foto tidak dapat diunggah ulang.';end if;
 insert into gdap_private.files(id,owner_id,object_path,content_hash,mime_type,byte_length) values(file_id,account.subject,target_path,hash_input,mime_input,bytes_input) on conflict(id) do nothing;
 select * into item from gdap_private.files where id=file_id for update;
 if item.owner_id<>account.subject or item.content_hash<>hash_input or item.mime_type<>mime_input or item.byte_length<>bytes_input or item.object_path<>target_path then raise exception 'Metadata foto berubah.' using errcode='22023';end if;
 if item.cleanup_claim is not null then raise exception 'Foto sedang dibersihkan; periksa laporan sebelum mengulang.' using errcode='PT409';end if;
 return jsonb_build_object('id',item.id,'path',item.object_path,'reference','gdap-file:'||item.id::text,'ready',item.ready and exists(select 1 from storage.objects where bucket_id='gdap-private' and name=item.object_path));
end $$;
revoke all on function public.gdap_retail_request_begin(text,text,uuid,text),public.gdap_retail_file_reserve(text,text,uuid,text,text,text,integer) from public,anon,authenticated;
grant execute on function public.gdap_retail_request_begin(text,text,uuid,text),public.gdap_retail_file_reserve(text,text,uuid,text,text,text,integer) to service_role;

do $$ declare definition text; needle text; begin
 definition:=pg_get_functiondef('public.gdap_wo_request_commit(text,text,uuid,text,jsonb,jsonb,jsonb,jsonb,jsonb)'::regprocedure);
 needle:='if result_input is null or pg_column_size(result_input)>16384 then';
 if position(needle in definition)=0 then raise exception 'Inspect current receipt commit before applying';end if;
 execute replace(definition,needle,$guard$if method_input='closeTicket' and not exists(select 1 from gdap_private.wo_upload_intents where actor=account.subject and request_id=request_id_input and fingerprint=fingerprint_input) then raise exception 'Permintaan laporan belum disiapkan.' using errcode='22023';end if;
 $guard$||needle);
 definition:=pg_get_functiondef('gdap_private.backup_payload()'::regprocedure);
 needle:=$needle$'wo_requests']$needle$;
 if position(needle in definition)=0 then raise exception 'Inspect current backup table list before applying';end if;
 execute replace(definition,needle,$replacement$'wo_requests','wo_upload_intents']$replacement$);
end $$;
commit;
