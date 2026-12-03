begin;
select set_config('request.jwt.claim.role','service_role',true);
insert into gdap_private.accounts(subject,username,display_name,role_name) values
 ('bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbc01','market-test-admin','Market Admin','Admin'),
 ('bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbc02','market-test-a','Market Tech A','Teknisi'),
 ('bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbc03','market-test-b','Market Tech B','Teknisi');
insert into gdap_private.credentials(subject,password_hash) select subject,'$gdap$pbkdf2-sha256$1$600000$'||repeat('a',64)||'$'||repeat('b',64) from gdap_private.accounts where username like 'market-test-%';
select gdap_private.refresh_account_permissions(subject) from gdap_private.accounts where username like 'market-test-%';
update gdap_private.configuration set value=value||jsonb_build_object('enabledFrom',clock_timestamp(),'marketEnabledFrom',clock_timestamp()) where key='work_inbox';
do $$
declare a uuid:='bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbc01'; t uuid:='bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbc02'; other uuid:='bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbc03';
 h jsonb; r jsonb; before_rows jsonb; c uuid; e gdap_private.wo_events; claimed gdap_private.wo_events; attempt jsonb; result jsonb; team_index text; status_index text; checks integer:=0;
begin
 attempt:=public.gdap_login_begin('market-test-admin','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('1',64));
 attempt:=public.gdap_login_begin('market-test-a','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('2',64));
 attempt:=public.gdap_login_begin('market-test-b','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('3',64));
 perform public.gdap_push_register(repeat('1',64),'cccccccc-cccc-4ccc-8ccc-ccccccccccc1','web','synthetic-market-admin-token-123456');
 perform public.gdap_push_register(repeat('2',64),'cccccccc-cccc-4ccc-8ccc-ccccccccccc2','android','synthetic-market-tech-a-token-123456');
 perform public.gdap_push_register(repeat('3',64),'cccccccc-cccc-4ccc-8ccc-ccccccccccc3','android','synthetic-market-tech-b-token-123456');
 select headers into h from gdap_private.business_tables where name='WorkOrders';
 select coalesce(jsonb_agg(data order by ordinal),'[]') into before_rows from gdap_private.business_rows where table_name='WorkOrders';
 select (ordinality-1)::text into team_index from jsonb_array_elements_text(h) with ordinality x where value='Nama_Teknisi';
 select (ordinality-1)::text into status_index from jsonb_array_elements_text(h) with ordinality x where value='Status_Pengerjaan';
 select jsonb_agg(case value when 'ID_WO' then 'WO-MARKET-SYNTHETIC' when 'Status_Pengerjaan' then 'Darurat' when 'Kuota_Teknisi' then '2' else '' end order by ordinality) into r from jsonb_array_elements_text(h) with ordinality x;
 insert into gdap_private.business_rows(table_name,ordinal,data) select 'WorkOrders',coalesce(max(ordinal),0)+1,r from gdap_private.business_rows where table_name='WorkOrders';
 perform set_config('request.jwt.claim.sub',a::text,true);
 insert into gdap_private.business_changes(actor,method,previous_tables) values(a,'createTicket',jsonb_build_object('WorkOrders',jsonb_build_object('headers',h,'rows',before_rows))) returning id into c;
 select * into strict e from gdap_private.wo_events where change_id=c;
 if gdap_private.inbox_topic(e)<>'market_open' then raise exception 'Creation not captured as market';end if;checks:=checks+1;
 if not exists(select 1 from gdap_private.inbox_visible(t) where id=e.id) or not exists(select 1 from gdap_private.inbox_visible(other) where id=e.id) then raise exception 'Eligible tech excluded';end if;checks:=checks+1;
 if not exists(select 1 from gdap_private.inbox_visible(a) where id=e.id) then raise exception 'Admin excluded from marketplace';end if;checks:=checks+1;
 if (select count(*) from gdap_private.push_deliveries where event_id=e.id and subject in(a,t,other))<>3 then raise exception 'Push audience mismatch';end if;checks:=checks+1;
 result:=public.gdap_work_inbox(repeat('2',64));if result#>>'{items,0,kind}'<>'market_open' or result#>>'{items,0,marketState}'<>'available' then raise exception 'Inbox projection mismatch';end if;checks:=checks+1;
 if result::text like '%Market Tech B%' or result::text like '%Nama_Pelanggan%' then raise exception 'Private payload leaked';end if;checks:=checks+1;
 delete from gdap_private.permissions where subject=other and module='tugas' and action='edit';
 if not exists(select 1 from gdap_private.inbox_visible(other) where id=e.id) or not exists(select 1 from gdap_private.push_event_visible(other,e.id)) then raise exception 'Marketplace incorrectly depends on task permission';end if;checks:=checks+1;
 perform gdap_private.refresh_account_permissions(other);
 select jsonb_agg(data order by ordinal) into before_rows from gdap_private.business_rows where table_name='WorkOrders';
 update gdap_private.business_rows set data=jsonb_set(data,array[team_index],'"Market Tech A"') where table_name='WorkOrders' and data->>0='WO-MARKET-SYNTHETIC';
 perform set_config('request.jwt.claim.sub',t::text,true);
 insert into gdap_private.business_changes(actor,method,previous_tables) values(t,'claimTicket',jsonb_build_object('WorkOrders',jsonb_build_object('headers',h,'rows',before_rows))) returning id into c;
 select * into strict claimed from gdap_private.wo_events where change_id=c;
 if gdap_private.inbox_topic(claimed)<>'claimed' then raise exception 'Claim not captured';end if;checks:=checks+1;
 claimed.kind:='pending';if gdap_private.inbox_topic(claimed)<>'claimed' then raise exception 'Last emergency claim misclassified as pending report';end if;checks:=checks+1;
 if not exists(select 1 from gdap_private.inbox_visible(a) where id=claimed.id) or not exists(select 1 from gdap_private.inbox_visible(t) where id=claimed.id) or exists(select 1 from gdap_private.inbox_visible(other) where id=claimed.id) then raise exception 'Claim audience mismatch';end if;checks:=checks+1;
 if (select count(*) from gdap_private.push_deliveries where event_id=claimed.id and subject in(a,t,other))<>2 then raise exception 'Claim push audience mismatch';end if;checks:=checks+1;
 if gdap_private.market_state(other,e)<>'available' or gdap_private.market_state(t,e)<>'assigned' then raise exception 'Multi-technician quota mismatch';end if;checks:=checks+1;
 if not exists(select 1 from gdap_private.push_event_visible(t,e.id)) or not exists(select 1 from gdap_private.push_event_visible(other,e.id)) then raise exception 'Active user excluded from market notice';end if;checks:=checks+1;
 update gdap_private.business_rows set data=jsonb_set(jsonb_set(data,array[team_index],'"Market Tech A, Market Tech B"'),array[status_index],'"Pending"') where table_name='WorkOrders' and data->>0='WO-MARKET-SYNTHETIC';
 if gdap_private.market_state(a,e)<>'unavailable' then raise exception 'Full quota accepted';end if;checks:=checks+1;
 -- Notifications already delivered retain a safe status after another worker claims.
 update gdap_private.business_rows set data=jsonb_set(data,array[team_index],'"Market Tech A"') where table_name='WorkOrders' and data->>0='WO-MARKET-SYNTHETIC';
 result:=public.gdap_work_inbox_read(repeat('3',64),e.id);if result->>'marketState'<>'unavailable' or result->>'kind'<>'market_open' then raise exception 'Stale open has no safe status';end if;checks:=checks+1;
 if exists(select 1 from gdap_private.push_event_visible(other,e.id)) then raise exception 'Unavailable ticket pushed';end if;checks:=checks+1;
 update gdap_private.business_rows set data=jsonb_set(jsonb_set(data,array[team_index],'""'),array[status_index],'"Baru"') where table_name='WorkOrders' and data->>0='WO-MARKET-SYNTHETIC';
 if gdap_private.market_state(other,e)<>'available' then raise exception 'Ordinary unassigned ticket unavailable';end if;checks:=checks+1;
 update gdap_private.business_rows set data=jsonb_set(data,array[team_index],'"Market Tech A"') where table_name='WorkOrders' and data->>0='WO-MARKET-SYNTHETIC';
 if gdap_private.market_state(other,e)<>'available' then raise exception 'Ordinary partial quota hides remaining place';end if;checks:=checks+1;
 update gdap_private.business_rows set data=jsonb_set(data,array[status_index],'"Selesai"') where table_name='WorkOrders' and data->>0='WO-MARKET-SYNTHETIC';
 if public.gdap_work_inbox_read(repeat('3',64),e.id)->>'marketState'<>'closed' then raise exception 'Closed ticket appears available';end if;checks:=checks+1;
 update gdap_private.accounts set active=false where subject=other;
 if exists(select 1 from gdap_private.inbox_visible(other)) then raise exception 'Inactive recipient accepted';end if;checks:=checks+1;
 if has_function_privilege('anon','gdap_private.market_state(uuid,gdap_private.wo_events)','EXECUTE') or has_function_privilege('authenticated','gdap_private.inbox_topic(gdap_private.wo_events)','EXECUTE') then raise exception 'Private helpers exposed';end if;checks:=checks+1;
 e.happened_at:='2000-01-01';if gdap_private.inbox_topic(e)<>'created' then raise exception 'Historical event reclassified';end if;checks:=checks+1;
 raise notice 'PASS: % marketplace checks; all fixtures rolled back',checks;
end $$;
rollback;
select 'PASS: 22 marketplace checks; all fixtures rolled back' as result;
