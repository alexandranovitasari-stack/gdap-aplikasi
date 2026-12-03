begin;
-- Add an explicit quota header; old OPM/photo values are not reinterpreted.
update gdap_private.business_tables set headers=headers||'"Kuota_Teknisi"'::jsonb,revision=gen_random_uuid() where name='WorkOrders' and not headers ? 'Kuota_Teknisi';
alter table gdap_private.wo_requests drop constraint wo_requests_method_check;
alter table gdap_private.wo_requests add constraint wo_requests_method_check check(method in ('createTicket','simpanWOProyek','updateLaporanProyek','updateTicket','updateTicketProyek','deleteTicket','deleteTicketProyek'));
create or replace function gdap_private.wo_request_actor(token_hash_input text,method_input text) returns gdap_private.accounts language plpgsql stable security definer set search_path='' as $$
begin
 if method_input is null or method_input not in ('createTicket','simpanWOProyek','updateLaporanProyek','updateTicket','updateTicketProyek','deleteTicket','deleteTicketProyek') then raise exception 'Metode permintaan tidak diizinkan.' using errcode='42501';end if;
 return gdap_private.business_write_authorize(token_hash_input,method_input);
end $$;
do $$ declare definition text; needle text:='when ''simpanWOProyek'' then module_name:=''proyek'';action_name:=''tambah'';';begin
 definition:=pg_get_functiondef('gdap_private.business_write_policy(text)'::regprocedure);if position(needle in definition)=0 then raise exception 'Inspect current write policy first';end if;
 execute replace(definition,needle,needle||E'\n when ''deleteTicketProyek'' then module_name:=''proyek'';action_name:=''hapus'';');
end $$;
create or replace function public.gdap_work_order_detail(token_hash_input text,id_input text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; hits integer;
begin
 perform gdap_private.wo_read_actor(token_hash_input);
 if id_input is null or btrim(id_input)='' or length(id_input)>150 then raise exception 'ID WO tidak valid.' using errcode='22023';end if;
 select count(*) into hits from gdap_private.business_rows where table_name in ('WorkOrders','WO_Proyek') and coalesce(btrim(data->>0),'')<>'' and lower(btrim(data->>0))=lower(btrim(id_input));
 if hits<>1 then raise exception 'WO tidak ditemukan atau ID duplikat.' using errcode='22023';end if;
 select gdap_private.wo_record(t.headers,b.data,b.table_name='WO_Proyek',(select coalesce(max(jsonb_array_length(data)),0) from gdap_private.business_rows where table_name=b.table_name))||jsonb_build_object('editVersion',t.revision) into result
 from gdap_private.business_rows b join gdap_private.business_tables t on t.name=b.table_name where b.table_name in ('WorkOrders','WO_Proyek') and coalesce(btrim(b.data->>0),'')<>'' and lower(btrim(b.data->>0))=lower(btrim(id_input));return result;
end $$;
-- Expose optimistic conflicts without depending on a transport's 5xx handling.
do $$ declare definition text; needle text:='committed:=public.gdap_operational_commit(token_hash_input,method_input,expected_revisions,changes_input,notifications_input,effects_input);';begin
 definition:=pg_get_functiondef('public.gdap_wo_request_commit(text,text,uuid,text,jsonb,jsonb,jsonb,jsonb,jsonb)'::regprocedure);if position(needle in definition)=0 then raise exception 'Inspect receipt commit first';end if;
 execute replace(definition,needle,'begin '||needle||' exception when serialization_failure then raise exception ''Data berubah. Muat ulang sebelum menyimpan.'' using errcode=''PT409'';end;');
end $$;
commit;
