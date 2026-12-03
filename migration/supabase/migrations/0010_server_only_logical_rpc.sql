begin;
-- The migrated app uses verified opaque GDAP sessions at the server gateway.
-- Remove the prototype's unused direct Supabase-Auth entrypoints.
revoke execute on function public.gdap_read_ipam(),public.gdap_read_vlan(),public.gdap_write_ipam(text,jsonb),public.gdap_write_vlan(text,jsonb) from authenticated;
grant execute on function public.gdap_read_ipam(),public.gdap_read_vlan(),public.gdap_write_ipam(text,jsonb),public.gdap_write_vlan(text,jsonb) to service_role;
create or replace function gdap_private.require_server() returns void language plpgsql stable security definer set search_path='' as $$
declare trusted_role text;
begin
 trusted_role:=coalesce(nullif(current_setting('request.jwt.claim.role',true),''),nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role','');
 if trusted_role<>'service_role' then raise exception 'Server access required.' using errcode='42501';end if;
end;
$$;
revoke all on function gdap_private.require_server() from public,anon,authenticated;
create index sessions_parent_hash_idx on gdap_private.sessions(parent_hash) where parent_hash is not null;
create index network_changes_actor_idx on gdap_private.network_changes(actor);
commit;
