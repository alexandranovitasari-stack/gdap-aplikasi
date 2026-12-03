import {createCompatibleHandler} from '../_shared/compatible-handler.mjs';
// Own authentication is mandatory inside this handler. Gateway JWT validation
// is disabled for this endpoint because the existing APK uses opaque tokens.
const origins=[...(Deno.env.get('GDAP_ALLOWED_ORIGINS')||'').split(',').map(v=>v.trim()).filter(Boolean),'http://localhost:4173','http://127.0.0.1:4173','https://gdap-team-development.invalid','https://gdap-team-development.invalid'];
Deno.serve(createCompatibleHandler({supabaseUrl:Deno.env.get('SUPABASE_URL'),serverKey:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),origins}));
