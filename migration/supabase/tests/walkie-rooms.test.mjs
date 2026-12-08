import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {createRoomHandler} from '../functions/gdap-voice-rooms/handler.mjs';

const id='11111111-1111-4111-8111-111111111111';
const requestId='22222222-2222-4222-8222-222222222222';
const credentials={serverUrl:'wss://gdap-team-dev-enwiygsx.livekit.cloud',apiKey:'APISYNTHETIC123',apiSecret:'SYNTHETIC-PRIVATE-SECRET-123456'};
const edgeRequest=(operation,input)=>new Request('https://edge.example',{method:'POST',headers:{Origin:'https://app.example',Authorization:'Bearer '+'a'.repeat(64)},body:JSON.stringify({operation,input})});

test('walkie remains disabled before provider-enforced floor control is implemented',async()=>{
 const calls=[];
 const handler=createRoomHandler({cryptoImpl:webcrypto,origins:['https://app.example'],rpcImpl:async(...args)=>{calls.push(args);return {};}});
 for(const operation of ['walkieCreate','walkieJoin','walkieTalk','walkiePulse']) {
  const response=await handler(edgeRequest(operation,{roomId:id,requestId}));
  assert.equal(response.status,503);assert.doesNotMatch(await response.text(),/apiSecret|eyJ/);
 }
 assert.equal(calls.length,0);
});

test('disabled gateway permits an authenticated read-only list but never advertises join readiness',async()=>{
 const calls=[];
 const handler=createRoomHandler({cryptoImpl:webcrypto,origins:['https://app.example'],rpcImpl:async(method,args)=>{calls.push({method,args});return {ready:true,canCreate:true,rooms:[]};}});
 const response=await handler(edgeRequest('walkieList',{}));const body=await response.json();
 assert.equal(response.status,200);assert.equal(body.data.ready,false);assert.equal(body.data.availability,'disabled');
 assert.equal(calls.length,1);assert.equal(calls[0].method,'gdap_walkie_room_rpc');assert.equal(calls[0].args.operation_input,'list');
 assert.equal(calls[0].args.token_hash_input.length,64);
 const denied=createRoomHandler({cryptoImpl:webcrypto,origins:['https://app.example'],rpcImpl:async()=>{throw Object.assign(Error('denied'),{dbCode:'28000'});}});
 assert.equal((await denied(edgeRequest('walkieList',{}))).status,401);
});

test('switching off new Walkie grants still allows release and cleanup to drain old publishers',async()=>{
 const calls=[];
 const handler=createRoomHandler({cryptoImpl:webcrypto,origins:['https://app.example'],rpcImpl:async(method,args)=>{calls.push({method,args});if(method.endsWith('_claim'))return {jobs:[]};return {released:true};}});
 const response=await handler(edgeRequest('walkieTalk',{roomId:id,requestId,enabled:false,burstId:requestId}));
 assert.equal(response.status,200);assert(calls.some(c=>c.method==='gdap_walkie_cleanup_claim'));
 const callCount=calls.length;
 assert.equal((await handler(edgeRequest('walkieTalk',{roomId:id,requestId,enabled:true,burstId:requestId}))).status,503);
 assert.equal(calls.length,callCount);
});

test('authenticated cleanup keeps Walkie revocation running with feature flag disabled',async()=>{
 const calls=[];
 const handler=createRoomHandler({cryptoImpl:webcrypto,origins:[],rpcImpl:async(method)=>{calls.push(method);return method==='gdap_voice_room_clock_auth'?true:{jobs:[]};}});
 const response=await handler(new Request('https://edge.example',{method:'POST',headers:{Authorization:'Bearer '+'a'.repeat(64)},body:JSON.stringify({operation:'cleanup'})}));
 assert.equal(response.status,200);assert(calls.includes('gdap_walkie_cleanup_claim'));
});

