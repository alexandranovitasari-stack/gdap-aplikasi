import test from 'node:test';import assert from 'node:assert/strict';import {webcrypto} from 'node:crypto';
import {walkiePublisherToken,cleanupWalkieFloor} from '../functions/_shared/walkie-provider.mjs';
import {createRoomHandler} from '../functions/gdap-voice-rooms/handler.mjs';
const room='11111111-1111-4111-8111-111111111111',identity='22222222-2222-4222-8222-222222222222',burst='33333333-3333-4333-8333-333333333333',lease='44444444-4444-4444-8444-444444444444';
const credentials={serverUrl:'wss://gdap-team-dev-enwiygsx.livekit.cloud',apiKey:'APISYNTHETIC123',apiSecret:'SYNTHETIC-PRIVATE-SECRET-123456'};
const context={purpose:'walkie-publisher-v2',room,identity,burstId:burst,issuedAt:1000,tokenExpiresAt:1006,credentials};
test('walkie publisher token is microphone-only, subscribe-disabled, per-burst and expires in six seconds',async()=>{
 const result=await walkiePublisherToken(context,{cryptoImpl:webcrypto,now:()=>1000000});
 const [header,body,signature]=result.token.split('.'),claims=JSON.parse(Buffer.from(body,'base64url'));
 const key=await webcrypto.subtle.importKey('raw',new TextEncoder().encode(credentials.apiSecret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
 assert(await webcrypto.subtle.verify('HMAC',key,Buffer.from(signature,'base64url'),new TextEncoder().encode(header+'.'+body)));
 assert.deepEqual(claims.video.canPublishSources,['microphone']);assert.equal(claims.video.canSubscribe,false);assert.equal(claims.video.canPublishData,false);assert.equal(claims.sub,identity);assert.equal(claims.exp,1006);assert.equal(result.burstId,burst);assert.equal(result.canPublishCamera,false);
 assert.doesNotMatch(JSON.stringify(result),/apiSecret|SYNTHETIC-PRIVATE/);
});
test('publisher token refuses wrong purpose, stale/expired contexts and unapproved provider host',async()=>{
 for(const change of [{purpose:'voice'},{issuedAt:990},{tokenExpiresAt:1000},{tokenExpiresAt:1010},{identity:'bad'},{credentials:{...credentials,serverUrl:'wss://evil.example'}}])await assert.rejects(walkiePublisherToken({...context,...change},{cryptoImpl:webcrypto,now:()=>1000000}));
});
test('provider acknowledgement and matching cleanup lease are required before releasing a floor',async()=>{
 for(const status of [200,404,500]){
  const calls=[];let request;
  const result=await cleanupWalkieFloor(async(method,input)=>{calls.push({method,input});return method==='gdap_walkie_cleanup_claim'?{jobs:[{room,identity,lease}],credentials}:null;},{cryptoImpl:webcrypto,now:()=>1000000,fetchImpl:async(url,options)=>{request={url,options};return new Response('{}',{status});}});
  const body=JSON.parse(request.options.body);assert.equal(body.revoke_token_ts,1030);assert.equal(body.identity,identity);assert.equal(request.options.redirect,'error');
  const finish=calls.find(c=>c.method==='gdap_walkie_cleanup_finish').input;assert.equal(finish.lease_input,lease);assert.equal(finish.identity_input,identity);assert.equal(finish.success_input,status===200);assert.equal(result.completed,status===200?1:0);
 }
});
test('provider timeout retains the cleanup fence and never redirects credentials',async()=>{
 let finish;
 await cleanupWalkieFloor(async(method,input)=>method==='gdap_walkie_cleanup_claim'?{jobs:[{room,identity,lease}],credentials}:(finish=input),{cryptoImpl:webcrypto,now:()=>1000000,fetchImpl:async()=>{throw Error('timeout');}});
 assert.equal(finish.success_input,false);
});
const request=(operation,input)=>new Request('https://edge.example',{method:'POST',headers:{Origin:'https://app.example',Authorization:'Bearer '+'a'.repeat(64)},body:JSON.stringify({operation,input})});
test('open-mic v3 gives joined Walkie members microphone-only publish access and confirms via Walkie RPC',async()=>{
 const calls=[];const handler=createRoomHandler({walkieEnabled:true,origins:['https://app.example'],cryptoImpl:webcrypto,now:()=>1000000,rpcImpl:async(method,args)=>{calls.push({method,args});return args.operation_input==='join'?{room,identity,issuedAt:1000,credentials,canPublish:true,canPublishCamera:false,protocol:3}:{rooms:[]};}});
 const response=await handler(request('walkieJoin',{roomId:room,requestId:burst,protocol:3}));const data=(await response.json()).data;const claims=JSON.parse(Buffer.from(data.token.split('.')[1],'base64url'));
 assert.equal(response.status,200);assert.equal(data.canTalk,true);assert.equal(data.protocol,3);assert.equal(data.canPublish,true);assert.equal(data.canPublishCamera,false);assert.equal(claims.video.canPublish,true);assert.deepEqual(claims.video.canPublishSources,['microphone']);assert.equal(claims.video.canSubscribe,true);
 assert(calls.every(c=>c.method==='gdap_walkie_room_rpc'));assert.deepEqual(calls[0].args.input,{roomId:room,requestId:burst});assert.equal(calls[1].args.operation_input,'confirm');assert.deepEqual(calls[1].args.input,{roomId:room,requestId:burst});
});
test('legacy Walkie clients keep muted listener tokens while v3 opts into direct PTT',async()=>{
 const handler=createRoomHandler({walkieEnabled:true,origins:['https://app.example'],cryptoImpl:webcrypto,now:()=>1000000,rpcImpl:async(method,args)=>args.operation_input==='join'?{room,identity,issuedAt:1000,credentials,canPublish:true,canPublishCamera:false,protocol:3}:{rooms:[]}});
 const response=await handler(request('walkieJoin',{roomId:room,requestId:burst}));const data=(await response.json()).data;const claims=JSON.parse(Buffer.from(data.token.split('.')[1],'base64url'));
 assert.equal(response.status,200);assert.equal(data.protocol,2);assert.equal(data.canPublish,false);assert.equal(claims.video.canPublish,false);assert.deepEqual(claims.video.canPublishSources,[]);
});
test('old talk payload cannot obtain publisher credentials, even when candidate gateway is enabled',async()=>{
 let called=false;const handler=createRoomHandler({walkieEnabled:true,origins:['https://app.example'],rpcImpl:async()=>{called=true;}});
 assert.equal((await handler(request('walkieTalk',{roomId:room,requestId:burst,enabled:true}))).status,400);assert.equal(called,false);
});
test('empty Walkie floor grants through one authorized atomic RPC without unrelated cleanup',async()=>{
 const calls=[];const handler=createRoomHandler({walkieEnabled:true,origins:['https://app.example'],cryptoImpl:webcrypto,now:()=>1000000,rpcImpl:async(method,args)=>{calls.push({method,args});if(method==='gdap_walkie_cleanup_claim')return {jobs:[]};return args.operation_input==='talk'?{granted:true,floorExpiresAt:1006000,publisher:context}:{rooms:[]};}});
 const response=await handler(request('walkieTalk',{roomId:room,requestId:identity,enabled:true,burstId:burst})),body=await response.json();
 assert.equal(response.status,200);assert.equal(body.data.granted,true);assert.equal(calls.length,1);assert.equal(calls[0].args.operation_input,'talk');assert.doesNotMatch(JSON.stringify(body),/apiSecret|SYNTHETIC-PRIVATE/);
});

test('releasing floor is retried only after provider acknowledgement and a fresh atomic claim',async()=>{
 for(const status of [200,500]){
  const calls=[];let acknowledged=false,talks=0;
  const handler=createRoomHandler({walkieEnabled:true,origins:['https://app.example'],cryptoImpl:webcrypto,now:()=>1000000,fetchImpl:async()=>new Response('{}',{status}),rpcImpl:async(method,args)=>{
   calls.push(method);
   if(method==='gdap_walkie_cleanup_claim')return {jobs:[{room,identity,lease}],credentials};
   if(method==='gdap_walkie_cleanup_finish'){acknowledged=args.success_input;return null;}
   talks++;return talks===2&&acknowledged?{granted:true,publisher:context}:{granted:false,releasing:true};
  }});
  const response=await handler(request('walkieTalk',{roomId:room,requestId:identity,enabled:true,burstId:burst}));
  assert.equal(response.status,200);assert.equal((await response.json()).data.granted,status===200);
  assert.equal(talks,2);assert.deepEqual(calls,['gdap_walkie_room_rpc','gdap_walkie_cleanup_claim','gdap_walkie_cleanup_finish','gdap_walkie_room_rpc']);
 }
});

test('busy or unauthorized talk does not clean other channels or issue credentials',async()=>{
 for(const denied of [false,true]){
  const calls=[];const handler=createRoomHandler({walkieEnabled:true,origins:['https://app.example'],cryptoImpl:webcrypto,rpcImpl:async(method)=>{calls.push(method);if(denied)throw Object.assign(Error('denied'),{dbCode:'28000'});return {granted:false,releasing:false};}});
  const response=await handler(request('walkieTalk',{roomId:room,requestId:identity,enabled:true,burstId:burst}));
  assert.equal(response.status,denied?401:200);assert.deepEqual(calls,['gdap_walkie_room_rpc']);assert.doesNotMatch(await response.text(),/publisher|apiSecret/);
 }
});

test('Walkie leave drains listener seats as well as publisher floors so rejoining is not left blocked',async()=>{
 const calls=[];const handler=createRoomHandler({walkieEnabled:true,origins:['https://app.example'],cryptoImpl:webcrypto,rpcImpl:async(method)=>{calls.push(method);return method.endsWith('_claim')?{jobs:[]}:{left:true};}});
 assert.equal((await handler(request('walkieLeave',{roomId:room,requestId:burst}))).status,200);
 assert.deepEqual(calls,['gdap_walkie_room_rpc','gdap_walkie_cleanup_claim','gdap_voice_room_cleanup_claim']);
});
