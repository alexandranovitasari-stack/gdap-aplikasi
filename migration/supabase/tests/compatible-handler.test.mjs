import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto,pbkdf2Sync} from 'node:crypto';
import {createCompatibleHandler} from '../functions/_shared/compatible-handler.mjs';
const url='https://new-project.example';
const stored='$gdap$pbkdf2-sha256$1$600000$'+'ab'.repeat(32)+'$'+pbkdf2Sync('test-password',Buffer.from('ab'.repeat(32),'hex'),600000,32,'sha256').toString('hex');
function setup(callback){const calls=[];return {calls,run:createCompatibleHandler({supabaseUrl:url,serverKey:'SERVER-ONLY-TEST-KEY',origins:['https://staging.example'],cryptoImpl:webcrypto,fetchImpl:async(location,options)=>{const input=JSON.parse(options.body);calls.push({location,input,options});return callback(location,input);}})};}
const request=(body,headers={})=>new Request('https://edge.example',{method:'POST',headers:{Origin:'https://staging.example',...headers},body:JSON.stringify(body)});
test('Android background voice presence heartbeat uses the session-scoped presence RPC',async()=>{
 const token='a'.repeat(64),h=setup(async()=>Response.json({online:true}));
 assert.equal((await h.run(request({action:'voice_presence'}))).status,401);
 const response=await h.run(request({action:'voice_presence',token}));assert.equal(response.status,200);assert.deepEqual((await response.json()).data,{online:true});
 assert.equal(h.calls.length,1);assert.ok(h.calls[0].location.endsWith('gdap_voice_presence'));assert.notEqual(h.calls[0].input.token_hash_input,token);assert.equal(h.calls[0].input.online_input,true);
 assert.equal((await h.run(request({action:'voice_presence',token,online:false}))).status,200);assert.equal(h.calls.at(-1).input.online_input,false);
 assert.equal((await h.run(request({action:'voice_presence',token,online:'false'}))).status,400);
});
test('voice verification keeps provider credentials and list-only token inside backend calls',async()=>{
 const calls=[],auth={Authorization:'Bearer '+'a'.repeat(64)},credential={serverUrl:'wss://gdap-team-dev-enwiygsx.livekit.cloud',apiKey:'APISYNTHETICKEY123',apiSecret:'SYNTHETIC-'+'x'.repeat(40)};
 const run=createCompatibleHandler({supabaseUrl:url,serverKey:'SERVER-ONLY-TEST-KEY',origins:['https://staging.example'],cryptoImpl:webcrypto,fetchImpl:async(location,options)=>{calls.push(location);if(location.endsWith('gdap_voice_verify_begin'))return Response.json({credentials:credential,revision:'fixture',attempt:'fixture'});if(location.includes('/twirp/'))return Response.json({rooms:[]});if(location.endsWith('gdap_voice_verify_finish')){assert.equal(JSON.parse(options.body).outcome_input,'ok');return Response.json({configured:true,verified:true,enabled:false});}assert.fail('Unexpected request');}});
 assert.equal((await run(request({method:'verifyVoiceSettings',args:[]}))).status,401);assert.equal((await run(request({method:'verifyVoiceSettings',args:[{outcome:'ok'}]},auth))).status,400);
 const response=await run(request({method:'verifyVoiceSettings',args:[]},auth));assert.equal(response.status,200);assert.doesNotMatch(await response.text(),/SYNTHETIC|credentials|Bearer/);assert.equal(calls.length,3);
});
test('voice configuration uses the authenticated session and rejects unexpected or malformed credential fields',async()=>{
 const h=setup(async()=>Response.json({configured:false,enabled:false})),auth={Authorization:'Bearer '+'a'.repeat(64)};
 assert.equal((await h.run(request({method:'getVoiceSettings',args:[]}))).status,401);
 assert.equal((await h.run(request({method:'getVoiceSettings',args:[]},auth))).status,200);assert.equal(h.calls[0].input.input,null);assert.ok(h.calls[0].location.endsWith('gdap_voice_configuration'));assert.notEqual(h.calls[0].input.token_hash_input,'a'.repeat(64));
 const input={apiKey:'APISYNTHETIC',apiSecret:'SYNTHETIC_SECRET',serverUrl:'wss://fixture.livekit.cloud',revision:null};const response=await h.run(request({method:'saveVoiceSettings',args:[input]},auth));assert.equal(response.status,200);assert.equal(h.calls[1].input.input.apiSecret,'SYNTHETIC_SECRET');assert.doesNotMatch(await response.text(),/SYNTHETIC/);
 assert.equal((await h.run(request({method:'saveVoiceSettings',args:[{...input,subject:'other-user'}]},auth))).status,400);assert.equal((await h.run(request({method:'saveVoiceSettings',args:[[]]},auth))).status,400);
});
test('command API hashes authenticated session, routes fixed operations and rejects malformed envelopes',async()=>{
 const h=setup(async()=>Response.json({items:[]})),auth={Authorization:'Bearer '+'a'.repeat(64)};
 assert.equal((await h.run(request({method:'getCommandContext',args:[]}))).status,401);
 for(const [method,operation,args] of [['getCommandContext','context',[]],['getCommandAnnouncements','list',[{}]],['publishCommandAnnouncement','publish',[{title:'Synthetic',subject:'forged'}]],['getCommandAnnouncement','detail',[{id:'synthetic'}]],['confirmCommandAnnouncement','confirm',[{id:'synthetic'}]]]){
  assert.equal((await h.run(request({method,args},auth))).status,200);const call=h.calls.at(-1);assert.ok(call.location.endsWith('gdap_command'));assert.equal(call.input.operation_input,operation);assert.notEqual(call.input.token_hash_input,'a'.repeat(64));assert.deepEqual(Object.keys(call.input).sort(),['input','operation_input','token_hash_input']);
 }
 assert.equal((await h.run(request({method:'getCommandContext',args:[{}]},auth))).status,400);
 assert.equal((await h.run(request({method:'publishCommandAnnouncement',args:[[]]},auth))).status,400);
});
test('market listing and claims authenticate on dedicated narrow RPCs, ignoring forged legacy name',async()=>{
 const h=setup(async()=>Response.json({items:[],message:'Diambil'})),auth={Authorization:'Bearer '+'a'.repeat(64)},id='11111111-1111-4111-8111-111111111111';
 assert.equal((await h.run(request({method:'getMarketTickets',args:[]}))).status,401);
 assert.equal((await h.run(request({method:'getMarketTickets',args:[]},auth))).status,200);assert.ok(h.calls.at(-1).location.endsWith('gdap_market_tickets'));
 assert.equal((await h.run(request({method:'claimMarketTicket',args:['WO-1','bad']},auth))).status,400);
 assert.equal((await h.run(request({method:'claimMarketTicket',args:['WO-1',id]},auth))).status,200);assert.deepEqual(Object.keys(h.calls.at(-1).input).sort(),['id_input','request_id_input','token_hash_input']);
 assert.equal((await h.run(request({method:'claimTicket',args:['WO-1','FORGED OTHER ACCOUNT']},auth))).status,200);assert.equal(h.calls.at(-1).input.request_id_input,null);assert.ok(!JSON.stringify(h.calls.at(-1).input).includes('FORGED'));
});

