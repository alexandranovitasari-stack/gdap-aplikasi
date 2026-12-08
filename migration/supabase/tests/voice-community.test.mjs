import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {createRoomHandler,roomToken} from '../functions/gdap-voice-rooms/handler.mjs';

const id='11111111-1111-4111-8111-111111111111';
const requestId='22222222-2222-4222-8222-222222222222';
const listenerId='33333333-3333-4333-8333-333333333333';
const styles=await fs.readFile(new URL('../web/voice-rooms.css',import.meta.url),'utf8');
const credentials={serverUrl:'wss://gdap-team-dev-enwiygsx.livekit.cloud',apiKey:'APISYNTHETIC123',apiSecret:'SYNTHETIC-PRIVATE-SECRET-123456'};
const edgeRequest=(operation,input,origin='https://app.example')=>new Request('https://edge.example',{
 method:'POST',
 headers:{Origin:origin,Authorization:'Bearer '+'a'.repeat(64)},
 body:JSON.stringify({operation,input})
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

const source=await fs.readFile(new URL('../web/voice-rooms.js',import.meta.url),'utf8');
class Element{
 constructor(tag='div'){this.tag=tag;this.children=[];this.events={};this.dataset={};this.className='';this.value='';this.hidden=false;this.scrollTop=0;this.style={};const toggled=new Set();this.classList={contains:()=>true,add(){},remove(){},toggle:name=>{if(toggled.has(name)){toggled.delete(name);return false;}toggled.add(name);return true;}};}
 append(...items){for(const item of items){if(item.parentElement){const index=item.parentElement.children.indexOf(item);if(index>=0)item.parentElement.children.splice(index,1);}this.children.push(item);item.parentElement=this;}}
 prepend(...items){for(let index=items.length-1;index>=0;index--){const item=items[index];if(item.parentElement){const previous=item.parentElement.children.indexOf(item);if(previous>=0)item.parentElement.children.splice(previous,1);}this.children.unshift(item);item.parentElement=this;}}
 replaceChildren(...items){for(const child of this.children)if(child.parentElement===this)child.parentElement=null;this.children=[];this.append(...items);}
 addEventListener(name,fn){this.events[name]=fn;}
 setAttribute(name,value){this.attributes??={};this.attributes[name]=value;}
 reset(){this.value='';}
 focus(){}
 setPointerCapture(){}
 scrollIntoView(){}
 remove(){if(this.parentElement){const index=this.parentElement.children.indexOf(this);if(index>=0)this.parentElement.children.splice(index,1);this.parentElement=null;}this.removed=true;}
 querySelectorAll(){return [];}
 querySelector(selector){return selector==='.communication-center-back'?this.backButton||null:null;}
 closest(selector){return selector==='.communication-center-grid'&&this.parentElement?.className==='communication-center-grid'?this.parentElement:null;}
 set innerHTML(_){assert.fail('Untrusted room data must not be assigned as HTML');}
}

test('camera remains off on join and listeners cannot enable it',async()=>{
 const app=fixture();await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();
 assert.deepEqual(app.rooms[0].cameras,[]);assert.equal(app.doc.getElementById('vrCamera').hidden,true);assert.equal(app.doc.getElementById('vrMute').hidden,true);
 await app.doc.getElementById('vrCamera').events.click();assert.deepEqual(app.rooms[0].cameras,[]);
});
test('speaker camera starts only on explicit click and can be switched off',async()=>{
 const app=fixture({approvedSeat:2});await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();
 assert.deepEqual(app.rooms[0].cameras,[]);assert.equal(app.doc.getElementById('vrCamera').hidden,false);assert.equal(app.doc.getElementById('vrMute').hidden,false);await app.doc.getElementById('vrCamera').events.click();assert.deepEqual(app.rooms[0].cameras,[true]);
 assert.equal(app.doc.getElementById('vrCamera').attributes['aria-pressed'],'true');await app.doc.getElementById('vrCamera').events.click();assert.deepEqual(app.rooms[0].cameras,[true,false]);
});
test('late camera permission after hiding the page immediately disables capture',async()=>{
 let resolve;const app=fixture({approvedSeat:2,camera:enabled=>enabled?new Promise(r=>resolve=r):undefined});await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();
 const pending=app.doc.getElementById('vrCamera').events.click();app.doc.hidden=true;app.events.visibilitychange();resolve();await pending;assert(app.rooms[0].cameras.includes(false));assert(app.rooms[0].stopped);
});
test('chat send retries reuse a request ID and preserve literal text on failure',async()=>{
 let sends=0;const app=fixture({handle:body=>{if(body.operation==='sendMessage'){if(++sends===1)return Response.json({ok:false,error:{message:'Gangguan koneksi'}},{status:503});return {id:'1',name:'<b>Dea</b>',body:body.input.body,mine:true,createdAt:'2026-12-02T15:00:00Z'};}}});
 await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();const input=app.doc.getElementById('vrChatInput');input.value='<img src=x onerror=alert(1)>';
 await app.doc.getElementById('vrChatForm').events.submit({preventDefault(){}});assert.equal(input.value,'<img src=x onerror=alert(1)>');
 await app.doc.getElementById('vrChatForm').events.submit({preventDefault(){}});const sent=app.calls.filter(c=>c.operation==='sendMessage');assert.equal(sent[0].input.clientId,sent[1].input.clientId);assert.equal(input.value,'');assert(app.find('<img src=x onerror=alert(1)>'));assert(app.find('<b>Dea</b>'));
});
test('native chat uses its published reservation ID without taking over heartbeats',async()=>{
 const app=fixture({native:true});await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();app.root.GDAP_VOICE_ROOMS.nativeState({id,requestId,title:'Room',state:'active',canPublish:false,muted:true});
 await new Promise(setImmediate);assert(app.calls.some(c=>c.operation==='messages'&&c.input.requestId===requestId));assert(!app.calls.some(c=>c.operation==='pulse'));assert.equal(app.doc.getElementById('vrNativeVideo').hidden,true);assert.equal(app.doc.getElementById('vrMute').hidden,true);
});
test('native microphone and camera controls appear only after receiving a speaking chair',async()=>{
 const app=fixture({native:true});await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();app.root.GDAP_VOICE_ROOMS.nativeState({id,requestId,title:'Room',state:'active',canPublish:true,speakerSeat:2,muted:true});
 assert.equal(app.doc.getElementById('vrNativeVideo').hidden,false);assert.equal(app.doc.getElementById('vrMute').hidden,false);
});
test('subscribed video stays inside its speaker chair and chat sits below the chairs',async()=>{
 const app=fixture({chairs:[{seat:2,subject:listenerId,name:'Rina'}]});app.data.rooms[0].participants=[{identity:listenerId,speakerSeat:2,name:'Rina',connected:true}];await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();
 const track={kind:'video',sid:'video1',attach:()=>new Element('video'),detach:()=>[]};app.rooms[0].events.track(track,{}, {identity:listenerId});
 const slot=app.doc.getElementById('vrSeatSlot-'+id+'-2'),chair=slot.children[0],tile=chair.children[0];assert.equal(tile.className,'vr-video-tile');assert.equal(tile.children[0].style.transform,'none');assert.equal(tile.children[0].style.webkitTransform,'none');const zoom=app.find('Perbesar');app.rooms[0].events.speakers([{identity:listenerId}]);assert(app.find('Berbicara'));assert.equal(zoom.textContent,'Perbesar');zoom.events.click();assert.equal(zoom.textContent,'Perkecil');app.rooms[0].events.speakers([]);assert(app.find('Hadir'));assert.equal(zoom.textContent,'Perkecil');zoom.events.click();assert.equal(zoom.textContent,'Perbesar');
 const roomCard=app.doc.getElementById('vrRoomList').children[0],grid=roomCard.children.find(child=>child.className==='vr-chairs'),chat=app.doc.getElementById('vrChat');assert.equal(app.doc.getElementById('vrActivePanel').parentElement,roomCard);assert.equal(chat.parentElement,roomCard);assert(roomCard.children.indexOf(chat)>roomCard.children.indexOf(grid));
});
test('camera height stays fixed unless the viewer explicitly expands it and is not mirrored by CSS',()=>{assert.match(styles,/#voiceRoomWorkspace \.vr-video-tile video\{height:96px;min-height:96px;max-height:96px;flex:none;transition:none;transform:none!important;-webkit-transform:none!important\}/);assert.match(styles,/#voiceRoomWorkspace \.vr-video-expanded video\{height:clamp\(180px,30vw,300px\)/);});
test('Voice Room shows at most four chairs in each row',()=>{assert.match(styles,/#voiceRoomWorkspace \.vr-chairs\{display:grid;grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);});
test('Communication Center loads only the feature selected from its menu',()=>{
 const app=fixture(),loaded=[];app.root.GDAP_COMMAND={load:()=>loaded.push('announcements')};
 app.menuButtons.find(button=>button.dataset.panelTarget==='announcementWorkspace').events.click();
 assert.deepEqual(loaded,['announcements']);assert.equal(app.elements.get('announcementWorkspace').hidden,false);assert.equal(app.menuGrid.hidden,true);
});
test('Communication Center choices use a single full-width column',()=>{
 assert.match(styles,/\.communication-center-grid\{display:grid;grid-template-columns:1fr;gap:\.75rem\}/);
 assert.doesNotMatch(styles,/\.communication-center-grid\{[^}]*grid-template-columns:repeat\(2/);
});
function fixture({native=false,handle,microphone,camera,requests=[],approvedSeat=null,chairs=[],otherRooms=[]}={}){
 let session='a'.repeat(64),counter=0;
 const ids=['komandoView','vrRoomList','vrActivePanel','voiceRoomWorkspace','voiceRoomCount','vrCreate','vrRefresh','vrCreateForm','vrMembers','vrTitle','vrCapacity','vrCreateSubmit','vrStatus','vrAudio','vrActiveName','vrActiveState','vrMute','vrSound','vrLeave','vrCreateCancel'];
 const elements=new Map(ids.map(value=>[value,new Element(value)])),events={},calls=[],timers=[],rooms=[];
 const menuGrid=new Element('div');menuGrid.className='communication-center-grid';
 const menuButtons=['voiceWorkspace','voiceRoomWorkspace','announcementWorkspace','walkieWorkspace'].map(panelId=>{const button=new Element('button');button.dataset.panelTarget=panelId;menuGrid.append(button);return button;});
 const panels=['voiceWorkspace','voiceRoomWorkspace','announcementWorkspace','walkieWorkspace'].map(panelId=>{const panel=new Element('section');panel.id=panelId;panel.className='communication-panel';panel.hidden=true;panel.backButton=new Element('button');elements.set(panelId,panel);return panel;});
 elements.get('voiceRoomCount').hidden=true;
 elements.get('vrCreateForm').hidden=true;
 const data={me:requestId,ready:true,canCreate:true,contacts:[],rooms:[{id,title:'<b>Room literal</b>',capacity:50,speakerSeats:5,canClose:true,owner:true,participants:[],chairs,requests,mySeat:null,approvedSeat},...otherRooms]};
 class Room{
  constructor(){this.events={};this.mic=[];this.cameras=[];this.localParticipant={setMicrophoneEnabled:async enabled=>{this.mic.push(enabled);await microphone?.(enabled);},setCameraEnabled:async enabled=>{this.cameras.push(enabled);return await camera?.(enabled);},audioTrackPublications:new Map(),trackPublications:new Map()};rooms.push(this);}
  on(name,fn){this.events[name]=fn;return this;}
  async connect(){}
  async startAudio(){}
  async disconnect(){this.stopped=true;}
 }
 const scan=e=>[e,...e.children.flatMap(scan)];
 const contentArea=new Element('main'),doc={hidden:false,getElementById:value=>elements.get(value)||[...elements.values()].flatMap(scan).find(e=>e.id===value),querySelector:selector=>selector==='.content-area'?contentArea:null,querySelectorAll:selector=>selector==='[data-panel-target]'?menuButtons:selector==='.communication-panel'?panels:[],createElement:value=>new Element(value),addEventListener:(name,fn)=>events[name]=fn,head:new Element()};
 const root={
  document:doc,location:{href:''},GDAP_CONFIG:{rpcUrl:'https://api.example/gdap-compatible'},
  localStorage:{getItem:()=>session},crypto:{randomUUID:()=>[requestId,listenerId,id][counter++%3]},
  setTimeout:(fn,delay)=>{timers.push({fn,delay});return timers.length;},clearTimeout(){},confirm:()=>true,
  addEventListener:(name,fn)=>events[name]=fn,
  LivekitClient:{Room,RoomEvent:{TrackSubscribed:'track',TrackUnsubscribed:'untrack',TrackMuted:'muted',TrackUnmuted:'unmuted',ActiveSpeakersChanged:'speakers',AudioPlaybackStatusChanged:'playback',Disconnected:'disconnected',Reconnecting:'reconnecting'},Track:{Kind:{Audio:'audio',Video:'video'}}},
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
   else if(body.operation==='leave'){const current=data.rooms.find(item=>item.mySeat?.requestId===body.input.requestId);if(current)current.mySeat=null;}
   else if(body.operation==='claimSeat'||body.operation==='dropSeat'){data.rooms[0].mySeat=null;data.rooms[0].approvedSeat=body.operation==='claimSeat'?body.input.seat:null;data.rooms[0].chairs=data.rooms[0].approvedSeat?[{seat:body.input.seat,subject:requestId,name:'Anggota'}]:[];}
   return Response.json({ok:true,data:result});
  }
 };
 if(native)root.GDAP_ANDROID_APP={applicationId:'id.gdap.woabsensi.dev',capabilities:{voiceRoomSessionOwner:1,directRoomChairs:1}};
 vm.runInNewContext(source,{window:root,AbortSignal,console,Set,Number,JSON});
 events.DOMContentLoaded();
 const all=element=>[element,...element.children.flatMap(all)];
 return {root,doc,events,elements,calls,rooms,data,timers,contentArea,menuGrid,menuButtons,setSession:value=>session=value,find:text=>[...elements.values()].flatMap(all).find(element=>element.textContent===text),findLabel:label=>[...elements.values()].flatMap(all).find(element=>element.attributes?.['aria-label']===label)};
}

test('locked chairs remain visible but disabled, and moderators can unlock them',async()=>{
 const app=fixture({handle:(body,data)=>{if(body.operation==='list')data.rooms[0].lockedSeats=[2];if(body.operation==='lockSeat')data.rooms[0].lockedSeats=body.input.locked?[2]:[];}});
 await app.root.GDAP_VOICE_ROOMS.load();assert.equal(app.findLabel('Naik ke kursi 2'),undefined);await app.find('Gabung ruang').events.click();assert.equal(app.findLabel('Naik ke kursi 2').disabled,true);assert(app.find('Terkunci'));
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

test('Voice Room shows chairs only after joining and labels occupied seats',async()=>{
 const app=fixture({chairs:[{seat:2,subject:listenerId,name:'Rina'}]});
 await app.root.GDAP_VOICE_ROOMS.load();
 assert.equal(app.doc.getElementById('voiceRoomCount').textContent,'1');assert.equal(app.doc.getElementById('voiceRoomCount').hidden,false);
 assert.equal(app.find('Kursi 1'),undefined);assert.equal(app.find('Gabung ruang').textContent,'Gabung ruang');
 await app.find('Gabung ruang').events.click();
 assert(app.find('Kursi 1'));
 assert(app.find('Kursi 5'));
 assert(app.find('Kosong · tekan untuk naik'));
 assert(app.find('Rina'));
 assert(app.find('0 peserta · 5 kursi'));
 assert.equal(app.rooms.length,1);
});
test('other rooms are hidden while joined and return to the list after leaving',async()=>{
 const app=fixture({otherRooms:[{id:'44444444-4444-4444-8444-444444444444',title:'Second room',capacity:50,speakerSeats:3,canClose:true,owner:true,participants:[],chairs:[],requests:[],mySeat:null}]});
 await app.root.GDAP_VOICE_ROOMS.load();const list=app.doc.getElementById('vrRoomList');assert.equal(list.children.length,2);assert(app.find('Second room'));
 await app.find('Gabung ruang').events.click();assert.equal(list.children.length,1);assert.equal(app.find('Second room'),undefined);
 await app.doc.getElementById('vrLeave').events.click();assert.equal(list.children.length,2);assert(app.find('Second room'));assert(app.find('Gabung ruang'));
});
test('unchanged room polls do not rebuild the list or disturb page scrolling',async()=>{
 const app=fixture();await app.root.GDAP_VOICE_ROOMS.load();
 const list=app.doc.getElementById('vrRoomList'),card=list.children[0],replace=list.replaceChildren.bind(list);let rebuilds=0;
 app.contentArea.scrollTop=210;list.replaceChildren=(...children)=>{rebuilds++;replace(...children);app.contentArea.scrollTop=0;};
 await app.timers.filter(timer=>timer.delay===15000).at(-1).fn();
 assert.equal(rebuilds,0);assert.equal(list.children[0],card);assert.equal(app.contentArea.scrollTop,210);
});
test('changed room data preserves the main and participant-list scroll positions',async()=>{
 const app=fixture();await app.root.GDAP_VOICE_ROOMS.load();
 const list=app.doc.getElementById('vrRoomList'),participants=list.children[0].children.find(child=>child.className==='vr-participants'),replace=list.replaceChildren.bind(list);
 participants.scrollTop=72;participants.events.scroll();app.contentArea.scrollTop=260;
 list.replaceChildren=(...children)=>{replace(...children);app.contentArea.scrollTop=0;};
 app.data.rooms[0].participants=[{subject:listenerId,name:'Rina',connected:true}];
 await app.timers.filter(timer=>timer.delay===15000).at(-1).fn();
 const nextParticipants=list.children[0].children.find(child=>child.className==='vr-participants');
 assert.equal(app.contentArea.scrollTop,260);assert.equal(nextParticipants.scrollTop,72);
});
test('Voice Room badge loads before opening the menu without starting an audio session',async()=>{
 const app=fixture();await app.root.GDAP_VOICE_ROOMS.loadBadge();
 assert.equal(app.doc.getElementById('voiceRoomCount').textContent,'1');assert.equal(app.doc.getElementById('voiceRoomCount').hidden,false);
 assert.equal(app.calls[0].operation,'list');assert.equal(app.rooms.length,0);
});

test('listeners join muted and click an empty chair without requesting approval',async()=>{
 const app=fixture();await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();
 assert.equal(app.elements.get('vrMute').disabled,true);assert.deepEqual(app.rooms[0].mic,[]);assert.equal(app.find('Minta kursi bicara'),undefined);
 await app.findLabel('Naik ke kursi 2').events.click();
 const claim=app.calls.find(call=>call.operation==='claimSeat');assert.equal(claim.input.seat,2);
 const joins=app.calls.filter(call=>call.operation==='join');assert.equal(joins.length,2);assert.notEqual(joins[0].input.requestId,joins[1].input.requestId);
 assert.equal(app.elements.get('vrMute').disabled,false);assert.deepEqual(app.rooms[1].mic,[]);
});

test('approved speaker can activate and mute the microphone with the Voice Room control',async()=>{
 const app=fixture({approvedSeat:2,chairs:[{seat:2,subject:requestId,name:'Anggota'}]});
 await app.root.GDAP_VOICE_ROOMS.load();
 await app.find('Gabung ruang').events.click();
 assert.equal(app.elements.get('vrMute').disabled,false);
 await app.elements.get('vrMute').events.click();
 assert.deepEqual(app.rooms[0].mic,[true]);
 await app.elements.get('vrMute').events.click();
 assert.deepEqual(app.rooms[0].mic,[true,false]);
});

test('self drop reconnects as a listener without retaining publisher privileges',async()=>{
 const app=fixture({approvedSeat:2,chairs:[{seat:2,subject:requestId,name:'Anggota'}]});await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();
 await app.find('Turun').events.click();assert(app.calls.some(call=>call.operation==='dropSeat'));assert.equal(app.rooms.length,2);assert(app.rooms[0].stopped);assert.equal(app.elements.get('vrMute').disabled,true);
});

test('occupied chairs are not claimable and moderation remains separate from self drop',async()=>{
 const app=fixture({chairs:[{seat:2,subject:listenerId,name:'Rina'}]});await app.root.GDAP_VOICE_ROOMS.load();await app.find('Gabung ruang').events.click();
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
