-- First operational port. No account is created and no access is granted to
-- any employee until the separate identity import is reviewed and performed.
begin;
create schema if not exists gdap_private;
revoke all on schema gdap_private from public,anon,authenticated;

create table gdap_private.accounts (
 subject uuid primary key references auth.users(id) on delete restrict,
 username text not null unique check(username=lower(btrim(username)) and length(username) between 1 and 128),
 display_name text not null,
 role_name text not null check(role_name in ('Administrator','Super Admin','Admin','Teknisi','Sales Utama')),
 active boolean not null default true,
 original_asset jsonb not null default '{}'::jsonb
);
create table gdap_private.permissions (
 subject uuid not null references gdap_private.accounts(subject) on delete restrict,
 module text not null,
 action text not null check(action in ('lihat','tambah','edit','hapus')),
 primary key(subject,module,action)
);
create function gdap_private.require_permission(module_name text,action_name text)
returns void language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from gdap_private.accounts a
   join gdap_private.permissions p on p.subject=a.subject
   where a.subject=auth.uid() and a.active and p.module=module_name and p.action=action_name)
 then raise exception 'Akses ditolak.' using errcode='42501'; end if;
end;
$$;

create table gdap_private.ipam (
 id text primary key check(length(id) between 1 and 80),
 block cidr not null check(family(block)=4),
 address inet not null unique check(family(address)=4 and masklen(address)=32),
 status text not null check(status in ('Terpakai','Kosong')),
 customer text not null default '' check(length(customer)<=160),
 target text not null default '' check(length(target)<=160),
 version text not null default gen_random_uuid()::text,
 updated_at timestamptz not null default now(),
 check(address <<= block),
 check(masklen(block)>30 or (host(address)<>host(network(block)) and host(address)<>host(broadcast(block)))),
 check(status<>'Terpakai' or length(btrim(target))>0),
 check(status<>'Kosong' or customer='')
);
create table gdap_private.vlan (
 vlan_id integer primary key check(vlan_id between 1 and 4094),
 service_name text not null check(length(btrim(service_name)) between 1 and 100),
 olt_location text not null check(length(btrim(olt_location)) between 1 and 160),
 notes text not null default '' check(length(notes)<=1000),
 version text not null default gen_random_uuid()::text,
 updated_at timestamptz not null default now()
);

create function gdap_private.ipam_record(r gdap_private.ipam) returns jsonb
language sql immutable set search_path='' as $$
 select jsonb_build_object('id',r.id,'blokIP',r.block::text,'ipAddress',host(r.address),'status',r.status,'pelanggan',r.customer,'tujuan',r.target,'version',r.version);
$$;
create function gdap_private.vlan_record(r gdap_private.vlan) returns jsonb
language sql immutable set search_path='' as $$
 select jsonb_build_object('vlanId',r.vlan_id,'namaLayanan',r.service_name,'lokasiOLT',r.olt_location,'keterangan',r.notes,'version',r.version);
$$;

create function public.gdap_read_ipam() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform gdap_private.require_permission('jaringan','lihat');
 select coalesce(jsonb_agg(gdap_private.ipam_record(r) order by r.address),'[]'::jsonb) into result from gdap_private.ipam r;
 return result;
end;
$$;
create function public.gdap_read_vlan() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform gdap_private.require_permission('jaringan','lihat');
 select coalesce(jsonb_agg(gdap_private.vlan_record(r) order by r.vlan_id),'[]'::jsonb) into result from gdap_private.vlan r;
 return result;
end;
$$;

