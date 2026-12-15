begin;
-- Ring window 45s -> 90s. On ColorOS devices (e.g. OPPO A60) FCM/background
-- delivery is routinely delayed; with 45s the call had already expired on the
-- server by the time the callee tapped the notification, so the incoming-call
-- screen opened and immediately closed. The server stays authoritative:
-- gdap_voice_call expires ringing calls at ring_until before every operation.
alter table gdap_private.voice_calls alter column ring_until set default clock_timestamp()+interval '90 seconds';
commit;