const source=await fs.readFile(new URL('../web/walkie-rooms.js',import.meta.url),'utf8');
const styles=await fs.readFile(new URL('../web/walkie-rooms.css',import.meta.url),'utf8');
const builtPage=await fs.readFile(new URL('../web/index.html',import.meta.url),'utf8');
const mainSource=await fs.readFile(new URL('../app-source/JS_Utama.html',import.meta.url),'utf8');
class Element{
 constructor(tag='div'){this.tag=tag;this.children=[];this.events={};this.value='';this.hidden=false;this.scrollTop=0;this.style={};this.classList={contains:()=>true,add(){}};}
 append(...items){this.children.push(...items);}
 replaceChildren(...items){this.children=items;}
 addEventListener(name,fn){this.events[name]=fn;}
 setAttribute(){}
 reset(){this.value='';}
 focus(){}
 setPointerCapture(){}
 scrollIntoView(){}
 closest(){return null;}
}
function fixture({native=false,talkGrant=true,speakerName='',handle,fromBuiltPage=false,preparation=false,notificationPermission='denied',notificationRequestResult='granted'}={}){
 let session='a'.repeat(64),heldBurst='',permissionRequests=0;const notifications=[];
 const ids=['komandoView','walkieRoomList','walkieActivePanel','walkieCount','walkieCreate','walkieRefresh','walkieCreateForm','walkieTitleInput','walkieCreateSubmit','walkieStatus','walkieAudio','walkieActiveName','walkieActiveState','walkiePtt','walkieSound','walkieLeave','walkieCreateCancel'];
 const elements=new Map(ids.map(value=>[value,new Element()])),docEvents={},requests=[],timers=[],rooms=[];
 const contentArea=new Element('main');
 elements.get('walkieCount').hidden=true;
 elements.get('walkieCreateForm').hidden=true;
 const participant=speakerName?{identity:requestId,name:speakerName,connected:true,speaking:true}:null;
 const data={me:requestId,ready:true,canCreate:true,rooms:[{id,title:'Team Channel',roomMode:'walkie',capacity:50,canClose:true,participants:participant?[participant]:[],speaker:speakerName?{identity:requestId,name:speakerName}:null,mySeat:null}]};
 class Room{
  constructor(){this.events={};this.mic=[];this.localParticipant={setMicrophoneEnabled:async enabled=>this.mic.push(enabled),audioTrackPublications:new Map()};rooms.push(this);}
  on(name,fn){this.events[name]=fn;return this;}
  async connect(){}
  async startAudio(){}
  async disconnect(){this.stopped=true;}
 }
 class BrowserNotification{
  constructor(title,options){this.title=title;this.options=options;this.closed=false;notifications.push(this);}
  close(){this.closed=true;this.onclose?.();}
 }
 BrowserNotification.permission=notificationPermission;
 BrowserNotification.requestPermission=async()=>{permissionRequests++;BrowserNotification.permission=notificationRequestResult;return BrowserNotification.permission;};
 if(preparation)Room.prototype.prepareConnection=async function(url,token){this.prepared={url,token};};
 const doc={hidden:false,body:new Element(),getElementById:value=>elements.get(value),querySelector:selector=>selector==='.content-area'?contentArea:null,createElement:value=>new Element(value),addEventListener:(name,fn)=>docEvents[name]=fn,head:new Element()};
 const root={document:doc,Notification:BrowserNotification,location:{href:''},GDAP_CONFIG:{rpcUrl:'https://api.example/gdap-compatible'},localStorage:{getItem:()=>session},crypto:{randomUUID:()=>requestId},setTimeout:(fn,delay)=>{timers.push({fn,delay});return timers.length;},clearTimeout(){},confirm:()=>true,focus(){},switchView(){},addEventListener(){},LivekitClient:{Room,RoomEvent:{TrackSubscribed:'track',TrackUnsubscribed:'untrack',AudioPlaybackStatusChanged:'playback',Disconnected:'disconnected',Reconnecting:'reconnecting',Reconnected:'reconnected'},Track:{Kind:{Audio:'audio'}}},fetch:async(url,options)=>{
  const body=JSON.parse(options.body);requests.push(body);
  let result=await handle?.(body,data);
  if(result instanceof Response)return result;
  if(result===undefined){
   if(body.operation==='walkieJoin'){data.rooms[0].mySeat={mine:true,requestId};result={serverUrl:'wss://test.example',token:'MEMORY-ONLY',canPublish:false,canTalk:true,protocol:2};}
   else if(body.operation==='walkieTalk'){if(body.input.enabled&&talkGrant)heldBurst=body.input.burstId;else if(!body.input.enabled&&heldBurst===body.input.burstId)heldBurst='';result={granted:body.input.enabled&&talkGrant,speaker:talkGrant?null:'Rina',publisher:{serverUrl:'wss://test.example',token:'PUBLISHER-MEMORY',canPublish:true,canPublishCamera:false,burstId:body.input.burstId}};}
   else if(body.operation==='walkiePulse')result={...data,floorHeld:!!heldBurst&&heldBurst===body.input.burstId};
   else result=data;
  }
  return Response.json({ok:true,data:result});
 }};
 if(native)root.GDAP_ANDROID_APP={applicationId:'id.gdap.woabsensi.dev',capabilities:{walkieRoomSessionOwner:2,walkieCallPriority:1}};
 // Reproduce entry-page loading, rather than assuming the controller was linked.
 const scripts=[...builtPage.matchAll(/<script\b[^>]*\bsrc="([^"]+)"[^>]*><\/script>/g)].map(m=>m[1]);
 if(!fromBuiltPage||scripts.some(src=>src.split('?')[0]==='./walkie-rooms.js'))vm.runInNewContext(source,{window:root,AbortSignal,console,Set,Number,JSON});
 if(!root.GDAP_WALKIE_ROOMS)return {root,elements,requests};
 docEvents.DOMContentLoaded();
 const all=element=>[element,...element.children.flatMap(all)];
 return {root,doc,docEvents,elements,requests,rooms,data,timers,contentArea,notifications,get permissionRequests(){return permissionRequests;},find:text=>[...elements.values()].flatMap(all).find(element=>element.textContent===text)};
}

