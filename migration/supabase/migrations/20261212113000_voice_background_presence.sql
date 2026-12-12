begin;

create or replace function public.gdap_voice_presence(token_hash_input text,online_input boolean)
returns jsonb
language plpgsql
security definer
set search_path=''
as $$
declare a gdap_private.accounts;enabled boolean;
begin
 perform gdap_private.require_server();
 a:=gdap_private.session_account(token_hash_input);
 enabled:=gdap_private.voice_can_use(a.subject);
 if online_input and enabled then
  insert into gdap_private.voice_presence(subject,seen_at) values(a.subject,clock_timestamp())
   on conflict(subject) do update set seen_at=excluded.seen_at;
 else
  delete from gdap_private.voice_presence where subject=a.subject;
 end if;
 return jsonb_build_object('online',online_input and enabled);
end
$$;

revoke all on function public.gdap_voice_presence(text,boolean) from public,anon,authenticated;
grant execute on function public.gdap_voice_presence(text,boolean) to service_role;
commit;
