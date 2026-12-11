import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {createRoomHandler,roomToken} from '../functions/gdap-voice-rooms/handler.mjs';

const id='11111111-1111-4111-8111-111111111111';
const requestId='22222222-2222-4222-8222-222222222222';
const listenerId='33333333-3333-4333-8333-333333333333';
const secondRoomId='44444444-4444-4444-8444-444444444444';
const credentials={serverUrl:'wss://gdap-team-dev-enwiygsx.livekit.cloud',apiKey:'APISYNTHETIC123',apiSecret:'SYNTHETIC-PRIVATE-SECRET-123456'};
const edgeRequest=(operation,input,origin='https://app.example')=>new Request('https://edge.example',{
 method:'POST',
 headers:{Origin:origin,Authorization:'Bearer '+'a'.repeat(64)},
 body:JSON.stringify({operation,input})
});

test('Communication Center offers room access options after opening the create form',async()=>{
 const markup=await fs.readFile(new URL('../app-source/Komando.html',import.meta.url),'utf8');
 assert.match(markup,/<button id="vrCreate" type="button" class="btn btn-primary">Buat room baru<\/button>/);
 assert.doesNotMatch(markup,/id="vrCreatePassword"|Buat tanpa sandi|Buat pakai sandi/);
 assert.match(markup,/<label class="form-label" for="vrAccessMode">Keamanan ruang<\/label><select class="form-select" id="vrAccessMode">/);
 assert.match(markup,/Pakai sandi — peserta harus memasukkan sandi/);
 assert.doesNotMatch(markup,/type="radio" name="vrAccessChoice"/);
});

test('room tokens publish only when the server grants a speaking chair',async()=>{
 for(const [canPublish,speakerSeat] of [[false,null],[true,2],['true',null],[undefined,null]]){
  const value=await roomToken({room:id,identity:requestId,issuedAt:Math.floor(Date.now()/1000),credentials,canPublish,speakerSeat},{cryptoImpl:webcrypto});
  const claims=JSON.parse(Buffer.from(value.token.split('.')[1],'base64url'));
  assert.equal(claims.video.canPublish,canPublish===true);
  assert.deepEqual(claims.video.canPublishSources,canPublish===true?['microphone','camera']:[]);
  assert.equal(value.canPublish,canPublish===true);
  assert.equal(value.speakerSeat,speakerSeat);
  assert.equal(claims.video.canPublishData,false);
  assert.equal(claims.video.canUpdateOwnMetadata,false);
  assert.equal(claims.video.roomAdmin,undefined);
  assert.equal(claims.exp-claims.iat,60);
 }
});

test('community gateway validates and forwards seat request and moderation operations',async()=>{
 const calls=[];
 const handler=createRoomHandler({cryptoImpl:webcrypto,origins:['https://app.example'],rpcImpl:async(method,args)=>{calls.push({method,args});return {rooms:[]};}});
 assert.equal((await handler(edgeRequest('list',{},'https://evil.example'))).status,403);
 for(const [operation,input] of [
  ['approveSeat',{roomId:id,subject:listenerId,seat:0}],
  ['approveSeat',{roomId:id,subject:'bad',seat:1}],
  ['setSeats',{roomId:id,speakerSeats:21}],
  ['create',{title:'Team Room',speakerSeats:5,requestId,layout:'panorama'}],
  ['requestSeat',{roomId:id,requestId:'bad'}],
  ['join',{roomId:id,requestId,canPublish:true}]
 ]){
  assert.equal((await handler(edgeRequest(operation,input))).status,400,operation);
 }
 assert.equal(calls.length,0);
 for(const [operation,input] of [
  ['requestSeat',{roomId:id,requestId}],
  ['approveSeat',{roomId:id,subject:listenerId,seat:1}],
  ['setSeats',{roomId:id,speakerSeats:5}],
  ['demote',{roomId:id,subject:listenerId}]
 ]){
  assert.equal((await handler(edgeRequest(operation,input))).status,200,operation);
 }
 assert.deepEqual(calls.filter(call=>call.method==='gdap_voice_room_rpc').map(call=>call.args.operation_input),['requestSeat','approveSeat','setSeats','demote']);
 assert(calls.some(call=>call.method==='gdap_voice_room_cleanup_claim'));
});

test('room creation validates layout and defaults older clients to spotlight',async()=>{
 const calls=[];
 const handler=createRoomHandler({cryptoImpl:webcrypto,origins:['https://app.example'],rpcImpl:async(method,args)=>{calls.push({method,args});return {rooms:[]};}});
 assert.equal((await handler(edgeRequest('create',{title:'Team Room',speakerSeats:5,requestId,layout:'grid'}))).status,200);
 assert.equal((await handler(edgeRequest('create',{title:'Legacy Room',speakerSeats:5,requestId}))).status,200);
 assert.equal(calls[0].args.input.layout,'grid');
 assert.equal(calls[1].args.input.layout,'spotlight');
});
test('password access is validated and the gateway blocks joins until authorization succeeds',async()=>{
 const calls=[];
 const handler=createRoomHandler({cryptoImpl:webcrypto,origins:['https://app.example'],rpcImpl:async(method,args)=>{
  calls.push(args);
  if(args.operation_input==='join')return {passwordRequired:true};
  return args.input.password==='incorrect password'?{passwordRejected:true}:{authorized:true};
 }});
 assert.equal((await handler(edgeRequest('create',{title:'Protected',speakerSeats:5,requestId,password:'x'}))).status,200);
 assert.equal((await handler(edgeRequest('create',{title:'Protected',speakerSeats:5,requestId,password:''}))).status,400);
 assert.equal((await handler(edgeRequest('create',{title:'Protected',speakerSeats:5,requestId,password:'bad\u0001password'}))).status,400);
 assert.equal((await handler(edgeRequest('create',{title:'Protected',speakerSeats:5,requestId,password:'x'.repeat(1000)}))).status,200);
 assert.equal((await handler(edgeRequest('authorizeJoin',{roomId:id,requestId}))).status,400);
 const longPassword='x'.repeat(1000);
 const authorized=await handler(edgeRequest('authorizeJoin',{roomId:id,requestId,password:longPassword}));
 assert.equal(authorized.status,200);assert.equal(calls.at(-1).input.password,longPassword);
 const rejected=await handler(edgeRequest('authorizeJoin',{roomId:id,requestId,password:'incorrect password'}));
 assert.equal(rejected.status,403);assert.equal((await rejected.json()).error.message,'Sandi ruang salah atau percobaan sementara dibatasi.');
 const denied=await handler(edgeRequest('join',{roomId:id,requestId}));
 assert.equal(denied.status,403);assert.equal((await denied.json()).error.message,'Sandi diperlukan untuk bergabung ke ruang ini.');
});