test('Walkie instructions use Space on laptops and preserve the APK Volume Up control',()=>{
 assert.match(builtPage,/Laptop: tahan spasi selama bicara, lalu lepas untuk mute; tombol bicara juga bisa ditahan\./);
 assert.match(builtPage,/Walkie tetap terhubung saat pindah halaman GDAP/);
 assert.match(builtPage,/notifikasi menampilkan status mendengarkan dan sedang ON MIC/);
 assert.match(builtPage,/APK: tahan Volume Up/);
 assert.match(builtPage,/aktifkan tombol HT mengambang dari notifikasi Walkie/);
 assert.doesNotMatch(builtPage,/Laptop: tahan Ctrl\+Q/);
});

test('Walkie standby indicator is fixed below the top app bar',()=>{
 assert.match(styles,/\.walkie-standby-banner\{[^}]*top:calc\(5\.5rem \+ env\(safe-area-inset-top,0px\)\);bottom:auto;/);
});

test('Walkie stays connected across app views and browser notification follows Space PTT',async()=>{
 const app=fixture({notificationPermission:'default',notificationRequestResult:'granted'});
 await app.root.GDAP_WALKIE_ROOMS.load();await app.find('Gabung kanal').events.click();await new Promise(setImmediate);
 assert.equal(app.permissionRequests,1);
 assert.equal(app.notifications.at(-1).options.body,'Team Channel · masih tergabung · Mendengarkan');
 assert.equal(app.notifications.at(-1).options.requireInteraction,true);
 const banner=app.doc.body.children.find(e=>e.className.includes('walkie-standby-banner'));
 assert(banner);assert.equal(banner.hidden,false);assert.match(banner.textContent,/Masih tergabung.*Mendengarkan/);
 app.elements.get('komandoView').classList.contains=()=>false;
 let prevented=0;
 app.docEvents.keydown({code:'Space',ctrlKey:false,altKey:false,metaKey:false,shiftKey:false,repeat:false,target:new Element(),preventDefault(){prevented++;}});
 await new Promise(setImmediate);
 assert.equal(prevented,1);
 assert.equal(app.notifications.at(-1).options.body,'Team Channel · masih tergabung · Sedang ON MIC');
 assert.match(banner.textContent,/Sedang ON MIC/);
 app.docEvents.keyup({code:'Space',target:new Element(),preventDefault(){}});
 await new Promise(setImmediate);
 assert.equal(app.notifications.at(-1).options.body,'Team Channel · masih tergabung · Mendengarkan');
 assert.match(banner.textContent,/Mendengarkan/);
 assert(!app.requests.some(request=>request.operation==='walkieLeave'));
 assert.match(mainSource,/if\(viewId!=='komandoView'\)window\.GDAP_VOICE_ROOMS\?\.suspend\(\);/);
 assert.doesNotMatch(mainSource,/if\(viewId!=='komandoView'\).*GDAP_WALKIE_ROOMS\?\.suspend/s);
 app.notifications.at(-1).close();
 app.docEvents.keydown({code:'Space',ctrlKey:false,altKey:false,metaKey:false,shiftKey:false,repeat:false,target:new Element(),preventDefault(){}});
 await new Promise(setImmediate);
 assert.equal(app.notifications.at(-1).options.body,'Team Channel · masih tergabung · Sedang ON MIC');
 app.docEvents.keyup({code:'Space',target:new Element(),preventDefault(){}});
 await new Promise(setImmediate);
 assert.equal(app.notifications.at(-1).options.body,'Team Channel · masih tergabung · Mendengarkan');
 const finalNotification=app.notifications.at(-1);
 app.root.GDAP_WALKIE_ROOMS.suspend();
 assert.equal(finalNotification.closed,true);
 assert(app.requests.some(request=>request.operation==='walkieLeave'));
});

