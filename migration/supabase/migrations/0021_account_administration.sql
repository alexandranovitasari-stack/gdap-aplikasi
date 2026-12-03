begin;
alter table gdap_private.accounts add column revision uuid not null default gen_random_uuid();
create function public.gdap_account_context(token_hash_input text,method_input text,username_input text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor gdap_private.accounts; action_name text; context jsonb; target gdap_private.accounts;
begin
 perform gdap_private.require_server();actor:=gdap_private.session_account(token_hash_input);
 action_name:=case method_input when 'createNewUser' then 'tambah' when 'updateUserApp' then 'edit' when 'deleteUserApp' then 'hapus' else null end;
 if action_name is null then raise exception 'Operasi akun tidak diizinkan.' using errcode='42501';end if;
 perform set_config('request.jwt.claim.sub',actor.subject::text,true);perform gdap_private.require_permission('akun',action_name);
 context:=public.gdap_operational_context(token_hash_input,'getUsersListFull');
 select * into target from gdap_private.accounts where username=lower(btrim(username_input));
 return context||jsonb_build_object('targetRevision',target.revision,'tables',(context->'tables')||jsonb_build_object('Data_Sales_PSB',gdap_private.business_read('Data_Sales_PSB')));
end;
$$;
create function public.gdap_account_commit(token_hash_input text,method_input text,username_input text,expected_revision uuid,account_input jsonb,password_hash_input text default null,sales_input jsonb default null,sales_revision uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor gdap_private.accounts; target gdap_private.accounts; action_name text; desired_name text; desired_role text; desired_sales boolean; old_sales jsonb; current_sales uuid; before_data jsonb;
begin
 perform gdap_private.require_server();
 -- Rare account administration is serialized with policy changes, rather than
 -- taking a global lock on GPS, attendance or ordinary ticket traffic.
 perform 1 from gdap_private.configuration where key='role_policy' for update;
 actor:=gdap_private.session_account(token_hash_input);
 action_name:=case method_input when 'createNewUser' then 'tambah' when 'updateUserApp' then 'edit' when 'deleteUserApp' then 'hapus' else null end;
 if action_name is null then raise exception 'Operasi akun tidak diizinkan.' using errcode='42501';end if;
 perform set_config('request.jwt.claim.sub',actor.subject::text,true);perform gdap_private.require_permission('akun',action_name);
 username_input:=lower(btrim(username_input));
 if username_input is null or length(username_input) not between 1 and 128 then raise exception 'Username tidak valid.';end if;
 select * into target from gdap_private.accounts where username=username_input for update;
 if target.revision is distinct from expected_revision then raise exception 'Akun berubah. Muat ulang dahulu.' using errcode='40001';end if;
 if method_input='createNewUser' and target.active then raise exception 'Username sudah terdaftar.' using errcode='23505';end if;
 if method_input<>'createNewUser' and (target.subject is null or not target.active) then raise exception 'Akun tidak ditemukan.';end if;
 desired_name:=btrim(account_input->>'nama');desired_role:=account_input->>'role';desired_sales:=coalesce((account_input->>'salesUtama')::boolean,false);
 if method_input='deleteUserApp' then desired_role:=target.role_name;desired_name:=target.display_name;desired_sales:=target.sales_utama;end if;
 if desired_name is null or length(desired_name) not between 1 and 160 or desired_role is null or desired_role not in ('Administrator','Super Admin','Admin','Teknisi','Sales Utama') or (method_input='createNewUser' and desired_role='Sales Utama') then raise exception 'Data akun tidak valid.';end if;
 if actor.role_name<>'Administrator' and (target.role_name='Administrator' or desired_role='Administrator') then raise exception 'Administrator diperlukan.' using errcode='42501';end if;
 if method_input='deleteUserApp' and target.subject=actor.subject then raise exception 'Akun sendiri tidak boleh dihapus.';end if;
 if target.active and target.role_name='Administrator' and (method_input='deleteUserApp' or desired_role<>'Administrator') and (select count(*) from gdap_private.accounts where active and role_name='Administrator')<=1 then raise exception 'Administrator terakhir harus dipertahankan.';end if;
 if desired_role='Administrator' then desired_sales:=false;end if;
 if method_input='createNewUser' and password_hash_input is null then raise exception 'Password wajib diisi.';end if;
 if password_hash_input is not null and password_hash_input !~ '^\$gdap\$pbkdf2-sha256\$1\$600000\$[0-9a-f]{64}\$[0-9a-f]{64}$' then raise exception 'Format kredensial tidak valid.';end if;
 if sales_input is not null then
  select revision into current_sales from gdap_private.business_tables where name='Data_Sales_PSB' for update;
  if current_sales is distinct from sales_revision then raise exception 'Ikatan sales berubah.' using errcode='40001';end if;
  if jsonb_typeof(sales_input->'headers') is distinct from 'array' or jsonb_typeof(sales_input->'rows') is distinct from 'array' or jsonb_typeof(sales_input->'formats') is distinct from 'object' then raise exception 'Data sales tidak valid.';end if;
  old_sales:=gdap_private.business_read('Data_Sales_PSB');
 end if;
 before_data:=jsonb_build_object('account',case when target.subject is null then null else jsonb_build_object('subject',target.subject,'username',target.username,'nama',target.display_name,'role',target.role_name,'salesUtama',target.sales_utama,'active',target.active,'revision',target.revision) end,'Data_Sales_PSB',old_sales);
 if target.subject is null then
  insert into gdap_private.accounts(subject,username,display_name,role_name,sales_utama,original_asset) values(gen_random_uuid(),username_input,desired_name,desired_role,desired_sales,jsonb_build_object('createdBy',actor.username,'createdAt',now())) returning * into target;
 else
  update gdap_private.accounts set display_name=desired_name,role_name=desired_role,sales_utama=desired_sales,active=method_input<>'deleteUserApp',revision=gen_random_uuid() where subject=target.subject returning * into target;
 end if;
 if password_hash_input is not null then
  insert into gdap_private.credentials(subject,password_hash) values(target.subject,password_hash_input)
  on conflict(subject) do update set password_hash=excluded.password_hash,version=gen_random_uuid(),updated_at=now();
 end if;
 if method_input='deleteUserApp' or password_hash_input is not null then
  update gdap_private.sessions set revoked_at=now() where subject=target.subject and revoked_at is null;
  delete from gdap_private.gps_positions where subject=target.subject;
 end if;
 if sales_input is not null then
  update gdap_private.business_tables set headers=sales_input->'headers',formats=sales_input->'formats',revision=gen_random_uuid() where name='Data_Sales_PSB';
  delete from gdap_private.business_rows where table_name='Data_Sales_PSB';
  insert into gdap_private.business_rows(table_name,ordinal,data) select 'Data_Sales_PSB',ordinality::integer,value from jsonb_array_elements(sales_input->'rows') with ordinality;
 end if;
 perform gdap_private.refresh_account_permissions(target.subject);
 insert into gdap_private.business_changes(actor,method,previous_tables) values(actor.subject,method_input,before_data);
 return jsonb_build_object('ok',true);
end;
$$;
revoke all on function public.gdap_account_context(text,text,text),public.gdap_account_commit(text,text,text,uuid,jsonb,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.gdap_account_context(text,text,text),public.gdap_account_commit(text,text,text,uuid,jsonb,text,jsonb,uuid) to service_role;
commit;
