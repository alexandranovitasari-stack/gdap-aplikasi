CREATE OR REPLACE FUNCTION public.gdap_voice_room_clock_auth(token_input text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare secret_value text;
begin
 perform gdap_private.require_server();
 select decrypted_secret into secret_value from vault.decrypted_secrets where name='gdap_push_dispatch_secret';
 return secret_value is not null and token_input=encode(sha256(convert_to(secret_value,'UTF8')),'hex');
end $function$