test('hiding the browser tab keeps Walkie joined and its listening notification visible',async()=>{
 const app=fixture({notificationPermission:'granted'});
 await app.root.GDAP_WALKIE_ROOMS.load();await app.find('Gabung kanal').events.click();await new Promise(setImmediate);
 const notification=app.notifications.at(-1);
 app.doc.hidden=true;app.docEvents.visibilitychange();await new Promise(setImmediate);
 assert.equal(app.rooms[0].stopped,undefined);assert.equal(notification.closed,false);
 assert.equal(notification.options.body,'Team Channel · masih tergabung · Mendengarkan');
 assert(!app.requests.some(request=>request.operation==='walkieLeave'));
 app.doc.hidden=false;app.docEvents.visibilitychange();await new Promise(setImmediate);
 assert.equal(app.rooms[0].stopped,undefined);assert(!app.requests.some(request=>request.operation==='walkieLeave'));
});

test('temporary listener reconnect keeps the Walkie room and restores PTT controls',async()=>{
 const app=fixture({notificationPermission:'granted'});
 await app.root.GDAP_WALKIE_ROOMS.load();await app.find('Gabung kanal').events.click();
 app.docEvents.keydown({code:'Space',ctrlKey:false,altKey:false,metaKey:false,shiftKey:false,repeat:false,target:new Element(),preventDefault(){}});
 await new Promise(setImmediate);assert.deepEqual(app.rooms[1].mic,[true]);
 app.rooms[0].events.reconnecting();await new Promise(setImmediate);
 assert.equal(app.rooms[0].stopped,undefined);assert.equal(app.rooms[1].stopped,true);
 assert.match(app.elements.get('walkieActiveState').textContent,/menyambungkan kembali/);
 assert(!app.requests.some(request=>request.operation==='walkieLeave'));
 app.rooms[0].events.reconnected();
 assert.match(app.elements.get('walkieActiveState').textContent,/Tahan spasi/);
 app.docEvents.keydown({code:'Space',ctrlKey:false,altKey:false,metaKey:false,shiftKey:false,repeat:false,target:new Element(),preventDefault(){}});
 await new Promise(setImmediate);assert.deepEqual(app.rooms[2].mic,[true]);
 app.docEvents.keyup({code:'Space',target:new Element(),preventDefault(){}});
 await new Promise(setImmediate);assert.equal(app.rooms[2].stopped,true);
});

test('denied browser notifications do not block Walkie audio',async()=>{
 const app=fixture({notificationPermission:'default',notificationRequestResult:'denied'});
 await app.root.GDAP_WALKIE_ROOMS.load();await app.find('Gabung kanal').events.click();await new Promise(setImmediate);
 assert.equal(app.permissionRequests,1);
 assert.equal(app.rooms.length,1);
 assert.equal(app.rooms[0].stopped,undefined);
 assert.equal(app.notifications.length,0);
 assert.match(app.elements.get('walkieStatus').textContent,/Izinkan notifikasi browser/);
});

test('Walkie menu badge shows number of available channels',async()=>{
 const app=fixture();await app.root.GDAP_WALKIE_ROOMS.load();
 assert.equal(app.elements.get('walkieCount').textContent,'1');assert.equal(app.elements.get('walkieCount').hidden,false);
});
test('Walkie badge loads before opening the menu without connecting to a channel',async()=>{
 const app=fixture();await app.root.GDAP_WALKIE_ROOMS.loadBadge();
 assert.equal(app.elements.get('walkieCount').textContent,'1');assert.equal(app.elements.get('walkieCount').hidden,false);
 assert.equal(app.requests[0].operation,'walkieList');assert.equal(app.rooms.length,0);
});
test('published entry page loads Walkie controls and Muat kanal enables channel creation',async()=>{
 assert.match(builtPage,/<script src="\.\/walkie-rooms\.js\?v=[a-f0-9]{16}"><\/script>/);
 assert.match(builtPage,/<link rel="stylesheet" href="\.\/walkie-rooms\.css\?v=[a-f0-9]{16}">/);
 assert(builtPage.indexOf('src="./walkie-rooms.js')<builtPage.lastIndexOf('</body>'));
 const app=fixture({fromBuiltPage:true,handle:()=>({ready:true,canCreate:true,rooms:[]})});
 assert(app.root.GDAP_WALKIE_ROOMS,'Walkie controller must be loaded by the actual entry page');
 await app.elements.get('walkieRefresh').events.click();
 assert.equal(app.requests[0].operation,'walkieList');
 assert.equal(app.elements.get('walkieCreate').hidden,false);
 assert.equal(app.elements.get('walkieCreate').disabled,false);
 app.elements.get('walkieCreate').events.click();
 assert.equal(app.elements.get('walkieCreateForm').hidden,false);
});

