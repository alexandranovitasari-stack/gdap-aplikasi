begin;
select set_config('request.jwt.claim.role','service_role',true);
insert into gdap_private.accounts(subject,username,display_name,role_name) values('ecececec-ecec-4ece-8ece-ecececececec','migration-upload-fixture','Upload Lifecycle Fixture','Administrator');
insert into gdap_private.credentials(subject,password_hash) values('ecececec-ecec-4ece-8ece-ecececececec','$gdap$pbkdf2-sha256$1$600000$'||repeat('a',64)||'$'||repeat('b',64));
insert into gdap_private.files(id,owner_id,object_path,content_hash,mime_type,byte_length,ready,created_at)
select ('adadadad-adad-4ada-8ada-adadadadad0'||i)::uuid,'ecececec-ecec-4ece-8ece-ecececececec','fixture/lifecycle-'||i||'.jpg',repeat('a',64),'image/jpeg',80,true,case when i=2 then now() else now()-interval '48 hours' end from generate_series(1,4) i;
insert into gdap_private.business_rows(table_name,ordinal,data) values('Data_Settings',9999999,'["fixture", "gdap-file:adadadad-adad-4ada-8ada-adadadadad03"]');
insert into gdap_private.business_changes(actor,method,previous_tables) values('ecececec-ecec-4ece-8ece-ecececececec','fixture',jsonb_build_object('photo','gdap-file:adadadad-adad-4ada-8ada-adadadadad04'));
do $$
declare attempt jsonb; items jsonb; claim uuid; rejected boolean; checks integer:=0;
begin
 attempt:=public.gdap_login_begin('migration-upload-fixture','web');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('e',64));
 if not gdap_private.file_referenced('adadadad-adad-4ada-8ada-adadadadad03') then raise exception 'Active attachment not protected';end if;checks:=checks+1;
 if not gdap_private.file_referenced('adadadad-adad-4ada-8ada-adadadadad04') then raise exception 'Historical attachment not protected';end if;checks:=checks+1;
 items:=public.gdap_upload_cleanup_claim(repeat('e',64),null);
 if not exists(select 1 from jsonb_array_elements(items) i where i->>'id'='adadadad-adad-4ada-8ada-adadadadad01') then raise exception 'Unused old upload missing';end if;checks:=checks+1;
 if exists(select 1 from jsonb_array_elements(items) i where i->>'id' in ('adadadad-adad-4ada-8ada-adadadadad02','adadadad-adad-4ada-8ada-adadadadad03','adadadad-adad-4ada-8ada-adadadadad04')) then raise exception 'Recent or referenced photo selected';end if;checks:=checks+1;
 select cleanup_claim into claim from gdap_private.files where id='adadadad-adad-4ada-8ada-adadadadad01';
 rejected:=false;begin insert into gdap_private.business_rows(table_name,ordinal,data) values('Data_Settings',9999998,'["late", "gdap-file:adadadad-adad-4ada-8ada-adadadadad01"]');exception when check_violation then rejected:=true;end;
 if not rejected then raise exception 'Delayed commit attached claimed file';end if;checks:=checks+1;
 rejected:=false;begin update gdap_private.files set ready=true where id='adadadad-adad-4ada-8ada-adadadadad01';exception when check_violation then rejected:=true;end;
 if not rejected then raise exception 'Old finalize revived collected upload';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_upload_cleanup_finish(repeat('e',64),null,'adadadad-adad-4ada-8ada-adadadadad01',gen_random_uuid());exception when insufficient_privilege then rejected:=true;end;
 if not rejected then raise exception 'Wrong cleanup claim accepted';end if;checks:=checks+1;
 perform public.gdap_upload_cleanup_finish(repeat('e',64),null,'adadadad-adad-4ada-8ada-adadadadad01',claim);
 if exists(select 1 from gdap_private.files where id='adadadad-adad-4ada-8ada-adadadadad01') then raise exception 'Unused metadata retained';end if;checks:=checks+1;
 if has_function_privilege('anon','public.gdap_upload_cleanup_claim(text,text)','EXECUTE') or has_function_privilege('authenticated','public.gdap_upload_cleanup_finish(text,text,uuid,uuid)','EXECUTE') then raise exception 'Cleanup exposed';end if;checks:=checks+1;
 raise notice 'Upload lifecycle checks: %',checks;
end $$;
rollback;
select 'PASS: 9 upload lifecycle checks; all fixtures rolled back' as result;
