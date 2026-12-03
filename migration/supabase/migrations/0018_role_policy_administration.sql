begin;
create function gdap_private.refresh_account_permissions(subject_input uuid) returns void
language plpgsql security definer set search_path='' as $$
declare account gdap_private.accounts; policy jsonb; module_key text; action_key text; rights jsonb; allowed boolean; visible boolean;
begin
 select * into account from gdap_private.accounts where subject=subject_input;
 if not found then raise exception 'Akun tidak ditemukan.';end if;
 select value into policy from gdap_private.configuration where key='role_policy';
 delete from gdap_private.permissions where subject=account.subject;
 if not account.active then return;end if;
 for module_key in select value->>0 from jsonb_array_elements(policy->'modules') loop
  rights:=policy->'roles'->account.role_name->module_key;
  visible:=coalesce((rights->>'lihat')::boolean,account.role_name='Sales Utama' and module_key='pelanggan');
  foreach action_key in array array['lihat','tambah','edit','hapus'] loop
   allowed:=account.role_name='Administrator' or (visible and coalesce((rights->>action_key)::boolean,account.role_name='Sales Utama' and module_key='pelanggan' and action_key<>'hapus'));
   if module_key='pelanggan' and account.sales_utama and action_key<>'hapus' then allowed:=true;end if;
   if account.role_name='Sales Utama' and (module_key<>'pelanggan' or action_key='hapus') then allowed:=false;end if;
   if module_key='pengaturan' and account.role_name<>'Administrator' then allowed:=false;end if;
   if allowed then insert into gdap_private.permissions(subject,module,action) values(account.subject,module_key,action_key);end if;
  end loop;
 end loop;
end;
$$;
create function public.gdap_role_policy(token_hash_input text,operation_input text,data_input jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare account gdap_private.accounts; before_policy jsonb; next_policy jsonb; roles jsonb; role_key text; module_key text; action_key text; rights jsonb; clean jsonb; desired boolean; subject_id uuid;
begin
 perform gdap_private.require_server();account:=gdap_private.session_account(token_hash_input);
 if account.role_name<>'Administrator' then raise exception 'Hanya Administrator dapat mengatur hak akses.' using errcode='42501';end if;
 if operation_input='read' then
  select value into before_policy from gdap_private.configuration where key='role_policy';
  return jsonb_build_object('modules',before_policy->'modules','roles',before_policy->'roles','version',before_policy->'version');
 end if;
 if operation_input<>'write' then raise exception 'Operasi tidak diizinkan.' using errcode='42501';end if;
 select value into before_policy from gdap_private.configuration where key='role_policy' for update;
 if data_input->'version' is distinct from before_policy->'version' then raise exception 'Pengaturan berubah. Muat ulang dahulu.' using errcode='40001';end if;
 roles:=before_policy->'roles';
 foreach role_key in array array['Super Admin','Admin','Teknisi'] loop
  clean:='{}'::jsonb;
  for module_key in select value->>0 from jsonb_array_elements(before_policy->'modules') loop
   rights:=data_input->'roles'->role_key->module_key;
   foreach action_key in array array['lihat','tambah','edit','hapus'] loop
    if jsonb_typeof(rights->action_key) is distinct from 'boolean' then raise exception 'Data izin tidak lengkap.';end if;
   end loop;
   for action_key in select value from unnest(array['lihat','tambah','edit','hapus']) item(value) loop
    desired:=module_key<>'pengaturan' and (rights->>'lihat')::boolean and (rights->>action_key)::boolean;
    clean:=jsonb_set(clean,array[module_key],coalesce(clean->module_key,'{}'::jsonb)||jsonb_build_object(action_key,desired));
   end loop;
  end loop;
  roles:=jsonb_set(roles,array[role_key],clean);
 end loop;
 next_policy:=before_policy||jsonb_build_object('roles',roles,'version',(before_policy->>'version')::integer+1,'updatedBy',account.username,'updatedAt',now());
 update gdap_private.configuration set value=next_policy where key='role_policy';
 for subject_id in select subject from gdap_private.accounts order by subject loop perform gdap_private.refresh_account_permissions(subject_id);end loop;
 insert into gdap_private.business_changes(actor,method,previous_tables) values(account.subject,'simpanHakAksesRole',jsonb_build_object('ROLE_ACCESS_V1',before_policy));
 return to_jsonb('Hak akses berhasil disimpan. Izin server berlaku pada permintaan berikutnya.'::text);
end;
$$;
revoke all on function gdap_private.refresh_account_permissions(uuid) from public,anon,authenticated;
revoke all on function public.gdap_role_policy(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.gdap_role_policy(text,text,jsonb) to service_role;
commit;