test('walkie channels have independent join, atomic floor claim, and release requests',async()=>{
 const app=fixture();
 await app.root.GDAP_WALKIE_ROOMS.load();
 await app.find('Gabung kanal').events.click();
 assert.equal(app.rooms.length,1);
 assert.deepEqual(app.rooms[0].mic,[]);
 assert(app.requests.some(request=>request.operation==='walkieJoin'));
 await app.elements.get('walkiePtt').events.pointerdown({isPrimary:true,pointerId:1,preventDefault(){}});
 assert.deepEqual(app.rooms[0].mic,[]);assert.deepEqual(app.rooms[1].mic,[true]);
 assert(app.requests.some(request=>request.operation==='walkieTalk'&&request.input.enabled===true));
 await app.elements.get('walkiePtt').events.pointerup();
 assert.deepEqual(app.rooms[0].mic,[]);assert.equal(app.rooms[1].stopped,true);
 assert(app.requests.some(request=>request.operation==='walkieTalk'&&request.input.enabled===false));
 assert(!app.requests.some(request=>request.operation==='join'));
});

test('Walkie prewarms DNS/TLS without microphone or publisher token and reuses it only after grant',async()=>{
 const app=fixture({preparation:true});await app.root.GDAP_WALKIE_ROOMS.load();await app.find('Gabung kanal').events.click();
 const prepared=app.rooms.find(r=>r.prepared);assert(prepared);assert.equal(prepared.prepared.token,undefined);assert.deepEqual(prepared.mic,[]);
 await app.elements.get('walkiePtt').events.pointerdown({isPrimary:true,pointerId:1,preventDefault(){}});
 assert.equal(app.rooms.length,2);assert.deepEqual(prepared.mic,[true]);
 await app.elements.get('walkiePtt').events.pointerup();assert.equal(prepared.stopped,true);
 const next=app.rooms.at(-1);assert.notEqual(next,prepared);assert.deepEqual(next.mic,[]);
});

test('creating a walkie channel sends no seat or chair configuration',async()=>{
 const app=fixture();
 await app.root.GDAP_WALKIE_ROOMS.load();
 await app.elements.get('walkieCreate').events.click();
 app.elements.get('walkieTitleInput').value='Tim Lapangan';
 await app.elements.get('walkieCreateForm').events.submit({preventDefault(){}});
 const create=app.requests.find(request=>request.operation==='walkieCreate');
 assert.deepEqual(Object.keys(create.input).sort(),['requestId','title']);
 assert.equal(create.input.title,'Tim Lapangan');
});

test('unavailable Walkie explains readiness and keeps authorized create visible but disabled',async()=>{
 const app=fixture({handle:()=>({ready:false,canCreate:true,rooms:[],availability:'disabled',message:'Walkie belum diaktifkan untuk pengujian.'})});
 await app.root.GDAP_WALKIE_ROOMS.load();
 assert.equal(app.elements.get('walkieCreate').hidden,false);assert.equal(app.elements.get('walkieCreate').disabled,true);
 assert.equal(app.elements.get('walkieStatus').textContent,'Walkie belum diaktifkan untuk pengujian.');
 assert(app.find('Belum ada kanal yang dapat digunakan. Pembuatan kanal tersedia setelah layanan siap.'));
 assert(!app.find('Gabung kanal'));assert.equal(app.rooms.length,0);
});

