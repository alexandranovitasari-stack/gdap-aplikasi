begin;
create table gdap_private.wo_requests (
 actor uuid not null references gdap_private.accounts(subject),
 request_id uuid not null,
 method text not null check(method in ('createTicket','simpanWOProyek')),
 fingerprint text not null check(fingerprint ~ '^[a-f0-9]{64}$'),
 result jsonb not null,
 created_at timestamptz not null default now(),
 primary key(actor,request_id)
);
alter table gdap_private.wo_requests enable row level security;
revoke all on gdap_private.wo_requests from public,anon,authenticated;
create function gdap_private.wo_request_actor(token_hash_input text,method_input text) returns gdap_private.accounts
language plpgsql stable security definer set search_path='' as $$
begin
 if method_input not in ('createTicket','simpanWOProyek') then raise exception 'Metode permintaan tidak diizinkan.' using errcode='42501';end if;
 return gdap_private.business_write_authorize(token_hash_input,method_input);
end $$;
create function public.gdap_wo_request_lookup(token_hash_input text,method_input text,request_id_input uuid,fingerprint_input text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare account gdap_private.accounts; receipt gdap_private.wo_requests;
begin
 account:=gdap_private.wo_request_actor(token_hash_input,method_input);
 if request_id_input is null or fingerprint_input is null or fingerprint_input !~ '^[a-f0-9]{64}$' then raise exception 'ID permintaan wajib tersedia.' using errcode='22023';end if;
 select * into receipt from gdap_private.wo_requests where actor=account.subject and request_id=request_id_input;
 if receipt.actor is null then return jsonb_build_object('found',false);end if;
 if receipt.method<>method_input or receipt.fingerprint<>fingerprint_input then raise exception 'ID permintaan dipakai untuk isi berbeda.' using errcode='22023';end if;
 return jsonb_build_object('found',true,'result',receipt.result);
end $$;
create function public.gdap_wo_request_commit(token_hash_input text,method_input text,request_id_input uuid,fingerprint_input text,expected_revisions jsonb,changes_input jsonb,notifications_input jsonb,effects_input jsonb,result_input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare account gdap_private.accounts; previous jsonb; committed jsonb; final_result jsonb;
begin
 account:=gdap_private.wo_request_actor(token_hash_input,method_input);
 if request_id_input is null then raise exception 'ID permintaan wajib tersedia.' using errcode='22023';end if;
 -- Only requests with the same account and ID serialize. The transaction also
 -- covers the original write, held outbox and receipt; errors roll back all.
 perform pg_advisory_xact_lock(hashtextextended(account.subject::text||':'||request_id_input::text,0));
 previous:=public.gdap_wo_request_lookup(token_hash_input,method_input,request_id_input,fingerprint_input);
 if previous->'found'='true'::jsonb then return jsonb_build_object('replayed',true,'result',previous->'result');end if;
 if result_input is null or pg_column_size(result_input)>16384 then raise exception 'Hasil permintaan tidak valid.';end if;
 committed:=public.gdap_operational_commit(token_hash_input,method_input,expected_revisions,changes_input,notifications_input,effects_input);
 final_result:=result_input;
 if (committed->>'notificationsHeld')::integer>0 and jsonb_typeof(result_input)='string' then final_result:=to_jsonb((result_input#>>'{}')||E'\nNotifikasi ditahan selama uji migrasi.');end if;
 insert into gdap_private.wo_requests(actor,request_id,method,fingerprint,result) values(account.subject,request_id_input,method_input,fingerprint_input,final_result);
 return jsonb_build_object('replayed',false,'result',final_result);
end $$;
revoke all on function gdap_private.wo_request_actor(text,text) from public,anon,authenticated;
revoke all on function public.gdap_wo_request_lookup(text,text,uuid,text),public.gdap_wo_request_commit(text,text,uuid,text,jsonb,jsonb,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.gdap_wo_request_lookup(text,text,uuid,text),public.gdap_wo_request_commit(text,text,uuid,text,jsonb,jsonb,jsonb,jsonb,jsonb) to service_role;
do $migration$
declare definition text; needle text:=$needle$'area_changes','integration_outbox']$needle$;
begin
 definition:=pg_get_functiondef('gdap_private.backup_payload()'::regprocedure);
 if position(needle in definition)=0 then raise exception 'Backup table list changed; inspect before migration';end if;
 definition:=replace(definition,needle,$replacement$'area_changes','integration_outbox','wo_requests']$replacement$);
 execute definition;
end $migration$;
commit;
