-- Preserve GDAP username + PBKDF2 and opaque web/Android session contracts.
-- Supabase Auth is optional: app accounts have their own stable asset identity.
-- All auth RPCs below are SERVER ONLY; no secret or hash is returned to a browser.
begin;
alter table gdap_private.accounts drop constraint accounts_subject_fkey;
alter table gdap_private.accounts add column auth_subject uuid unique references auth.users(id) on delete restrict;
alter table gdap_private.accounts add column sales_utama boolean not null default false;
create table gdap_private.credentials (
 subject uuid primary key references gdap_private.accounts(subject) on delete restrict,
 password_hash text not null check(password_hash ~ '^\$gdap\$pbkdf2-sha256\$1\$600000\$[0-9a-f]{64}\$[0-9a-f]{64}$'),
 version uuid not null default gen_random_uuid(),
 updated_at timestamptz not null default now()
);
create table gdap_private.login_limits (
 bucket text primary key, window_start timestamptz not null, attempts integer not null check(attempts>0)
);
create table gdap_private.login_attempts (
 id uuid primary key default gen_random_uuid(),
 subject uuid references gdap_private.accounts(subject) on delete restrict,
 credential_version uuid,
 channel text not null check(channel in ('web','android')),
 expires_at timestamptz not null default now()+interval '2 minutes',
 consumed boolean not null default false
);
create table gdap_private.sessions (
 token_hash text primary key check(token_hash ~ '^[0-9a-f]{64}$'),
 subject uuid not null references gdap_private.accounts(subject) on delete restrict,
 channel text not null check(channel in ('web','android')),
 credential_version uuid not null,
 parent_hash text references gdap_private.sessions(token_hash) on delete restrict,
 created_at timestamptz not null default now(),
 expires_at timestamptz not null,
 revoked_at timestamptz,
 original_name text not null,
 original_role text not null
);
create index sessions_subject_idx on gdap_private.sessions(subject,channel);
create index login_attempt_expiry_idx on gdap_private.login_attempts(expires_at);

create function gdap_private.require_server() returns void language plpgsql stable security definer set search_path='' as $$
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Server access required.' using errcode='42501';end if;
end;
$$;