test('restoring a native listener before first page load keeps its channel and exposes cross-menu controls',async()=>{
 const app=fixture({native:true});app.doc.body=new Element();
 app.root.GDAP_WALKIE_ROOMS.nativeState({walkie:true,state:'active',id,requestId,title:'Tim Lapangan',canPublish:true,muted:true});
 await app.root.GDAP_WALKIE_ROOMS.load();
 assert(!app.requests.some(r=>r.operation==='walkieLeave'));
 const banner=app.doc.body.children.find(e=>e.className.includes('walkie-standby-banner'));
 assert(banner);assert.equal(banner.hidden,false);assert.match(banner.textContent,/Tim Lapangan.*Mendengarkan/);
 app.root.GDAP_WALKIE_ROOMS.suspend();assert(!app.requests.some(r=>r.operation==='walkieLeave'));assert.equal(banner.hidden,false);
 let view;app.root.switchView=value=>{view=value;};banner.events.click();assert.equal(view,'komandoView');
 app.root.GDAP_WALKIE_ROOMS.nativeState({walkie:true,state:'ended',id,message:'Sesi berakhir'});
 assert.equal(banner.hidden,true);
});

test('browser pauses media for a call, retains its reservation, then resumes as a muted listener',async()=>{
 const app=fixture();await app.root.GDAP_WALKIE_ROOMS.load();await app.find('Gabung kanal').events.click();
 app.data.pausedForCall=true;await app.root.GDAP_WALKIE_ROOMS.load();
 assert.equal(app.rooms[0].stopped,true);assert.equal(app.elements.get('walkiePtt').disabled,true);
 assert.match(app.elements.get('walkieActiveState').textContent,/dijeda/);assert(!app.requests.some(r=>r.operation==='walkieLeave'));
 app.data.pausedForCall=false;await app.root.GDAP_WALKIE_ROOMS.load();
 assert.equal(app.rooms.length,2);assert.deepEqual(app.rooms[1].mic,[]);assert.equal(app.elements.get('walkiePtt').disabled,false);
 assert(!app.requests.some(r=>r.operation==='walkieTalk'&&r.input.enabled));
});

test('native paused state stays attached and disables PTT while preserving the cross-menu indicator',async()=>{
 const app=fixture({native:true});app.doc.body=new Element();
 app.root.GDAP_WALKIE_ROOMS.nativeState({walkie:true,state:'paused',id,requestId,title:'Tim',muted:true,canPublish:false});
 assert.equal(app.elements.get('walkieActivePanel').hidden,false);assert.equal(app.elements.get('walkiePtt').disabled,true);
 assert.match(app.elements.get('walkieActiveState').textContent,/dijeda/);
 assert(app.doc.body.children.some(b=>!b.hidden&&b.textContent.includes('Dijeda untuk telepon')));
 assert(!app.requests.some(r=>r.operation==='walkieLeave'));
});

test('local call event pauses browser immediately and stale unpaused server data cannot resume it',async()=>{
 const app=fixture();await app.root.GDAP_WALKIE_ROOMS.load();await app.find('Gabung kanal').events.click();
 app.root.GDAP_WALKIE_ROOMS.callState(true);assert.equal(app.rooms[0].stopped,true);
 await app.root.GDAP_WALKIE_ROOMS.load();assert.equal(app.rooms.length,1);
 app.root.GDAP_WALKIE_ROOMS.callState(false);await app.root.GDAP_WALKIE_ROOMS.load();assert.equal(app.rooms.length,2);assert.deepEqual(app.rooms[1].mic,[]);
});

test('busy walkie floor keeps the microphone muted and reports who is speaking',async()=>{
 const app=fixture({talkGrant:false});
 await app.root.GDAP_WALKIE_ROOMS.load();
 await app.find('Gabung kanal').events.click();
 await app.elements.get('walkiePtt').events.pointerdown({isPrimary:true,pointerId:1,preventDefault(){}});
 assert.deepEqual(app.rooms[0].mic,[]);
 assert.match(app.elements.get('walkieStatus').textContent,/Rina/);
});

test('active speaker is labeled visibly in the separate channel list',async()=>{
 const app=fixture({speakerName:'Rina'});
 await app.root.GDAP_WALKIE_ROOMS.load();
 assert(app.find('ON MIC'));
 assert(app.find('Sedang berbicara'));
});

test('failed channel lookup replaces the permanent checking placeholder with an error and retry',async()=>{
 const app=fixture({handle:()=>Response.json({ok:false,error:{message:'Layanan Walkie belum tersedia.'}},{status:404})});
 await app.root.GDAP_WALKIE_ROOMS.load();
 assert.equal(app.find('Memeriksa ruang Walkie Talkie…'),undefined);
 assert(app.find('Kanal belum dapat dimuat. Layanan Walkie belum tersedia.'));
 assert(app.find('Coba lagi'));
});

