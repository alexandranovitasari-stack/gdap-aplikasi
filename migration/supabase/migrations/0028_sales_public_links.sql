begin;
create table gdap_private.sales_links (
 sales_id text primary key,
 secret_id uuid not null references vault.secrets(id),
 token_hash text not null unique check(token_hash ~ '^[0-9a-f]{64}$'),
 active boolean not null,
 revision uuid not null default gen_random_uuid(),
 updated_by uuid not null references gdap_private.accounts(subject),
 updated_at timestamptz not null default now()
);
create index sales_links_actor_idx on gdap_private.sales_links(updated_by);
create index sales_links_secret_idx on gdap_private.sales_links(secret_id);
create table gdap_private.public_form_rates (
 sales_id text primary key,
 hour_start timestamptz not null,day_start timestamptz not null,
 hour_count integer not null,day_count integer not null
);
alter table gdap_private.sales_links enable row level security;
alter table gdap_private.public_form_rates enable row level security;
revoke all on gdap_private.sales_links,gdap_private.public_form_rates from public,anon,authenticated;
insert into gdap_private.accounts(subject,username,display_name,role_name,active,original_asset)
 values(gen_random_uuid(),'gdap-public-forms','Formulir PSB publik','Teknisi',false,'{"technicalActor":true}'::jsonb);
alter table gdap_private.files add column public_link_hash text;

-- Recheck the live chain, including a coordinator account disabled after planning.
create function gdap_private.public_sales_chain(sales_id_input text) returns void
language plpgsql stable security definer set search_path='' as $$
declare current_id text:=sales_id_input; item jsonb; seen text[]:=array[]::text[]; bound_user text;
begin
 loop
  if current_id=any(seen) or cardinality(seen)>100 then raise exception 'Link tidak berlaku.' using errcode='42501';end if;
  seen:=array_append(seen,current_id);
  select data into item from gdap_private.business_rows where table_name='Data_Sales_PSB' and data->>0=current_id;
  if item is null or item->>3='Tidak' then raise exception 'Link tidak berlaku.' using errcode='42501';end if;
  if coalesce(item->>2,'')='' then
   bound_user:=lower(btrim(coalesce(item->>4,'')));
   if bound_user<>'' and not exists(select 1 from gdap_private.accounts where username=bound_user and active and sales_utama and role_name<>'Administrator') then raise exception 'Link tidak berlaku.' using errcode='42501';end if;
   return;
  end if;
  current_id:=item->>2;
 end loop;
end;
$$;
create function gdap_private.sales_link_properties(link_input gdap_private.sales_links) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare token_value text;
begin
 if link_input.sales_id is null then return '{}'::jsonb;end if;
 select decrypted_secret into token_value from vault.decrypted_secrets where id=link_input.secret_id;
 return jsonb_build_object('PSB_LINK_'||link_input.sales_id,jsonb_build_object('token',token_value,'active',link_input.active)::text,
 'PSB_TOKEN_'||link_input.token_hash,link_input.sales_id);
