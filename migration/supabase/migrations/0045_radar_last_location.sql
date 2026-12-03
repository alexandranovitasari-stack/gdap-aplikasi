begin;
create or replace function public.gdap_radar_read(token_hash_input text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare account gdap_private.accounts; result jsonb;
begin
 perform gdap_private.require_server();account:=gdap_private.session_account(token_hash_input);
 perform set_config('request.jwt.claim.sub',account.subject::text,true);perform gdap_private.require_permission('radar','lihat');
 select coalesce(jsonb_object_agg('android_'||a.subject::text,p.payload||jsonb_build_object(
  'user_id',a.subject::text,
  'lokasi_terakhir',p.received_at<=now()-interval '2 minutes',
  'status_sensor',case when p.received_at>now()-interval '2 minutes' then 'AKTIF' else 'TIDAK_DIPERBARUI' end
 )),'{}'::jsonb) into result
 from gdap_private.gps_positions p join gdap_private.accounts a on a.subject=p.subject join gdap_private.credentials c on c.subject=a.subject join gdap_private.sessions s on s.token_hash=p.session_hash
 where a.active and a.role_name not in ('Administrator','NOC') and s.revoked_at is null and s.expires_at>now() and s.credential_version=c.version and s.original_name=a.display_name and s.original_role=a.role_name;
 return result;
end;
$$;
revoke all on function public.gdap_radar_read(text) from public,anon,authenticated;
grant execute on function public.gdap_radar_read(text) to service_role;
commit;
