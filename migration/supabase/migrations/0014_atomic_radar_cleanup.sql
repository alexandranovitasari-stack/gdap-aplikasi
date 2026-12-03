begin;
create or replace function public.gdap_operational_commit(token_hash_input text,method_input text,expected_revisions jsonb,changes_input jsonb,notifications_input jsonb default '[]'::jsonb,effects_input jsonb default '[]'::jsonb) returns jsonb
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
 -- GPS removal is in the same transaction as checkout/leave, never eventual.
 for entry in select value from jsonb_array_elements(effects_input) loop
  if method_input<>'simpanDataAbsen' or entry->>'kind' is distinct from 'stop-radar' or entry->>'nama' is distinct from account.display_name then raise exception 'Efek transaksi tidak diizinkan.' using errcode='42501';end if;
  delete from gdap_private.gps_positions where subject=account.subject;
 end loop;
 return jsonb_build_object('changeId',change_id,'notificationsHeld',jsonb_array_length(notifications_input),'effects',effects_input);
end;
$$;

create function public.gdap_android_logout(token_hash_input text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare account gdap_private.accounts;
begin
 perform gdap_private.require_server();account:=gdap_private.session_account(token_hash_input);
 if not exists(select 1 from gdap_private.sessions where token_hash=token_hash_input and channel='android') then raise exception 'Sesi APK diperlukan.' using errcode='42501';end if;
 update gdap_private.sessions set revoked_at=now() where token_hash=token_hash_input;
 delete from gdap_private.gps_positions where subject=account.subject and session_hash=token_hash_input;
 return jsonb_build_object('ok',true);
end;
$$;
revoke all on function public.gdap_android_logout(text) from public,anon,authenticated;
grant execute on function public.gdap_android_logout(text) to service_role;
commit;
