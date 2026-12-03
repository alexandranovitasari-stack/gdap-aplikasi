-- Phase 1: restore original project data, then collect the exact test image via Storage API.
begin;
lock table gdap_private.business_tables,gdap_private.business_rows in share row exclusive mode;
do $$ declare saved jsonb; actual jsonb; actor_id uuid; begin
 select value into strict saved from gdap_private.configuration where key='physical_retail_checkpoint_20261122';
 actor_id:=(saved->>'actor')::uuid;
 if exists(select 1 from gdap_private.files where id='4f3508fe-548b-4126-ba8f-5c0865bcb0a3' and (owner_id<>actor_id or (saved->'filesBefore') @> jsonb_build_array(id))) then raise exception 'Test image ownership/checkpoint mismatch';end if;
 delete from gdap_private.business_rows where table_name='WorkOrders' and data->>0='WO-UJI-HP-20261122' and data->>2='UJI HP - Laporan WO' and data->>12='Zainul';
 select coalesce(jsonb_agg(data order by ordinal),'[]'::jsonb) into actual from gdap_private.business_rows where table_name='WorkOrders';
 if actual is distinct from saved->'saved'->'rows' then raise exception 'Original project data differs; stop cleanup';end if;
 update gdap_private.business_tables set headers=saved->'saved'->'headers',formats=saved->'saved'->'formats',revision=gen_random_uuid() where name='WorkOrders';
 if exists(select 1 from gdap_private.integration_outbox where change_id in('5e906b5c-b85f-4572-b9ac-420c619e4c04','5e906b5c-b85f-4572-b9ac-420c619e4c04') and state<>'migration_hold') then raise exception 'Unexpected test notification state';end if;
 delete from gdap_private.integration_outbox where change_id in('5e906b5c-b85f-4572-b9ac-420c619e4c04','5e906b5c-b85f-4572-b9ac-420c619e4c04');
 delete from gdap_private.business_changes where actor=actor_id and method='closeTicket' and id in('5e906b5c-b85f-4572-b9ac-420c619e4c04','5e906b5c-b85f-4572-b9ac-420c619e4c04') and not (saved->'changesBefore') @> jsonb_build_array(id);
 if gdap_private.file_referenced('4f3508fe-548b-4126-ba8f-5c0865bcb0a3') then raise exception 'Test image still referenced; stop collection';end if;
 -- Only the verified disposable image is made eligible for the normal collector.
 -- Never change an original image's age, path, or metadata.
 update gdap_private.files set created_at=now()-interval '25 hours' where id='4f3508fe-548b-4126-ba8f-5c0865bcb0a3' and owner_id=actor_id;
 if exists(select 1 from gdap_private.files f where f.created_at<now()-interval '24 hours' and (f.cleanup_at is null or f.cleanup_at<now()-interval '5 minutes') and not gdap_private.file_referenced(f.id) and f.id<>'4f3508fe-548b-4126-ba8f-5c0865bcb0a3') then raise exception 'Collector would include another image; stop cleanup';end if;
end $$;
commit;
select 'Original project rows restored exactly; only disposable image eligible for Storage API collection' as result;
