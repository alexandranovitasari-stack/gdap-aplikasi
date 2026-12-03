begin;
alter table gdap_private.wo_requests drop constraint wo_requests_method_check;
alter table gdap_private.wo_requests add constraint wo_requests_method_check check(method in ('createTicket','simpanWOProyek','updateLaporanProyek'));
create or replace function gdap_private.wo_request_actor(token_hash_input text,method_input text) returns gdap_private.accounts
language plpgsql stable security definer set search_path='' as $$
begin
 if method_input is null or method_input not in ('createTicket','simpanWOProyek','updateLaporanProyek') then raise exception 'Metode permintaan tidak diizinkan.' using errcode='42501';end if;
 return gdap_private.business_write_authorize(token_hash_input,method_input);
end $$;
commit;
