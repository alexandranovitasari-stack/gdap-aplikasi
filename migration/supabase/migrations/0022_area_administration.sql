begin;
create table gdap_private.area_state(id boolean primary key default true check(id),revision uuid not null default gen_random_uuid());
insert into gdap_private.area_state(id) values(true);
create unique index area_unique_name on gdap_private.areas(upper(regexp_replace(normalize(btrim(name),NFKC),'\s+',' ','g')));
create table gdap_private.area_changes(id uuid primary key default gen_random_uuid(),actor uuid not null references gdap_private.accounts(subject),method text not null,before_data jsonb,after_data jsonb,created_at timestamptz not null default now());
alter table gdap_private.area_state enable row level security;
alter table gdap_private.area_changes enable row level security;
revoke all on gdap_private.area_state,gdap_private.area_changes from public,anon,authenticated;
create function public.gdap_area_context(token_hash_input text,method_input text default 'getAreaGIS') returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare account gdap_private.accounts; action_name text; area_data jsonb;
begin
 perform gdap_private.require_server();account:=gdap_private.session_account(token_hash_input);
 action_name:=case method_input when 'getAreaGIS' then 'lihat' when 'tambahAreaGIS' then 'tambah' when 'updateAreaGIS' then 'edit' else null end;
 if action_name is null then raise exception 'Operasi area tidak diizinkan.' using errcode='42501';end if;
 perform set_config('request.jwt.claim.sub',account.subject::text,true);perform gdap_private.require_permission('jaringan',action_name);
 select coalesce(jsonb_agg(jsonb_build_object('kode',code,'nama',name,'status',status,'diperbaruiPada',coalesce(original->>3,''),'diperbaruiOleh',coalesce(original->>4,'')) order by code),'[]'::jsonb) into area_data from gdap_private.areas;
 return jsonb_build_object('actor',account.username,'areas',area_data,'areaRevision',(select revision from gdap_private.area_state where id),'snapshot',jsonb_build_object('nodes','[]'::jsonb,'slots','[]'::jsonb,'kabel','[]'::jsonb,'matriks','[]'::jsonb),'sequences','{}'::jsonb);
end;
$$;
create function public.gdap_area_commit(token_hash_input text,method_input text,expected_revision uuid,row_input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare account gdap_private.accounts; current_revision uuid; action_name text; old gdap_private.areas; code_input text; name_input text; status_input text;
begin
 perform gdap_private.require_server();account:=gdap_private.session_account(token_hash_input);
 action_name:=case method_input when 'tambahAreaGIS' then 'tambah' when 'updateAreaGIS' then 'edit' else null end;
 if action_name is null then raise exception 'Operasi simpan area tidak diizinkan.' using errcode='42501';end if;
 perform set_config('request.jwt.claim.sub',account.subject::text,true);perform gdap_private.require_permission('jaringan',action_name);
 select revision into current_revision from gdap_private.area_state where id for update;
 if current_revision is distinct from expected_revision then raise exception 'Daftar area berubah.' using errcode='40001';end if;
 if jsonb_typeof(row_input) is distinct from 'array' or jsonb_array_length(row_input)<>5 then raise exception 'Struktur area tidak valid.';end if;
 code_input:=row_input->>0;name_input:=row_input->>1;status_input:=row_input->>2;
 if code_input is null or code_input !~ '^[A-Z][A-Z0-9]{2,5}$' or name_input is null or length(name_input) not between 2 and 80 or status_input not in ('Aktif','Nonaktif') or (method_input='tambahAreaGIS' and status_input<>'Aktif') then raise exception 'Data area tidak valid.';end if;
 select * into old from gdap_private.areas where code=code_input;
 if method_input='tambahAreaGIS' and found then raise exception 'Kode area sudah digunakan.' using errcode='23505';end if;
 if method_input='updateAreaGIS' and not found then raise exception 'Area tidak ditemukan.';end if;
 row_input:=jsonb_build_array(code_input,name_input,status_input,to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),account.username);
 insert into gdap_private.areas(code,name,status,original) values(code_input,name_input,status_input,row_input)
 on conflict(code) do update set name=excluded.name,status=excluded.status,original=excluded.original;
 update gdap_private.area_state set revision=gen_random_uuid() where id;
 insert into gdap_private.area_changes(actor,method,before_data,after_data) values(account.subject,method_input,old.original,row_input);
 return jsonb_build_object('selected',code_input);
end;
$$;
-- Keep the original graph commit as a private implementation. The public
-- wrapper adds a catalog dependency lock, so area changes cannot cross a save.
alter function public.gdap_gis_commit(text,text,uuid,jsonb,jsonb,jsonb) set schema gdap_private;
alter function gdap_private.gdap_gis_commit(text,text,uuid,jsonb,jsonb,jsonb) rename to network_commit;
revoke all on function gdap_private.network_commit(text,text,uuid,jsonb,jsonb,jsonb) from public,anon,authenticated,service_role;
create function public.gdap_gis_commit(token_hash_input text,method_input text,expected_revision uuid,snapshot_input jsonb,sequences_input jsonb,archive_input jsonb default null,area_expected uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare current_area uuid;
begin
 perform gdap_private.require_server();
 select revision into current_area from gdap_private.area_state where id for share;
 if area_expected is not null and current_area is distinct from area_expected then raise exception 'Daftar area berubah. Muat ulang sebelum menyimpan.' using errcode='40001';end if;
 return gdap_private.network_commit(token_hash_input,method_input,expected_revision,snapshot_input,sequences_input,archive_input);
end;
$$;
revoke all on function public.gdap_area_context(text,text),public.gdap_area_commit(text,text,uuid,jsonb),public.gdap_gis_commit(text,text,uuid,jsonb,jsonb,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.gdap_area_context(text,text),public.gdap_area_commit(text,text,uuid,jsonb),public.gdap_gis_commit(text,text,uuid,jsonb,jsonb,jsonb,uuid) to service_role;
commit;
