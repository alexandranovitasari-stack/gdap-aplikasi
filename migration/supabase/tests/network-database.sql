-- Run only in the NEW migration project. Everything, including the synthetic
-- identity with NO password, is rolled back. No existing users are touched.
begin;
insert into auth.users(id,aud,role,email) values('77777777-7777-4777-8777-777777777777','authenticated','authenticated','gdap-migration-test@example.invalid');
insert into gdap_private.accounts(subject,username,display_name,role_name) values('77777777-7777-4777-8777-777777777777','gdap-migration-test','Migration test','Administrator');
insert into gdap_private.permissions(subject,module,action) select '77777777-7777-4777-8777-777777777777','jaringan',action from unnest(array['lihat','tambah','edit','hapus']) action;
select set_config('request.jwt.claim.sub','77777777-7777-4777-8777-777777777777',true);
do $$
declare ip jsonb; vlan jsonb; updated jsonb; stale text; rejected boolean; passed integer:=0;
begin
 ip:=public.gdap_write_ipam('add','{"blokIP":"192.168.10.0/24","ipAddress":"192.168.10.2","status":"Kosong","pelanggan":"","tujuan":""}');
 if ip->>'ipAddress'<>'192.168.10.2' then raise exception 'IPAM add failed';end if;passed:=passed+1;
 if jsonb_array_length(public.gdap_read_ipam())<>1 then raise exception 'IPAM read failed';end if;passed:=passed+1;
 stale:=ip->>'version';
 updated:=public.gdap_write_ipam('update',ip||'{"status":"Terpakai","pelanggan":"Test","tujuan":"Router Test"}');
 if updated->>'status'<>'Terpakai' or updated->>'version'=stale then raise exception 'IPAM update failed';end if;passed:=passed+1;
 rejected:=false;begin perform public.gdap_write_ipam('update',ip);exception when serialization_failure then rejected:=true;end;
 if not rejected then raise exception 'Stale IPAM accepted';end if;passed:=passed+1;
 rejected:=false;begin perform public.gdap_write_ipam('add','{"blokIP":"192.168.10.0/24","ipAddress":"192.168.10.2","status":"Kosong"}');exception when unique_violation then rejected:=true;end;
 if not rejected then raise exception 'Duplicate IP accepted';end if;passed:=passed+1;
 rejected:=false;begin perform public.gdap_write_ipam('add','{"blokIP":"192.168.10.0/24","ipAddress":"192.168.10.0","status":"Kosong"}');exception when check_violation then rejected:=true;end;
 if not rejected then raise exception 'Network address accepted';end if;passed:=passed+1;
 rejected:=false;begin perform public.gdap_write_ipam('add','{"blokIP":"192.168.10.0/24","ipAddress":"192.168.10.255","status":"Kosong"}');exception when check_violation then rejected:=true;end;
 if not rejected then raise exception 'Broadcast accepted';end if;passed:=passed+1;
 perform public.gdap_write_ipam('delete',updated);
 if jsonb_array_length(public.gdap_read_ipam())<>0 then raise exception 'IPAM delete failed';end if;passed:=passed+1;
 vlan:=public.gdap_write_vlan('add','{"vlanId":10,"namaLayanan":"PPPoE","lokasiOLT":"OLT Test","keterangan":"Test"}');
 if vlan->>'vlanId'<>'10' then raise exception 'VLAN add failed';end if;passed:=passed+1;
 if jsonb_array_length(public.gdap_read_vlan())<>1 then raise exception 'VLAN read failed';end if;passed:=passed+1;
 updated:=public.gdap_write_vlan('update',vlan||'{"namaLayanan":"Management"}');
 if updated->>'namaLayanan'<>'Management' then raise exception 'VLAN update failed';end if;passed:=passed+1;
 rejected:=false;begin perform public.gdap_write_vlan('delete',vlan);exception when serialization_failure then rejected:=true;end;
 if not rejected then raise exception 'Stale VLAN accepted';end if;passed:=passed+1;
 perform public.gdap_write_vlan('delete',updated);
 if jsonb_array_length(public.gdap_read_vlan())<>0 then raise exception 'VLAN delete failed';end if;passed:=passed+1;
 delete from gdap_private.permissions where subject='77777777-7777-4777-8777-777777777777';
 rejected:=false;begin perform public.gdap_read_ipam();exception when insufficient_privilege then rejected:=true;end;
 if not rejected then raise exception 'Missing permission accepted';end if;passed:=passed+1;
 raise notice 'GDAP database tests passed: %',passed;
end;
$$;
rollback;
select 'PASS: 14 database checks; test identity and records rolled back' as result;
