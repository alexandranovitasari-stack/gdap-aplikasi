begin;
select set_config('request.jwt.claim.role','service_role',true);
insert into gdap_private.accounts(subject,username,display_name,role_name) values
 ('babababa-baba-4aba-8aba-babababababa','migration-backup-fixture','Migration Backup Fixture','Administrator'),
 ('bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbcbc','migration-backup-tech','Migration Backup Tech','Teknisi');
insert into gdap_private.credentials(subject,password_hash) select subject,'$gdap$pbkdf2-sha256$1$600000$'||repeat('a',64)||'$'||repeat('b',64) from gdap_private.accounts where username in ('migration-backup-fixture','migration-backup-tech');
do $$
declare attempt jsonb; snapshot jsonb; payload jsonb; rejected boolean; checks integer:=0;
begin
 attempt:=public.gdap_login_begin('migration-backup-fixture','web');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('b',64));
 attempt:=public.gdap_login_begin('migration-backup-tech','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('c',64));
 rejected:=false;begin perform public.gdap_backup_start(repeat('c',64));exception when insufficient_privilege then rejected:=true;end;
 if not rejected then raise exception 'Technician backup accepted';end if;checks:=checks+1;
 snapshot:=public.gdap_backup_start(repeat('b',64));payload:=(snapshot->>'payloadText')::jsonb;
 if payload->'tables'?'sessions' or payload->'tables'?'gps_positions' or payload#>>'{coverage,photoBinary}'<>'false' then raise exception 'Invalid backup coverage';end if;checks:=checks+1;
 if jsonb_array_length(payload#>'{tables,network_rows}')<>(select count(*) from gdap_private.network_rows) or jsonb_array_length(payload#>'{tables,business_rows}')<>(select count(*) from gdap_private.business_rows) then raise exception 'Incomplete backup';end if;checks:=checks+1;
 if snapshot->>'sha256'<>encode(extensions.digest(snapshot->>'payloadText','sha256'),'hex') then raise exception 'Backup digest mismatch';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_backup_finish(repeat('b',64),(snapshot->>'id')::uuid,repeat('d',64),100);exception when raise_exception then rejected:=true;end;
 if not rejected then raise exception 'Absent object verified';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_backup_start(repeat('b',64));exception when sqlstate '53300' then rejected:=true;end;
 if not rejected then raise exception 'Concurrent backup accepted';end if;checks:=checks+1;
 if public.gdap_backup_list(repeat('b',64))::text like '%payloadText%' or public.gdap_backup_list(repeat('b',64))::text like '%$gdap$%' then raise exception 'Secret in status response';end if;checks:=checks+1;
 perform public.gdap_backup_finish(repeat('b',64),(snapshot->>'id')::uuid,null,null,'synthetic failure');
 if not exists(select 1 from gdap_private.backup_runs where id=(snapshot->>'id')::uuid and state='failed') then raise exception 'Failure not recorded';end if;checks:=checks+1;
 if has_function_privilege('anon','public.gdap_backup_recovery_key(text)','EXECUTE') or has_function_privilege('authenticated','public.gdap_backup_start(text)','EXECUTE') or (select public from storage.buckets where id='gdap-backups') then raise exception 'Backup exposed';end if;checks:=checks+1;
 raise notice 'Backup checks passed: %',checks;
end;
$$;
rollback;
select 'PASS: 9 backup checks; fixture and metadata rolled back' as result;
