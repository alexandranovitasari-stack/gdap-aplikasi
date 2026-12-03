begin;
-- Schedule the already-authenticated dispatcher as soon as new queue rows exist.
-- pg_net starts the HTTP request after commit: business writes never wait for FCM.
create function gdap_private.push_wake_after_enqueue() returns trigger
language plpgsql security definer set search_path='' as $$
declare request_id bigint;
begin
 if not exists(select 1 from push_new_deliveries) then return null;end if;
 if nullif(current_setting('gdap.push_wake_request_id',true),'') is not null then return null;end if;
 begin
  request_id:=gdap_private.push_clock_tick();
  if request_id is not null then perform set_config('gdap.push_wake_request_id',request_id::text,true);end if;
 exception when others then
  -- An enqueue failure must not roll back a ticket/report. The pending delivery
  -- remains durable and the existing minute clock/retry/lease policy recovers it.
  return null;
 end;
 return null;
end $$;
revoke all on function gdap_private.push_wake_after_enqueue() from public,anon,authenticated;
create trigger push_wake_after_enqueue after insert on gdap_private.push_deliveries
referencing new table as push_new_deliveries for each statement execute function gdap_private.push_wake_after_enqueue();
commit;
