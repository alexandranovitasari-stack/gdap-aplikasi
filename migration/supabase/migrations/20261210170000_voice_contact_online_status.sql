begin;

create table if not exists gdap_private.voice_presence(
 subject uuid primary key references gdap_private.accounts(subject) on delete cascade,
 seen_at timestamptz not null
);
alter table gdap_private.voice_presence enable row level security;
revoke all on gdap_private.voice_presence from public,anon,authenticated;

create or replace function public.gdap_voice_call(token_hash_input text,operation_input text,input jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path=''
as $$
declare a gdap_private.accounts;result jsonb;
begin
 perform gdap_private.require_server();
 a:=gdap_private.session_account(token_hash_input);
 perform gdap_private.voice_pilot_expire();
 if operation_input in('context','start','accept') and not gdap_private.voice_can_use(a.subject) then
  if operation_input='context' then
   return jsonb_build_object('providerVerified',false,'signallingEnabled',false,'mediaEnabled',false,'nativeAudioEnabled',false,'contacts','[]'::jsonb);
  end if;
  raise exception 'Telepon belum tersedia untuk akun ini.' using errcode='55000';
 end if;
 if operation_input='start' and not gdap_private.voice_can_use((input->>'target')::uuid) then
  raise exception 'Penerima belum memiliki akun aktif.' using errcode='55000';
 end if;
 if operation_input in('context','poll') then
  insert into gdap_private.voice_presence(subject,seen_at) values(a.subject,clock_timestamp())
   on conflict(subject) do update set seen_at=excluded.seen_at;
 end if;
 result:=public.gdap_voice_call_unscoped(token_hash_input,operation_input,input);
 if operation_input in('context','poll') then
  result:=jsonb_set(result,'{contacts}',coalesce((
   select jsonb_agg(
    item||jsonb_build_object(
     'online',exists(select 1 from gdap_private.voice_presence p where p.subject=(item->>'id')::uuid and p.seen_at>clock_timestamp()-interval '30 seconds'),
     'availability',case when exists(
      select 1 from gdap_private.voice_calls c
      where c.state in('ringing','accepted')
       and (c.caller=(item->>'id')::uuid or c.callee=(item->>'id')::uuid)
     ) then 'busy' else 'available' end
    ) order by item->>'name',item->>'id'
   )
   from jsonb_array_elements(coalesce(case when operation_input='poll' then
    (select jsonb_agg(jsonb_build_object('id',subject,'name',display_name,'role',role_name) order by display_name,subject)
     from gdap_private.accounts where active and subject<>a.subject)
    else result->'contacts' end,'[]'::jsonb)) item
   where gdap_private.voice_can_use((item->>'id')::uuid)
  ),'[]'::jsonb));
 end if;
 return result;
end
$$;

revoke all on function public.gdap_voice_call(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.gdap_voice_call(text,text,jsonb) to service_role;
commit;