test('push registration binds caller session and cannot claim another platform through either channel',async()=>{
 const h=setup(async()=>Response.json({registered:true})),auth={Authorization:'Bearer '+'a'.repeat(64)},installation='11111111-1111-4111-8111-111111111111',deviceToken='synthetic-device-token-123456';
 assert.equal((await h.run(request({method:'registerWorkPush',args:[{installation,platform:'web',deviceToken}]}))).status,401);
 assert.equal((await h.run(request({method:'registerWorkPush',args:[{installation,platform:'android',deviceToken}]},auth))).status,400);
 assert.equal((await h.run(request({method:'registerWorkPush',args:[{installation,platform:'web',deviceToken}]},auth))).status,200);
 assert.equal(h.calls[0].input.platform_input,'web');assert.notEqual(h.calls[0].input.token_hash_input,'a'.repeat(64));
 assert.equal((await h.run(request({action:'register_push',token:'a'.repeat(64),installation,platform:'web',deviceToken}))).status,400);
 assert.equal((await h.run(request({action:'register_push',token:'a'.repeat(64),installation,platform:'android',deviceToken}))).status,200);
 assert.equal(h.calls[1].input.platform_input,'android');
 assert.equal((await h.run(request({method:'unregisterWorkPush',args:[installation]},auth))).status,200);
 assert.ok(h.calls.at(-1).location.endsWith('gdap_push_unregister'));
});

