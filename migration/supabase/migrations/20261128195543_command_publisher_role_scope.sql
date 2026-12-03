begin;
create or replace function gdap_private.command_can_publish(subject_input uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from gdap_private.accounts a join gdap_private.permissions p on p.subject=a.subject
 where a.subject=subject_input and a.active and a.role_name in ('Administrator','Super Admin','Admin') and p.module='komando' and p.action='tambah');
$$;
revoke all on function gdap_private.command_can_publish(uuid) from public,anon,authenticated;
commit;