create function gdap_private.clean_text(value jsonb,label text,max_length integer,required boolean default false)
returns text language plpgsql immutable set search_path='' as $$
declare result text;
begin
 if value is not null and jsonb_typeof(value) not in ('string','number','null') then raise exception '% harus teks.',label; end if;
 result:=btrim(coalesce(value#>>'{}',''));
 if required and result='' then raise exception '% wajib diisi.',label; end if;
 if length(result)>max_length then raise exception '% terlalu panjang.',label; end if;
 if result ~ '^[=+@]' or result ~ '^-[^0-9]' or result ~ '[[:cntrl:]]' then raise exception '% mengandung karakter tidak diizinkan.',label; end if;
 return result;
end;
$$;

create function public.gdap_write_ipam(operation text,data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare old_row gdap_private.ipam; new_row gdap_private.ipam; record_id text; block_text text; ip_text text; action_name text;
begin
 action_name:=case operation when 'add' then 'tambah' when 'update' then 'edit' when 'delete' then 'hapus' end;
 if action_name is null then raise exception 'Operasi tidak valid.'; end if;
 perform gdap_private.require_permission('jaringan',action_name);
 if jsonb_typeof(data) is distinct from 'object' then raise exception 'Data harus objek.'; end if;
 record_id:=case when operation='add' then 'IPAM-'||gen_random_uuid()::text else gdap_private.clean_text(data->'id','ID',80,true) end;
 if operation<>'add' then
  select * into old_row from gdap_private.ipam where id=record_id for update;
  if not found then raise exception 'Data tidak ditemukan. Muat ulang.'; end if;
  if data->>'version' is distinct from old_row.version then raise exception 'Data telah berubah. Muat ulang.' using errcode='40001'; end if;
 end if;
 if operation='delete' then
  delete from gdap_private.ipam where id=record_id;
  return jsonb_build_object('success',true,'id',record_id);
 end if;
 block_text:=gdap_private.clean_text(data->'blokIP','Blok IP',18,true);
 ip_text:=gdap_private.clean_text(data->'ipAddress','IP Address',15,true);
 -- Canonical textual checks reject ambiguous leading zeros and host bits.
 if block_text !~ '^([0-9]{1,3}\.){3}[0-9]{1,3}/([0-9]|[12][0-9]|3[0-2])$'
    or block_text::cidr::text<>block_text then raise exception 'Blok IPv4/CIDR tidak valid.'; end if;
 if ip_text !~ '^([0-9]{1,3}\.){3}[0-9]{1,3}$' or host(ip_text::inet)<>ip_text then raise exception 'IPv4 tidak valid.'; end if;
 new_row.id:=record_id;new_row.block:=block_text::cidr;new_row.address:=ip_text::inet;
 new_row.status:=gdap_private.clean_text(data->'status','Status',20,true);
 new_row.customer:=gdap_private.clean_text(data->'pelanggan','Pelanggan',160,false);
 new_row.target:=gdap_private.clean_text(data->'tujuan','Router/OLT Tujuan',160,new_row.status='Terpakai');
 if operation='add' then
  insert into gdap_private.ipam(id,block,address,status,customer,target) values(new_row.id,new_row.block,new_row.address,new_row.status,new_row.customer,new_row.target) returning * into new_row;
 else
  update gdap_private.ipam set block=new_row.block,address=new_row.address,status=new_row.status,customer=new_row.customer,target=new_row.target,version=gen_random_uuid()::text,updated_at=now() where id=record_id returning * into new_row;
 end if;
 return gdap_private.ipam_record(new_row);
end;
$$;

create function public.gdap_write_vlan(operation text,data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare old_row gdap_private.vlan; new_row gdap_private.vlan; id_text text; action_name text;
begin
 action_name:=case operation when 'add' then 'tambah' when 'update' then 'edit' when 'delete' then 'hapus' end;
 if action_name is null then raise exception 'Operasi tidak valid.'; end if;
 perform gdap_private.require_permission('jaringan',action_name);
 if jsonb_typeof(data) is distinct from 'object' then raise exception 'Data harus objek.'; end if;
 id_text:=btrim(coalesce(data->>'vlanId',''));
 if id_text !~ '^[1-9][0-9]{0,3}$' or id_text::integer>4094 then raise exception 'ID VLAN harus 1–4094.'; end if;
 new_row.vlan_id:=id_text::integer;
 if operation<>'add' then
  select * into old_row from gdap_private.vlan where vlan_id=new_row.vlan_id for update;
  if not found then raise exception 'Data tidak ditemukan. Muat ulang.'; end if;
  if data->>'version' is distinct from old_row.version then raise exception 'Data telah berubah. Muat ulang.' using errcode='40001'; end if;
 end if;
 if operation='delete' then delete from gdap_private.vlan where vlan_id=new_row.vlan_id;return jsonb_build_object('success',true,'id',new_row.vlan_id);end if;
 new_row.service_name:=gdap_private.clean_text(data->'namaLayanan','Nama Layanan',100,true);
 new_row.olt_location:=gdap_private.clean_text(data->'lokasiOLT','Lokasi OLT',160,true);
 new_row.notes:=gdap_private.clean_text(data->'keterangan','Keterangan',1000,false);
 if operation='add' then
  insert into gdap_private.vlan(vlan_id,service_name,olt_location,notes) values(new_row.vlan_id,new_row.service_name,new_row.olt_location,new_row.notes) returning * into new_row;
 else
  update gdap_private.vlan set service_name=new_row.service_name,olt_location=new_row.olt_location,notes=new_row.notes,version=gen_random_uuid()::text,updated_at=now() where vlan_id=new_row.vlan_id returning * into new_row;
 end if;
 return gdap_private.vlan_record(new_row);
end;
$$;

alter table gdap_private.accounts enable row level security;
alter table gdap_private.permissions enable row level security;
alter table gdap_private.ipam enable row level security;
alter table gdap_private.vlan enable row level security;
revoke all on all tables in schema gdap_private from public,anon,authenticated;
revoke all on all functions in schema gdap_private from public,anon,authenticated;
revoke all on function public.gdap_read_ipam(),public.gdap_read_vlan(),public.gdap_write_ipam(text,jsonb),public.gdap_write_vlan(text,jsonb) from public,anon;
grant execute on function public.gdap_read_ipam(),public.gdap_read_vlan(),public.gdap_write_ipam(text,jsonb),public.gdap_write_vlan(text,jsonb) to authenticated;
commit;