test('in-app inbox validates pagination and marks only server-authenticated recipients',async()=>{
 const h=setup(async()=>Response.json({items:[],unread:0,nextCursor:null})),auth={Authorization:'Bearer '+'a'.repeat(64)},id='11111111-1111-4111-8111-111111111111';
 assert.equal((await h.run(request({method:'getWorkInbox',args:[{}]}))).status,401);
 assert.equal((await h.run(request({method:'getWorkInbox',args:[{before:'invalid'}]},auth))).status,400);
 assert.equal((await h.run(request({method:'getWorkInbox',args:[{recipient:'other-user'}]},auth))).status,400);
 assert.equal((await h.run(request({method:'getWorkInbox',args:[{before:id,unreadOnly:true}]},auth))).status,200);
 assert.ok(h.calls[0].location.endsWith('gdap_work_inbox'));assert.equal(h.calls[0].input.before_input,id);assert.equal(h.calls[0].input.unread_only_input,true);
 assert.equal((await h.run(request({method:'markWorkInboxRead',args:[id]},auth))).status,200);assert.equal(h.calls[1].input.event_id_input,id);
 assert.equal((await h.run(request({method:'markWorkInboxRead',args:['all']},auth))).status,200);assert.equal(h.calls[2].input.event_id_input,null);
 assert.equal((await h.run(request({method:'markWorkInboxRead',args:['garbage']},auth))).status,400);
});

