begin;
create table gdap_private.web_qr (
 id_hash text primary key check(id_hash ~ '^[0-9a-f]{64}$'),
 browser_challenge text not null check(browser_challenge ~ '^[0-9a-f]{64}$'),
 device text not null check(length(device)<=100),
 match_code text not null check(match_code ~ '^[0-9]{6}$'),
 state text not null default 'PENDING' check(state in ('PENDING','APPROVED','REDEEMED')),
 parent_hash text references gdap_private.sessions(token_hash) on delete restrict,
 result_hash text references gdap_private.sessions(token_hash) on delete restrict,
 expires_at timestamptz not null default now()+interval '2 minutes'
);
alter table gdap_private.web_qr enable row level security;
revoke all on gdap_private.web_qr from public,anon,authenticated;

create function public.gdap_qr_create(id_hash_input text,challenge_input text,device_input text,match_input text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare period timestamptz; number_attempts integer; expiry timestamptz;
begin
 perform gdap_private.require_server();
 if id_hash_input is null or id_hash_input !~ '^[0-9a-f]{64}$' or challenge_input is null or challenge_input !~ '^[0-9a-f]{64}$' or match_input is null or match_input !~ '^[0-9]{6}$' then raise exception 'Permintaan QR tidak valid.';end if;
 period:=to_timestamp(floor(extract(epoch from now())/60)*60);
 insert into gdap_private.login_limits as limits(bucket,window_start,attempts) values('qr-global',period,1)
 on conflict(bucket) do update set window_start=excluded.window_start,attempts=case when limits.window_start=excluded.window_start then limits.attempts+1 else 1 end returning attempts into number_attempts;
 if number_attempts>600 then return jsonb_build_object('limited',true);end if;
 delete from gdap_private.web_qr where expires_at<now();
 insert into gdap_private.web_qr(id_hash,browser_challenge,device,match_code) values(id_hash_input,challenge_input,left(regexp_replace(coalesce(device_input,'Browser web'),'[<>[:cntrl:]]','','g'),100),match_input) returning expires_at into expiry;
 return jsonb_build_object('expiresAt',floor(extract(epoch from expiry)*1000));
end;
$$;

create function public.gdap_qr_android(token_hash_input text,id_hash_input text,operation_input text,match_input text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare identity_row gdap_private.accounts; qr gdap_private.web_qr;
begin
 perform gdap_private.require_server();identity_row:=gdap_private.session_account(token_hash_input);
 if not exists(select 1 from gdap_private.sessions where token_hash=token_hash_input and channel='android') then raise exception 'Gunakan sesi APK.' using errcode='42501';end if;
 select * into qr from gdap_private.web_qr where id_hash=id_hash_input for update;
 if not found or qr.expires_at<=now() then raise exception 'QR kedaluwarsa. Buat QR baru.' using errcode='28000';end if;
 if operation_input='preview' then
  if qr.state<>'PENDING' then raise exception 'QR sudah digunakan.';end if;
  return jsonb_build_object('ok',true,'device',qr.device,'matchCode',qr.match_code,'expiresAt',floor(extract(epoch from qr.expires_at)*1000),'application','PT GLOBAL DATA AKSES PERSADA');
 elsif operation_input='approve' then
  if match_input is distinct from qr.match_code then raise exception 'Konfirmasi QR tidak sesuai.';end if;
  if qr.state<>'PENDING' then
   if qr.parent_hash=token_hash_input then return jsonb_build_object('ok',true,'approved',true);end if;
   raise exception 'QR sudah digunakan akun lain.';
  end if;
  update gdap_private.web_qr set state='APPROVED',parent_hash=token_hash_input where id_hash=id_hash_input;
  return jsonb_build_object('ok',true,'approved',true);
 end if;
 raise exception 'Operasi QR tidak dikenal.';
end;
$$;

create function public.gdap_qr_browser(id_hash_input text,proof_hash_input text,result_hash_input text,operation_input text default 'status') returns jsonb
language plpgsql security definer set search_path='' as $$
declare qr gdap_private.web_qr; identity_row gdap_private.accounts; parent gdap_private.sessions;
begin
 perform gdap_private.require_server();
 select * into qr from gdap_private.web_qr where id_hash=id_hash_input for update;
 if not found or qr.expires_at<=now() then
  if operation_input='cancel' then return 'true'::jsonb;end if;
  raise exception 'QR kedaluwarsa. Buat QR baru.' using errcode='28000';
 end if;
 if proof_hash_input is distinct from qr.browser_challenge then raise exception 'QR bukan milik browser ini.' using errcode='42501';end if;
 if operation_input='cancel' then delete from gdap_private.web_qr where id_hash=id_hash_input;return 'true'::jsonb;end if;
 if operation_input<>'status' then raise exception 'Operasi QR tidak valid.';end if;
 if qr.state='PENDING' then return jsonb_build_object('state','PENDING','expiresAt',floor(extract(epoch from qr.expires_at)*1000));end if;
 identity_row:=gdap_private.session_account(qr.parent_hash);
 select * into parent from gdap_private.sessions where token_hash=qr.parent_hash and channel='android';
 if not found then raise exception 'Sesi APK tidak valid.' using errcode='28000';end if;
 if result_hash_input is null or result_hash_input !~ '^[0-9a-f]{64}$' then raise exception 'Sesi hasil QR tidak valid.';end if;
 if qr.result_hash is null then
  insert into gdap_private.sessions(token_hash,subject,channel,credential_version,parent_hash,expires_at,original_name,original_role)
  values(result_hash_input,identity_row.subject,'web',parent.credential_version,parent.token_hash,least(now()+interval '6 hours',parent.expires_at),identity_row.display_name,identity_row.role_name);
  update gdap_private.web_qr set state='REDEEMED',result_hash=result_hash_input where id_hash=id_hash_input;
 elsif qr.result_hash<>result_hash_input then raise exception 'Sesi hasil QR tidak sesuai.' using errcode='42501';
 end if;
 perform gdap_private.session_account(result_hash_input);
 return jsonb_build_object('state','APPROVED','session',jsonb_build_object('nama',identity_row.display_name,'role',identity_row.role_name,'username',identity_row.username));
end;
$$;
revoke all on function public.gdap_qr_create(text,text,text,text),public.gdap_qr_android(text,text,text,text),public.gdap_qr_browser(text,text,text,text) from public,anon,authenticated;
grant execute on function public.gdap_qr_create(text,text,text,text),public.gdap_qr_android(text,text,text,text),public.gdap_qr_browser(text,text,text,text) to service_role;
commit;
