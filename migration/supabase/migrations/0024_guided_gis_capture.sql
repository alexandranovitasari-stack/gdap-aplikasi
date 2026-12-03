begin;
create or replace function gdap_private.network_authorize(token_hash_input text,method_input text) returns gdap_private.accounts
language plpgsql stable security definer set search_path='' as $$
declare account gdap_private.accounts; action_name text;
begin
 perform gdap_private.require_server();account:=gdap_private.session_account(token_hash_input);
 action_name:=case
 when method_input in ('getInfrastrukturGIS','getAreaGIS','getRiwayatPenggantianGIS') then 'lihat'
 when method_input in ('simpanDataNode','simpanDataKabel','pratinjauCatatJaringan','simpanCatatJaringan','statusCatatJaringan') then 'tambah'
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

create or replace function gdap_private.network_commit(token_hash_input text,method_input text,expected_revision uuid,snapshot_input jsonb,sequences_input jsonb,archive_input jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare account gdap_private.accounts; state gdap_private.network_state; next_revision uuid; kind_name text; before_snapshot jsonb;
begin
 account:=gdap_private.network_authorize(token_hash_input,method_input);
 if method_input in ('getInfrastrukturGIS','getAreaGIS','getRiwayatPenggantianGIS','pratinjauCatatJaringan','statusCatatJaringan','pratinjauMatriksVisualGIS','pratinjauPindahPonGIS','pratinjauManuverGIS','pratinjauPenggantianSegmenGIS') then raise exception 'Operasi baca tidak dapat menyimpan.' using errcode='42501';end if;
 if method_input='simpanCatatJaringan' and coalesce(archive_input#>>'{summary,portAsal}','Belum diverifikasi')<>'Belum diverifikasi' then perform gdap_private.require_permission('jaringan','edit');end if;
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

create function public.gdap_gis_operation_context(token_hash_input text,method_input text,request_input text default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb; history jsonb; rows_data jsonb; existing jsonb;
begin
 if method_input not in ('getRiwayatPenggantianGIS','pratinjauCatatJaringan','simpanCatatJaringan','statusCatatJaringan') then raise exception 'Operasi tidak diizinkan.' using errcode='42501';end if;
 result:=public.gdap_gis_context(token_hash_input,method_input);
 if method_input<>'getRiwayatPenggantianGIS' and (request_input is null or request_input !~ '^[0-9a-f]{32}$') then raise exception 'Identitas pencatatan tidak valid.';end if;
 history:=gdap_private.business_read('GIS_Riwayat_Penggantian');existing:=coalesce(history->'rows','[]'::jsonb);
 select coalesce(jsonb_agg(jsonb_build_array(archive->>'id',archive->>'waktu',archive->>'petugas',archive#>>'{summary,mode}',archive#>>'{summary,alasan}',archive#>>'{summary,nodeDilepas}',coalesce(archive#>'{summary,kabelLama}','[]'::jsonb)::text,archive#>>'{summary,kabelBaru}',1,1,(archive->'data')::text) order by created_at),'[]'::jsonb) into rows_data
 from (select archive,created_at from gdap_private.network_changes where archive is not null and (method_input='getRiwayatPenggantianGIS' or archive->>'id'='CAT-'||request_input) order by created_at desc limit case when method_input='getRiwayatPenggantianGIS' then 30 else 1 end) changes;
 history:=coalesce(history,jsonb_build_object('headers',jsonb_build_array('ID_Operasi','Waktu','Petugas','Mode','Alasan','Node_Dilepas','Kabel_Lama','Kabel_Baru','Bagian','Total_Bagian','Data_Arsip_JSON'),'formats','{}'::jsonb));
 history:=jsonb_set(history,'{rows}',existing||rows_data);
 return result||jsonb_build_object('tables',jsonb_build_object('GIS_Riwayat_Penggantian',history));
end;
$$;
revoke all on function public.gdap_gis_operation_context(text,text,text) from public,anon,authenticated;
grant execute on function public.gdap_gis_operation_context(text,text,text) to service_role;
create unique index guided_capture_request_unique on gdap_private.network_changes((archive->>'id')) where archive->>'id' like 'CAT-%';

commit;