test('listener join receives a subscribe-only token and speaker join receives a microphone grant',async()=>{
 for(const canPublish of [false,true]){
  const operations=[],now=Math.floor(Date.now()/1000);
  const handler=createRoomHandler({cryptoImpl:webcrypto,origins:['https://app.example'],rpcImpl:async(method,args)=>{
   operations.push(args.operation_input);
   if(args.operation_input==='join')return {room:id,identity:requestId,issuedAt:now,credentials,canPublish,speakerSeat:canPublish?2:null};
   return {active:true};
  }});
  const response=await handler(edgeRequest('join',{roomId:id,requestId}));
  assert.equal(response.status,200);
  assert.deepEqual(operations,['join','confirm']);
  const data=(await response.json()).data;
  const claims=JSON.parse(Buffer.from(data.token.split('.')[1],'base64url'));
  assert.equal(data.canPublish,canPublish);
  assert.equal(data.speakerSeat,canPublish?2:null);
  assert.equal(claims.video.canPublish,canPublish);
  assert.deepEqual(claims.video.canPublishSources,canPublish?['microphone','camera']:[]);
  assert(!JSON.stringify(data).includes(credentials.apiSecret));
 }
});

test('permission denials return safe messages instead of internal database details',async()=>{
 for(const [dbCode,status] of [['42501',403],['28000',401],['PT409',409],['22023',400]]){
  const handler=createRoomHandler({cryptoImpl:webcrypto,origins:['https://app.example'],rpcImpl:async()=>{throw {dbCode,dbMessage:'PRIVATE-SECRET'};}});
  const response=await handler(edgeRequest('join',{roomId:id,requestId}));
  assert.equal(response.status,status);
  assert.doesNotMatch(await response.text(),/PRIVATE-SECRET/);
 }
});
test('active voice-session conflicts return an actionable safe message',async()=>{
 const message='Anda masih terhubung atau sedang keluar dari ruang lain. Coba lagi setelah beberapa saat.';
 const handler=createRoomHandler({cryptoImpl:webcrypto,origins:['https://app.example'],rpcImpl:async()=>{throw {dbCode:'PT409',dbMessage:message};}});
 const response=await handler(edgeRequest('join',{roomId:id,requestId}));
 assert.equal(response.status,409);
 assert.equal((await response.json()).error.message,message);
});
test('unmapped Voice Room errors log only safe error metadata',async()=>{
 const entries=[];
 const handler=createRoomHandler({cryptoImpl:webcrypto,origins:['https://app.example'],logger:{error:(message,details)=>entries.push({message,details})},rpcImpl:async()=>{throw Object.assign(new Error('PRIVATE-SECRET password'),{dbCode:'PGRST123',dbMessage:'PRIVATE-SECRET'});}});
 const response=await handler(edgeRequest('join',{roomId:id,requestId,password:'PRIVATE-SECRET'}));
 assert.equal(response.status,503);
 assert.deepEqual(entries,[{message:'Voice Room request failed',details:{errorName:'Error',code:'PGRST123'}}]);
 assert.doesNotMatch(JSON.stringify(entries),/PRIVATE-SECRET|password/i);
});

const source=await fs.readFile(new URL('../web/voice-rooms.js',import.meta.url),'utf8');
class Element{
 constructor(tag='div'){this.tag=tag;this.children=[];this.events={};this.value='';this.hidden=false;this.parentNode=null;this.classList={contains:()=>true,add(){},toggle(){return true}};}
 append(...items){for(const item of items){if(item.parentNode){const index=item.parentNode.children.indexOf(item);if(index>=0)item.parentNode.children.splice(index,1);}item.parentNode=this;this.children.push(item);}}
 prepend(...items){for(const item of items.reverse()){if(item.parentNode){const index=item.parentNode.children.indexOf(item);if(index>=0)item.parentNode.children.splice(index,1);}item.parentNode=this;this.children.unshift(item);}}
 replaceChildren(...items){for(const child of this.children)child.parentNode=null;this.children=[];this.append(...items);}
 addEventListener(name,fn){this.events[name]=fn;}
 setAttribute(name,value){this.attributes??={};this.attributes[name]=value;}
 reset(){this.value='';}
 focus(){}
 setPointerCapture(){}
 scrollIntoView(){}
 remove(){if(this.parentNode){const index=this.parentNode.children.indexOf(this);if(index>=0)this.parentNode.children.splice(index,1);this.parentNode=null;}this.removed=true;}
 querySelectorAll(){return [];}
 set innerHTML(_){assert.fail('Untrusted room data must not be assigned as HTML');}
}

