-- New migration project only. This is an isolated import/audit area,
-- not an application endpoint or a replacement for business tables.
begin;

create schema if not exists gdap_migration;
revoke all on schema gdap_migration from public, anon, authenticated;

create table if not exists gdap_migration.runs (
 id uuid primary key default gen_random_uuid(),
 source_release text not null,
 source_revision text,
 status text not null default 'prepared' check(status in ('prepared','imported','verified','rejected')),
 manifest jsonb not null check(jsonb_typeof(manifest)='object'),
 created_at timestamptz not null default now(),
 verified_at timestamptz
);

create table if not exists gdap_migration.sheet_snapshots (
 run_id uuid not null references gdap_migration.runs(id) on delete restrict,
 sheet_key text not null,
 headers jsonb not null check(jsonb_typeof(headers)='array'),
 source_rows jsonb not null check(jsonb_typeof(source_rows)='array'),
 row_count integer not null check(row_count>=0),
 source_sha256 text not null check(source_sha256 ~ '^[0-9a-f]{64}$'),
 primary key(run_id,sheet_key),
 check(jsonb_array_length(source_rows)=row_count)
);

-- Store the exact source text as well as JSON: JSONB normalizes object ordering
-- and numeric lexical forms, so it must never be the only parity evidence.
create table if not exists gdap_migration.gis_snapshots (
 run_id uuid primary key references gdap_migration.runs(id) on delete restrict,
 source_text text not null,
 snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),
 node_count integer not null check(node_count>=0),
 cable_count integer not null check(cable_count>=0),
 slot_count integer not null check(slot_count>=0),
 matrix_count integer not null check(matrix_count>=0),
 source_sha256 text not null check(source_sha256 ~ '^[0-9a-f]{64}$'),
 check(source_text::jsonb=snapshot),
 check(jsonb_typeof(snapshot->'nodes')='array'),
 check(jsonb_typeof(snapshot->'kabel')='array'),
 check(jsonb_typeof(snapshot->'slots')='array'),
 check(jsonb_typeof(snapshot->'matriks')='array'),
 check(jsonb_array_length(snapshot->'nodes')=node_count),
 check(jsonb_array_length(snapshot->'kabel')=cable_count),
 check(jsonb_array_length(snapshot->'slots')=slot_count),
 check(jsonb_array_length(snapshot->'matriks')=matrix_count)
);

alter table gdap_migration.runs enable row level security;
alter table gdap_migration.sheet_snapshots enable row level security;
alter table gdap_migration.gis_snapshots enable row level security;
revoke all on all tables in schema gdap_migration from public, anon, authenticated;
revoke all on all sequences in schema gdap_migration from public, anon, authenticated;
comment on schema gdap_migration is 'Private GDAP migration evidence. No browser access, no production cutover.';

commit;