test('walkie laptop Space holds the microphone and releases on keyup',async()=>{
 const app=fixture();
 await app.root.GDAP_WALKIE_ROOMS.load();
 await app.find('Gabung kanal').events.click();
 app.contentArea.scrollTop=240;
 const list=app.elements.get('walkieRoomList'),replace=list.replaceChildren.bind(list);
 list.replaceChildren=(...items)=>{replace(...items);app.contentArea.scrollTop=0;};
 let prevented=0;
 app.docEvents.keydown({code:'Space',ctrlKey:false,altKey:false,metaKey:false,shiftKey:false,repeat:false,target:new Element(),preventDefault(){prevented++;}});
 await new Promise(setImmediate);
 assert.deepEqual(app.rooms[0].mic,[]);assert.deepEqual(app.rooms[1].mic,[true]);
 assert.equal(prevented,1);assert.equal(app.contentArea.scrollTop,240);
 app.docEvents.keyup({code:'Space',target:new Element(),preventDefault(){}});
 await new Promise(setImmediate);
 assert.deepEqual(app.rooms[0].mic,[]);assert.equal(app.rooms[1].stopped,true);
 assert.equal(app.contentArea.scrollTop,240);
 app.docEvents.keydown({code:'Space',ctrlKey:false,altKey:false,metaKey:false,shiftKey:false,repeat:false,target:new Element(),preventDefault(){}});
 await new Promise(setImmediate);
 assert.deepEqual(app.rooms[0].mic,[]);assert.deepEqual(app.rooms[2].mic,[true]);
 app.docEvents.keyup({code:'Space',target:new Element(),preventDefault(){}});
 await new Promise(setImmediate);
 assert.deepEqual(app.rooms[0].mic,[]);assert.equal(app.rooms[2].stopped,true);
});

test('walkie Space ignores typing, other controls and Ctrl+Q',async()=>{
 const app=fixture();
 await app.root.GDAP_WALKIE_ROOMS.load();
 await app.find('Gabung kanal').events.click();
 app.docEvents.keydown({code:'Space',ctrlKey:false,altKey:false,metaKey:false,shiftKey:false,repeat:false,target:{closest:()=>({})},preventDefault(){}});
 app.docEvents.keydown({code:'Space',ctrlKey:false,altKey:false,metaKey:false,shiftKey:false,repeat:false,target:{closest:()=>({})},preventDefault(){}});
 app.docEvents.keydown({code:'KeyQ',ctrlKey:true,altKey:false,metaKey:false,shiftKey:false,repeat:false,target:new Element(),preventDefault(){}});
 await new Promise(setImmediate);
 assert.deepEqual(app.rooms[0].mic,[]);
});

test('hiding the page mutes Walkie but keeps the listener session joined',async()=>{
 const app=fixture();
 await app.root.GDAP_WALKIE_ROOMS.load();
 await app.find('Gabung kanal').events.click();
 await app.elements.get('walkiePtt').events.pointerdown({isPrimary:true,pointerId:1,preventDefault(){}});
 await new Promise(setImmediate);assert.deepEqual(app.rooms[1].mic,[true]);
 app.doc.hidden=true;
 app.docEvents.visibilitychange();
 await new Promise(setImmediate);
 assert.equal(app.rooms[1].stopped,true);assert.equal(app.rooms[0].stopped,undefined);
 assert(!app.requests.some(request=>request.operation==='walkieLeave'));
});

test('Android walkie join carries its mode to the native service bridge',async()=>{
 const app=fixture({native:true});
 await app.root.GDAP_WALKIE_ROOMS.load();
 await app.find('Gabung kanal').events.click();
 assert.match(app.root.location.href,/gdapmigration:\/\/voice-room\/join/);
 assert.match(app.root.location.href,/mode=walkie/);
 assert.equal(app.rooms.length,0);
});

