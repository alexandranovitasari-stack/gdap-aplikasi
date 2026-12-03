begin;
create function public.gdap_backup_retention(token_hash_input text default null,clock_hash_input text default null,ids_input uuid[] default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor gdap_private.accounts; candidates jsonb;
begin
 actor:=gdap_private.maintenance_actor(token_hash_input,clock_hash_input,'backup');
 perform pg_advisory_xact_lock(hashtextextended('gdap-backup-retention',0));
 if not exists(select 1 from gdap_private.backup_runs where state='verified' and finished_at>now()-interval '10 minutes') then raise exception 'Backup baru terverifikasi diperlukan.';end if;
 if ids_input is not null then
  if cardinality(ids_input)>30 then raise exception 'Retensi terlalu besar.';end if;
  update gdap_private.backup_runs r set state='deleted'
  where r.id=any(ids_input) and r.id in (select id from (select id,row_number() over(order by created_at desc,id desc) as rank from gdap_private.backup_runs where state='verified') ranked where rank>14)
   and not exists(select 1 from storage.objects where bucket_id='gdap-backups' and name=r.object_path);
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'path',object_path)),'[]'::jsonb) into candidates
 from (select id,object_path from (select id,object_path,row_number() over(order by created_at desc,id desc) as rank from gdap_private.backup_runs where state='verified') ranked where rank>14 order by rank limit 30) selected;
 return candidates;
end;
$$;
revoke all on function public.gdap_backup_retention(text,text,uuid[]) from public,anon,authenticated;
grant execute on function public.gdap_backup_retention(text,text,uuid[]) to service_role;
commit;