test('camera remains off on join and listeners cannot enable it',async()=>{
 const app=fixture();
 await app.root.GDAP_VOICE_ROOMS.load();
 console.log('SESUDAH LOAD:',app.calls,app.data.rooms,app.find('Gabung ruang')?.textContent);
 await app.find('Gabung ruang').events.click();
 console.log('SESUDAH KLIK:',app.calls,app.rooms.length);
 assert.deepEqual(app.rooms[0].cameras,[]);assert.equal(app.doc.getElementById('vrCamera').disabled,true);
 await app.doc.getElementById('vrCamera').events.click();assert.deepEqual(app.rooms[0].cameras,[]);
});
test('speaker camera starts only on explicit click and can be switched off',async()=>{
 const app=fixture({approvedSeat:2});await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();
 assert.deepEqual(app.rooms[0].cameras,[]);await app.doc.getElementById('vrCamera').events.click();assert.deepEqual(app.rooms[0].cameras,[true]);
 assert.equal(app.doc.getElementById('vrCamera').attributes['aria-pressed'],'true');await app.doc.getElementById('vrCamera').events.click();assert.deepEqual(app.rooms[0].cameras,[true,false]);
});
test('late camera permission after hiding the page immediately disables capture',async()=>{
 let resolve;const app=fixture({approvedSeat:2,camera:enabled=>enabled?new Promise(r=>resolve=r):undefined});await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();
 const pending=app.doc.getElementById('vrCamera').events.click();app.doc.hidden=true;app.events.visibilitychange();resolve();await pending;assert(app.rooms[0].cameras.includes(false));assert(app.rooms[0].stopped);
});
test('chat send retries reuse a request ID and preserve literal text on failure',async()=>{
 let sends=0;const app=fixture({handle:body=>{if(body.operation==='sendMessage'){if(++sends===1)return Response.json({ok:false,error:{message:'Gangguan koneksi'}},{status:503});return {id:'1',name:'<b>Dea</b>',body:body.input.body,mine:true,createdAt:'2026-12-02T15:00:00Z'};}}});
 await app.root.GDAP_VOICE_ROOMS.load();
 console.log('SESUDAH LOAD:',app.calls,app.data.rooms,app.find('Gabung ruang')?.textContent);
 await app.find('Gabung ruang').events.click();
 console.log('SESUDAH KLIK:',app.calls,app.rooms.length);
 const input=app.doc.getElementById('vrChatInput');input.value='<img src=x onerror=alert(1)>';
 await app.doc.getElementById('vrChatForm').events.submit({preventDefault(){}});assert.equal(input.value,'<img src=x onerror=alert(1)>');
 await app.doc.getElementById('vrChatForm').events.submit({preventDefault(){}});const sent=app.calls.filter(c=>c.operation==='sendMessage');assert.equal(sent[0].input.clientId,sent[1].input.clientId);assert.equal(input.value,'');assert(app.find('<img src=x onerror=alert(1)>'));assert(app.find('<b>Dea</b>'));
});
test('native chat uses its published reservation ID without taking over heartbeats',async()=>{
 const app=fixture({native:true});await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();app.root.GDAP_VOICE_ROOMS.nativeState({id,requestId,title:'Room',state:'active',canPublish:false,muted:true});
 await new Promise(setImmediate);assert(app.calls.some(c=>c.operation==='messages'&&c.input.requestId===requestId));assert(!app.calls.some(c=>c.operation==='pulse'));assert.equal(app.doc.getElementById('vrNativeVideo').disabled,true);
});
test('web room chat waits until the first pulse confirms the reservation',async()=>{
 let confirmPulse;
 const app=fixture({handle:(body,data)=>{
  if(body.operation==='join')return {serverUrl:'wss://test.example',token:'MEMORY-ONLY',canPublish:false,speakerSeat:null};
  if(body.operation==='pulse')return new Promise(resolve=>{confirmPulse=()=>{data.rooms[0].mySeat={mine:true,requestId:body.input.requestId};resolve();};});
 }});
 await app.root.GDAP_VOICE_ROOMS.load();
 const joining=app.find('Gabung ruang').events.click();
 await new Promise(setImmediate);
 assert.equal(app.calls.some(call=>call.operation==='messages'),false);
 assert.equal(typeof confirmPulse,'function');
 confirmPulse();
 await joining;await new Promise(setImmediate);
 assert(app.calls.some(call=>call.operation==='messages'));
});
test('camera video is embedded in its chair and highlights the active speaker',async()=>{
 const app=fixture({approvedSeat:2,chairs:[{seat:2,subject:listenerId,name:'Rina'}]});
 app.data.rooms[0].participants=[{identity:listenerId,name:'Rina',connected:true,speakerSeat:2}];
 await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();await new Promise(setImmediate);
 const track={kind:'video',sid:'video1',attach:()=>new Element('video'),detach:()=>[]};app.rooms[0].events.track(track,{}, {identity:listenerId});
 app.rooms[0].events.speakers([{identity:listenerId}]);
 const chair=app.doc.getElementById('vr-chair-'+id+'-2');
 assert(chair.children.some(child=>child.className==='vr-video-tile'));
 assert(app.find('Sedang berbicara'));
 const zoom=app.find('Perbesar');zoom.events.click();assert.equal(zoom.textContent,'Perkecil');
});
test('active room chat is grouped with its speaking chairs in one room card',async()=>{
 const app=fixture();await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();await new Promise(setImmediate);
 const roomCard=app.elements.get('vrRoomList').children.find(element=>element.className==='vr-card');
 const roomLayout=roomCard.children.find(element=>element.className==='vr-community-live');
 assert(roomLayout.children.some(element=>element.className==='vr-chairs'));
 assert(roomLayout.children.some(element=>element.id==='vrChat'));
 assert(roomLayout.children.findIndex(element=>element.className==='vr-chairs')<roomLayout.children.findIndex(element=>element.id==='vrChat'));
 assert(!app.elements.get('vrActivePanel').children.some(element=>element.id==='vrChat'));
});
test('room creator submits the selected camera layout',async()=>{
 const app=fixture();app.elements.get('vrTitle').value='Grid Room';app.elements.get('vrLayout').value='grid';
 await app.root.GDAP_VOICE_ROOMS.load();
 await app.elements.get('vrCreateForm').events.submit({preventDefault(){}});
 assert.equal(app.calls.find(call=>call.operation==='create').input.layout,'grid');
});
test('room creator defaults to open access and does not submit a hidden password',async()=>{
 const app=fixture();app.elements.get('vrTitle').value='Default Room';app.elements.get('vrPassword').value='stale password that must not be sent';
 await app.root.GDAP_VOICE_ROOMS.load();
 await app.elements.get('vrCreateForm').events.submit({preventDefault(){}});
 const input=app.calls.find(call=>call.operation==='create').input;
 assert.equal(input.password,undefined);assert.equal(app.elements.get('vrPasswordField').hidden,true);
});
test('room creator selects password access and submits the required password',async()=>{
 const app=fixture();await app.root.GDAP_VOICE_ROOMS.load();
 await app.elements.get('vrCreate').events.click();
 app.elements.get('vrTitle').value='Protected Room';app.elements.get('vrAccessMode').value='password';
 app.elements.get('vrAccessMode').events.change();app.elements.get('vrPassword').value='x'.repeat(1000);
 assert.equal(app.elements.get('vrPasswordField').hidden,false);assert.equal(app.elements.get('vrPassword').required,true);
 await app.elements.get('vrCreateForm').events.submit({preventDefault(){}});
 assert.equal(app.calls.find(call=>call.operation==='create').input.password,'x'.repeat(1000));
});
test('Voice Room create button opens the form with both access options',async()=>{
 const markup=await fs.readFile(new URL('../app-source/Komando.html',import.meta.url),'utf8');
 assert.match(markup,/<option value="open" selected>Tanpa sandi/);
 assert.match(markup,/<option value="password">Pakai sandi/);
 const app=fixture({ready:false});await app.root.GDAP_VOICE_ROOMS.load();
 assert.equal(app.elements.get('vrCreate').hidden,false);await app.elements.get('vrCreate').events.click();
 assert.equal(app.elements.get('vrCreateForm').hidden,false);assert.equal(app.elements.get('vrAccessMode').value,'open');assert.equal(app.elements.get('vrPasswordField').hidden,true);
 app.elements.get('vrAccessMode').value='password';app.elements.get('vrAccessMode').events.change();
 assert.equal(app.elements.get('vrPasswordField').hidden,false);
 app.elements.get('vrAccessMode').value='password';app.elements.get('vrAccessMode').events.change();
 assert.equal(app.elements.get('vrAccessMode').value,'password');assert.equal(app.elements.get('vrPasswordField').hidden,false);
});
test('visible access choices switch between direct join and required room password',async()=>{
 const app=fixture();await app.root.GDAP_VOICE_ROOMS.load();await app.elements.get('vrCreate').events.click();
 app.elements.get('vrAccessMode').value='password';app.elements.get('vrAccessMode').events.change();
 assert.equal(app.elements.get('vrAccessMode').value,'password');assert.equal(app.elements.get('vrPasswordField').hidden,false);assert.equal(app.elements.get('vrPassword').required,true);
 app.elements.get('vrAccessMode').value='open';app.elements.get('vrAccessMode').events.change();
 assert.equal(app.elements.get('vrAccessMode').value,'open');assert.equal(app.elements.get('vrPasswordField').hidden,true);assert.equal(app.elements.get('vrPassword').required,false);
});
test('room creation choices remain visible while context capability and media readiness are unavailable',async()=>{
 const app=fixture({canCreate:false,ready:false});await app.root.GDAP_VOICE_ROOMS.load();
 assert.equal(app.elements.get('vrCreate').hidden,false);await app.elements.get('vrCreate').events.click();assert.equal(app.elements.get('vrCreateForm').hidden,false);
 app.elements.get('vrTitle').value='Protected Room';app.elements.get('vrAccessMode').value='password';app.elements.get('vrAccessMode').events.change();app.elements.get('vrPassword').value='room secret';
 await app.elements.get('vrCreateForm').events.submit({preventDefault(){}});
 assert.equal(app.calls.find(call=>call.operation==='create').input.password,'room secret');
});
test('a late-loaded voice room script still wires the create button',async()=>{
 const app=fixture({readyState:'complete'});await app.root.GDAP_VOICE_ROOMS.load();
 await app.elements.get('vrCreate').events.click();
 assert.equal(app.elements.get('vrCreateForm').hidden,false);
});
test('password-protected room asks for a password before sending a join request',async()=>{
 const app=fixture({passwordProtected:true});await app.root.GDAP_VOICE_ROOMS.load();
 await app.find('Masukkan sandi').events.click();
 const input=app.doc.getElementById('vrRoomPassword-'+id);input.value='x'.repeat(1000);
 await app.doc.getElementById('vrRoomList').children[0].children.find(element=>element.className==='vr-password-form').events.submit({preventDefault(){}});
 assert.equal(app.calls.find(call=>call.operation==='join').input.password,'x'.repeat(1000));
 assert.equal(input.value,'');
});
test('Android verifies room password before handing the session to the native audio service',async()=>{
 const app=fixture({native:true,passwordProtected:true});await app.root.GDAP_VOICE_ROOMS.load();
 await app.find('Masukkan sandi').events.click();
 const form=app.doc.getElementById('vrRoomList').children[0].children.find(element=>element.className==='vr-password-form');
 form.children[0].children[1].value='correct room password';
 await form.events.submit({preventDefault(){}});await new Promise(setImmediate);
 assert.equal(app.calls.find(call=>call.operation==='authorizeJoin').input.password,'correct room password');
 assert(!app.calls.some(call=>call.operation==='join'));
 assert.match(app.root.location.href,/^gdapmigration:\/\/voice-room\/join\?/);assert.doesNotMatch(app.root.location.href,/correct room password/);assert.equal(app.rooms.length,0);
});
test('a native join failure keeps the password form available for retry',async()=>{
 const app=fixture({native:true,passwordProtected:true});await app.root.GDAP_VOICE_ROOMS.load();await app.find('Masukkan sandi').events.click();
 app.doc.getElementById('vrRoomPassword-'+id).value='correct room password';
 await app.doc.getElementById('vrRoomList').children[0].children.find(element=>element.className==='vr-password-form').events.submit({preventDefault(){}});await new Promise(setImmediate);
 const join=app.calls.find(call=>call.operation==='authorizeJoin');
 app.root.GDAP_VOICE_ROOMS.nativeState({id,requestId:join.input.requestId,state:'ended',message:'Sambungan audio terputus.'});
 assert(app.doc.getElementById('vrRoomPassword-'+id));
 const retryForm=app.doc.getElementById('vrRoomList').children[0].children.find(element=>element.className==='vr-password-form');assert(retryForm);
 retryForm.children[0].children[1].value='correct room password';await retryForm.events.submit({preventDefault(){}});await new Promise(setImmediate);
 assert.equal(app.calls.filter(call=>call.operation==='authorizeJoin').length,2);
});
test('password entry survives room-list refreshes without being submitted early',async()=>{
 const app=fixture({passwordProtected:true});await app.root.GDAP_VOICE_ROOMS.load();await app.find('Masukkan sandi').events.click();
 app.doc.getElementById('vrRoomPassword-'+id).value='sample-room-password';
 await app.root.GDAP_VOICE_ROOMS.load();
 assert.equal(app.doc.getElementById('vrRoomPassword-'+id).value,'sample-room-password');
 assert(!app.calls.some(call=>call.operation==='join'));
});
test('active room count and stacked initials preview appear before joining with full participant controls available',async()=>{
 const app=fixture();
 app.data.rooms[0].participants=Array.from({length:7},(_,index)=>({subject:listenerId,name:'Anggota '+(index+1),connected:true}));
 await app.root.GDAP_VOICE_ROOMS.load();
 assert.equal(app.elements.get('communicationRoomCount').textContent,'1');
 assert.equal(app.elements.get('communicationRoomSummary').textContent,'1 grup aktif');
 assert(app.find('7 orang di ruang'));
 assert(app.find('AN'));
 assert(app.find('+2'));
 assert(app.find('Kelola peserta'));
 assert(app.findLabel('Keluarkan Anggota 7'));
});
test('room count preloads while Communication Center is not visible',async()=>{
 const app=fixture();app.doc.hidden=true;
 await app.root.GDAP_VOICE_ROOMS.refreshMenuCount();
 assert.equal(app.elements.get('communicationRoomCount').textContent,'1');
 assert.equal(app.elements.get('communicationRoomSummary').textContent,'1 grup aktif');
});
function fixture({native=false,handle,microphone,camera,requests=[],approvedSeat=null,chairs=[],passwordProtected=false,canCreate=true,ready=true,readyState='loading'}={}){
 let session='a'.repeat(64),counter=0;
 const ids=['komandoView','communicationRoomCount','communicationRoomSummary','vrRoomList','vrActivePanel','vrCreate','vrCreatePassword','vrRefresh','vrCreateForm','vrMembers','vrTitle','vrCapacity','vrLayout','vrAccessMode','vrPasswordField','vrPassword','vrCreateSubmit','vrStatus','vrAudio','vrActiveName','vrActiveState','vrMute','vrSound','vrLeave','vrCreateCancel'];
 const elements=new Map(ids.map(value=>[value,new Element(value)])),events={},calls=[],timers=[],rooms=[],accessChoices=['open','password'].map((value,index)=>({value,checked:index===0,events:{},addEventListener(name,fn){this.events[name]=fn;}}));
 elements.get('vrCreateForm').hidden=true;elements.get('vrCreate').hidden=true;elements.get('vrCreatePassword').hidden=true;
 elements.get('vrCapacity').value='5';elements.get('vrLayout').value='spotlight';elements.get('vrAccessMode').value='open';elements.get('vrPasswordField').hidden=true;
 const data={me:requestId,ready,canCreate,contacts:[],rooms:[{id,title:'<b>Room literal</b>',capacity:50,speakerSeats:5,layout:'spotlight',passwordProtected,canClose:true,owner:true,participants:[],chairs,requests,mySeat:null,approvedSeat}]};
 class Room{
  constructor(){this.events={};this.mic=[];this.cameras=[];this.localParticipant={setMicrophoneEnabled:async enabled=>{this.mic.push(enabled);const result=await microphone?.(enabled);return enabled&&result!==false?{kind:'audio'}:undefined;},setCameraEnabled:async enabled=>{this.cameras.push(enabled);return await camera?.(enabled);},audioTrackPublications:new Map(),trackPublications:new Map()};rooms.push(this);}
  on(name,fn){this.events[name]=fn;return this;}
  async connect(){}
  async startAudio(){}
  async disconnect(){this.stopped=true;}
 }
 const scan=e=>[e,...e.children.flatMap(scan)];
 const doc={hidden:false,readyState,getElementById:value=>elements.get(value)||[...elements.values()].flatMap(scan).find(e=>e.id===value),querySelectorAll:selector=>selector==='input[name="vrAccessChoice"]'?accessChoices:[],createElement:value=>new Element(value),addEventListener:(name,fn)=>events[name]=fn,head:new Element()};
 const root={
  document:doc,location:{href:''},GDAP_CONFIG:{rpcUrl:'https://api.example/gdap-compatible'},
  localStorage:{getItem:()=>session},crypto:{randomUUID:()=>[requestId,listenerId,id][counter++%3],subtle:webcrypto.subtle},TextEncoder,
  setTimeout:(fn,delay)=>{timers.push({fn,delay});return timers.length;},clearTimeout(){},confirm:()=>true,
  addEventListener:(name,fn)=>events[name]=fn,
  LivekitClient:{Room,RoomEvent:{TrackSubscribed:'track',TrackUnsubscribed:'untrack',TrackMuted:'muted',TrackUnmuted:'unmuted',ActiveSpeakersChanged:'speakers',AudioPlaybackStatusChanged:'playback',Disconnected:'disconnected',Reconnecting:'reconnecting',Reconnected:'reconnected'},Track:{Kind:{Audio:'audio',Video:'video'}}},
  fetch:async(url,options)=>{
   const body=JSON.parse(options.body);calls.push(body);
   const override=await handle?.(body,data);
   if(override instanceof Response)return override;
   if(override!==undefined)return Response.json({ok:true,data:override});
   let result=data;
   if(body.operation==='join'){
    data.rooms[0].mySeat={mine:true,requestId:body.input.requestId};
    result={serverUrl:'wss://test.example',token:'MEMORY-ONLY',canPublish:!!data.rooms[0].approvedSeat,speakerSeat:data.rooms[0].approvedSeat||null};
   }else if(body.operation==='messages')result={messages:[],hasMore:false};
   else if(body.operation==='claimSeat'||body.operation==='dropSeat'){data.rooms[0].mySeat=null;data.rooms[0].approvedSeat=body.operation==='claimSeat'?body.input.seat:null;data.rooms[0].chairs=data.rooms[0].approvedSeat?[{seat:body.input.seat,subject:requestId,name:'Anggota'}]:[];}
   return Response.json({ok:true,data:result});
  }
 };
 if(native)root.GDAP_ANDROID_APP={applicationId:'id.gdap.woabsensi.dev',capabilities:{voiceRoomSessionOwner:1,directRoomChairs:1}};
 vm.runInNewContext(source,{window:root,AbortSignal,console,Set,Number,JSON});
 if(readyState==='loading')events.DOMContentLoaded();
 const all=element=>[element,...element.children.flatMap(all)];
 return {root,doc,events,elements,calls,rooms,data,timers,accessChoices,setSession:value=>session=value,find:text=>[...elements.values()].flatMap(all).find(element=>element.textContent===text),findLabel:label=>[...elements.values()].flatMap(all).find(element=>element.attributes?.['aria-label']===label)};
}

