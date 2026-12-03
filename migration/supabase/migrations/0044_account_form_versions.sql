begin;
create function public.gdap_account_list(token_hash_input text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor gdap_private.accounts; result jsonb;begin
 perform gdap_private.require_server();actor:=gdap_private.session_account(token_hash_input);perform set_config('request.jwt.claim.sub',actor.subject::text,true);perform gdap_private.require_permission('akun','lihat');
 select coalesce(jsonb_agg(jsonb_build_object('user',username,'nama',display_name,'role',role_name,'salesUtama',sales_utama,'version',revision,'isSelf',subject=actor.subject) order by username),'[]'::jsonb) into result from gdap_private.accounts where active;
 return result;
end $$;
revoke all on function public.gdap_account_list(text) from public,anon,authenticated;
grant execute on function public.gdap_account_list(text) to service_role;
do $$ declare body text;begin
 select pg_get_functiondef('public.gdap_account_commit(text,text,text,uuid,jsonb,text,jsonb,uuid)'::regprocedure) into body;
 if position('errcode=''40001''' in body)=0 then raise exception 'Account commit changed';end if;
 execute replace(body,'errcode=''40001''','errcode=''PT409''');
end $$;
commit;
