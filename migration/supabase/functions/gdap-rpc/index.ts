import {createNetworkHandler} from '../_shared/network-handler.mjs';

// Deploy only to the new migration project. Keep Supabase JWT verification ON.
// No service role is required: the user's JWT reaches PostgreSQL, where
// private server permissions remain authoritative.
Deno.serve(createNetworkHandler({
 supabaseUrl:Deno.env.get('SUPABASE_URL'),
 anonKey:Deno.env.get('SUPABASE_ANON_KEY'),
 origins:(Deno.env.get('GDAP_ALLOWED_ORIGINS')||'').split(',').map(v=>v.trim()).filter(Boolean)
}));