test('locked chairs remain visible but disabled, and moderators can unlock them',async()=>{
 const app=fixture({handle:(body,data)=>{if(body.operation==='list')data.rooms[0].lockedSeats=[2];if(body.operation==='lockSeat')data.rooms[0].lockedSeats=body.input.locked?[2]:[];}});
 await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();await new Promise(setImmediate);assert.equal(app.findLabel('Naik ke kursi 2').disabled,true);assert(app.find('Terkunci'));
 await app.findLabel('Naik ke kursi 2').events.click();assert(!app.calls.some(c=>c.operation==='claimSeat'));
 await app.findLabel('Buka kunci kursi 2').events.click();assert.equal(app.calls.find(c=>c.operation==='lockSeat').input.locked,false);assert.equal(app.findLabel('Naik ke kursi 2').disabled,false);
});
test('regular and blocked participants do not receive owner controls or an enabled join button',async()=>{
 const app=fixture({handle:(body,data)=>{data.rooms[0].owner=false;data.rooms[0].canClose=false;data.rooms[0].blocked=true;data.rooms[0].lockedSeats=[2];data.rooms[0].participants=[{subject:listenerId,name:'Rina',connected:true}];}});
 await app.root.GDAP_VOICE_ROOMS.load();assert.equal(app.find('Akses ruang dibatasi').disabled,true);assert.equal(app.find('Serahkan ruang'),undefined);assert.equal(app.findLabel('Keluarkan Rina'),undefined);assert.equal(app.findLabel('Buka kunci kursi 2'),undefined);
 await app.find('Akses ruang dibatasi').events.click();assert(!app.calls.some(c=>c.operation==='join'));
});
test('kick confirms the named participant and can be cancelled without a request',async()=>{
 const app=fixture({handle:(body,data)=>{data.rooms[0].ownerSubject=requestId;data.rooms[0].participants=[{subject:requestId,name:'Saya',connected:true},{subject:listenerId,name:'Rina',connected:true}];}});
 await app.root.GDAP_VOICE_ROOMS.load();assert.equal(app.findLabel('Keluarkan Saya'),undefined);app.root.confirm=()=>false;await app.findLabel('Keluarkan Rina').events.click();assert(!app.calls.some(c=>c.operation==='kick'));
 app.root.confirm=()=>true;await app.findLabel('Keluarkan Rina').events.click();assert.equal(app.calls.find(c=>c.operation==='kick').input.subject,listenerId);
});
test('owner transfer retries reuse their receipt and remove old owner controls on success',async()=>{
 let attempts=0;const app=fixture({handle:(body,data)=>{data.rooms[0].participants=[{subject:listenerId,name:'Rina',connected:true}];if(body.operation==='transferOwner'){if(++attempts===1)return Response.json({ok:false,error:{message:'Network'}},{status:503});data.rooms[0].owner=false;data.rooms[0].canClose=false;}}});
 await app.root.GDAP_VOICE_ROOMS.load();app.findLabel('Pemilik baru <b>Room literal</b>').value=listenerId;await app.find('Serahkan ruang').events.click();
 app.findLabel('Pemilik baru <b>Room literal</b>').value=listenerId;await app.find('Serahkan ruang').events.click();const requests=app.calls.filter(c=>c.operation==='transferOwner');assert.equal(requests[0].input.requestId,requests[1].input.requestId);assert.equal(app.find('Serahkan ruang'),undefined);assert.equal(app.find('Atur kursi'),undefined);
});
test('chat deletion serves a tombstone and clears older cached history when moderation revision changes',async()=>{
 let revision='0';const msg=(id,body,deleted=false)=>({id,body,deleted,name:'Rina',createdAt:'2026-12-02T16:00:00Z'});
 const app=fixture({handle:body=>{if(body.operation==='messages')return {messages:body.input.before==='0'?[msg('100','Recent message')]:[msg('1','Old message')],hasMore:body.input.before==='0',revision,canModerate:true};}});
 await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();await new Promise(setImmediate);await app.doc.getElementById('vrChatMore').events.click();assert(app.find('Old message'));
 revision='1';await app.timers.filter(t=>t.delay===4000).at(-1).fn();assert.equal(app.find('Old message'),undefined);assert(app.find('Recent message'));assert.equal(app.doc.getElementById('vrChatMore').hidden,false);
});
test('deleted messages never expose original body and only authorized chat users see deletion controls',async()=>{
 const app=fixture({handle:body=>body.operation==='messages'?{messages:[{id:'1',body:'Secret original',deleted:true,name:'Rina',createdAt:'2026-12-02T16:00:00Z'},{id:'2',body:'Visible',name:'Rina',createdAt:'2026-12-02T16:00:00Z'}],revision:'1',canModerate:false,hasMore:false}:undefined});
 await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();await new Promise(setImmediate);assert.equal(app.find('Secret original'),undefined);assert(app.find('Pesan dihapus oleh pengelola.'));assert.equal(app.findLabel('Hapus pesan 2'),undefined);
});
test('authorized chat deletion confirms and sends the exact room/message before replacing its body',async()=>{
 let deleted=false;const app=fixture({handle:(body,data)=>{if(body.operation==='messages')return {messages:[{id:'1',body:deleted?'Pesan dihapus oleh pengelola.':'Message to remove',deleted,name:'Rina',createdAt:'2026-12-02T16:00:00Z'}],revision:deleted?'1':'0',canModerate:true,hasMore:false};if(body.operation==='deleteMessage')deleted=true;}});
 await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();await new Promise(setImmediate);await app.findLabel('Hapus pesan 1').events.click();await new Promise(setImmediate);
 assert.deepEqual(JSON.parse(JSON.stringify(app.calls.find(c=>c.operation==='deleteMessage').input)),{roomId:id,messageId:'1'});assert.equal(app.find('Message to remove'),undefined);assert(app.find('Pesan dihapus oleh pengelola.'));assert.equal(app.findLabel('Hapus pesan 1'),undefined);
});
test('transfer removes old owner chat deletion controls immediately before the next poll',async()=>{
 let transferred=false;const app=fixture({handle:(body,data)=>{data.rooms[0].participants=[{subject:listenerId,name:'Rina',connected:true}];if(body.operation==='messages')return {messages:[{id:'1',body:'Test message',name:'Rina',createdAt:'2026-12-02T16:00:00Z'}],revision:'0',canModerate:!transferred,hasMore:false};if(body.operation==='transferOwner'){transferred=true;data.rooms[0].owner=false;data.rooms[0].canClose=false;}}});
 await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();await new Promise(setImmediate);assert(app.findLabel('Hapus pesan 1'));app.findLabel('Pemilik baru <b>Room literal</b>').value=listenerId;await app.find('Serahkan ruang').events.click();assert.equal(app.findLabel('Hapus pesan 1'),undefined);
});

