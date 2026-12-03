begin;
create table gdap_private.network_state (
 id boolean primary key default true check(id),
 revision uuid not null default gen_random_uuid(),
 sequences jsonb not null default '{}'::jsonb check(jsonb_typeof(sequences)='object'),
 updated_at timestamptz not null default now()
);
insert into gdap_private.network_state(id) values(true);
create table gdap_private.network_rows (
 kind text not null check(kind in ('nodes','slots','kabel','matriks')),
 ordinal integer not null check(ordinal>0),
 data jsonb not null check(jsonb_typeof(data)='object'),
 primary key(kind,ordinal)
);
create unique index network_node_identity on gdap_private.network_rows(lower(btrim(data->>'ID_Node'))) where kind='nodes';
create unique index network_cable_identity on gdap_private.network_rows(lower(btrim(data->>'ID_Kabel'))) where kind='kabel';
create table gdap_private.network_changes (
 id uuid primary key default gen_random_uuid(),
 previous_revision uuid not null,
 next_revision uuid not null,
 actor uuid not null references gdap_private.accounts(subject) on delete restrict,
 method text not null,
 before_snapshot jsonb not null,
 archive jsonb,
 created_at timestamptz not null default now()
);
create table gdap_private.areas (
 code text primary key,
 name text not null,
 status text not null check(status in ('Aktif','Nonaktif')),
 original jsonb not null
);
create function gdap_private.network_snapshot() returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
 'nodes',coalesce((select jsonb_agg(data order by ordinal) from gdap_private.network_rows where kind='nodes'),'[]'::jsonb),
 'slots',coalesce((select jsonb_agg(data order by ordinal) from gdap_private.network_rows where kind='slots'),'[]'::jsonb),
 'kabel',coalesce((select jsonb_agg(data order by ordinal) from gdap_private.network_rows where kind='kabel'),'[]'::jsonb),
 'matriks',coalesce((select jsonb_agg(data order by ordinal) from gdap_private.network_rows where kind='matriks'),'[]'::jsonb));
$$;
create function gdap_private.network_authorize(token_hash_input text,method_input text) returns gdap_private.accounts
language plpgsql stable security definer set search_path='' as $$
declare account gdap_private.accounts; action_name text;
begin
 perform gdap_private.require_server();account:=gdap_private.session_account(token_hash_input);
 action_name:=case
 when method_input in ('getInfrastrukturGIS','getAreaGIS') then 'lihat'
 when method_input in ('simpanDataNode','simpanDataKabel') then 'tambah'
 when method_input in ('hapusDataNode','hapusDataKabel') then 'hapus'
 when method_input in ('updateDataNode','potongJalurKabel','simpanMatriksCoreNode','pratinjauMatriksVisualGIS','simpanMatriksVisualGIS','pratinjauPindahPonGIS','pindahPonGIS','pratinjauManuverGIS','simpanManuverGIS','pratinjauPenggantianSegmenGIS','gantiSegmenGIS') then 'edit'
 end;
 if action_name is null then raise exception 'Operasi jaringan tidak diizinkan.' using errcode='42501';end if;
 perform set_config('request.jwt.claim.sub',account.subject::text,true);
 perform gdap_private.require_permission('jaringan',action_name);
 if method_input='gantiSegmenGIS' then perform gdap_private.require_permission('jaringan','hapus');end if;
 return account;
