begin;
create unique index business_wo_identity_unique on gdap_private.business_rows(lower(btrim(data->>0))) where table_name in ('WorkOrders','WO_Proyek') and coalesce(btrim(data->>0),'')<>'';
create table gdap_private.business_changes (
 id uuid primary key default gen_random_uuid(),
 actor uuid not null references gdap_private.accounts(subject) on delete restrict,
 method text not null,
 previous_tables jsonb not null,
 created_at timestamptz not null default now()
);
create index business_changes_actor_idx on gdap_private.business_changes(actor);
create table gdap_private.integration_outbox (
 id uuid primary key default gen_random_uuid(),
 change_id uuid not null references gdap_private.business_changes(id) on delete restrict,
 payload jsonb not null,
 state text not null default 'migration_hold' check(state in ('migration_hold','pending','sent','failed')),
 attempts integer not null default 0,
 created_at timestamptz not null default now()
);
create index integration_outbox_change_idx on gdap_private.integration_outbox(change_id);
create index integration_outbox_pending_idx on gdap_private.integration_outbox(created_at) where state='pending';

create function gdap_private.business_write_policy(method_input text) returns jsonb
language plpgsql immutable set search_path='' as $$
declare module_name text; action_name text; read_as text; writable text[];
begin
 case method_input
 when 'createTicket' then module_name:='tiket';action_name:='tambah';
 when 'updateTicket','eksekusiLemparBursa' then module_name:='tiket';action_name:='edit';
 when 'deleteTicket' then module_name:='tiket';action_name:='hapus';
 when 'claimTicket','closeTicket' then module_name:='tugas';action_name:='edit';
 when 'simpanWOProyek' then module_name:='proyek';action_name:='tambah';
 when 'updateTicketProyek','updateLaporanProyek' then module_name:='proyek';action_name:='edit';
 when 'simpanDataAbsen' then module_name:='absensi';action_name:='tambah';
 when 'prosesValidasiLembur' then module_name:='lembur';action_name:='edit';
 when 'simpanTimJadwal','simpanJadwalMassal','simpanJadwalMingguanKaryawan','simpanAturanOperasional' then module_name:='jadwal';action_name:='edit';
 when 'simpanPengaturanSistem' then module_name:='pengaturan';action_name:='edit';
 else raise exception 'Operasi simpan tidak diizinkan.' using errcode='42501';
 end case;
 case module_name
 when 'tiket' then read_as:='getWorkOrders';writable:=array['WorkOrders','WO_Proyek'];
 when 'tugas' then read_as:='getRiwayatPekerjaanTeknisi';writable:=array['WorkOrders','WO_Proyek'];
 when 'proyek' then read_as:='getWorkOrderById';writable:=array['WO_Proyek'];
 when 'absensi' then read_as:='getAturanAbsensi';writable:=array['Absensi'];
 when 'lembur' then read_as:='getPendingLembur';writable:=array['Absensi'];
 when 'jadwal' then read_as:='getPusatJadwal';writable:=case when method_input='simpanAturanOperasional' then array['Data_Settings'] else array['Data_Tim_Jadwal','Data_Jadwal_Karyawan'] end;
 when 'pengaturan' then read_as:='getPengaturanSistem';writable:=array['Data_Settings'];
 end case;
 return jsonb_build_object('module',module_name,'action',action_name,'readAs',read_as,'writable',to_jsonb(writable));
end;
$$;
create function gdap_private.business_write_authorize(token_hash_input text,method_input text) returns gdap_private.accounts
language plpgsql stable security definer set search_path='' as $$
declare account gdap_private.accounts; policy jsonb;
begin
 perform gdap_private.require_server();account:=gdap_private.session_account(token_hash_input);policy:=gdap_private.business_write_policy(method_input);
 perform set_config('request.jwt.claim.sub',account.subject::text,true);
 perform gdap_private.require_permission(policy->>'module',policy->>'action');
 if policy->>'module'='pengaturan' and account.role_name<>'Administrator' then raise exception 'Administrator diperlukan.' using errcode='42501';end if;
 return account;
