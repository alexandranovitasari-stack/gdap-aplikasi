begin;
create table gdap_private.configuration (
 key text primary key,
 value jsonb not null,
 version uuid not null default gen_random_uuid(),
 updated_at timestamptz not null default now()
);
alter table gdap_private.configuration enable row level security;
revoke all on gdap_private.configuration from public,anon,authenticated;
-- Persist policy and source sequences in a private server table, never frontend storage.
commit;
