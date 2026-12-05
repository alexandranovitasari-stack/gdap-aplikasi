import {createPushSender} from '../_shared/push-sender.mjs';
import {cleanupVoice} from '../_shared/voice-media.mjs';
import {dispatchVoicePush} from '../_shared/voice-push.mjs';
// Server-only dispatcher. The independent clock capability is never supplied
// to clients or bundled into the public application.
const url=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
if(url!=='https://ynfqolxzidbjvrujkbda.supabase.co')throw new Error('Staging project required.');
let sender,senderKey;
async function rpc(name:string,input={}){
 const r=await fetch(url+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:key!,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(input),signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw Error('Push database operation failed');return await r.json();
}
Deno.serve(async request=>{
 const headers={'Content-Type':'application/json','Cache-Control':'no-store'};
 const respond=(status:number,value:unknown)=>new Response(JSON.stringify(value),{status,headers});
 const secret=(request.headers.get('Authorization')||'').replace(/^Bearer /,'');
 if(request.method!=='POST')return respond(405,{ok:false});
 if(!/^[a-f0-9]{64}$/.test(secret))return respond(401,{ok:false});
 if(!url||!key)return respond(503,{ok:false,code:'PUSH_NOT_CONFIGURED'});
 try{
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(secret))),v=>v.toString(16).padStart(2,'0')).join('');
  const config=await rpc('gdap_push_sender_config',{clock_hash_input:hash});
  if(!config)return respond(401,{ok:false});
  let incoming;
  if(config.configured){
   if(!sender||senderKey!==config.serviceAccount.private_key_id){sender=createPushSender({serviceAccount:config.serviceAccount});senderKey=config.serviceAccount.private_key_id;}
   try{incoming=await dispatchVoicePush(rpc,sender);}catch{incoming={processed:0,sent:0,retryPending:true};}
  }
  let voice;try{voice=await cleanupVoice(rpc);}catch{voice={processed:0,completed:0,retryPending:true};}
  if(!config.configured)return respond(200,{ok:true,voice,processed:0,code:'PUSH_NOT_CONFIGURED'});
  const jobs=await rpc('gdap_push_claim');let sent=0,failed=0;
  // A bounded lease keeps concurrent runs from sending the same queue item.
  // Stable notification tags also replace duplicates after uncertain replies.
  await Promise.all(jobs.map(async job=>{const outcome=await sender(job);await rpc('gdap_push_finish',{id_input:job.id,lease_input:job.lease,outcome_input:outcome});if(outcome==='sent')sent++;else failed++;}));
  return respond(200,{ok:true,processed:jobs.length,sent,failed,voice,incoming});
 }catch{return respond(503,{ok:false,code:'PUSH_DISPATCH_UNAVAILABLE'});}
});

