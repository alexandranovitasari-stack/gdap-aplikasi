import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {createCompatibleHandler} from '../functions/_shared/compatible-handler.mjs';
const id='abababab-abab-4bab-8bab-abababababab';
function fixture(code){const calls=[];return {calls,run:createCompatibleHandler({supabaseUrl:'https://db.example',serverKey:'server-only',cryptoImpl:webcrypto,origins:['https://app.example'],fetchImpl:async(url,options)=>{calls.push({url,input:JSON.parse(options.body)});return code?Response.json({code,message:'INTERNAL SECRET'},{status:400}):Response.json({state:'ringing'});}})};}
const request=(method,args,auth=true)=>new Request('https://edge.example',{method:'POST',headers:{Origin:'https://app.example',...(auth?{Authorization:'Bearer '+'a'.repeat(64)}:{})},body:JSON.stringify({method,args})});
test('voice signalling gateway allowlist authenticates and hashes session; never forwards provider fields',async()=>{
 const {run,calls}=fixture();assert.equal((await run(request('startVoiceCall',[{target:id,requestId:id}],false))).status,401);
 for(const [method,operation,args] of [['getVoiceCallContext','context',[]],['pollVoiceCalls','poll',[]],['getVoiceCallHistory','history',[{}]],['startVoiceCall','start',[{target:id,requestId:id}]],['acceptVoiceCall','accept',[{id}]],['declineVoiceCall','decline',[{id}]],['endVoiceCall','end',[{id}]],['heartbeatVoiceCall','heartbeat',[{id}]],['getVoiceCall','detail',[{id}]]]){
  assert.equal((await run(request(method,args))).status,200);const last=calls.filter(c=>c.url.endsWith('/gdap_voice_call')).at(-1);assert.equal(last.url,'https://db.example/rest/v1/rpc/gdap_voice_call');assert.equal(last.input.operation_input,operation);assert.match(last.input.token_hash_input,/^[a-f0-9]{64}$/);assert.notEqual(last.input.token_hash_input,'a'.repeat(64));
 }
 assert.equal(calls.filter(c=>c.url.endsWith('/gdap_voice_call')).length,9);
});
test('voice signalling rejects forged identities, grants, provider secrets, invalid UUIDs and unexpected args before RPC',async()=>{
 const {run,calls}=fixture();
 for(const [method,args] of [['getVoiceCallContext',[{}]],['pollVoiceCalls',[{}]],['startVoiceCall',[{target:id,requestId:id,caller:id}]],['startVoiceCall',[{target:id}]],['startVoiceCall',[{target:'x',requestId:id}]],['getVoiceCallHistory',[{before:null}]],['endVoiceCall',[{id,apiSecret:'secret'}]],['acceptVoiceCall',[{id,grants:['roomAdmin']}]],['getVoiceCall',[[]]],['heartbeatVoiceCall',[{id},{}]]])assert.equal((await run(request(method,args))).status,400,method);
 assert.equal(calls.length,0);assert.equal((await run(request('getVoiceCallToken',[{id,grants:['roomAdmin']}]))).status,400);
});
test('voice signalling returns safe readiness/auth/conflict errors without internal detail',async()=>{
 for(const [code,status] of [['55000',503],['42501',403],['28000',401],['PT409',409],['PT410',409],['53300',429],['22023',400]]){
  const {run}=fixture(code),response=await run(request('startVoiceCall',[{target:id,requestId:id}]));assert.equal(response.status,status);assert.doesNotMatch(await response.text(),/INTERNAL SECRET|server-only/);
 }
});
test('join token route rechecks accepted state and never returns provider secret or stale-call token',async()=>{
 for(const state of ['accepted','ended']){
  const calls=[];const run=createCompatibleHandler({supabaseUrl:'https://db.example',serverKey:'SERVER-ONLY',cryptoImpl:webcrypto,origins:['https://app.example'],fetchImpl:async(url,options)=>{
   calls.push({url,input:JSON.parse(options.body)});
   return Response.json(url.endsWith('gdap_voice_token_context')?{credentials:{serverUrl:'wss://gdap-team-dev-enwiygsx.livekit.cloud',apiKey:'APISYNTHETIC123',apiSecret:'SYNTHETIC-PRIVATE-SECRET-12345678'},room:id,identity:id,issuedAt:Math.floor(Date.now()/1000)}:{state,canControl:true});
  }});
  const response=await run(request('getVoiceCallToken',[{id}]));assert.equal(response.status,state==='accepted'?200:409);const text=await response.text();assert.doesNotMatch(text,/SYNTHETIC-PRIVATE|SERVER-ONLY|credentials/);assert.equal(calls.length,3);assert(calls[0].url.endsWith('gdap_voice_walkie_prepare'));if(state==='ended')assert.doesNotMatch(text,/eyJhbGci/);
 }
});