end;
$$;
create function public.gdap_operational_write_context(token_hash_input text,method_input text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare account gdap_private.accounts; policy jsonb; context jsonb; name text; tables jsonb;
begin
 account:=gdap_private.business_write_authorize(token_hash_input,method_input);policy:=gdap_private.business_write_policy(method_input);
 context:=public.gdap_operational_context(token_hash_input,policy->>'readAs');tables:=context->'tables';
 -- Shared lookups are private server inputs. The domain gateway still enforces
 -- task ownership and server identity before preparing any candidate mutation.
 foreach name in array array['Data_Settings','WorkOrders','WO_Proyek','Data_Tim_Jadwal','Data_Jadwal_Karyawan'] loop
  if not tables ? name then tables:=tables||jsonb_build_object(name,gdap_private.business_read(name));end if;
 end loop;
 return jsonb_set(context,'{tables}',tables);
end;
$$;
create function public.gdap_operational_commit(token_hash_input text,method_input text,expected_revisions jsonb,changes_input jsonb,notifications_input jsonb default '[]'::jsonb,effects_input jsonb default '[]'::jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare account gdap_private.accounts; policy jsonb; key text; current_revision uuid; expected uuid; before_data jsonb:='{}'::jsonb; change_id uuid; entry jsonb;
begin
 account:=gdap_private.business_write_authorize(token_hash_input,method_input);policy:=gdap_private.business_write_policy(method_input);
 if jsonb_typeof(changes_input) is distinct from 'object' or jsonb_typeof(expected_revisions) is distinct from 'object' or jsonb_typeof(notifications_input) is distinct from 'array' or jsonb_typeof(effects_input) is distinct from 'array' then raise exception 'Kandidat perubahan tidak valid.';end if;
 for key in select jsonb_object_keys(changes_input) loop
  if not (policy->'writable') ? key or not expected_revisions ? key then raise exception 'Tabel perubahan tidak diizinkan.' using errcode='42501';end if;
  entry:=changes_input->key;
  if jsonb_typeof(entry->'headers') is distinct from 'array' or jsonb_typeof(entry->'rows') is distinct from 'array' or jsonb_typeof(entry->'formats') is distinct from 'object' or exists(select 1 from jsonb_array_elements(entry->'rows') row where jsonb_typeof(row)<>'array') then raise exception 'Struktur tabel tidak valid.';end if;
 end loop;
 -- Every request locks metadata in a deterministic order. Only changed tables
 -- take an exclusive lock. Planning and external I/O happen before this RPC.
 for key in select jsonb_object_keys(expected_revisions) order by 1 loop
  expected:=(expected_revisions->>key)::uuid;
  if changes_input ? key then select revision into current_revision from gdap_private.business_tables where name=key for update;
  else select revision into current_revision from gdap_private.business_tables where name=key for share;end if;
  if not found or current_revision is distinct from expected then raise exception 'Data berubah. Muat ulang sebelum menyimpan.' using errcode='40001';end if;
 end loop;
 for key in select jsonb_object_keys(changes_input) order by 1 loop
  before_data:=before_data||jsonb_build_object(key,gdap_private.business_read(key));
  entry:=changes_input->key;
  update gdap_private.business_tables set headers=entry->'headers',formats=entry->'formats',revision=gen_random_uuid() where name=key;
  delete from gdap_private.business_rows where table_name=key;
  insert into gdap_private.business_rows(table_name,ordinal,data) select key,ordinality::integer,value from jsonb_array_elements(entry->'rows') with ordinality;
 end loop;
 insert into gdap_private.business_changes(actor,method,previous_tables) values(account.subject,method_input,before_data) returning id into change_id;
 -- Delivery is deliberately held during migration; no Telegram message is sent.
 insert into gdap_private.integration_outbox(change_id,payload) select change_id,value from jsonb_array_elements(notifications_input);
 return jsonb_build_object('changeId',change_id,'notificationsHeld',jsonb_array_length(notifications_input),'effects',effects_input);
end;
$$;
alter table gdap_private.business_changes enable row level security;
alter table gdap_private.integration_outbox enable row level security;
revoke all on all tables in schema gdap_private from public,anon,authenticated;
revoke all on all functions in schema gdap_private from public,anon,authenticated;
revoke all on function public.gdap_operational_write_context(text,text),public.gdap_operational_commit(text,text,jsonb,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.gdap_operational_write_context(text,text),public.gdap_operational_commit(text,text,jsonb,jsonb,jsonb,jsonb) to service_role;
commit;