test('Voice Room hides chairs before joining and reveals them after joining',async()=>{
 const app=fixture({chairs:[{seat:2,subject:listenerId,name:'Rina'}]});
 app.data.rooms[0].participants=[{subject:listenerId,identity:listenerId,name:'Rina',connected:true,speakerSeat:2}];
 await app.root.GDAP_VOICE_ROOMS.load();
 assert.equal(app.find('Kursi 1'),undefined);
 assert.equal(app.find('Kursi 2'),undefined);
 assert.equal(app.find('1 peserta · 5 kursi'),undefined);
 assert(app.find('Hadir'));
 assert.equal(app.find('Atur kursi'),undefined);
 await app.find('Gabung ruang').events.click();await new Promise(setImmediate);
 assert(app.find('Kursi 1'));
 assert(app.find('Kursi 5'));
 assert(app.find('Kosong · tekan untuk naik'));
 assert(app.find('Rina'));
 assert(app.find('Kursi 2'));
 assert(app.find('1 peserta · 5 kursi'));
 assert.equal(app.rooms.length,1);
});

test('joining one community hides other rooms and leaving restores the room list',async()=>{
 const app=fixture({handle:(body,data)=>{if(body.operation==='leave')data.rooms[0].mySeat=null;}});
 app.data.rooms.push({...app.data.rooms[0],id:secondRoomId,title:'Second community',participants:[],chairs:[],requests:[],mySeat:null});
 await app.root.GDAP_VOICE_ROOMS.load();
 const list=app.elements.get('vrRoomList');
 assert.equal(list.children.length,2);
 assert.equal(app.find('Kursi 1'),undefined);
 await app.find('Gabung ruang').events.click();await new Promise(setImmediate);
 assert.equal(list.children.length,1);
 assert.equal(list.children[0].children[0].children[0].textContent,'<b>Room literal</b>');
 assert(app.find('Kursi 1'));
 await app.elements.get('vrLeave').events.click();
 assert.equal(list.children.length,2);
 assert.equal(app.find('Kursi 1'),undefined);
});

