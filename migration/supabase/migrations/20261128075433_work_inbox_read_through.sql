begin;
create or replace function public.gdap_work_inbox_read(token_hash_input text,event_id_input uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare account gdap_private.accounts; unread_count integer; target gdap_private.wo_events;
begin
 perform gdap_private.require_server();account:=gdap_private.session_account(token_hash_input);
 if event_id_input is not null then
  select * into target from gdap_private.inbox_visible(account.subject) where id=event_id_input;
  if not found then raise exception 'Notifikasi tidak tersedia untuk akun ini.' using errcode='42501';end if;
 end if;
 -- Reading a later update acknowledges earlier visible updates for the same
 -- work order only. Newer steps, other work orders and other accounts are untouched.
 insert into gdap_private.inbox_reads(subject,event_id)
 select account.subject,e.id from gdap_private.inbox_visible(account.subject) e
 where event_id_input is null or (e.source_table=target.source_table and e.wo_key=target.wo_key and e.step<=target.step)
 on conflict do nothing;
 select count(*) into unread_count from gdap_private.inbox_visible(account.subject) e where not exists(select 1 from gdap_private.inbox_reads r where r.subject=account.subject and r.event_id=e.id);
 return jsonb_build_object('unread',unread_count,'kind',gdap_private.inbox_topic(target),'marketState',case when gdap_private.inbox_topic(target)='market_open' then gdap_private.market_state(account.subject,target) else null end);
end $$;
-- Reconcile only earlier visible notices already covered by an update this same
-- account actually read. Keep every event and every existing read timestamp.
insert into gdap_private.inbox_reads(subject,event_id,read_at)
select a.subject,e.id,min(r.read_at)
from gdap_private.accounts a cross join lateral gdap_private.inbox_visible(a.subject) e
join gdap_private.wo_events later on later.source_table=e.source_table and later.wo_key=e.wo_key and later.step>e.step
join gdap_private.inbox_reads r on r.subject=a.subject and r.event_id=later.id
where a.active group by a.subject,e.id on conflict do nothing;
commit;
