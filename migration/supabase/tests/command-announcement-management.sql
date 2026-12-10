
begin;
select set_config('request.jwt.claim.role','service_role',true);
insert into gdap_private.accounts(subject,username,display_name,role_name) values
 ('afadadad-adad-4dad-8dad-adadadadad01','cmd-manage-administrator','Fixture Administrator','Administrator'),
 ('afadadad-adad-4dad-8dad-adadadadad02','cmd-manage-admin','Fixture Admin','Admin'),
 ('afadadad-adad-4dad-8dad-adadadadad03','cmd-manage-reader','Fixture Reader','Teknisi'),
 ('afadadad-adad-4dad-8dad-adadadadad04','cmd-manage-super','Fixture Super Admin','Super Admin');
insert into gdap_private.credentials(subject,password_hash)
 select subject,'$gdap$pbkdf2-sha256$1$600000$'||repeat('a',64)||'$'||repeat('b',64) from gdap_private.accounts where username like 'cmd-manage-%';
select gdap_private.refresh_account_permissions(subject) from gdap_private.accounts where username like 'cmd-manage-%';
do $test$
declare
 admin text:=repeat('41',32); manager text:=repeat('42',32); reader text:=repeat('43',32); super text:=repeat('44',32);
 sub_reader uuid:='afadadad-adad-4dad-8dad-adadadadad03'; sub_admin uuid:='afadadad-adad-4dad-8dad-adadadadad01';
 attempt jsonb; item jsonb; payload jsonb; a uuid; original_request uuid:=gen_random_uuid(); request uuid:=original_request; actor record; op text; rejected boolean;