test('listeners join muted and click an empty chair without requesting approval',async()=>{
 const app=fixture();await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();await new Promise(setImmediate);
 assert.equal(app.elements.get('vrMute').disabled,true);assert.deepEqual(app.rooms[0].mic,[]);assert.equal(app.find('Minta kursi bicara'),undefined);
 await app.findLabel('Naik ke kursi 2').events.click();
 const claim=app.calls.find(call=>call.operation==='claimSeat');assert.equal(claim.input.seat,2);
 const joins=app.calls.filter(call=>call.operation==='join');assert.equal(joins.length,2);assert.notEqual(joins[0].input.requestId,joins[1].input.requestId);
 assert.equal(app.elements.get('vrMute').disabled,false);assert.deepEqual(app.rooms[1].mic,[]);
});

test('approved speaker can activate and mute the microphone with the Voice Room control',async()=>{
 const app=fixture({approvedSeat:2,chairs:[{seat:2,subject:requestId,name:'Anggota'}]});
 await app.root.GDAP_VOICE_ROOMS.load();
 await app.find('Gabung ruang').events.click();await new Promise(setImmediate);
 assert.equal(app.elements.get('vrMute').disabled,false);
 await app.elements.get('vrMute').events.click();
 assert.deepEqual(app.rooms[0].mic,[true]);
 await app.elements.get('vrMute').events.click();
 assert.deepEqual(app.rooms[0].mic,[true,false]);
});

