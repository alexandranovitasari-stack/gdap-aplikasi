import {createRoomHandler} from './handler.mjs';
// Custom opaque GDAP sessions are verified server-side for every request.
const origins=['http://localhost:4173','http://127.0.0.1:4173','https://gdap-team-development.invalid',...(Deno.env.get('GDAP_ALLOWED_ORIGINS')||'').split(',').map(v=>v.trim()).filter(Boolean)];
Deno.serve(createRoomHandler({supabaseUrl:Deno.env.get('SUPABASE_URL'),serverKey:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),origins,walkieEnabled:Deno.env.get('GDAP_WALKIE_V2')==='enabled'}));

