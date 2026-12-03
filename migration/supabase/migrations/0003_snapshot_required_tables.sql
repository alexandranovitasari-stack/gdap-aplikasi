begin;
alter table gdap_migration.gis_snapshots add constraint gis_snapshot_required_tables
 check(snapshot ?& array['nodes','kabel','slots','matriks']);
commit;