test('Voice Room stays muted when LiveKit fails to publish the microphone track',async()=>{
 const app=fixture({approvedSeat:2,chairs:[{seat:2,subject:requestId,name:'Anggota'}],microphone:async enabled=>enabled?false:undefined});
 await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();await new Promise(setImmediate);
 await app.elements.get('vrMute').events.click();
 assert.deepEqual(app.rooms[0].mic,[true,false]);
 assert.equal(app.elements.get('vrMute').textContent,'Aktifkan mikrofon');
 assert.equal(app.elements.get('vrStatus').textContent,'Mikrofon gagal dipublikasikan. Periksa izin mikrofon dan coba lagi.');
});

test('temporary LiveKit reconnect keeps listeners in the room until the connection recovers',async()=>{
 const app=fixture();await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();await new Promise(setImmediate);
 await app.rooms[0].events.reconnecting();
 assert.equal(app.elements.get('vrStatus').textContent,'Jaringan tidak stabil. Menghubungkan kembali…');
 assert.equal(app.data.rooms[0].mySeat.mine,true);assert(!app.calls.some(call=>call.operation==='leave'));
 app.rooms[0].events.reconnected();
 assert.equal(app.elements.get('vrStatus').textContent,'Koneksi pulih. Mikrofon tetap senyap.');
 assert(!app.calls.some(call=>call.operation==='leave'));
});

test('temporary LiveKit reconnect mutes an active speaker without releasing the room session',async()=>{
 const app=fixture({approvedSeat:2,chairs:[{seat:2,subject:requestId,name:'Anggota'}]});
 await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();await new Promise(setImmediate);
 await app.elements.get('vrMute').events.click();assert.deepEqual(app.rooms[0].mic,[true]);
 await app.rooms[0].events.reconnecting();assert.deepEqual(app.rooms[0].mic,[true,false]);
 assert.equal(app.data.rooms[0].mySeat.mine,true);assert(!app.calls.some(call=>call.operation==='leave'));
 app.rooms[0].events.reconnected();assert.equal(app.elements.get('vrStatus').textContent,'Koneksi pulih. Mikrofon tetap senyap.');
});

test('self drop reconnects as a listener without retaining publisher privileges',async()=>{
 const app=fixture({approvedSeat:2,chairs:[{seat:2,subject:requestId,name:'Anggota'}]});await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();await new Promise(setImmediate);
 await app.find('Turun').events.click();assert(app.calls.some(call=>call.operation==='dropSeat'));assert.equal(app.rooms.length,2);assert(app.rooms[0].stopped);assert.equal(app.elements.get('vrMute').disabled,true);
});