create function public.gdap_login_begin(username_input text,channel_input text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare user_name text; identity_row gdap_private.accounts; credential gdap_private.credentials; attempt_id uuid; number_attempts integer; period timestamptz; dummy text;
begin
 perform gdap_private.require_server();
 if username_input is null or length(username_input)>128 or channel_input not in ('web','android') then raise exception 'Login tidak valid.';end if;
 user_name:=lower(btrim(username_input));if user_name='' then raise exception 'Login tidak valid.';end if;
 -- Atomic bounded attempts for both unknown and existing usernames.
 period:=to_timestamp(floor(extract(epoch from now())/900)*900);
 insert into gdap_private.login_limits as limits(bucket,window_start,attempts) values('account:'||user_name,period,1)
 on conflict(bucket) do update set window_start=excluded.window_start,attempts=case when limits.window_start=excluded.window_start then limits.attempts+1 else 1 end
 returning attempts into number_attempts;
 if number_attempts>10 then return jsonb_build_object('limited',true);end if;
 period:=to_timestamp(floor(extract(epoch from now())/60)*60);
 insert into gdap_private.login_limits as limits(bucket,window_start,attempts) values('global',period,1)
 on conflict(bucket) do update set window_start=excluded.window_start,attempts=case when limits.window_start=excluded.window_start then limits.attempts+1 else 1 end returning attempts into number_attempts;
 if number_attempts>500 then return jsonb_build_object('limited',true);end if;
 delete from gdap_private.login_attempts where expires_at<now();
 select * into identity_row from gdap_private.accounts where username=user_name and active;
 select * into credential from gdap_private.credentials where subject=identity_row.subject;
 insert into gdap_private.login_attempts(subject,credential_version,channel) values(identity_row.subject,credential.version,channel_input) returning id into attempt_id;
 -- Public fixed dummy material equalizes expensive verification for unknown users.
 dummy:='$gdap$pbkdf2-sha256$1$600000$'||repeat('0',64)||repeat('x',0)||'$'||repeat('0',64);
 return jsonb_build_object('attempt',attempt_id,'passwordHash',coalesce(credential.password_hash,dummy));
end;
$$;

create function public.gdap_login_finish(attempt_input uuid,verified_input boolean,token_hash_input text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare attempt gdap_private.login_attempts; identity_row gdap_private.accounts; credential gdap_private.credentials; expiry timestamptz;
begin
 perform gdap_private.require_server();
 select * into attempt from gdap_private.login_attempts where id=attempt_input for update;
 if not found or attempt.consumed or attempt.expires_at<=now() then return jsonb_build_object('ok',false);end if;
 update gdap_private.login_attempts set consumed=true where id=attempt_input;
 if verified_input is distinct from true or token_hash_input !~ '^[0-9a-f]{64}$' then return jsonb_build_object('ok',false);end if;
 select * into identity_row from gdap_private.accounts where subject=attempt.subject and active for update;
 select * into credential from gdap_private.credentials where subject=attempt.subject;
 if identity_row.subject is null or credential.version is distinct from attempt.credential_version then return jsonb_build_object('ok',false);end if;
 -- Direct web login remains Administrator-only. Staff keep APK/QR login.
 if attempt.channel='web' and identity_row.role_name<>'Administrator' then return jsonb_build_object('ok',false,'requiresQr',true);end if;
 if attempt.channel='android' then
  update gdap_private.sessions set revoked_at=now() where subject=identity_row.subject and channel='android' and revoked_at is null;
 end if;
 expiry:=now()+case attempt.channel when 'android' then interval '12 hours' else interval '6 hours' end;
 insert into gdap_private.sessions(token_hash,subject,channel,credential_version,expires_at,original_name,original_role)
 values(token_hash_input,identity_row.subject,attempt.channel,credential.version,expiry,identity_row.display_name,identity_row.role_name);
 return jsonb_build_object('ok',true,'nama',identity_row.display_name,'role',identity_row.role_name,'expiresAt',floor(extract(epoch from expiry)*1000));
end;
$$;

create function gdap_private.session_account(token_hash_input text) returns gdap_private.accounts
language plpgsql stable security definer set search_path='' as $$
declare session_row gdap_private.sessions; identity_row gdap_private.accounts;
begin
 if token_hash_input is null or token_hash_input !~ '^[0-9a-f]{64}$' then raise exception 'Sesi berakhir. Silakan login kembali.' using errcode='28000';end if;
 select * into session_row from gdap_private.sessions where token_hash=token_hash_input and revoked_at is null and expires_at>now();
 if not found then raise exception 'Sesi berakhir. Silakan login kembali.' using errcode='28000';end if;
 select a.* into identity_row from gdap_private.accounts a join gdap_private.credentials c on c.subject=a.subject
 where a.subject=session_row.subject and a.active and c.version=session_row.credential_version;
 if not found or identity_row.display_name<>session_row.original_name or identity_row.role_name<>session_row.original_role then raise exception 'Akun berubah. Silakan login kembali.' using errcode='28000';end if;
 if session_row.parent_hash is not null and not exists(select 1 from gdap_private.sessions p where p.token_hash=session_row.parent_hash and p.subject=session_row.subject and p.channel='android' and p.revoked_at is null and p.expires_at>now()) then raise exception 'Sesi HP berakhir. Silakan login kembali.' using errcode='28000';end if;
 return identity_row;
end;
$$;

create function public.gdap_session_rpc(token_hash_input text,method_input text,data_input jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare identity_row gdap_private.accounts; access jsonb; result jsonb;
begin
 perform gdap_private.require_server();
 identity_row:=gdap_private.session_account(token_hash_input);
 -- The subject is established only after checking a server-persisted session.
 perform set_config('request.jwt.claim.sub',identity_row.subject::text,true);
 if method_input='getSesiAkses' then
  select coalesce(jsonb_object_agg(module,rights),'{}'::jsonb) into access from
   (select module,jsonb_build_object('lihat',bool_or(action='lihat'),'tambah',bool_or(action='tambah'),'edit',bool_or(action='edit'),'hapus',bool_or(action='hapus')) rights from gdap_private.permissions where subject=identity_row.subject group by module) p;
  return jsonb_build_object('nama',identity_row.display_name,'role',identity_row.role_name,'username',identity_row.username,'salesUtama',identity_row.sales_utama,'permissions',access,'version',0);
 elsif method_input='logoutSesiWeb' then
  update gdap_private.sessions set revoked_at=now() where token_hash=token_hash_input;return null;
 elsif method_input='getIPAM' then return public.gdap_read_ipam();
 elsif method_input='getVLAN' then return public.gdap_read_vlan();
 elsif method_input in ('addIPAM','updateIPAM','deleteIPAM') then return public.gdap_write_ipam(case method_input when 'addIPAM' then 'add' when 'updateIPAM' then 'update' else 'delete' end,data_input);
 elsif method_input in ('addVLAN','updateVLAN','deleteVLAN') then return public.gdap_write_vlan(case method_input when 'addVLAN' then 'add' when 'updateVLAN' then 'update' else 'delete' end,data_input);
 end if;
 raise exception 'Fungsi belum tersedia.' using errcode='0A000';
end;
$$;

alter table gdap_private.credentials enable row level security;
alter table gdap_private.login_limits enable row level security;
alter table gdap_private.login_attempts enable row level security;
alter table gdap_private.sessions enable row level security;
revoke all on all tables in schema gdap_private from public,anon,authenticated;
revoke all on all functions in schema gdap_private from public,anon,authenticated;
revoke all on function public.gdap_login_begin(text,text),public.gdap_login_finish(uuid,boolean,text),public.gdap_session_rpc(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.gdap_login_begin(text,text),public.gdap_login_finish(uuid,boolean,text),public.gdap_session_rpc(text,text,jsonb) to service_role;
commit;
