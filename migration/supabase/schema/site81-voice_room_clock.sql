CREATE OR REPLACE FUNCTION gdap_private.voice_room_clock()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare secret_value text;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('gdap-voice-lifecycle',0)) then return;end if;
 perform gdap_private.voice_room_expire();
 if not exists(select 1 from gdap_private.voice_room_seats where left_at is not null and not cleanup_done) then return;end if;
 select decrypted_secret into secret_value from vault.decrypted_secrets where name='gdap_push_dispatch_secret';
 if secret_value is null then return;end if;
 perform net.http_post(url:='https://ynfqolxzidbjvrujkbda.supabase.co/functions/v1/gdap-voice-rooms',headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||secret_value),body:='{"operation":"cleanup"}'::jsonb,timeout_milliseconds:=30000);
end $function$

