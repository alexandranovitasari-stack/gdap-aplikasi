import {createRoomHandler} from './handler.mjs';
// Custom opaque GDAP sessions are verified server-side for every request.
const origins=[...(Deno.env.get("GDAP_ALLOWED_ORIGINS")||"").split(",").map(v=>v.trim()).filter(Boolean),"http://localhost:4173","http://127.0.0.1:4173","http://localhost:4174","http://127.0.0.1:4174","http://localhost:4175","http://127.0.0.1:4175","https://gdap-dev-team.movingdrum16.chatgpt.site","https://gdap-dev-web.hendrik-nurdiansah5.workers.dev"];
if(Deno.env.get("SUPABASE_URL")!=="https://ynfqolxzidbjvrujkbda.supabase.co")throw new Error("Staging project required.");
// DEV trial only. Database readiness remains the second gate. Setting this
// override to "disabled" stops new sessions while cleanup keeps draining.
Deno.serve(createRoomHandler({supabaseUrl:Deno.env.get('SUPABASE_URL'),serverKey:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),origins,walkieEnabled:Deno.env.get('GDAP_WALKIE_V2')!=='disabled'}));

