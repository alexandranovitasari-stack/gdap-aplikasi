begin;
set local lock_timeout='2s';
set local statement_timeout='15s';

-- Record a verified manual SQL application without executing it a second time.
do $repair$
begin
 if not exists(select 1 from supabase_migrations.schema_migrations where version='20261130223345') then
 if regexp_replace((select prosrc from pg_proc where oid='gdap_private.voice_can_use(uuid)'::regprocedure),'\s','','g') <> regexp_replace($expected$
 select exists(
  select 1 from gdap_private.accounts a
  where a.subject=subject_input and a.active
 );
$expected$,'\s','','g') then raise exception 'Manual migration definition mismatch: gdap_private.voice_can_use(uuid)';end if;
 if regexp_replace((select prosrc from pg_proc where oid='public.gdap_voice_call(text,text,jsonb)'::regprocedure),'\s','','g') <> regexp_replace($expected$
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
 result:=public.gdap_voice_call_unscoped(token_hash_input,operation_input,input);
 if operation_input='context' then
  result:=jsonb_set(result,'{contacts}',coalesce((
   select jsonb_agg(
    item||jsonb_build_object(
     'availability',
     case when exists(
      select 1 from gdap_private.voice_calls c
      where c.state in('ringing','accepted')
       and (c.caller=(item->>'id')::uuid or c.callee=(item->>'id')::uuid)
     ) then 'busy' else 'available' end
    )
    order by item->>'name',item->>'id'
   )
   from jsonb_array_elements(coalesce(result->'contacts','[]'::jsonb)) item
   where gdap_private.voice_can_use((item->>'id')::uuid)
  ),'[]'::jsonb));
 end if;
 return result;
end
$expected$,'\s','','g') then raise exception 'Manual migration definition mismatch: public.gdap_voice_call(text,text,jsonb)';end if;
 if exists(select 1 from gdap_private.configuration where key='voice_calls' and value ? 'pilotSubjects') then raise exception 'Manual voice migration configuration mismatch';end if;
 insert into supabase_migrations.schema_migrations(version,name,statements) values('20261130223345','voice_all_active_contact_directory',array[$original$begin;

create or replace function gdap_private.voice_can_use(subject_input uuid)
returns boolean
language sql
stable
security definer
set search_path=''
as $$
 select exists(
  select 1 from gdap_private.accounts a
  where a.subject=subject_input and a.active
 );
$$;

update gdap_private.configuration
set value=value-'pilotSubjects'
where key='voice_calls' and value ? 'pilotSubjects';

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
 result:=public.gdap_voice_call_unscoped(token_hash_input,operation_input,input);
 if operation_input='context' then
  result:=jsonb_set(result,'{contacts}',coalesce((
   select jsonb_agg(
    item||jsonb_build_object(
     'availability',
     case when exists(
      select 1 from gdap_private.voice_calls c
      where c.state in('ringing','accepted')
       and (c.caller=(item->>'id')::uuid or c.callee=(item->>'id')::uuid)
     ) then 'busy' else 'available' end
    )
    order by item->>'name',item->>'id'
   )
   from jsonb_array_elements(coalesce(result->'contacts','[]'::jsonb)) item
   where gdap_private.voice_can_use((item->>'id')::uuid)
  ),'[]'::jsonb));
 end if;
 return result;
end
$$;

revoke all on function gdap_private.voice_can_use(uuid),public.gdap_voice_call(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.gdap_voice_call(text,text,jsonb) to service_role;

commit;$original$]);
 end if;
end $repair$;

-- Match the existing call admission guard, including pending LiveKit cleanup.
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
 result:=public.gdap_voice_call_unscoped(token_hash_input,operation_input,input);
 if operation_input='context' then
  result:=jsonb_set(result,'{contacts}',coalesce((
   select jsonb_agg(
    item||jsonb_build_object(
     'availability',
     case when exists(
      select 1 from gdap_private.voice_calls c
      where c.state in('ringing','accepted')
       and (c.caller=(item->>'id')::uuid or c.callee=(item->>'id')::uuid)
     ) or exists(
      select 1 from gdap_private.voice_room_seats s
      where s.subject=(item->>'id')::uuid and (s.left_at is null or not s.cleanup_done)
     ) then 'busy' else 'available' end
    )
    order by item->>'name',item->>'id'
   )
   from jsonb_array_elements(coalesce(result->'contacts','[]'::jsonb)) item
   where gdap_private.voice_can_use((item->>'id')::uuid)
  ),'[]'::jsonb));
 end if;
 return result;
end
$$;


create index if not exists voice_calls_caller_session_fk_idx on gdap_private.voice_calls(caller_session);
create index if not exists voice_calls_callee_session_fk_idx on gdap_private.voice_calls(callee_session);
create index if not exists voice_deliveries_device_id_fk_idx on gdap_private.voice_deliveries(device_id);
create index if not exists voice_deliveries_subject_fk_idx on gdap_private.voice_deliveries(subject);
create index if not exists voice_room_requests_subject_fk_idx on gdap_private.voice_room_requests(subject);
create index if not exists voice_room_speakers_subject_fk_idx on gdap_private.voice_room_speakers(subject);
create index if not exists voice_room_speakers_approved_by_fk_idx on gdap_private.voice_room_speakers(approved_by);

revoke all on function public.gdap_voice_call(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.gdap_voice_call(text,text,jsonb) to service_role;
commit;
