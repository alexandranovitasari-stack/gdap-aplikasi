import test from 'node:test';import assert from 'node:assert/strict';import {webcrypto,createHmac} from 'node:crypto';
import {voiceJoinToken,revokeVoiceParticipants,cleanupVoice} from '../functions/_shared/voice-media.mjs';
const room='11111111-1111-4111-8111-111111111111',identity='22222222-2222-4222-8222-222222222222',peer='33333333-3333-4333-8333-333333333333',now=1795915200000;
const credentials={serverUrl:'wss://gdap-team-dev-enwiygsx.livekit.cloud',apiKey:'APISYNTHETIC123',apiSecret:'Synthetic-secret-for-testing-only-12345'};
test('audio token has verified signature, opaque identity, exact room and microphone-only grants',async()=>{
 const data=await voiceJoinToken({credentials,room,identity,issuedAt:now/1000},{cryptoImpl:webcrypto,now:()=>now});const [head,payload,sig]=data.token.split('.');assert.equal(createHmac('sha256',credentials.apiSecret).update(head+'.'+payload).digest('base64url'),sig);
 const claims=JSON.parse(Buffer.from(payload,'base64url'));assert.equal(claims.sub,identity);assert.equal(claims.exp-claims.iat,60);assert.equal(claims.nbf,now/1000-5);assert.deepEqual(claims.video,{room,roomJoin:true,canPublish:true,canPublishSources:['microphone'],canPublishData:false,canSubscribe:true,canUpdateOwnMetadata:false});assert.equal(claims.name,undefined);assert.equal(claims.metadata,undefined);assert.doesNotMatch(JSON.stringify(data),/Synthetic-secret|credentials/);
});
test('audio token rejects caller-supplied PII/hosts, stale issue times and masked credentials',async()=>{
 const context={credentials,room,identity,issuedAt:now/1000},deps={cryptoImpl:webcrypto,now:()=>now};
 for(const patch of [{room:'john@example.com'},{identity:'Hendrik'},{issuedAt:now/1000-31},{issuedAt:now/1000+6},{credentials:{...credentials,serverUrl:'wss://evil.example'}},{credentials:{...credentials,apiSecret:'•'.repeat(40)}}])await assert.rejects(voiceJoinToken({...context,...patch},deps));
});
test('hangup revokes both identities with explicit cutoff and scoped admin token; never follows redirects',async()=>{
 const calls=[];const ok=await revokeVoiceParticipants({credentials,room,identities:[identity,peer]},{cryptoImpl:webcrypto,now:()=>now,fetchImpl:async(url,options)=>{calls.push({url,options});return Response.json({});}});assert.equal(ok,true);assert.equal(calls.length,2);
 for(const [i,c] of calls.entries()){assert.equal(c.url,'https://gdap-team-dev-enwiygsx.livekit.cloud/twirp/livekit.RoomService/RemoveParticipant');assert.equal(c.options.redirect,'error');assert.deepEqual(JSON.parse(c.options.body),{room,identity:[identity,peer][i],revoke_token_ts:now/1000+1});const claims=JSON.parse(Buffer.from(c.options.headers.Authorization.split('.')[1],'base64url'));assert.deepEqual(claims.video,{room,roomAdmin:true});assert.equal(claims.exp-claims.iat,30);assert.equal(claims.sub,undefined);}
});
test('cleanup failures retain retry job via lease-bound finish without exposing provider error',async()=>{
 const calls=[];const result=await cleanupVoice(async(name,input)=>{calls.push({name,input});return name.endsWith('claim')?{credentials,jobs:[{id:room,lease:identity,room,identities:[identity,peer]}]}:null;},room,{cryptoImpl:webcrypto,fetchImpl:async()=>{throw Error('Provider secret error');}});assert.deepEqual(result,{processed:1,completed:0});assert.deepEqual(calls[1],{name:'gdap_voice_cleanup_finish',input:{id_input:room,lease_input:identity,success_input:false}});
});
