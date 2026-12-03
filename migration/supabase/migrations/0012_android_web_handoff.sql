begin;
-- Only hashes are persisted. APK login claims require the original verifier.
create table gdap_private.login_handoffs (
 code_hash text primary key check(code_hash ~ '^[0-9a-f]{64}$'),
 kind text not null check(kind in ('android_claim','web_ticket')),
 challenge text check(challenge ~ '^[0-9a-f]{64}$'),
 parent_hash text not null references gdap_private.sessions(token_hash) on delete restrict,
 expires_at timestamptz not null,
 consumed_at timestamptz,
 check((kind='android_claim')=(challenge is not null))
);
alter table gdap_private.login_handoffs enable row level security;
revoke all on gdap_private.login_handoffs from public,anon,authenticated;
create index login_handoffs_parent_idx on gdap_private.login_handoffs(parent_hash);
create index login_handoffs_expiry_idx on gdap_private.login_handoffs(expires_at);

create function public.gdap_handoff_create(token_hash_input text,code_hash_input text,kind_input text,challenge_input text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare identity_row gdap_private.accounts; expiry timestamptz;
begin
 perform gdap_private.require_server();
 identity_row:=gdap_private.session_account(token_hash_input);
 if not exists(select 1 from gdap_private.sessions where token_hash=token_hash_input and channel='android') then raise exception 'Gunakan sesi APK.' using errcode='42501';end if;
 if kind_input not in ('android_claim','web_ticket') then raise exception 'Handoff tidak valid.';end if;
 delete from gdap_private.login_handoffs where expires_at<now();
 expiry:=now()+case kind_input when 'android_claim' then interval '5 minutes' else interval '1 minute' end;
 insert into gdap_private.login_handoffs(code_hash,kind,challenge,parent_hash,expires_at)
 values(code_hash_input,kind_input,challenge_input,token_hash_input,expiry);
 return jsonb_build_object('expiresAt',floor(extract(epoch from expiry)*1000));
end;
$$;

create function public.gdap_handoff_redeem(code_hash_input text,kind_input text,proof_hash_input text default null,result_hash_input text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare handoff gdap_private.login_handoffs; identity_row gdap_private.accounts; parent gdap_private.sessions; expiry timestamptz;
begin
 perform gdap_private.require_server();
 select * into handoff from gdap_private.login_handoffs where code_hash=code_hash_input for update;
 if not found or handoff.kind is distinct from kind_input or handoff.expires_at<=now() or handoff.consumed_at is not null then raise exception 'Tautan masuk tidak berlaku.' using errcode='28000';end if;
 if handoff.kind='android_claim' and proof_hash_input is distinct from handoff.challenge then raise exception 'Tautan bukan untuk APK ini.' using errcode='42501';end if;
 identity_row:=gdap_private.session_account(handoff.parent_hash);
 select * into parent from gdap_private.sessions where token_hash=handoff.parent_hash and channel='android';
 if not found then raise exception 'Sesi APK berakhir.' using errcode='28000';end if;
 if handoff.kind='web_ticket' then
  if result_hash_input is null or result_hash_input !~ '^[0-9a-f]{64}$' then raise exception 'Sesi tidak valid.';end if;
  expiry:=least(now()+interval '6 hours',parent.expires_at);
  insert into gdap_private.sessions(token_hash,subject,channel,credential_version,parent_hash,expires_at,original_name,original_role)
  values(result_hash_input,identity_row.subject,'web',parent.credential_version,parent.token_hash,expiry,identity_row.display_name,identity_row.role_name);
 else
  -- Bind the returned deterministic secret to the original verified session.
  if result_hash_input is distinct from parent.token_hash then raise exception 'Bukti sesi tidak sesuai.' using errcode='42501';end if;
  expiry:=parent.expires_at;
 end if;
 update gdap_private.login_handoffs set consumed_at=now() where code_hash=code_hash_input;
 return jsonb_build_object('ok',true,'nama',identity_row.display_name,'role',identity_row.role_name,'username',identity_row.username,'expiresAt',floor(extract(epoch from expiry)*1000));
end;
$$;
revoke all on function public.gdap_handoff_create(text,text,text,text),public.gdap_handoff_redeem(text,text,text,text) from public,anon,authenticated;
grant execute on function public.gdap_handoff_create(text,text,text,text),public.gdap_handoff_redeem(text,text,text,text) to service_role;
commit;
