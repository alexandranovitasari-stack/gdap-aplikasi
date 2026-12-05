const HOST='gdap-team-dev-enwiygsx.livekit.cloud',encoder=new TextEncoder();
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
const encode=value=>btoa(String.fromCharCode(...encoder.encode(JSON.stringify(value)))).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
function validCredential(c){return c?.serverUrl==='wss://'+HOST&&typeof c.apiKey==='string'&&/^API[A-Za-z0-9_-]{5,197}$/.test(c.apiKey)&&typeof c.apiSecret==='string'&&c.apiSecret.length>=20&&c.apiSecret.length<=512&&!/\s|^[*•●·.]+$/.test(c.apiSecret);}
async function sign(c,claims,cryptoImpl){if(!validCredential(c))throw Error('VOICE_CONFIGURATION');const unsigned=encode({alg:'HS256',typ:'JWT'})+'.'+encode({iss:c.apiKey,...claims});const key=await cryptoImpl.subtle.importKey('raw',encoder.encode(c.apiSecret),{name:'HMAC',hash:'SHA-256'},false,['sign']);const signature=btoa(String.fromCharCode(...new Uint8Array(await cryptoImpl.subtle.sign('HMAC',key,encoder.encode(unsigned))))).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');return unsigned+'.'+signature;}
// All claims come from the server-only, participant/session-authorized RPC.
// A DB timestamp fixes the not-before claim even if signing races with hangup.
export async function voiceJoinToken(context,{cryptoImpl=crypto,now=()=>Date.now()}={}){
 const issued=context?.issuedAt,seconds=Math.floor(now()/1000);
 if(!uuid(context?.room)||!uuid(context?.identity)||!Number.isSafeInteger(issued)||issued>seconds+5||issued<seconds-30)throw Error('VOICE_CONTEXT');
 const token=await sign(context.credentials,{sub:context.identity,iat:issued,nbf:issued-5,exp:issued+60,video:{room:context.room,roomJoin:true,canPublish:true,canPublishSources:['microphone'],canPublishData:false,canSubscribe:true,canUpdateOwnMetadata:false}},cryptoImpl);
 return {serverUrl:'wss://'+HOST,token,expiresAt:(issued+60)*1000};
}
export async function revokeVoiceParticipants(context,{cryptoImpl=crypto,fetchImpl=fetch,now=()=>Date.now()}={}){
 try{
  if(!uuid(context?.room)||!Array.isArray(context.identities)||context.identities.length!==2||!context.identities.every(uuid))return false;
  const seconds=Math.floor(now()/1000),token=await sign(context.credentials,{iat:seconds,nbf:seconds-5,exp:seconds+30,video:{room:context.room,roomAdmin:true}},cryptoImpl);
  for(const identity of context.identities){
   // Explicit cutoff avoids LiveKit Cloud's default one-minute grace buffer.
   const response=await fetchImpl('https://'+HOST+'/twirp/livekit.RoomService/RemoveParticipant',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({room:context.room,identity,revoke_token_ts:seconds+1}),redirect:'error',signal:AbortSignal.timeout(8000)});
   if(!response.ok)return false;
  }
  return true;
 }catch{return false;}
}
export async function cleanupVoice(rpc,id=null,dependencies={}){
 const batch=await rpc('gdap_voice_cleanup_claim',{id_input:id});let completed=0;
 await Promise.all((batch.jobs||[]).map(async job=>{const ok=await revokeVoiceParticipants({...job,credentials:batch.credentials},dependencies);await rpc('gdap_voice_cleanup_finish',{id_input:job.id,lease_input:job.lease,success_input:ok});if(ok)completed++;}));
 return {processed:(batch.jobs||[]).length,completed};
}

