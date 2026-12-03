begin;
create table gdap_private.credential_checks (
 subject uuid primary key references gdap_private.accounts(subject),
 checked_at timestamptz not null
);
alter table gdap_private.credential_checks enable row level security;
revoke all on gdap_private.credential_checks from public,anon,authenticated;
create function public.gdap_credential_security(token_hash_input text,operation_input text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor gdap_private.accounts; acquired uuid; counts jsonb;
begin
 perform gdap_private.require_server();
 actor:=gdap_private.session_account(token_hash_input);
 if actor.role_name<>'Administrator' then raise exception 'Hanya Administrator dapat memeriksa keamanan akun.' using errcode='42501';end if;
 if operation_input not in ('status','test') or operation_input is null then raise exception 'Operasi tidak diizinkan.' using errcode='42501';end if;
 if operation_input='test' then
  insert into gdap_private.credential_checks(subject,checked_at) values(actor.subject,clock_timestamp())
  on conflict(subject) do update set checked_at=excluded.checked_at
  where gdap_private.credential_checks.checked_at<=clock_timestamp()-interval '1 minute'
  returning subject into acquired;
  if acquired is null then raise exception 'Tunggu satu menit sebelum mengulang uji keamanan akun.' using errcode='53300';end if;
 end if;
 select jsonb_build_object(
  'pbkdf2',count(*) filter(where c.password_hash ~ '^\$gdap\$pbkdf2-sha256\$1\$600000\$[0-9a-f]{64}\$[0-9a-f]{64}$'),
  'empty',count(*) filter(where coalesce(c.password_hash,'')=''),
  'legacy',count(*) filter(where coalesce(c.password_hash,'')<>'' and c.password_hash not like '$gdap$%'),
  'invalid',count(*) filter(where c.password_hash like '$gdap$%' and c.password_hash !~ '^\$gdap\$pbkdf2-sha256\$1\$600000\$[0-9a-f]{64}\$[0-9a-f]{64}$')
 ) into counts from gdap_private.accounts a left join gdap_private.credentials c on c.subject=a.subject where a.active;
 return jsonb_build_object('release','supabase-migration-v1','mode','active','counts',counts,'algorithm','PBKDF2-HMAC-SHA256','iterations',600000,'activationAvailable',false,
 'notice','Status akun aktif pada database Supabase. Password dan hash tidak dikirim ke browser.');
end;
$$;
revoke all on function public.gdap_credential_security(text,text) from public,anon,authenticated;
grant execute on function public.gdap_credential_security(text,text) to service_role;
commit;