begin
 for actor in select * from (values ('cmd-manage-administrator',admin),('cmd-manage-admin',manager),('cmd-manage-reader',reader),('cmd-manage-super',super)) as t(username,token) loop
  attempt:=public.gdap_login_begin(actor.username,'android');
  perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,actor.token);
 end loop;
 -- Direct fixture inserts avoid dispatching real or synthetic push notifications.
 insert into gdap_private.command_announcements(author_id,author_name,title,body,priority,audience,request_id,request_body)
 values(sub_admin,'Fixture','Original','Original body','normal','{}',request,'{}') returning id into a;
 insert into gdap_private.command_recipients(announcement_id,subject,display_name,role_name) values(a,sub_reader,'Fixture Reader','Teknisi');
 payload:=jsonb_build_object('id',a,'revision',1,'title','Revisi','body','Edited body','priority','important','confirmation','HAPUS');
 if (public.gdap_command(manager,'context')->>'canManage') is distinct from 'true'
 or (public.gdap_command(manager,'context')->>'canDelete') is distinct from 'false'
 or (public.gdap_command(super,'context')->>'canDelete') is distinct from 'false'
 or (public.gdap_command(admin,'context')->>'canDelete') is distinct from 'true'
 or (public.gdap_command(reader,'context')->>'canManage') is distinct from 'false' then raise exception 'Role split is incorrect';end if;
 update gdap_private.command_recipients set read_at=now() where announcement_id=a and subject=sub_reader;
 if not exists(select 1 from gdap_private.unified_inbox(sub_reader) where id=a and read_at is null) then raise exception 'Unconfirmed ordinary announcement must stay on the bell after being read';end if;
 perform public.gdap_command(reader,'confirm',jsonb_build_object('id',a));
 if exists(select 1 from gdap_private.unified_inbox(sub_reader) where id=a) then raise exception 'Confirmed ordinary announcement must leave the bell';end if;
 insert into gdap_private.command_announcements(author_id,author_name,title,body,priority,audience,request_id,request_body,expires_at)
 values(sub_admin,'Fixture','Important daily','Important body','important','{}',gen_random_uuid(),'{}',now()+interval '1 day') returning id into request;
 insert into gdap_private.command_recipients(announcement_id,subject,display_name,role_name,confirmed_at,read_at)
 values(request,sub_reader,'Fixture Reader','Teknisi',now(),(date_trunc('day',now() at time zone 'Asia/Jakarta') at time zone 'Asia/Jakarta')-interval '1 second');
 if not exists(select 1 from gdap_private.unified_inbox(sub_reader) where id=request and read_at is null) then raise exception 'Important announcement must return unread on a new day';end if;
 update gdap_private.command_recipients set read_at=now() where announcement_id=request and subject=sub_reader;
 if not exists(select 1 from gdap_private.unified_inbox(sub_reader) where id=request and read_at is not null) then raise exception 'Important announcement read today must stay read for today';end if;
 update gdap_private.command_announcements set published_at=now()-interval '2 days',expires_at=now()-interval '1 second' where id=request;
 if exists(select 1 from gdap_private.unified_inbox(sub_reader) where id=request) then raise exception 'Expired announcement must leave the bell';end if;
 foreach op in array array['edit','withdraw','delete'] loop
  rejected:=false; begin perform public.gdap_command(reader,op,payload);exception when insufficient_privilege then rejected:=true;end;
  if not rejected then raise exception 'Reader allowed operation %',op;end if;
 end loop;
 foreach op in array array[manager,super] loop
  rejected:=false; begin perform public.gdap_command(op,'delete',payload);exception when insufficient_privilege then rejected:=true;end;
  if not rejected then raise exception 'Non-Administrator permanently deleted';end if;
 end loop;
 perform public.gdap_command(reader,'confirm',jsonb_build_object('id',a));
 perform public.gdap_command(manager,'edit',payload);
 item:=public.gdap_command(reader,'detail',jsonb_build_object('id',a));
 if item->>'title' is distinct from 'Revisi' or item->>'revision' is distinct from '2' or item->>'editedAt' is null
 or item->>'confirmedAt' is not null then raise exception 'Edit must reset confirmations';end if;
 rejected:=false;begin perform public.gdap_command(reader,'confirm',jsonb_build_object('id',a,'revision',1));exception when serialization_failure then rejected:=true;end;
 if not rejected then raise exception 'Stale confirmation accepted';end if;
 rejected:=false;begin perform public.gdap_command(manager,'withdraw',payload);exception when serialization_failure then rejected:=true;end;
 if not rejected then raise exception 'Stale management action accepted';end if;
 perform public.gdap_command(reader,'confirm',jsonb_build_object('id',a,'revision',2));
 perform public.gdap_command(manager,'withdraw',jsonb_build_object('id',a,'revision',2));
 if jsonb_array_length(public.gdap_command(reader,'list')->'items')<>0
 or exists(select 1 from gdap_private.unified_inbox(sub_reader) where id=a) or gdap_private.command_push_visible(sub_reader,a)
 or (public.gdap_command(reader,'list')->>'unconfirmed') is distinct from '0' then raise exception 'Withdrawn item is still visible';end if;
 rejected:=false;begin perform public.gdap_command(reader,'detail',jsonb_build_object('id',a));exception when insufficient_privilege then rejected:=true;end;
 if not rejected then raise exception 'Withdrawn detail is still accessible';end if;
 item:=public.gdap_command(manager,'detail',jsonb_build_object('id',a));
 if item->>'withdrawnAt' is null or item->'recipients'->0->>'confirmedAt' is null
 or not exists(select 1 from jsonb_array_elements(public.gdap_command(manager,'list','{"mode":"published"}')->'items') j where j->>'id'=a::text)
 then raise exception 'Withdrawn audit/receipt should remain for managers';end if;
 rejected:=false;begin perform public.gdap_command(admin,'delete',jsonb_build_object('id',a,'revision',3));exception when invalid_parameter_value then rejected:=true;end;
 if not rejected then raise exception 'Missing delete confirmation accepted';end if;
 perform public.gdap_command(admin,'delete',jsonb_build_object('id',a,'revision',3,'confirmation','HAPUS'));
 if exists(select 1 from gdap_private.command_announcements where id=a) or exists(select 1 from gdap_private.command_recipients where announcement_id=a)
 or (select count(*) from gdap_private.command_announcement_audit where announcement_id=a)<>3 then raise exception 'Deletion or audit failed';end if;
 rejected:=false;begin perform public.gdap_command(admin,'publish',jsonb_build_object('requestId',original_request,'title','Retry','body','Retry','priority','normal','scope','all'));exception when invalid_parameter_value then rejected:=true;end;
 if not rejected then raise exception 'Deleted announcement could be recreated by replay';end if;
 if has_function_privilege('anon','public.gdap_command(text,text,jsonb)','EXECUTE')
 or has_table_privilege('authenticated','gdap_private.command_announcement_audit','SELECT') then raise exception 'Private API exposed';end if;
end $test$;
select 'Announcement bell rules, expiry, role split, edit/reconfirm, withdraw and delete guards passed' as result;
rollback;
