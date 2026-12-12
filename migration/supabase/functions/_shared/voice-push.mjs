const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
export function voicePushMessage(job,now=Date.now()){
 if(!job||!UUID.test(job.callId)||!['ring','clear'].includes(job.kind)||job.platform!=='android'||typeof job.token!=='string'||job.token.length<20||job.token.length>4096||!Number.isSafeInteger(job.expiresAt)||typeof job.sessionTag!=='string'||!/^[a-f0-9]{64}$/.test(job.sessionTag))throw Error('Invalid call delivery');
 const ttl=Math.min(60,Math.floor((job.expiresAt-now)/1000));if(ttl<=0)return null;
 // Data-only: Android must check the current account and deadline before it
 // shows a ring. FCM must never auto-display a stale/account-switched call.
 const callerName=typeof job.callerName==='string'?job.callerName.replace(/[\u0000-\u001f\u007f]+/g,' ').trim().slice(0,80):'';
 return {token:job.token,data:{gdapCall:'1',callId:job.callId,callEvent:job.kind,expiresAt:String(job.expiresAt),sessionTag:job.sessionTag,...(callerName?{callerName}:{})},android:{priority:'HIGH',ttl:ttl+'s',collapse_key:'gdap-call-'+job.callId}};
}
export async function dispatchVoicePush(rpc,sender){
 const jobs=await rpc('gdap_voice_push_claim');let sent=0;
 await Promise.all(jobs.map(async job=>{let outcome;try{outcome=await sender({...job,voice:true});}catch{outcome='retry';}await rpc('gdap_voice_push_finish',{id_input:job.id,lease_input:job.lease,outcome_input:outcome});if(outcome==='sent')sent++;}));return {processed:jobs.length,sent};
}
