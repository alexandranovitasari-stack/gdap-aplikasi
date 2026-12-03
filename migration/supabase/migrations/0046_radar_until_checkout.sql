begin;
-- A session ending stops new uploads; it must not erase an open shift's last fix.
create or replace function public.gdap_android_logout(token_hash_input text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare account gdap_private.accounts;
begin
 perform gdap_private.require_server();account:=gdap_private.session_account(token_hash_input);
 if not exists(select 1 from gdap_private.sessions where token_hash=token_hash_input and channel='android') then raise exception 'Sesi APK diperlukan.' using errcode='42501';end if;
 update gdap_private.sessions set revoked_at=now() where token_hash=token_hash_input;
 return jsonb_build_object('ok',true);
end;
$$;
create or replace function public.gdap_radar_read(token_hash_input text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare account gdap_private.accounts; result jsonb;
begin
 perform gdap_private.require_server();account:=gdap_private.session_account(token_hash_input);
 perform set_config('request.jwt.claim.sub',account.subject::text,true);perform gdap_private.require_permission('radar','lihat');
 select coalesce(jsonb_object_agg('android_'||a.subject::text,p.payload||jsonb_build_object(
  'user_id',a.subject::text,
  'lokasi_terakhir',not freshness.active,
  'status_sensor',case when freshness.active then 'AKTIF' else 'TIDAK_DIPERBARUI' end
 )),'{}'::jsonb) into result
 from gdap_private.gps_positions p
 join gdap_private.accounts a on a.subject=p.subject
 join gdap_private.credentials c on c.subject=a.subject
 left join gdap_private.sessions s on s.token_hash=p.session_hash
 cross join lateral (select coalesce(p.received_at>now()-interval '2 minutes' and s.revoked_at is null and s.expires_at>now() and s.credential_version=c.version and s.original_name=a.display_name and s.original_role=a.role_name,false) as active) freshness
 where a.active and a.role_name not in ('Administrator','NOC') and p.payload->'kerja_aktif'='true'::jsonb;
 -- Checkout commits and scheduled shift closure remove gps_positions atomically.
 return result;
end;
$$;
revoke all on function public.gdap_radar_read(text),public.gdap_android_logout(text) from public,anon,authenticated;
grant execute on function public.gdap_radar_read(text),public.gdap_android_logout(text) to service_role;
commit;