test('occupied chairs are not claimable and moderation remains separate from self drop',async()=>{
 const app=fixture({chairs:[{seat:2,subject:listenerId,name:'Rina'}]});await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();await new Promise(setImmediate);
 assert.equal(app.findLabel('Naik ke kursi 2'),undefined);assert.equal(app.find('Izinkan naik'),undefined);
 await app.find('Turunkan').events.click();assert.equal(app.calls.find(call=>call.operation==='demote').input.subject,listenerId);
});

test('native direct-chair commands reconnect with an explicitly expected fresh reservation',async()=>{
 const app=fixture({native:true});await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();
 app.root.GDAP_VOICE_ROOMS.nativeState({id,requestId,state:'active',muted:true,canPublish:false});
 await app.findLabel('Naik ke kursi 1').events.click();assert.match(app.root.location.href,/take-seat/);assert.match(app.root.location.href,/seat=1/);
 assert(!app.calls.some(call=>call.operation==='claimSeat'));
 app.data.rooms[0].chairs=[{seat:1,subject:requestId,name:'Anggota'}];
 app.root.GDAP_VOICE_ROOMS.nativeState({id,requestId:listenerId,state:'active',muted:true,canPublish:true,speakerSeat:1});
 await app.root.GDAP_VOICE_ROOMS.load();assert.equal(app.elements.get('vrMute').disabled,false);
 await app.find('Turun').events.click();assert.match(app.root.location.href,/drop-seat/);
});

test('hidden page, account change and native suspension stop room audio',async()=>{
 for(const action of ['hidden','account','suspend']){
  const app=fixture({approvedSeat:1});await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();
  if(action==='hidden'){app.doc.hidden=true;app.events.visibilitychange();}
  else if(action==='account'){app.setSession('b'.repeat(64));app.root.GDAP_VOICE_ROOMS.sync();}
  else app.root.GDAP_VOICE_ROOMS.suspend();
  assert(app.rooms[0].stopped);
 }
});

test('late listener credentials after page hides never create a room',async()=>{
 let resolve;
 const app=fixture({handle:body=>body.operation==='join'?new Promise(done=>resolve=done):undefined});
 await app.root.GDAP_VOICE_ROOMS.load();
 const pending=app.find('Gabung ruang').events.click();
 await new Promise(setImmediate);
 app.doc.hidden=true;app.events.visibilitychange();
 resolve({serverUrl:'wss://test.example',token:'LATE',canPublish:false});
 await pending;
 assert.equal(app.rooms.length,0);
});

test('native service alone owns heartbeats across parent/child sessions',async()=>{
 const app=fixture({native:true,handle:body=>body.operation==='pulse'?new Response('{}',{status:403}):undefined});await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();
 app.data.rooms[0].mySeat={mine:false};app.root.GDAP_VOICE_ROOMS.nativeState({id,requestId,state:'active',muted:true,canPublish:false});await app.root.GDAP_VOICE_ROOMS.load();
 assert.equal(app.elements.get('vrActivePanel').hidden,false);assert(!app.calls.some(call=>call.operation==='pulse'||call.operation==='leave'));
 app.root.GDAP_VOICE_ROOMS.nativeState({id,requestId:listenerId,state:'ended'});assert.equal(app.elements.get('vrActivePanel').hidden,false);
 app.root.GDAP_VOICE_ROOMS.nativeState({id,requestId,state:'ended'});assert.equal(app.elements.get('vrActivePanel').hidden,true);
});

test('native chair failure after backgrounding clears pending controls even without a connecting callback',async()=>{
 const app=fixture({native:true});await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();
 app.root.GDAP_VOICE_ROOMS.nativeState({id,requestId,state:'active',muted:true,canPublish:false});
 await app.findLabel('Naik ke kursi 1').events.click();app.root.GDAP_VOICE_ROOMS.suspend();
 app.root.GDAP_VOICE_ROOMS.nativeState({id,requestId:listenerId,state:'ended',message:'Perubahan kursi gagal'});
 assert.equal(app.elements.get('vrActivePanel').hidden,true);await app.root.GDAP_VOICE_ROOMS.load();assert.equal(app.find('Gabung ruang').disabled,false);
});

test('older APK without explicit native-room capability uses web audio',async()=>{
 const app=fixture();app.root.GDAP_ANDROID_APP={applicationId:'id.gdap.woabsensi.dev',versionCode:29};
 await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();
 assert.equal(app.rooms.length,1);assert(app.calls.some(call=>call.operation==='join'));
 assert.doesNotMatch(app.root.location.href,/voice-room\/join/);
});

test('a failed display refresh never releases the separately owned native audio session',async()=>{
 let fail=false;
 const app=fixture({native:true,handle:()=>fail?new Response('{}',{status:503}):undefined});
 await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();
 app.root.GDAP_VOICE_ROOMS.nativeState({id,requestId,state:'active',muted:true,canPublish:false});
 fail=true;await app.root.GDAP_VOICE_ROOMS.load();
 assert.equal(app.elements.get('vrActivePanel').hidden,false);
 assert.doesNotMatch(app.root.location.href,/voice-room\/leave/);
});

test('demote and reseat immediately revoke the old provider identity and retain failed cleanup for retry',async()=>{
 for(const operation of ['demote','claimSeat','dropSeat'])for(const success of [true,false]) {
  const calls=[],removed=[];
  const handler=createRoomHandler({cryptoImpl:webcrypto,origins:['https://app.example'],rpcImpl:async(method,args)=>{
   calls.push({method,args});
   if(method==='gdap_voice_room_cleanup_claim')return {credentials,jobs:[{id:listenerId,room:id,identity:listenerId,lease:requestId}]};
   return {};
  },fetchImpl:async(url,options)=>{removed.push({url,body:JSON.parse(options.body)});return Response.json({}, {status:success?200:503});}});
  const input=operation==='demote'?{roomId:id,subject:listenerId}:operation==='claimSeat'?{roomId:id,requestId,seat:1}:{roomId:id,requestId};
  assert.equal((await handler(edgeRequest(operation,input))).status,200);
  assert.equal(removed[0].body.identity,listenerId);assert.equal(removed[0].body.room,id);
  assert.equal(typeof removed[0].body.revoke_token_ts,'number');
  assert.equal(calls.find(call=>call.method==='gdap_voice_room_cleanup_finish').args.success_input,success);
 }
});