test('retired Telegram endpoints cannot create an outbox or access external services',async()=>{
 const h=setup(()=>{throw Error('Retired channel must not access database or external services');});
 for(const method of ['sendTelegramMessage','kirimPengumumanAdministrator','kirimSOSTelegram']){
  const response=await h.run(request({method,args:['Synthetic']},{Authorization:'Bearer '+'a'.repeat(64)}));
  assert.equal(response.status,410);assert.equal((await response.json()).error.code,'CHANNEL_DISABLED');
  assert.equal((await h.run(request({method,args:[]}))).status,401);
 }
 assert.equal(h.calls.length,0);
});
test('account list uses the dedicated protected RPC and edits require the form revision',async()=>{
 const h=setup(async url=>url.endsWith('gdap_account_list')?Response.json([{user:'fixture',version:'11111111-1111-4111-8111-111111111111',isSelf:false}]):Response.json({targetRevision:'11111111-1111-4111-8111-111111111111'}));const auth={Authorization:'Bearer '+'a'.repeat(64)};
 const list=await h.run(request({method:'getUsersListFull',args:[]},auth));assert.equal(list.status,200);assert.equal((await list.json()).data[0].isSelf,false);
 for(const [method,args] of [['updateUserApp',['fixture','','Fixture','Teknisi',false]],['deleteUserApp',['fixture','stale']]])assert.equal((await h.run(request({method,args},auth))).status,409);
 assert.equal(h.calls.some(c=>c.location.endsWith('gdap_account_commit')),false);
});
test('backup and recovery endpoints reject body tokens and forged event objects',async()=>{
 const {run,calls}=setup(()=>{throw Error('No database access expected');});
 for(const method of ['backupDatabaseSpreadsheet','getBackupRecoveryKey','getBackupRuns','getMaintenanceStatus','applyMaintenanceSecurity']){
  const response=await run(request({method,args:['a'.repeat(64),{triggerUid:'forged'}]}));assert.equal(response.status,401);
 }
 assert.equal(calls.length,0);
});
test('a forged clock capability cannot reach Storage or ordinary operations',async()=>{
 const {run,calls}=setup(async(location)=>{assert.ok(location.endsWith('gdap_backup_clock_start'));return Response.json({code:'42501'},{status:403});});
 const response=await run(request({method:'maintenanceTick',args:['backup','a'.repeat(64)]}));assert.equal(response.status,403);assert.equal(calls.length,1);
 assert.equal((await run(request({method:'maintenanceTick',args:['executeSQL','a'.repeat(64)]}))).status,401);assert.equal(calls.length,1);
});
test('credential status requires server authorization and never takes a body token',async()=>{
 const {run,calls}=setup(async()=>Response.json({counts:{pbkdf2:17},activationAvailable:false}));
 assert.equal((await run(request({method:'getCredentialSecurityStatus',args:['a'.repeat(64)]}))).status,401);
 const response=await run(request({method:'getCredentialSecurityStatus',args:[]},{Authorization:'Bearer '+'a'.repeat(64)}));
 assert.equal(response.status,200);assert.equal(calls.length,1);
 assert.equal(calls[0].input.operation_input,'status');assert.ok(calls[0].location.endsWith('gdap_credential_security'));
 assert.equal((await response.json()).data.counts.pbkdf2,17);
});
test('security self-test is denied or rate limited before PBKDF2 work',async()=>{
 for(const [code,status] of [['42501',403],['53300',429]]){
  const {run,calls}=setup(async()=>Response.json({code},{status:400}));
  const response=await run(request({method:'testCredentialSecurity',args:[]},{Authorization:'Bearer '+'a'.repeat(64)}));
  assert.equal(response.status,status);assert.equal(calls.length,1);assert.equal(calls[0].input.operation_input,'test');
 }
});
test('browser login returns token but never password hash or server key',async()=>{
 const {run}=setup(async(location,input)=>location.endsWith('gdap_login_begin')?Response.json({attempt:'test',passwordHash:stored}):Response.json({ok:input.verified_input,nama:'Test',role:'Administrator'}));
 const response=await run(request({method:'prosesLogin',args:['test','test-password']})),text=await response.text();assert.equal(response.status,200);assert.match(JSON.parse(text).data.token,/^[0-9a-f]{64}$/);assert.equal(text.includes(stored),false);assert.equal(text.includes('SERVER-ONLY'),false);
});
test('incorrect password is passed as verification false and returns generic error',async()=>{
 const {run,calls}=setup(async location=>location.endsWith('gdap_login_begin')?Response.json({attempt:'test',passwordHash:stored}):Response.json({ok:false}));
 const response=await run(request({action:'login',username:'test',password:'wrong'}));assert.equal(response.status,401);assert.equal((await response.json()).code,'LOGIN_FAILED');assert.equal(calls[1].input.verified_input,false);
});
test('rate-limited requests perform no PBKDF2 finish call',async()=>{
 const {run,calls}=setup(async()=>Response.json({limited:true}));assert.equal((await run(request({method:'prosesLogin',args:['test','test-password']}))).status,429);assert.equal(calls.length,1);
});
test('body-supplied session is not a substitute for browser Authorization',async()=>{
 const {run,calls}=setup(()=>{throw Error('Must not call');});const response=await run(request({method:'getIPAM',args:['a'.repeat(64)]}));assert.equal(response.status,401);assert.equal(calls.length,0);
});
test('gateway methods are an exact allowlist and use hashed session token',async()=>{
 const {run,calls}=setup(async()=>Response.json([]));
 const response=await run(request({method:'panggilDenganAkses',args:['untrusted','getIPAM',[]]},{Authorization:'Bearer '+'a'.repeat(64)}));assert.equal(response.status,200);assert.equal(calls[0].location,url+'/rest/v1/rpc/gdap_session_rpc');assert.notEqual(calls[0].input.token_hash_input,'a'.repeat(64));
 assert.equal((await run(request({method:'executeSQL',args:[]},{Authorization:'Bearer '+'a'.repeat(64)}))).status,501);
});
test('QR payload contains only id, not browser proof or challenge',async()=>{
 const {run,calls}=setup(async()=>Response.json({expiresAt:123}));const challenge='a'.repeat(64);
 const response=await run(request({method:'buatQrLoginWeb',args:[challenge,'Chrome']}));const result=(await response.json()).data;
 assert.match(result.payload,/^gdap-login:v1:[0-9a-f]{64}$/);assert.equal(result.payload.includes(challenge),false);assert.equal(calls[0].input.challenge_input,challenge);assert.notEqual(calls[0].input.id_hash_input,result.id);
});
test('QR polling derives stable session token across retries',async()=>{
 const {run,calls}=setup(async()=>Response.json({state:'APPROVED',session:{nama:'Test',role:'Teknisi'}}));
 const body={method:'cekQrLoginWeb',args:['a'.repeat(64),'b'.repeat(64)]};const a=await (await run(request(body))).json(),b=await (await run(request(body))).json();assert.equal(a.data.session.token,b.data.session.token);assert.equal(calls[0].input.result_hash_input,calls[1].input.result_hash_input);
});
test('APK browser login hides its session until proof-bound redemption',async()=>{
 const {run,calls}=setup(async location=>location.endsWith('gdap_login_begin')?Response.json({attempt:'test',passwordHash:stored}):Response.json({ok:true,nama:'Test',role:'Administrator'}));
 const response=await run(request({method:'loginWebAndroid',args:['test','test-password','a'.repeat(64)]}));
 const body=await response.json();assert.equal(response.status,200);assert.match(body.data.code,/^[a-f0-9]{64}$/);assert.equal(body.data.token,undefined);
 assert.equal(calls[2].input.kind_input,'android_claim');assert.equal(calls[2].input.token_hash_input,calls[1].input.token_hash_input);
});
test('APK claim requires verifier before any database request',async()=>{
 const {run,calls}=setup(()=>{throw Error('Must not call');});
 assert.equal((await run(request({action:'web_claim',code:'a'.repeat(64)}))).status,400);assert.equal(calls.length,0);
});
test('proof-bound APK claim works without an existing session token',async()=>{
 const {run,calls}=setup(async()=>Response.json({ok:true,nama:'Test'}));
 const r=await run(request({action:'web_claim',code:'a'.repeat(64),verifier:'b'.repeat(64)}));const body=await r.json();
 assert.equal(r.status,200);assert.match(body.token,/^[a-f0-9]{64}$/);assert.equal(calls[0].input.kind_input,'android_claim');assert.notEqual(calls[0].input.proof_hash_input,'b'.repeat(64));
});
test('APK web ticket requires authentication and returns only a short-lived ticket',async()=>{
 const {run,calls}=setup(async()=>Response.json({expiresAt:123}));
 const r=await run(request({action:'web_ticket',token:'a'.repeat(64)}));const body=await r.json();
 assert.equal(r.status,200);assert.match(body.ticket,/^[a-f0-9]{64}$/);assert.equal(body.token,undefined);assert.equal(calls[0].input.kind_input,'web_ticket');
});

test('announcement management validates destructive input and binds authenticated caller',async()=>{
 const h=setup(async()=>Response.json({changed:true})),auth={Authorization:'Bearer '+'a'.repeat(64)},id='11111111-1111-4111-8111-111111111111';
 for(const [method,op] of [['editCommandAnnouncement','edit'],['withdrawCommandAnnouncement','withdraw'],['deleteCommandAnnouncement','delete']]){
  const payload={id,revision:1,...op==='delete'?{confirmation:'HAPUS'}:{}};
  assert.equal((await h.run(request({method,args:[payload]}))).status,401);
  assert.equal((await h.run(request({method,args:[{...payload,id:'invalid'}]},auth))).status,400);
  assert.equal((await h.run(request({method,args:[{...payload,revision:'1'}]},auth))).status,400);
  if(op==='delete')assert.equal((await h.run(request({method,args:[{id,revision:1}]},auth))).status,400);
  assert.equal((await h.run(request({method,args:[payload]},auth))).status,200);
  assert.equal(h.calls.at(-1).input.operation_input,op);
  assert.notEqual(h.calls.at(-1).input.token_hash_input,'a'.repeat(64));
 }
 assert.equal(h.calls.length,3);
});