end;
$$;
create function public.gdap_sales_link_context(token_hash_input text,sales_id_input text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor gdap_private.accounts; context jsonb; link gdap_private.sales_links;
begin
 perform gdap_private.require_server();actor:=gdap_private.session_account(token_hash_input);
 perform set_config('request.jwt.claim.sub',actor.subject::text,true);perform gdap_private.require_permission('pelanggan','edit');
 context:=public.gdap_operational_context(token_hash_input,'getSalesPSB');
 select * into link from gdap_private.sales_links where sales_id=sales_id_input;
 return context||jsonb_build_object('linkRevision',link.revision,'properties',gdap_private.sales_link_properties(link));
end;
$$;
create function public.gdap_sales_link_commit(token_hash_input text,sales_id_input text,expected_revision uuid,sales_revision uuid,link_input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor gdap_private.accounts; link gdap_private.sales_links; current_revision uuid; secret_uuid uuid; token_value text; token_digest text; before_data jsonb;
begin
 perform gdap_private.require_server();actor:=gdap_private.session_account(token_hash_input);
 perform set_config('request.jwt.claim.sub',actor.subject::text,true);perform gdap_private.require_permission('pelanggan','edit');
 -- A single catalogue row also serializes creation of a missing link.
 select revision into current_revision from gdap_private.business_tables where name='Data_Sales_PSB' for update;
 if current_revision is distinct from sales_revision then raise exception 'Data sales berubah.' using errcode='40001';end if;
 perform gdap_private.public_sales_chain(sales_id_input);
 select * into link from gdap_private.sales_links where sales_id=sales_id_input for update;
 if link.revision is distinct from expected_revision then raise exception 'Link berubah.' using errcode='40001';end if;
 token_value:=link_input->>'token';
 if token_value is null or token_value !~ '^[0-9a-f]{64}$' or jsonb_typeof(link_input->'active') is distinct from 'boolean' then raise exception 'Link tidak valid.';end if;
 token_digest:=encode(extensions.digest(token_value,'sha256'),'hex');
 before_data:=jsonb_build_object('salesId',sales_id_input,'revision',link.revision,'active',link.active,'secretId',link.secret_id,'tokenHash',link.token_hash);
 -- Retain old encrypted versions for audit/recovery; never put tokens in audit JSON.
 if link.secret_id is not null and link.token_hash=token_digest then secret_uuid:=link.secret_id;
 else select vault.create_secret(token_value,null,'GDAP PSB capability') into secret_uuid;end if;
 insert into gdap_private.sales_links(sales_id,secret_id,token_hash,active,updated_by)
 values(sales_id_input,secret_uuid,token_digest,(link_input->>'active')::boolean,actor.subject)
 on conflict(sales_id) do update set secret_id=excluded.secret_id,token_hash=excluded.token_hash,active=excluded.active,revision=gen_random_uuid(),updated_by=actor.subject,updated_at=now();
 insert into gdap_private.business_changes(actor,method,previous_tables) values(actor.subject,'kelolaLinkSalesPSB',before_data);
 return jsonb_build_object('ok',true);
end;
$$;
create function gdap_private.public_link_authorize(token_hash_input text) returns gdap_private.sales_links
language plpgsql stable security definer set search_path='' as $$
declare link gdap_private.sales_links;
begin
 perform gdap_private.require_server();
 select * into link from gdap_private.sales_links where token_hash=token_hash_input and active;
 if link.sales_id is null then raise exception 'Link tidak berlaku.' using errcode='42501';end if;
 perform gdap_private.public_sales_chain(link.sales_id);return link;
end;
$$;
create function public.gdap_public_form_context(token_hash_input text,submit_input boolean default false) returns jsonb
language plpgsql security definer set search_path='' as $$
declare link gdap_private.sales_links; rows_data jsonb; policy jsonb; rate gdap_private.public_form_rates; table_data jsonb;
begin
 link:=gdap_private.public_link_authorize(token_hash_input);
 if submit_input then
  insert into gdap_private.public_form_rates values(link.sales_id,now(),now(),0,0) on conflict do nothing;
  select * into rate from gdap_private.public_form_rates where sales_id=link.sales_id for update;
  if rate.hour_start<=now()-interval '1 hour' then rate.hour_start:=now();rate.hour_count:=0;end if;
  if rate.day_start<=now()-interval '1 day' then rate.day_start:=now();rate.day_count:=0;end if;
  if rate.hour_count>=10 or rate.day_count>=40 then raise exception 'Batas pengiriman tercapai.' using errcode='53300';end if;
  update gdap_private.public_form_rates set hour_start=rate.hour_start,day_start=rate.day_start,hour_count=rate.hour_count+1,day_count=rate.day_count+1 where sales_id=link.sales_id;
 end if;
 select jsonb_agg(jsonb_build_array(a.username,'',a.display_name,a.role_name,case when a.sales_utama then 'Ya' else 'Tidak' end)) into rows_data from gdap_private.accounts a where active;
 select value into policy from gdap_private.configuration where key='role_policy';
 table_data:=jsonb_build_object('Data_Sales_PSB',gdap_private.business_read('Data_Sales_PSB'),'Users',jsonb_build_object('headers',jsonb_build_array('Username','Password','Nama','Role','Sales Utama Aktif'),'rows',rows_data));
 if submit_input then table_data:=table_data||jsonb_build_object('Data_PSB',gdap_private.business_read('Data_PSB'));end if;
 return jsonb_build_object('tables',table_data,'permissions','{}'::jsonb,'rolePolicy',policy,'properties',gdap_private.sales_link_properties(link),'linkRevision',link.revision);
end;
$$;
create function public.gdap_public_form_commit(token_hash_input text,link_revision uuid,sales_revision uuid,psb_revision uuid,entry_input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare link gdap_private.sales_links; current_revision uuid; before_data jsonb; row_count integer; actor_id uuid;
begin
 perform gdap_private.require_server();
 select revision into current_revision from gdap_private.business_tables where name='Data_PSB' for update;
 if current_revision is distinct from psb_revision then raise exception 'Data berubah.' using errcode='40001';end if;
 select revision into current_revision from gdap_private.business_tables where name='Data_Sales_PSB' for share;
 if current_revision is distinct from sales_revision then raise exception 'Sales berubah.' using errcode='40001';end if;
 select * into link from gdap_private.sales_links where token_hash=token_hash_input and active for share;
 if link.sales_id is null or link.revision is distinct from link_revision then raise exception 'Link tidak berlaku.' using errcode='42501';end if;
 perform gdap_private.public_sales_chain(link.sales_id);
 before_data:=gdap_private.business_read('Data_PSB');row_count:=jsonb_array_length(before_data->'rows');
 if jsonb_typeof(entry_input->'rows') is distinct from 'array' or jsonb_typeof(entry_input->'headers') is distinct from 'array' or jsonb_typeof(entry_input->'formats') is distinct from 'object' or jsonb_array_length(entry_input->'rows')<>row_count+1 then raise exception 'Kandidat PSB tidak valid.';end if;
 -- A public submission may append one row, never edit existing customers.
 if exists(select 1 from jsonb_array_elements(before_data->'headers') with ordinality h(value,n) where entry_input->'headers'->(n::integer-1) is distinct from value)
 or exists(select 1 from jsonb_array_elements(before_data->'rows') with ordinality r(value,n), lateral jsonb_array_elements(entry_input->'rows'->(n::integer-1)) with ordinality c(value,col) where c.value is distinct from coalesce(r.value->(col::integer-1),'""'::jsonb))
 or exists(select 1 from jsonb_array_elements(before_data->'rows') with ordinality r(value,n) where jsonb_array_length(entry_input->'rows'->(n::integer-1))<jsonb_array_length(r.value))
 then raise exception 'Perubahan data lama ditolak.' using errcode='42501';end if;
 select subject into actor_id from gdap_private.accounts where username='gdap-public-forms' and not active;
 update gdap_private.business_tables set headers=entry_input->'headers',formats=entry_input->'formats',revision=gen_random_uuid() where name='Data_PSB';
 insert into gdap_private.business_rows(table_name,ordinal,data) values('Data_PSB',row_count+1,entry_input->'rows'->row_count);
 insert into gdap_private.business_changes(actor,method,previous_tables) values(actor_id,'kirimFormSalesPublik',jsonb_build_object('Data_PSB',before_data,'salesId',link.sales_id));
 return jsonb_build_object('ok',true);
end;
$$;
create function public.gdap_public_file_reserve(token_hash_input text,id_input uuid,hash_input text,mime_input text,bytes_input integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare owner_uuid uuid; path text;
begin
 perform gdap_private.public_link_authorize(token_hash_input);
 if mime_input not in ('image/jpeg','image/png','image/webp') then raise exception 'Jenis foto tidak diizinkan.';end if;
 select subject into owner_uuid from gdap_private.accounts where username='gdap-public-forms' and not active;
 path:=owner_uuid::text||'/'||id_input::text||case mime_input when 'image/png' then '.png' when 'image/webp' then '.webp' else '.jpg' end;
 insert into gdap_private.files(id,owner_id,object_path,content_hash,mime_type,byte_length,public_link_hash) values(id_input,owner_uuid,path,hash_input,mime_input,bytes_input,token_hash_input);
 return jsonb_build_object('path',path,'reference','gdap-file:'||id_input::text);
end;
$$;
create function public.gdap_public_file_finalize(token_hash_input text,id_input uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 perform gdap_private.public_link_authorize(token_hash_input);
 update gdap_private.files f set ready=true where f.id=id_input and f.public_link_hash=token_hash_input and exists(select 1 from storage.objects o where o.bucket_id='gdap-private' and o.name=f.object_path);
 if not found then raise exception 'Berkas belum tersimpan.';end if;return jsonb_build_object('ok',true);
end;
$$;
revoke all on all functions in schema gdap_private from public,anon,authenticated;
revoke all on function public.gdap_sales_link_context(text,text),public.gdap_sales_link_commit(text,text,uuid,uuid,jsonb),public.gdap_public_form_context(text,boolean),public.gdap_public_form_commit(text,uuid,uuid,uuid,jsonb),public.gdap_public_file_reserve(text,uuid,text,text,integer),public.gdap_public_file_finalize(text,uuid) from public,anon,authenticated;
grant execute on function public.gdap_sales_link_context(text,text),public.gdap_sales_link_commit(text,text,uuid,uuid,jsonb),public.gdap_public_form_context(text,boolean),public.gdap_public_form_commit(text,uuid,uuid,uuid,jsonb),public.gdap_public_file_reserve(text,uuid,text,text,integer),public.gdap_public_file_finalize(text,uuid) to service_role;
commit;
