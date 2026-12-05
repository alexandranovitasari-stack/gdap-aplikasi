// Walkie publishers use a fresh identity per press. Listener credentials never publish.
// A floor is not reusable until LiveKit Cloud acknowledges explicit token revocation.
const DEFAULT_HOST='gdap-team-dev-enwiygsx.livekit.cloud';
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
const enc=new TextEncoder();
const b64=bytes=>btoa(String.fromCharCode(...bytes)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
async function signed(credentials,claims,cryptoImpl,host){
 if(!/^[a-z0-9-]+\.livekit\.cloud$/.test(host)||credentials?.serverUrl!=='wss://'+host||!/^API[A-Za-z0-9_-]{5,197}$/.test(credentials?.apiKey||'')||typeof credentials.apiSecret!=='string'||credentials.apiSecret.length<20||credentials.apiSecret.length>512)throw Error('WALKIE_PROVIDER_CONFIG');
 const header=b64(enc.encode(JSON.stringify({alg:'HS256',typ:'JWT'}))),payload=b64(enc.encode(JSON.stringify({iss:credentials.apiKey,...claims}))),input=header+'.'+payload;
 const key=await cryptoImpl.subtle.importKey('raw',enc.encode(credentials.apiSecret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return input+'.'+b64(new Uint8Array(await cryptoImpl.subtle.sign('HMAC',key,enc.encode(input))));
}
export async function walkiePublisherToken(context,{cryptoImpl=crypto,now=Date.now,host=DEFAULT_HOST}={}){
 const seconds=Math.floor(now()/1000),issued=context?.issuedAt,expiry=context?.tokenExpiresAt;
 if(context?.purpose!=='walkie-publisher-v2'||!uuid(context.room)||!uuid(context.identity)||!uuid(context.burstId)||!Number.isSafeInteger(issued)||issued>seconds+2||issued<seconds-3||!Number.isSafeInteger(expiry)||expiry<=seconds||expiry>issued+6)throw Error('WALKIE_PUBLISHER_CONTEXT');
 const token=await signed(context.credentials,{sub:context.identity,iat:issued,nbf:issued-1,exp:expiry,video:{room:context.room,roomJoin:true,canPublish:true,canPublishSources:['microphone'],canPublishData:false,canSubscribe:false,canUpdateOwnMetadata:false}},cryptoImpl,host);
 return {serverUrl:'wss://'+host,token,identity:context.identity,burstId:context.burstId,canPublish:true,canPublishCamera:false,expiresAt:expiry*1000};
}
export async function cleanupWalkieFloor(rpc,{cryptoImpl=crypto,fetchImpl=fetch,now=Date.now,host=DEFAULT_HOST}={}){
 const batch=await rpc('gdap_walkie_cleanup_claim',{});let completed=0;
 // Sequential revocation keeps each job's acknowledgement independent of other rooms.
 for(const job of batch?.jobs||[]){
  let success=false;
  try{
   if(!uuid(job.room)||!uuid(job.identity)||!uuid(job.lease))throw Error('WALKIE_CLEANUP_CONTEXT');
   const seconds=Math.floor(now()/1000),token=await signed(batch.credentials,{iat:seconds,nbf:seconds-1,exp:seconds+15,video:{room:job.room,roomAdmin:true}},cryptoImpl,host);
   const response=await fetchImpl('https://'+host+'/twirp/livekit.RoomService/RemoveParticipant',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({room:job.room,identity:job.identity,revoke_token_ts:seconds+30}),redirect:'error',signal:AbortSignal.timeout(5000)});
   // No acknowledgement (including 404) means the floor stays fenced for retry.
   if(response.status===200){const acknowledgement=await response.json();success=acknowledgement!==null&&typeof acknowledgement==='object'&&!Array.isArray(acknowledgement)&&Object.keys(acknowledgement).length===0;}
  }catch{/* Never release a floor merely because local media stopped or a lease expired. */}
  await rpc('gdap_walkie_cleanup_finish',{identity_input:job.identity,lease_input:job.lease,success_input:success});
  if(success)completed++;
 }
 return {completed};
}
