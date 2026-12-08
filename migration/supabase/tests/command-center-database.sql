begin;
select set_config('request.jwt.claim.role','service_role',true);
update gdap_private.configuration set value=jsonb_set(value,'{enabled}','false') where key='work_push';
insert into gdap_private.accounts(subject,username,display_name,role_name) values
 ('adadadad-adad-4dad-8dad-adadadadad01','command-test-admin','Command Test Admin','Administrator'),
 ('adadadad-adad-4dad-8dad-adadadadad02','command-test-tech','Command Test Tech','Teknisi'),
 ('adadadad-adad-4dad-8dad-adadadadad03','command-test-other','Command Test Other','Teknisi');
insert into gdap_private.credentials(subject,password_hash) select subject,'$gdap$pbkdf2-sha256$1$600000$'||repeat('a',64)||'$'||repeat('b',64) from gdap_private.accounts where username like 'command-test-%';
select gdap_private.refresh_account_permissions(subject) from gdap_private.accounts where username like 'command-test-%';
create temp table command_test_results(checks integer) on commit drop;
do $test$
declare attempt jsonb; input jsonb; result jsonb; id_value uuid; stamp timestamptz; expires_before timestamptz; checks integer:=0; rejected boolean; baseline_count integer; jobs jsonb; first_page jsonb; cursor_id uuid; important_id uuid; retention_case record;
begin
 attempt:=public.gdap_login_begin('command-test-admin','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('a',64));
 attempt:=public.gdap_login_begin('command-test-tech','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('b',64));
 attempt:=public.gdap_login_begin('command-test-other','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('c',64));
 baseline_count:=(public.gdap_work_inbox(repeat('b',64))->>'unread')::integer;
 if not (public.gdap_command(repeat('a',64),'context')->>'canPublish')::boolean or (public.gdap_command(repeat('b',64),'context')->>'canPublish')::boolean or jsonb_array_length(public.gdap_command(repeat('b',64),'context')->'users')<>0 then raise exception 'Role context failed';end if;checks:=checks+1;
 input:=jsonb_build_object('requestId',gen_random_uuid(),'title','<script>display as text</script>','body','Synthetic command body','priority','important','retention','2days','scope','users','users',jsonb_build_array('adadadad-adad-4dad-8dad-adadadadad02'));
 rejected:=false;begin perform public.gdap_command(repeat('a',64),'publish',input-'title');exception when invalid_parameter_value then rejected:=true;end;if not rejected then raise exception 'Missing title accepted';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_command(repeat('b',64),'publish',input);exception when insufficient_privilege then rejected:=true;end;if not rejected then raise exception 'Employee published';end if;checks:=checks+1;
 result:=public.gdap_command(repeat('a',64),'publish',input);id_value:=(result->>'id')::uuid;
 if (result->>'recipients')::integer<>1 then raise exception 'Target selection failed';end if;checks:=checks+1;
 if not exists(select 1 from gdap_private.command_announcements where id=id_value and expires_at between published_at+interval '2 days'-interval '1 second' and published_at+interval '2 days'+interval '1 second') then raise exception 'Two-day retention was not applied';end if;checks:=checks+1;
 if public.gdap_command(repeat('a',64),'publish',input)->>'id'<>id_value::text or (select count(*) from gdap_private.command_announcements where author_id='adadadad-adad-4dad-8dad-adadadadad01')<>1 then raise exception 'Publication duplicated';end if;checks:=checks+1;
 select expires_at into expires_before from gdap_private.command_announcements where id=id_value;
 rejected:=false;begin perform public.gdap_command(repeat('b',64),'edit',jsonb_build_object('id',id_value,'title','Unauthorized edit','body','Not permitted'));exception when insufficient_privilege then rejected:=true;end;if not rejected then raise exception 'Recipient edited announcement';end if;checks:=checks+1;
 result:=public.gdap_command(repeat('a',64),'edit',jsonb_build_object('id',id_value,'title','Updated command title','body','Updated command body'));
 if result->>'updated'<>'true' or not exists(select 1 from gdap_private.command_announcements where id=id_value and title='Updated command title' and body='Updated command body' and priority='important' and expires_at=expires_before)
  or (select count(*) from gdap_private.command_recipients where announcement_id=id_value)<>1 then raise exception 'Announcement text edit changed unrelated fields';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_command(repeat('a',64),'publish',input||'{"body":"changed"}'::jsonb);exception when invalid_parameter_value then rejected:=true;end;if not rejected then raise exception 'Retry content conflict accepted';end if;checks:=checks+1;
 if jsonb_array_length(public.gdap_command(repeat('c',64),'list')->'items')<>0 then raise exception 'Nonrecipient sees announcement';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_command(repeat('c',64),'detail',jsonb_build_object('id',id_value));exception when insufficient_privilege then rejected:=true;end;if not rejected then raise exception 'Nonrecipient detail leaked';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_command(repeat('c',64),'confirm',jsonb_build_object('id',id_value));exception when insufficient_privilege then rejected:=true;end;if not rejected then raise exception 'Cross-user confirmation accepted';end if;checks:=checks+1;
 if (public.gdap_work_inbox(repeat('b',64))->>'unread')::integer<>baseline_count+1 or not exists(select 1 from gdap_private.unified_inbox('adadadad-adad-4dad-8dad-adadadadad02') where id=id_value and item->>'kind'='announcement') then raise exception 'Announcement missing from inbox';end if;checks:=checks+1;
 perform public.gdap_work_inbox_read(repeat('b',64));
 if (public.gdap_work_inbox(repeat('b',64))->>'unread')::integer<>0 or (select confirmed_at from gdap_private.command_recipients where announcement_id=id_value) is not null then raise exception 'Read all falsely confirmed';end if;checks:=checks+1;
 result:=public.gdap_command(repeat('b',64),'detail',jsonb_build_object('id',id_value));if result->'recipients'<>'null'::jsonb or result->>'confirmedAt' is not null or result->>'expiresAt' is null then raise exception 'Recipient receipt privacy or expiry detail failed';end if;checks:=checks+1;
 if not gdap_private.command_push_delivery_visible('adadadad-adad-4dad-8dad-adadadadad02',id_value,(now() at time zone 'Asia/Jakarta')::date) then raise exception 'Read important announcement stopped qualifying for daily reminders';end if;checks:=checks+1;
 result:=public.gdap_command(repeat('b',64),'confirm',jsonb_build_object('id',id_value));stamp:=(result->>'confirmedAt')::timestamptz;
 if stamp is null or (public.gdap_command(repeat('b',64),'confirm',jsonb_build_object('id',id_value))->>'confirmedAt')::timestamptz<>stamp then raise exception 'Confirmation is not idempotent';end if;checks:=checks+1;
 if jsonb_array_length(public.gdap_command(repeat('a',64),'detail',jsonb_build_object('id',id_value))->'recipients')<>1 then raise exception 'Admin confirmation overview missing';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_command(repeat('a',64),'confirm',jsonb_build_object('id',id_value));exception when insufficient_privilege then rejected:=true;end;if not rejected then raise exception 'Admin confirmed for recipient';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_command(repeat('a',64),'publish',input||jsonb_build_object('requestId',gen_random_uuid(),'users',jsonb_build_array(gen_random_uuid())));exception when invalid_parameter_value then rejected:=true;end;if not rejected then raise exception 'Unknown recipient accepted';end if;checks:=checks+1;
 result:=public.gdap_command(repeat('a',64),'publish',input||jsonb_build_object('requestId',gen_random_uuid(),'scope','roles','roles',jsonb_build_array('Teknisi')));
 if (select count(*) from gdap_private.command_recipients where announcement_id=(result->>'id')::uuid)<>(select count(*) from gdap_private.accounts where active and role_name='Teknisi') then raise exception 'Role target count differs';end if;checks:=checks+1;
 result:=public.gdap_command(repeat('a',64),'publish',input||jsonb_build_object('requestId',gen_random_uuid(),'scope','all'));
 if (result->>'recipients')::integer<>(select count(*) from gdap_private.accounts where active) then raise exception 'All-active target count differs';end if;checks:=checks+1;
 perform public.gdap_push_register(repeat('b',64),'adadadad-adad-4dad-8dad-adadadadad04','android','synthetic-command-device-token');
 update gdap_private.configuration set value=jsonb_set(value,'{enabled}','true') where key='work_push';
 result:=public.gdap_command(repeat('a',64),'publish',input||jsonb_build_object('requestId',gen_random_uuid(),'title','Synthetic queued announcement','priority','urgent','retention','week'));id_value:=(result->>'id')::uuid;
 if (select count(*) from gdap_private.push_deliveries where announcement_id=id_value)<>1 then raise exception 'Push not enqueued for recipient';end if;checks:=checks+1;
 jobs:=public.gdap_push_claim();if not exists(select 1 from jsonb_array_elements(jobs) j where j->>'eventId'=id_value::text and j->>'kind'='announcement' and j->>'priority'='urgent') then raise exception 'Push claim missing generic announcement priority';end if;checks:=checks+1;
 perform public.gdap_command(repeat('b',64),'detail',jsonb_build_object('id',id_value));perform public.gdap_push_claim();if exists(select 1 from gdap_private.push_deliveries where announcement_id=id_value and state in ('pending','leased')) then raise exception 'Read announcement push remains eligible';end if;checks:=checks+1;
 update gdap_private.command_announcements set published_at=((date_trunc('day',now() at time zone 'Asia/Jakarta')-interval '1 day') at time zone 'Asia/Jakarta') where id=id_value;
 perform gdap_private.enqueue_command_reminders();perform gdap_private.enqueue_command_reminders();
 if (select count(*) from gdap_private.push_deliveries where announcement_id=id_value and reminder_day=(now() at time zone 'Asia/Jakarta')::date)<>1 then raise exception 'Urgent reminder was not deduplicated once per day';end if;checks:=checks+1;
 jobs:=public.gdap_push_claim();if not exists(select 1 from jsonb_array_elements(jobs) j where j->>'eventId'=id_value::text and j->>'reminder'='true' and j->>'priority'='urgent') then raise exception 'Read urgent announcement reminder was not pushed';end if;checks:=checks+1;
 result:=public.gdap_command(repeat('a',64),'publish',input||jsonb_build_object('requestId',gen_random_uuid(),'title','Synthetic important reminder','priority','important','retention','week'));important_id:=(result->>'id')::uuid;
 update gdap_private.command_announcements set published_at=((date_trunc('day',now() at time zone 'Asia/Jakarta')-interval '1 day') at time zone 'Asia/Jakarta') where id=important_id;
 perform gdap_private.enqueue_command_reminders();
 if (select count(*) from gdap_private.push_deliveries where announcement_id=important_id and reminder_day=(now() at time zone 'Asia/Jakarta')::date)<>1 then raise exception 'Important announcement reminder was not queued';end if;checks:=checks+1;
 jobs:=public.gdap_push_claim();if not exists(select 1 from jsonb_array_elements(jobs) j where j->>'eventId'=important_id::text and j->>'reminder'='true' and j->>'priority'='important') then raise exception 'Important reminder priority missing from push claim';end if;checks:=checks+1;
 perform public.gdap_command(repeat('b',64),'detail',jsonb_build_object('id',important_id));perform public.gdap_push_claim();
 if not gdap_private.command_push_delivery_visible('adadadad-adad-4dad-8dad-adadadadad02',important_id,(now() at time zone 'Asia/Jakarta')::date)
  or exists(select 1 from gdap_private.push_deliveries where announcement_id=important_id and reminder_day=(now() at time zone 'Asia/Jakarta')::date and state='cancelled') then raise exception 'Read important announcement stopped qualifying for daily reminders';end if;checks:=checks+1;
 result:=public.gdap_command(repeat('a',64),'publish',input||jsonb_build_object('requestId',gen_random_uuid(),'title','Synthetic normal read-once','priority','normal','retention','week'));important_id:=(result->>'id')::uuid;
 update gdap_private.command_announcements set published_at=((date_trunc('day',now() at time zone 'Asia/Jakarta')-interval '1 day') at time zone 'Asia/Jakarta') where id=important_id;
 perform gdap_private.enqueue_command_reminders();
 if exists(select 1 from gdap_private.push_deliveries where announcement_id=important_id and reminder_day is not null) then raise exception 'Normal announcement received daily reminder';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_command(repeat('b',64),'delete',jsonb_build_object('id',id_value));exception when insufficient_privilege then rejected:=true;end;if not rejected then raise exception 'Recipient deleted announcement';end if;checks:=checks+1;
 result:=public.gdap_command(repeat('a',64),'delete',jsonb_build_object('id',id_value));
 if result->>'deleted'<>'true' or (select deleted_by from gdap_private.command_announcements where id=id_value)<>'adadadad-adad-4dad-8dad-adadadadad01' or (select count(*) from gdap_private.command_recipients where announcement_id=id_value)<>1 then raise exception 'Deletion did not hide and retain the audit record';end if;checks:=checks+1;
 if exists(select 1 from gdap_private.unified_inbox('adadadad-adad-4dad-8dad-adadadadad02') where id=id_value)
  or exists(select 1 from jsonb_array_elements(public.gdap_command(repeat('b',64),'list')->'items') j where j->>'id'=id_value::text)
  or exists(select 1 from gdap_private.push_deliveries where announcement_id=id_value and state in ('pending','leased')) then raise exception 'Deleted urgent announcement remained visible or queued';end if;checks:=checks+1;
 result:=public.gdap_command(repeat('a',64),'publish',input||jsonb_build_object('requestId',gen_random_uuid(),'title','Synthetic expired announcement'));
 id_value:=(result->>'id')::uuid;update gdap_private.command_announcements set expires_at=now()-interval '1 minute' where id=id_value;
 if exists(select 1 from jsonb_array_elements(public.gdap_command(repeat('b',64),'list')->'items') j where j->>'id'=id_value::text)
  or exists(select 1 from gdap_private.unified_inbox('adadadad-adad-4dad-8dad-adadadadad02') where id=id_value) then raise exception 'Expired announcement remained visible';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_command(repeat('b',64),'detail',jsonb_build_object('id',id_value));exception when insufficient_privilege then rejected:=true;end;if not rejected then raise exception 'Expired announcement detail remained available';end if;checks:=checks+1;
 with added as(insert into gdap_private.command_announcements(author_id,author_name,title,body,priority,audience,request_id,request_body)
  select 'adadadad-adad-4dad-8dad-adadadadad01','Command Test Admin','Page '||n,'Synthetic pagination','normal','{}',gen_random_uuid(),'{}' from generate_series(1,25)n returning id)
 insert into gdap_private.command_recipients(announcement_id,subject,display_name,role_name) select id,'adadadad-adad-4dad-8dad-adadadadad02','Command Test Tech','Teknisi' from added;
 first_page:=public.gdap_command(repeat('b',64),'list');cursor_id:=(first_page->>'nextCursor')::uuid;
 if jsonb_array_length(first_page->'items')<>20 or cursor_id is null or exists(select 1 from jsonb_array_elements(first_page->'items') x join jsonb_array_elements(public.gdap_command(repeat('b',64),'list',jsonb_build_object('before',cursor_id))->'items') y on x->>'id'=y->>'id') then raise exception 'Command pagination duplicates or omits cursor';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_command(repeat('c',64),'list',jsonb_build_object('before',cursor_id));exception when insufficient_privilege then rejected:=true;end;if not rejected then raise exception 'Unauthorized cursor accepted';end if;checks:=checks+1;
 for retention_case in select * from (values ('1day'::text,interval '1 day'),('3days'::text,interval '3 days'),('week'::text,interval '7 days'),('month'::text,interval '1 month')) as choices(value,duration) loop
  result:=public.gdap_command(repeat('a',64),'publish',input||jsonb_build_object('requestId',gen_random_uuid(),'title','Retention '||retention_case.value,'retention',retention_case.value));
  id_value:=(result->>'id')::uuid;
  if not exists(select 1 from gdap_private.command_announcements where id=id_value and expires_at between published_at+retention_case.duration-interval '1 second' and published_at+retention_case.duration+interval '1 second') then raise exception 'Retention period % was not applied',retention_case.value;end if;checks:=checks+1;
 end loop;
 result:=public.gdap_command(repeat('a',64),'publish',input||jsonb_build_object('requestId',gen_random_uuid(),'title','Retention forever','retention','forever'));
 if exists(select 1 from gdap_private.command_announcements where id=(result->>'id')::uuid and expires_at is not null) then raise exception 'Forever retention unexpectedly expires';end if;checks:=checks+1;
 update gdap_private.accounts set active=false where subject='adadadad-adad-4dad-8dad-adadadadad02';
 rejected:=false;begin perform public.gdap_command(repeat('b',64),'list');exception when invalid_authorization_specification then rejected:=true;end;if not rejected then raise exception 'Inactive account remains authorized';end if;checks:=checks+1;
 if has_function_privilege('anon','public.gdap_command(text,text,jsonb)','EXECUTE') or has_table_privilege('authenticated','gdap_private.command_recipients','SELECT') then raise exception 'Command tables exposed';end if;checks:=checks+1;
 if position('command_announcements' in pg_get_functiondef('gdap_private.backup_payload()'::regprocedure))=0 or position('command_recipients' in pg_get_functiondef('gdap_private.backup_payload()'::regprocedure))=0 then raise exception 'Command backup coverage missing';end if;checks:=checks+1;
 insert into command_test_results values(checks);
end $test$;
select checks,'Command authorization, targeting, inbox, confirmations, push and backup checks passed; fixtures rolled back' as result from command_test_results;
rollback;