test('call token waits for Walkie revocation and exposes a retryable error without issuing credentials',async()=>{
 const calls=[];
 const run=createCompatibleHandler({supabaseUrl:'https://db.example',serverKey:'SERVER-ONLY',cryptoImpl:webcrypto,origins:['https://app.example'],fetchImpl:async(url,options)=>{
  calls.push(url);
  if(url.endsWith('gdap_voice_walkie_prepare'))return Response.json({pending:true});
  if(url.endsWith('gdap_walkie_cleanup_claim'))return Response.json({jobs:[]});
  if(url.endsWith('gdap_voice_token_context'))return Response.json({code:'PT409',message:'internal'},{status:409});
  throw Error('Unexpected request');
 }});
 const response=await run(request('getVoiceCallToken',[{id}]));const body=await response.json();
 assert.equal(response.status,409);assert.equal(body.error.code,'AUDIO_BUSY');assert.doesNotMatch(JSON.stringify(body),/eyJ|internal|credentials/);
 assert(calls[0].endsWith('gdap_voice_walkie_prepare'));assert(calls[1].endsWith('gdap_walkie_cleanup_claim'));assert(calls[2].endsWith('gdap_voice_token_context'));
});

test('unauthorized call preparation cannot invoke provider cleanup',async()=>{
 const calls=[];const run=createCompatibleHandler({supabaseUrl:'https://db.example',serverKey:'SERVER-ONLY',cryptoImpl:webcrypto,origins:['https://app.example'],fetchImpl:async(url)=>{calls.push(url);return Response.json({code:'42501'},{status:403});}});
 assert.equal((await run(request('getVoiceCallToken',[{id}]))).status,403);assert.equal(calls.length,1);assert(calls[0].endsWith('gdap_voice_walkie_prepare'));
});
test('native call actions require their own session, validate UUIDs and select only fixed RPC operations',async()=>{
 const {run,calls}=fixture();const native=(body)=>new Request('https://edge.example',{method:'POST',headers:{Origin:'https://app.example'},body:JSON.stringify(body)});
 assert.equal((await run(native({action:'voice_decline',callId:id}))).status,401);
 assert.equal((await run(native({action:'voice_decline',callId:'invalid',token:'a'.repeat(64)}))).status,400);
 assert.equal((await run(native({action:'register_voice_push',installation:id,enabled:'true',token:'a'.repeat(64)}))).status,400);assert.equal(calls.length,0);
 for(const [action,operation] of [['voice_inspect','detail'],['voice_accept','accept'],['voice_decline','decline'],['voice_heartbeat','heartbeat']]){assert.equal((await run(native({action,callId:id,token:'a'.repeat(64),operation:'end'}))).status,200);assert.equal(calls.at(-1).input.operation_input,operation);assert.notEqual(calls.at(-1).input.token_hash_input,'a'.repeat(64));}
 assert.equal((await run(native({action:'voice_attach',callId:id,token:'a'.repeat(64)}))).status,200);assert(calls.at(-1).url.endsWith('gdap_voice_native_attach'));assert.equal(calls.at(-1).input.id_input,id);
 assert.equal((await run(native({action:'register_voice_push',installation:id,enabled:true,token:'a'.repeat(64)}))).status,200);assert(calls.at(-1).url.endsWith('gdap_voice_device'));
});
