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
const builtPage=await fs.readFile(new URL('../web/index.html',import.meta.url),'utf8');
class Element{
 constructor(tag='div'){this.tag=tag;this.children=[];this.events={};this.value='';this.hidden=false;this.walkieView=true;this.classList={contains:name=>name==='active-view'?this.walkieView:true,add(){}};}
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
function fixture({native=false,talkGrant=true,speakerName='',handle,fromBuiltPage=false,preparation=false}={}){
 let session='a'.repeat(64),heldBurst='';
 const ids=['mainApp','komandoView','communicationWalkieCount','communicationWalkieSummary','walkieRoomList','walkieActivePanel','walkieCreate','walkieRefresh','walkieCreateForm','walkieTitleInput','walkieCreateSubmit','walkieStatus','walkieAudio','walkieActiveName','walkieActiveState','walkiePtt','walkieSound','walkieLeave','walkieCreateCancel'];
 const elements=new Map(ids.map(value=>[value,new Element()])),docEvents={},requests=[],timers=[],rooms=[];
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
 if(preparation)Room.prototype.prepareConnection=async function(url,token){this.prepared={url,token};};
 const doc={hidden:false,getElementById:value=>elements.get(value),createElement:value=>new Element(value),addEventListener:(name,fn)=>docEvents[name]=fn,head:new Element()};
 const root={document:doc,location:{href:''},GDAP_CONFIG:{rpcUrl:'https://api.example/gdap-compatible'},localStorage:{getItem:()=>session},crypto:{randomUUID:()=>requestId},setTimeout:(fn,delay)=>{timers.push({fn,delay});return timers.length;},clearTimeout(){},confirm:()=>true,addEventListener(){},LivekitClient:{Room,RoomEvent:{TrackSubscribed:'track',TrackUnsubscribed:'untrack',AudioPlaybackStatusChanged:'playback',Disconnected:'disconnected',Reconnecting:'reconnecting'},Track:{Kind:{Audio:'audio'}}},fetch:async(url,options)=>{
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
 return {root,doc,docEvents,elements,requests,rooms,data,timers,setWalkieView:value=>{elements.get('komandoView').walkieView=value;},find:text=>[...elements.values()].flatMap(all).find(element=>element.textContent===text)};
}

test('published entry page loads Walkie controls and Muat kanal enables channel creation',async()=>{
 assert.match(builtPage,/<script src="\.\/walkie-rooms\.js\?v=[a-f0-9]{16}"><\/script>/);
 assert.match(builtPage,/<link rel="stylesheet" href="\.\/walkie-rooms\.css\?v=[a-f0-9]{16}">/);
 assert(builtPage.indexOf('src="./walkie-rooms.js')<builtPage.lastIndexOf('</body>'));
 const navigation=builtPage.match(/function switchView\(viewId\) \{([\s\S]*?)\n\}/)?.[1];
 assert(navigation);assert.match(navigation,/GDAP_VOICE_ROOMS\?\.suspend\(\)/);assert.doesNotMatch(navigation,/GDAP_WALKIE_ROOMS\?\.suspend\(\)/);
 const app=fixture({fromBuiltPage:true,handle:()=>({ready:true,canCreate:true,rooms:[]})});
 assert(app.root.GDAP_WALKIE_ROOMS,'Walkie controller must be loaded by the actual entry page');
 await app.elements.get('walkieRefresh').events.click();
 assert.equal(app.requests[0].operation,'walkieList');
 assert.equal(app.elements.get('walkieCreate').hidden,false);
 assert.equal(app.elements.get('walkieCreate').disabled,false);
 app.elements.get('walkieCreate').events.click();
 assert.equal(app.elements.get('walkieCreateForm').hidden,false);
});
test('communication menu shows the active Walkie channel count and summary',async()=>{
 const app=fixture();app.data.rooms.push({...app.data.rooms[0],id:'44444444-4444-4444-8444-444444444444',title:'Second Channel',participants:[]});
 await app.root.GDAP_WALKIE_ROOMS.load();
 assert.equal(app.elements.get('communicationWalkieCount').textContent,'2');
 assert.equal(app.elements.get('communicationWalkieSummary').textContent,'2 kanal aktif');
});
test('Walkie channel count preloads while Communication Center is not visible',async()=>{
 const app=fixture();app.doc.hidden=true;
 await app.root.GDAP_WALKIE_ROOMS.refreshMenuCount();
 assert.equal(app.elements.get('communicationWalkieCount').textContent,'1');
 assert.equal(app.elements.get('communicationWalkieSummary').textContent,'1 kanal aktif');
});
test('native Walkie keeps a visible status banner and reports background talk state',async()=>{
 const app=fixture({native:true});await app.root.GDAP_WALKIE_ROOMS.load();await app.find('Gabung kanal').events.click();
 app.root.GDAP_WALKIE_ROOMS.nativeState({id,requestId,title:'Team Channel',state:'active',walkie:true,muted:true,canPublish:true});
 const indicator=app.elements.get('mainApp').children.find(element=>element.className.includes('walkie-standby-banner'));
 assert.match(indicator.textContent,/Walkie aktif.*Mendengarkan/);
 app.root.GDAP_WALKIE_ROOMS.nativeState({id,requestId,title:'Team Channel',state:'active',walkie:true,muted:false,canPublish:true});
 assert.match(indicator.textContent,/Sedang berbicara/);
});

test('Walkie stays connected, shows its floating indicator and keeps Space PTT across app views',async()=>{
 const app=fixture();await app.root.GDAP_WALKIE_ROOMS.load();await app.find('Gabung kanal').events.click();
 app.setWalkieView(false);
 const previousTimers=app.timers.length;
 await app.root.GDAP_WALKIE_ROOMS.load();
 assert(app.timers.slice(previousTimers).some(timer=>timer.delay===8000));
 const banner=app.elements.get('mainApp').children.find(element=>element.className.includes('walkie-standby-banner'));
 assert.equal(banner.hidden,false);assert.match(banner.textContent,/Team Channel.*Mendengarkan/);
 await app.docEvents.keydown({code:'Space',ctrlKey:false,altKey:false,metaKey:false,shiftKey:false,repeat:false,target:new Element(),preventDefault(){}});
 assert(app.requests.some(request=>request.operation==='walkieTalk'&&request.input.enabled===true));
 assert.deepEqual(app.rooms[1].mic,[true]);
 await app.docEvents.keyup({code:'Space',target:new Element(),preventDefault(){}});
 assert.equal(app.rooms[1].stopped,true);
 assert(app.requests.some(request=>request.operation==='walkieTalk'&&request.input.enabled===false));
 assert(!app.requests.some(request=>request.operation==='walkieLeave'));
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
 const app=fixture({native:true});
 app.root.GDAP_WALKIE_ROOMS.nativeState({walkie:true,state:'active',id,requestId,title:'Tim Lapangan',canPublish:true,muted:true});
 await app.root.GDAP_WALKIE_ROOMS.load();
 assert(!app.requests.some(r=>r.operation==='walkieLeave'));
 const banner=app.elements.get('mainApp').children.find(e=>e.className.includes('walkie-standby-banner'));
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
 const app=fixture({native:true});
 app.root.GDAP_WALKIE_ROOMS.nativeState({walkie:true,state:'paused',id,requestId,title:'Tim',muted:true,canPublish:false});
 assert.equal(app.elements.get('walkieActivePanel').hidden,false);assert.equal(app.elements.get('walkiePtt').disabled,true);
 assert.match(app.elements.get('walkieActiveState').textContent,/dijeda/);
 assert(app.elements.get('mainApp').children.some(b=>!b.hidden&&b.textContent.includes('Dijeda')));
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
 assert.match(app.elements.get('walkieStatus').textContent,/Rina.*Tunggu sampai kanal kosong/);
 assert.equal(app.rooms.length,1);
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

test('walkie laptop Space holds the microphone without scrolling and releases on keyup',async()=>{
 const app=fixture();
 await app.root.GDAP_WALKIE_ROOMS.load();
 await app.find('Gabung kanal').events.click();
 let prevented=0;
 app.docEvents.keydown({code:'Space',ctrlKey:false,altKey:false,metaKey:false,shiftKey:false,repeat:false,target:new Element(),preventDefault(){prevented++;}});
 app.docEvents.keydown({code:'Space',ctrlKey:false,altKey:false,metaKey:false,shiftKey:false,repeat:true,target:new Element(),preventDefault(){prevented++;}});
 await new Promise(setImmediate);
 assert.equal(prevented,2);
 assert.deepEqual(app.rooms[0].mic,[]);assert.deepEqual(app.rooms[1].mic,[true]);
 app.docEvents.keyup({code:'Space',ctrlKey:false,target:new Element(),preventDefault(){}});
 await new Promise(setImmediate);
 assert.deepEqual(app.rooms[0].mic,[]);assert.equal(app.rooms[1].stopped,true);
 app.docEvents.keydown({code:'Space',ctrlKey:false,altKey:false,metaKey:false,shiftKey:false,repeat:false,target:new Element(),preventDefault(){}});
 await new Promise(setImmediate);
 assert.deepEqual(app.rooms[0].mic,[]);assert.deepEqual(app.rooms[2].mic,[true]);
 app.docEvents.keyup({code:'Space',ctrlKey:false,target:new Element(),preventDefault(){}});
 await new Promise(setImmediate);
 assert.deepEqual(app.rooms[0].mic,[]);assert.equal(app.rooms[2].stopped,true);
});

test('walkie Space does not activate while typing or with modifiers held',async()=>{
 const app=fixture();
 await app.root.GDAP_WALKIE_ROOMS.load();
 await app.find('Gabung kanal').events.click();
 app.docEvents.keydown({code:'Space',ctrlKey:true,altKey:false,metaKey:false,shiftKey:false,repeat:false,target:new Element(),preventDefault(){}});
 app.docEvents.keydown({code:'Space',ctrlKey:false,altKey:false,metaKey:false,shiftKey:false,repeat:false,target:{closest:()=>({})},preventDefault(){}});
 await new Promise(setImmediate);
 assert.deepEqual(app.rooms[0].mic,[]);
});

test('hiding the page stops local audio and releases the walkie session',async()=>{
 const app=fixture();
 await app.root.GDAP_WALKIE_ROOMS.load();
 await app.find('Gabung kanal').events.click();
 await app.elements.get('walkiePtt').events.pointerdown({isPrimary:true,pointerId:1,preventDefault(){}});
 app.doc.hidden=true;
 app.docEvents.visibilitychange();
 assert.equal(app.rooms[0].stopped,true);
 assert(app.requests.some(request=>request.operation==='walkieLeave'));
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
