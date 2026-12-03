begin;
select set_config('request.jwt.claim.role','service_role',true);
insert into gdap_private.accounts(subject,username,display_name,role_name) values
 ('dededede-dede-4ede-8ede-dedededede01','market-all-admin','Market All Admin','Admin'),
 ('dededede-dede-4ede-8ede-dedededede02','market-all-sales','Market All Sales','Sales Utama'),
 ('dededede-dede-4ede-8ede-dedededede03','market-all-tech','Market All Tech','Teknisi');
insert into gdap_private.credentials(subject,password_hash) select subject,'$gdap$pbkdf2-sha256$1$600000$'||repeat('a',64)||'$'||repeat('b',64) from gdap_private.accounts where username like 'market-all-%';
select gdap_private.refresh_account_permissions(subject) from gdap_private.accounts where username like 'market-all-%';
delete from gdap_private.permissions where subject in ('dededede-dede-4ede-8ede-dedededede01','dededede-dede-4ede-8ede-dedededede02','dededede-dede-4ede-8ede-dedededede03') and module='tugas';
do $$
declare attempt jsonb; h jsonb; r jsonb; before_data jsonb; c uuid; notice_id uuid; result jsonb; rejected boolean; team_index text; status_index text; quota_index text; change_count integer; checks integer:=0; request_uuid uuid:=gen_random_uuid();
begin
 attempt:=public.gdap_login_begin('market-all-admin','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('4',64));
 attempt:=public.gdap_login_begin('market-all-sales','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('5',64));
 attempt:=public.gdap_login_begin('market-all-tech','android');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('6',64));
 perform public.gdap_push_register(repeat('4',64),'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1','web','market-all-admin-synthetic-token-123456');
 perform public.gdap_push_register(repeat('5',64),'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2','android','market-all-sales-synthetic-token-123456');
 select headers into h from gdap_private.business_tables where name='WorkOrders';
 select (ordinality-1)::text into team_index from jsonb_array_elements_text(h) with ordinality x where value='Nama_Teknisi';
 select (ordinality-1)::text into status_index from jsonb_array_elements_text(h) with ordinality x where value='Status_Pengerjaan';
 select jsonb_agg(case value when 'ID_WO' then 'WO-MARKET-ALL' when 'Nama_Pelanggan' then 'Synthetic market' when 'Status_Pengerjaan' then 'Darurat' when 'Kuota_Teknisi' then '2' else '' end order by ordinality) into r from jsonb_array_elements_text(h) with ordinality x;
 before_data:=jsonb_build_object('WorkOrders',gdap_private.business_read('WorkOrders'));
 insert into gdap_private.business_rows(table_name,ordinal,data) select 'WorkOrders',coalesce(max(ordinal),0)+1,r from gdap_private.business_rows where table_name='WorkOrders';
 perform set_config('request.jwt.claim.sub','dededede-dede-4ede-8ede-dedededede01',true);
 insert into gdap_private.business_changes(actor,method,previous_tables) values('dededede-dede-4ede-8ede-dedededede01','createTicket',before_data) returning id into c;
 select id into strict notice_id from gdap_private.wo_events where change_id=c;
 if not exists(select 1 from gdap_private.inbox_visible('dededede-dede-4ede-8ede-dedededede01') where id=notice_id) then raise exception 'Admin did not receive bursa';end if;checks:=checks+1;
 if not exists(select 1 from gdap_private.inbox_visible('dededede-dede-4ede-8ede-dedededede02') where id=notice_id) then raise exception 'Sales did not receive bursa';end if;checks:=checks+1;
 if (select count(*) from gdap_private.push_deliveries where event_id=notice_id and subject in ('dededede-dede-4ede-8ede-dedededede01','dededede-dede-4ede-8ede-dedededede02'))<2 then raise exception 'Admin/Sales push missing';end if;checks:=checks+1;
 result:=public.gdap_market_tickets(repeat('5',64));if not exists(select 1 from jsonb_array_elements(result->'items') x where x->>'woId'='WO-MARKET-ALL') then raise exception 'Sales cannot browse bursa';end if;checks:=checks+1;
 if not exists(select 1 from jsonb_array_elements(result->'items') x where x->>'woId'='WO-MARKET-ALL' and x->>'quota'='2' and x->>'occupied'='0') then raise exception 'Quota projection mismatch';end if;checks:=checks+1;
 select (ordinality-1)::text into quota_index from jsonb_array_elements_text(h) with ordinality x where value='Kuota_Teknisi';
 before_data:=jsonb_build_object('WorkOrders',gdap_private.business_read('WorkOrders'));
 update gdap_private.business_rows set data=jsonb_set(data,array[quota_index],'3') where table_name='WorkOrders' and data->>0='WO-MARKET-ALL';
 insert into gdap_private.business_changes(actor,method,previous_tables) values('dededede-dede-4ede-8ede-dedededede01','eksekusiLemparBursa',before_data) returning id into c;
 if not exists(select 1 from gdap_private.wo_events e where e.change_id=c and e.kind='status_changed' and gdap_private.inbox_topic(e)='market_open') then raise exception 'Quota-only change produced no marketplace event';end if;checks:=checks+1;
 result:=public.gdap_market_tickets(repeat('5',64));if not exists(select 1 from jsonb_array_elements(result->'items') x where x->>'woId'='WO-MARKET-ALL' and x->>'quota'='3') then raise exception 'Changed quota not shown';end if;checks:=checks+1;
 update gdap_private.business_rows set data=jsonb_set(data,array[quota_index],'2') where table_name='WorkOrders' and data->>0='WO-MARKET-ALL';
 result:=public.gdap_market_claim(repeat('4',64),'WO-MARKET-ALL',request_uuid);
 if result->>'alreadyClaimed'<>'false' then raise exception 'Admin claim failed';end if;checks:=checks+1;
 result:=public.gdap_market_tickets(repeat('5',64));if not exists(select 1 from jsonb_array_elements(result->'items') x where x->>'woId'='WO-MARKET-ALL' and x->>'quota'='2' and x->>'occupied'='1' and x->>'marketState'='available') then raise exception 'First claimant removed remaining place from market';end if;checks:=checks+1;
 select count(*) into change_count from gdap_private.wo_events where wo_key='wo-market-all';
 result:=public.gdap_market_claim(repeat('4',64),'WO-MARKET-ALL',request_uuid);
 if result->>'replayed'<>'true' or (select count(*) from gdap_private.wo_events where wo_key='wo-market-all')<>change_count then raise exception 'Claim replay duplicated event';end if;checks:=checks+1;
 result:=public.gdap_market_claim(repeat('4',64),'WO-MARKET-ALL',gen_random_uuid());
 if result->>'alreadyClaimed'<>'true' then raise exception 'Duplicate membership accepted';end if;checks:=checks+1;
 result:=public.gdap_market_claim(repeat('5',64),'WO-MARKET-ALL',gen_random_uuid());
 if result->>'alreadyClaimed'<>'false' then raise exception 'Sales claim failed';end if;checks:=checks+1;
 if not exists(select 1 from gdap_private.business_rows where table_name='WorkOrders' and data->>0='WO-MARKET-ALL' and data->>team_index::integer='Market All Admin, Market All Sales' and data->>status_index::integer='Pending') then raise exception 'Quota/state/identity mismatch';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_market_claim(repeat('6',64),'WO-MARKET-ALL',gen_random_uuid());exception when invalid_parameter_value then rejected:=true;end;if not rejected then raise exception 'Full quota accepted';end if;checks:=checks+1;
 rejected:=false;begin perform public.gdap_market_claim(repeat('4',64),'OTHER-WO',request_uuid);exception when invalid_parameter_value then rejected:=true;end;if not rejected then raise exception 'Receipt ID reused for different ticket';end if;checks:=checks+1;
 -- Even an all-user claimant cannot use the ordinary generic write interface.
 rejected:=false;begin perform gdap_private.business_write_authorize(repeat('5',64),'updateTicket');exception when insufficient_privilege then rejected:=true;end;if not rejected then raise exception 'Sales received unrelated write access';end if;checks:=checks+1;
 update gdap_private.business_rows set data=jsonb_set(jsonb_set(data,array[team_index],'""'),array[status_index],'"Selesai"') where table_name='WorkOrders' and data->>0='WO-MARKET-ALL';
 rejected:=false;begin perform public.gdap_market_claim(repeat('6',64),'WO-MARKET-ALL',gen_random_uuid());exception when invalid_parameter_value then rejected:=true;end;if not rejected then raise exception 'Closed ticket accepted';end if;checks:=checks+1;
 update gdap_private.accounts set active=false where username='market-all-tech';
 rejected:=false;begin perform public.gdap_market_tickets(repeat('6',64));exception when invalid_authorization_specification or insufficient_privilege then rejected:=true;end;if not rejected then raise exception 'Inactive account accepted';end if;checks:=checks+1;
 if has_function_privilege('anon','public.gdap_market_claim(text,text,uuid)','EXECUTE') or has_function_privilege('authenticated','public.gdap_market_tickets(text,text)','EXECUTE') then raise exception 'Anonymous marketplace exposed';end if;checks:=checks+1;
 raise notice 'PASS: % all-user bursa checks',checks;
end $$;
rollback;
select 'PASS: 19 all-user bursa/quota checks; fixtures rolled back' as result;