test('releasing while a publisher grant is pending never opens the microphone',async()=>{
 let grantResolve,pressInput;
 const app=fixture({handle:body=>{if(body.operation==='walkieTalk'&&body.input.enabled){pressInput=body.input;return new Promise(resolve=>grantResolve=resolve);}}});
 await app.root.GDAP_WALKIE_ROOMS.load();await app.find('Gabung kanal').events.click();
 const down=app.elements.get('walkiePtt').events.pointerdown({isPrimary:true,pointerId:1,preventDefault(){}});
 await new Promise(setImmediate);await app.elements.get('walkiePtt').events.pointerup();
 grantResolve({granted:true,publisher:{serverUrl:'wss://test.example',token:'LATE',canPublish:true,canPublishCamera:false,burstId:pressInput.burstId}});
 await down;assert.equal(app.rooms.length,1);assert.deepEqual(app.rooms[0].mic,[]);assert(app.requests.some(r=>r.operation==='walkieTalk'&&!r.input.enabled&&r.input.burstId===pressInput.burstId));
});
test('Space retries a releasing floor while held and activates the microphone without another press',async()=>{
 let attempts=0,firstBurst;
 const app=fixture({handle:body=>{
  if(body.operation==='walkieTalk'&&body.input.enabled){
   attempts++;firstBurst??=body.input.burstId;
   assert.equal(body.input.burstId,firstBurst);
   if(attempts===1)return {granted:false,releasing:true,speaker:null};
  }
 }});
 await app.root.GDAP_WALKIE_ROOMS.load();await app.find('Gabung kanal').events.click();
 const down=app.docEvents.keydown({code:'Space',ctrlKey:false,altKey:false,metaKey:false,shiftKey:false,repeat:false,target:new Element(),preventDefault(){}});
 await new Promise(setImmediate);
 assert.equal(attempts,1);assert.match(app.elements.get('walkieStatus').textContent,/Menunggu giliran sebelumnya/);
 const retry=app.timers.at(-1);assert.equal(retry.delay,2000);retry.fn();
 await down;
 assert.equal(attempts,2);assert.deepEqual(app.rooms[1].mic,[true]);
 app.docEvents.keyup({code:'Space',target:new Element(),preventDefault(){}});
 await new Promise(setImmediate);assert.equal(app.rooms[1].stopped,true);
});
test('Space does not retry a releasing floor after keyup',async()=>{
 let attempts=0;
 const app=fixture({handle:body=>{
  if(body.operation==='walkieTalk'&&body.input.enabled){attempts++;return {granted:false,releasing:true,speaker:null};}
 }});
 await app.root.GDAP_WALKIE_ROOMS.load();await app.find('Gabung kanal').events.click();
 const down=app.docEvents.keydown({code:'Space',ctrlKey:false,altKey:false,metaKey:false,shiftKey:false,repeat:false,target:new Element(),preventDefault(){}});
 await new Promise(setImmediate);
 const retry=app.timers.find(timer=>timer.delay===2000);assert(retry);
 app.docEvents.keyup({code:'Space',target:new Element(),preventDefault(){}});
 retry.fn();await down;
 assert.equal(attempts,1);assert.equal(app.rooms.length,1);assert.deepEqual(app.rooms[0].mic,[]);
 assert(app.requests.some(request=>request.operation==='walkieTalk'&&request.input.enabled===false));
});
test('missing floor renewal closes the publisher while leaving listener audio connected',async()=>{
 const app=fixture();await app.root.GDAP_WALKIE_ROOMS.load();await app.find('Gabung kanal').events.click();
 await app.elements.get('walkiePtt').events.pointerdown({isPrimary:true,pointerId:1,preventDefault(){}});
 const watchdog=app.timers.find(timer=>timer.delay===4500);assert(watchdog);watchdog.fn();await new Promise(setImmediate);
 assert.equal(app.rooms[1].stopped,true);assert.notEqual(app.rooms[0].stopped,true);assert.deepEqual(app.rooms[0].mic,[]);
});
test('old APK capability cannot fall back to unowned browser microphone capture',async()=>{
 const app=fixture({native:true});app.root.GDAP_ANDROID_APP.capabilities.walkieRoomSessionOwner=1;
 await app.root.GDAP_WALKIE_ROOMS.load();await app.find('Gabung kanal').events.click();
 assert.equal(app.rooms.length,0);assert.equal(app.requests.some(r=>r.operation==='walkieJoin'),false);assert.match(app.elements.get('walkieStatus').textContent,/Perbarui APK/);
});

test('APK without call-priority support is asked to update rather than starting a conflicting native session',async()=>{
 const app=fixture({native:true});delete app.root.GDAP_ANDROID_APP.capabilities.walkieCallPriority;
 await app.root.GDAP_WALKIE_ROOMS.load();await app.find('Gabung kanal').events.click();
 assert.equal(app.root.location.href,'');assert.equal(app.rooms.length,0);assert.match(app.elements.get('walkieStatus').textContent,/Perbarui APK/);
});