end;
$$;
create function public.gdap_gis_context(token_hash_input text,method_input text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare account gdap_private.accounts; state gdap_private.network_state; area_data jsonb;
begin
 account:=gdap_private.network_authorize(token_hash_input,method_input);
 select * into state from gdap_private.network_state where id;
 select coalesce(jsonb_agg(jsonb_build_object('kode',code,'nama',name,'status',status) order by code),'[]'::jsonb) into area_data from gdap_private.areas;
 return jsonb_build_object('revision',state.revision,'sequences',state.sequences,'snapshot',gdap_private.network_snapshot(),'actor',account.username,'areas',area_data);
end;
$$;
create function public.gdap_gis_commit(token_hash_input text,method_input text,expected_revision uuid,snapshot_input jsonb,sequences_input jsonb,archive_input jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare account gdap_private.accounts; state gdap_private.network_state; next_revision uuid; kind_name text; before_snapshot jsonb;
begin
 account:=gdap_private.network_authorize(token_hash_input,method_input);
 if method_input in ('getInfrastrukturGIS','getAreaGIS','pratinjauMatriksVisualGIS','pratinjauPindahPonGIS','pratinjauManuverGIS','pratinjauPenggantianSegmenGIS') then raise exception 'Operasi baca tidak dapat menyimpan.' using errcode='42501';end if;
 if jsonb_typeof(snapshot_input) is distinct from 'object' or jsonb_typeof(sequences_input) is distinct from 'object' or not snapshot_input ?& array['nodes','slots','kabel','matriks'] then raise exception 'Struktur jaringan tidak lengkap.';end if;
 foreach kind_name in array array['nodes','slots','kabel','matriks'] loop
  if jsonb_typeof(snapshot_input->kind_name) is distinct from 'array' or exists(select 1 from jsonb_array_elements(snapshot_input->kind_name) r where jsonb_typeof(r)<>'object') then raise exception 'Tabel jaringan tidak valid.';end if;
 end loop;
 if exists(select 1 from jsonb_array_elements(snapshot_input->'nodes') n where coalesce(btrim(n->>'ID_Node'),'')='') or exists(select 1 from jsonb_array_elements(snapshot_input->'kabel') k where coalesce(btrim(k->>'ID_Kabel'),'')='') then raise exception 'ID aset kosong.';end if;
 if exists(select 1 from jsonb_array_elements(snapshot_input->'kabel') k where not exists(select 1 from jsonb_array_elements(snapshot_input->'nodes') n where lower(btrim(n->>'ID_Node'))=lower(btrim(k->>'Dari_Node'))) or not exists(select 1 from jsonb_array_elements(snapshot_input->'nodes') n where lower(btrim(n->>'ID_Node'))=lower(btrim(k->>'Ke_Node')))) then raise exception 'Endpoint kabel tidak ditemukan.';end if;
 select * into state from gdap_private.network_state where id for update;
 if state.revision is distinct from expected_revision then raise exception 'Data berubah. Muat ulang.' using errcode='40001';end if;
 before_snapshot:=gdap_private.network_snapshot();next_revision:=gen_random_uuid();
 foreach kind_name in array array['nodes','slots','kabel','matriks'] loop
  -- The legacy domain retains row order. Delete trailing rows before updating
  -- identities so a shifted array cannot collide with its prior unique index.
  delete from gdap_private.network_rows where kind=kind_name;
  insert into gdap_private.network_rows(kind,ordinal,data) select kind_name,ordinality::integer,value from jsonb_array_elements(snapshot_input->kind_name) with ordinality;
 end loop;
 update gdap_private.network_state set revision=next_revision,sequences=sequences_input,updated_at=now() where id;
 insert into gdap_private.network_changes(previous_revision,next_revision,actor,method,before_snapshot,archive) values(state.revision,next_revision,account.subject,method_input,before_snapshot,archive_input);
 return jsonb_build_object('revision',next_revision);
end;
$$;
alter table gdap_private.network_state enable row level security;
alter table gdap_private.network_rows enable row level security;
alter table gdap_private.network_changes enable row level security;
alter table gdap_private.areas enable row level security;
revoke all on all tables in schema gdap_private from public,anon,authenticated;
revoke all on all functions in schema gdap_private from public,anon,authenticated;
revoke all on function public.gdap_gis_context(text,text),public.gdap_gis_commit(text,text,uuid,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.gdap_gis_context(text,text),public.gdap_gis_commit(text,text,uuid,jsonb,jsonb,jsonb) to service_role;
commit;
