import {createCompatibleHandler} from '../_shared/compatible-handler.mjs';
// Own authentication is mandatory inside this handler. Gateway JWT validation
// is disabled for this endpoint because the existing APK uses opaque tokens.
const origins=[...(Deno.env.get("GDAP_ALLOWED_ORIGINS")||"").split(",").map(v=>v.trim()).filter(Boolean),"http://localhost:4173","http://127.0.0.1:4173","http://localhost:4174","http://127.0.0.1:4174","http://localhost:4175","http://127.0.0.1:4175","https://gdap-dev-web.hendrik-nurdiansah5.workers.dev"];
if(Deno.env.get("SUPABASE_URL")!=="https://ynfqolxzidbjvrujkbda.supabase.co")throw new Error("Staging project required.");
Deno.serve(createCompatibleHandler({supabaseUrl:Deno.env.get('SUPABASE_URL'),serverKey:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),origins}));
