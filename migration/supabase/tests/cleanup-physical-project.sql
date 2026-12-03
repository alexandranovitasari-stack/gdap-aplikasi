-- Phase 1: restore original project data, then collect the exact test image via Storage API.
begin;
lock table gdap_private.business_tables,gdap_private.business_rows in share row exclusive mode;
do $$ declare saved jsonb; actual jsonb; actor_id uuid; begin
 select value into strict saved from gdap_private.configuration where key='physical_project_checkpoint_20261122';
 actor_id:=(saved->>'actor')::uuid;
 if exists(select 1 from gdap_private.files where id='c9064367-232e-4fa5-abc6-ee4abb97d026' and (owner_id<>actor_id or (saved->'filesBefore') @> jsonb_build_array(id))) then raise exception 'Test image ownership/checkpoint mismatch';end if;
 delete from gdap_private.business_rows where table_name='WO_Proyek' and data->>0='PRJ-UJI-HP-20261122' and data->>2='UJI HP - Foto Laporan Proyek' and data->>7='Zainul';
 select coalesce(jsonb_agg(data order by ordinal),'[]'::jsonb) into actual from gdap_private.business_rows where table_name='WO_Proyek';
 if actual is distinct from saved->'saved'->'rows' then raise exception 'Original project data differs; stop cleanup';end if;
 update gdap_private.business_tables set headers=saved->'saved'->'headers',formats=saved->'saved'->'formats',revision=gen_random_uuid() where name='WO_Proyek';
 if exists(select 1 from gdap_private.integration_outbox where change_id in('f7e04177-8fe3-4cc0-96db-52be0de2c3f0','2878dbd9-6bf5-4f72-a2a9-fbab63fe4060') and state<>'migration_hold') then raise exception 'Unexpected test notification state';end if;
 delete from gdap_private.integration_outbox where change_id in('f7e04177-8fe3-4cc0-96db-52be0de2c3f0','2878dbd9-6bf5-4f72-a2a9-fbab63fe4060');
 delete from gdap_private.business_changes where actor=actor_id and method='updateLaporanProyek' and id in('f7e04177-8fe3-4cc0-96db-52be0de2c3f0','2878dbd9-6bf5-4f72-a2a9-fbab63fe4060') and not (saved->'changesBefore') @> jsonb_build_array(id);
 delete from gdap_private.wo_requests where actor=actor_id and method='updateLaporanProyek' and request_id in('fd56da2f-669e-4c2a-a9a8-8d4c9e2d3442','5a4163b4-3bfc-45fc-b8c8-b6bcbef77631') and not (saved->'requestsBefore') @> jsonb_build_array(request_id);
 if gdap_private.file_referenced('c9064367-232e-4fa5-abc6-ee4abb97d026') then raise exception 'Test image still referenced; stop collection';end if;
 -- Only the verified disposable image is made eligible for the normal collector.
 -- Never change an original image's age, path, or metadata.
 update gdap_private.files set created_at=now()-interval '25 hours' where id='c9064367-232e-4fa5-abc6-ee4abb97d026' and owner_id=actor_id;
 if exists(select 1 from gdap_private.files f where f.created_at<now()-interval '24 hours' and (f.cleanup_at is null or f.cleanup_at<now()-interval '5 minutes') and not gdap_private.file_referenced(f.id) and f.id<>'c9064367-232e-4fa5-abc6-ee4abb97d026') then raise exception 'Collector would include another image; stop cleanup';end if;
end $$;
commit;
select 'Original project rows restored exactly; only disposable image eligible for Storage API collection' as result;
