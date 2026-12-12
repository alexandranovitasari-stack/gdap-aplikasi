begin;

create or replace function public.gdap_voice_push_claim() returns jsonb language plpgsql security definer set search_path='' as $$
declare jobs jsonb;
begin
 perform gdap_private.require_server();perform gdap_private.voice_expire();
 update gdap_private.voice_deliveries q set state='cancelled',lease=null where q.state in('pending','leased') and (
 q.expires_at<=clock_timestamp() or not exists(select 1 from gdap_private.push_devices d where d.id=q.device_id and d.version=q.device_version and d.subject=q.subject and d.enabled and d.voice_capable and d.platform='android' and gdap_private.push_session_valid(d.session_hash,d.subject))
 or not exists(select 1 from gdap_private.voice_calls c where c.id=q.call_id and c.callee=q.subject and (q.kind='clear' and c.state<>'ringing' or q.kind='ring' and c.state='ringing' and c.ring_until>clock_timestamp() and gdap_private.voice_media_ready() and coalesce((select (value->>'incomingPushEnabled')::boolean from gdap_private.configuration where key='voice_calls'),false))));
 with picked as(select id from gdap_private.voice_deliveries where expires_at>clock_timestamp() and ready_at<=clock_timestamp() and (state='pending' or state='leased' and leased_at<clock_timestamp()-interval '10 seconds') order by case when kind='clear' then 0 else 1 end,ready_at,id limit 20 for update skip locked),
 leased as(update gdap_private.voice_deliveries q set state='leased',lease=gen_random_uuid(),leased_at=clock_timestamp(),attempts=attempts+1 from picked where q.id=picked.id returning q.*)
 select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'lease',q.lease,'callId',q.call_id,'kind',q.kind,'expiresAt',floor(extract(epoch from q.expires_at)*1000)::bigint,'platform','android','token',d.token,'sessionTag',encode(extensions.digest(d.session_hash,'sha256'),'hex'),'callerName',coalesce(caller.display_name,'Rekan GDAP'))),'[]'::jsonb) into jobs
 from leased q
 join gdap_private.push_devices d on d.id=q.device_id
 left join gdap_private.voice_calls c on c.id=q.call_id
 left join gdap_private.accounts caller on caller.subject=c.caller;
 return jobs;
end $$;

revoke all on function public.gdap_voice_push_claim() from public,anon,authenticated;
grant execute on function public.gdap_voice_push_claim() to service_role;
commit;
