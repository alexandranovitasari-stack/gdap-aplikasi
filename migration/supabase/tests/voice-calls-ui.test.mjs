import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import vm from 'node:vm';
const source=await fs.readFile(new URL('../web/voice-calls.js',import.meta.url),'utf8');
class Element{constructor(tag='div'){this.tag=tag;this.children=[];this.events={};this.value='';}setAttribute(){}addEventListener(name,fn){this.events[name]=fn;}append(...items){this.children.push(...items);}replaceChildren(...items){this.children=items;}get firstChild(){return this.children[0];}remove(){this.removed=true;}set innerHTML(_){assert.fail('Untrusted HTML');}}
const call={id:'11111111-1111-4111-8111-111111111111',peer:{id:'22222222-2222-4222-8222-222222222222',name:'<img onerror=alert(1)>'},state:'accepted',direction:'incoming',canControl:true};
function setup({ready=true,state=call,handle,microphone,playback,cueBlocked=false,disconnectMedia,ringDenied=false,canPlaybackAudio,audioContext=false,contacts=[{id:call.peer.id,name:'Rekan',role:'Teknisi',availability:'reachable'}]}={}){let session='a'.repeat(64);const elements=new Map(['voiceStatus','voiceDial','voiceDialForm','voiceContact','voiceHistory','voiceRefresh','voiceDirectorySearch','voiceDirectoryStatus','voiceDirectoryList','voiceHistoryRefresh'].map(id=>[id,new Element()])),events={},requests=[],timers=new Map(),rooms=[],sounds=[],contexts=[];let next=0;
 class Audio{constructor(src){this.src=src;this.plays=0;sounds.push(this);}load(){}pause(){this.paused=true;}async play(){this.plays++;if(this.src.includes('gdap-connect')?ringDenied:cueBlocked)throw Error('NotAllowedError');}}
 class Context{constructor(){this.state='suspended';contexts.push(this);}async resume(){this.state='running';}async close(){this.state='closed';}}
 class Room{constructor(options){this.options=options;this.canPlaybackAudio=canPlaybackAudio;this.events={};this.mic=[];this.localParticipant={setMicrophoneEnabled:async value=>{this.mic.push(value);await microphone?.(value);}};rooms.push(this);}on(name,fn){this.events[name]=fn;return this;}async connect(...args){this.connection=args;}disconnect(){this.disconnected=true;this.events.disconnected?.();return disconnectMedia?.();}async startAudio(){await playback?.();}}
 const doc={getElementById:id=>elements.get(id),createElement:tag=>new Element(tag),addEventListener:(name,fn)=>events[name]=fn,body:new Element(),head:new Element()};
 const root={document:doc,localStorage:{getItem:()=>session,setItem(){assert.fail('Media tokens must never persist');}},crypto:{randomUUID:()=>call.id},GDAP_CONFIG:{rpcUrl:'https://backend.example'},LivekitClient:{Room,RoomEvent:{TrackSubscribed:'track',TrackUnsubscribed:'untrack',Disconnected:'disconnected',AudioPlaybackStatusChanged:'playback'},Track:{Kind:{Audio:'audio'}}},setTimeout(fn){timers.set(++next,fn);return next;},clearTimeout(id){timers.delete(id);},addEventListener:(name,fn)=>events[name]=fn,fetch:async(url,options)=>{const body=JSON.parse(options.body);requests.push(body);let data;
  if(handle)data=await handle(body,options);
  if(data===undefined){if(body.method==='getVoiceCallContext')data={providerVerified:true,signallingEnabled:ready,mediaEnabled:ready,contacts};else if(body.method==='pollVoiceCalls')data={mediaEnabled:true,calls:state?[state]:[]};else if(body.method==='getVoiceCallHistory')data={items:[]};else if(body.method==='getVoiceCallToken')data={serverUrl:'wss://fixture.example',token:'SHORT-LIVED-TEST-TOKEN'};else data=state;}
  return Response.json({ok:true,data});}};
 root.Audio=Audio;if(audioContext)root.AudioContext=Context;vm.runInNewContext(source,{window:root,AbortSignal});events.DOMContentLoaded();
 const find=(text,node=doc.body)=>node.removed?undefined:node.textContent===text?node:node.children.map(child=>find(text,child)).find(Boolean);
 return {root,elements,requests,timers,rooms,contexts,get cues(){return sounds.filter(a=>a.src.includes('gdap-call-end'));},get rings(){return sounds.filter(a=>a.src.includes('gdap-connect'));},doc,events,find,setToken:t=>session=t};
}
test('voice loads only when opened; disabled feature starts no polling, SDK or microphone',async()=>{const h=setup({ready:false});assert.equal(h.requests.length,0);await h.root.GDAP_VOICE.load();assert.equal(h.requests.length,1);assert.equal(h.elements.get('voiceDialForm').hidden,true);assert.equal(h.timers.size,0);assert.equal(h.rooms.length,0);assert.equal(h.doc.head.children.length,0);assert.match(h.elements.get('voiceStatus').textContent,/belum diaktifkan/);});
test('incoming accept explicitly authorizes browser audio without a second connect click',async()=>{let accepted=false;const h=setup({state:{...call,state:'ringing'},handle:body=>{if(body.method==='acceptVoiceCall'){accepted=true;return call;}if(body.method==='pollVoiceCalls')return {mediaEnabled:true,calls:[accepted?call:{...call,state:'ringing'}]};}});await h.root.GDAP_VOICE.load();assert.equal(h.rooms.length,0);await h.find('Terima').events.click();await new Promise(setImmediate);assert(accepted);assert.equal(h.rooms.length,1);assert.deepEqual(h.rooms[0].mic,[true]);assert.equal(h.find('Sambungkan audio'),undefined);assert.equal(h.find('Aktifkan suara'),undefined);});
test('explicit connection enables microphone, mute controls it, and account change tears down audio',async()=>{const h=setup();await h.root.GDAP_VOICE.load();assert(h.find(call.peer.name));await h.find('Sambungkan audio').events.click();assert.equal(h.rooms.length,1);assert.deepEqual(h.rooms[0].mic,[true]);assert.equal(h.rooms[0].connection[1],'SHORT-LIVED-TEST-TOKEN');await h.find('Senyapkan mikrofon').events.click();assert.deepEqual(h.rooms[0].mic,[true,false]);h.setToken('b'.repeat(64));h.root.GDAP_VOICE.sync();assert.equal(h.rooms[0].disconnected,true);assert.equal(h.timers.size,0);assert(!h.find('Senyapkan mikrofon'));});
test('late token from a previous account never starts room or microphone',async()=>{let finish;const h=setup({handle:body=>body.method==='getVoiceCallToken'?new Promise(resolve=>finish=resolve):undefined});await h.root.GDAP_VOICE.load();const connecting=h.find('Sambungkan audio').events.click();await new Promise(setImmediate);h.setToken('b'.repeat(64));h.root.GDAP_VOICE.sync();finish({token:'PRIVATE_OLD_TOKEN'});await connecting;assert.equal(h.rooms.length,0);assert.equal(h.timers.size,0);});
test('hangup stops local audio even when server request fails',async()=>{const h=setup({handle:body=>{if(body.method==='endVoiceCall')throw Error('Offline');}});await h.root.GDAP_VOICE.load();await h.find('Sambungkan audio').events.click();await h.find('Tutup panggilan').events.click();assert.equal(h.rooms[0].disconnected,true);assert(h.find('Sambungkan audio'));});
test('APK suspension/page exit ends owned accepted call and stops polling/audio',async()=>{const h=setup();await h.root.GDAP_VOICE.load();await h.find('Sambungkan audio').events.click();h.root.GDAP_VOICE.suspend();assert.equal(h.rooms[0].disconnected,true);assert.equal(h.timers.size,0);assert(h.requests.some(r=>r.method==='endVoiceCall'));});
test('a call controlled on another device exposes no accept/end/audio actions',async()=>{const h=setup({state:{...call,canControl:false}});await h.root.GDAP_VOICE.load();assert.equal(h.find('Sambungkan audio'),undefined);assert.equal(h.find('Tutup panggilan'),undefined);assert(h.find('Panggilan ini sedang digunakan pada perangkat lain.'));});
test('notification open checks current call without auto-accepting or opening microphone',async()=>{const h=setup({state:{...call,state:'ringing'}});await h.root.GDAP_VOICE.openIncoming(call.id);assert(h.find('Terima'));assert.equal(h.rooms.length,0);assert(!h.requests.some(r=>r.method==='acceptVoiceCall'||r.method==='getVoiceCallToken'));});
test('expired notification opens no stale call or microphone',async()=>{const h=setup({handle:body=>body.method==='getVoiceCall'?{...call,state:'ended'}:body.method==='pollVoiceCalls'?{mediaEnabled:true,calls:[]}:undefined});await h.root.GDAP_VOICE.openIncoming(call.id);assert.match(h.elements.get('voiceStatus').textContent,/sudah berakhir/);assert.equal(h.rooms.length,0);});
test('native audio uses a gesture link without a browser token or microphone and survives WebView suspension',async()=>{const h=setup({handle:body=>body.method==='getVoiceCallContext'?{providerVerified:true,signallingEnabled:true,mediaEnabled:true,nativeAudioEnabled:true,contacts:[]}:body.method==='pollVoiceCalls'?{mediaEnabled:true,nativeAudioEnabled:true,calls:[call]}:undefined});h.root.GDAP_NATIVE_VOICE=true;await h.root.GDAP_VOICE.load();const link=h.find('Sambungkan audio');assert.equal(link.tag,'a');assert.equal(link.href,'gdapmigration://voice/join?call='+call.id);link.events.click();h.root.GDAP_VOICE.suspend();assert.equal(h.rooms.length,0);assert(!h.requests.some(r=>r.method==='endVoiceCall'||r.method==='getVoiceCallToken'));});
test('native gate must be explicitly enabled and native state shows control in APK',async()=>{const h=setup();h.root.GDAP_NATIVE_VOICE=true;await h.root.GDAP_VOICE.load();assert.equal(h.find('Audio APK belum diaktifkan').disabled,true);h.root.GDAP_VOICE.nativeState({id:call.id,state:'active',muted:false});assert.equal(h.find('Kontrol panggilan APK').href,'gdapmigration://voice/controls');assert.equal(h.rooms.length,0);h.root.GDAP_VOICE.nativeState({id:call.id,state:'ended'});assert.equal(h.find('Kontrol panggilan APK'),undefined);});

test('dial authorizes only that browser call; audio waits for acceptance and connects once',async()=>{
 let started=false,accepted=false;const outgoing={...call,direction:'outgoing'},contacts=[{id:call.peer.id,name:'Rekan',role:'Teknisi',availability:'reachable'}];
 const h=setup({contacts,handle:body=>{if(body.method==='startVoiceCall'){started=true;return {...outgoing,state:'ringing'};}if(body.method==='pollVoiceCalls')return {mediaEnabled:true,calls:started?[{...outgoing,state:accepted?'accepted':'ringing'}]:[],contacts};}});
 await h.root.GDAP_VOICE.load();h.elements.get('voiceContact').value=call.peer.id;
 await h.elements.get('voiceDialForm').events.submit({preventDefault(){}});assert.equal(h.rooms.length,0);assert(!h.requests.some(r=>r.method==='getVoiceCallToken'));
 accepted=true;await [...h.timers.values()][0]();await new Promise(setImmediate);
 assert.equal(h.rooms.length,1);assert.deepEqual(h.rooms[0].mic,[true]);
 await [...h.timers.values()][0]();await new Promise(setImmediate);assert.equal(h.requests.filter(r=>r.method==='getVoiceCallToken').length,1);
});
test('directory searches safe contact text and starts a call only for a listed active contact',async()=>{
 const contacts=[{id:'33333333-3333-4333-8333-333333333333',name:'Ayu <Teknisi>',role:'NOC',availability:'reachable'},{id:call.peer.id,name:'Rekan',role:'Teknisi',availability:'busy'}];
 const outgoing={...call,peer:{id:contacts[0].id,name:contacts[0].name},direction:'outgoing',state:'ringing'};
 const h=setup({state:null,contacts,handle:body=>body.method==='startVoiceCall'?outgoing:body.method==='pollVoiceCalls'?{mediaEnabled:true,calls:[],contacts}:undefined});
 await h.root.GDAP_VOICE.load();const list=h.elements.get('voiceDirectoryList');
 assert.equal(list.children.length,2);assert.equal(list.children[0].children[1].textContent,'Dapat dihubungi');assert.equal(list.children[1].children[1].textContent,'Sedang sibuk');assert.equal(list.children[1].children[2].disabled,true);
 h.elements.get('voiceDirectorySearch').value='noc';h.elements.get('voiceDirectorySearch').events.input();
 assert.equal(list.children.length,1);assert.equal(list.children[0].children[0].children[0].textContent,'Ayu <Teknisi>');assert.equal(list.children[0].children[1].textContent,'Dapat dihubungi');
 await list.children[0].children[2].events.click();
 assert.equal(h.requests.find(request=>request.method==='startVoiceCall').args[0].target,contacts[0].id);
 h.elements.get('voiceDirectorySearch').value='<Teknisi>';h.elements.get('voiceDirectorySearch').events.input();assert.equal(list.children.length,1);assert.equal(list.children[0].children[0].children[0].textContent,'Ayu <Teknisi>');
 h.setToken('b'.repeat(64));h.root.GDAP_VOICE.sync();assert.equal(list.children.length,0);
});
test('directory is reachable only from confirmed current server status and disables offline or legacy states',async()=>{
 const contacts=[
  {id:'33333333-3333-4333-8333-333333333333',name:'Online',role:'Teknisi',availability:'reachable'},
  {id:'44444444-4444-4444-8444-444444444444',name:'Offline',role:'Teknisi',availability:'offline'},
  {id:'55555555-5555-4555-8555-555555555555',name:'Legacy status',role:'Teknisi',availability:'available'}
 ];
 const h=setup({state:null,contacts,handle:body=>body.method==='pollVoiceCalls'?{mediaEnabled:true,calls:[],contacts}:undefined});
 await h.root.GDAP_VOICE.load();const list=h.elements.get('voiceDirectoryList');
 assert.equal(list.children[0].children[1].textContent,'Dapat dihubungi');assert.equal(list.children[0].children[2].disabled,false);
 assert.equal(list.children[1].children[1].textContent,'Tidak dapat dihubungi');assert.equal(list.children[1].children[2].disabled,true);
 assert.equal(list.children[2].children[1].textContent,'Status belum diketahui');assert.equal(list.children[2].children[2].disabled,true);
 assert.equal(h.elements.get('voiceContact').children[2].disabled,true);assert.equal(h.elements.get('voiceContact').children[3].disabled,true);
 await list.children[1].children[2].events.click();assert(!h.requests.some(request=>request.method==='startVoiceCall'));
});
test('poll refreshes directory statuses and disables newly unreachable dial options',async()=>{
 const contacts=[{id:'33333333-3333-4333-8333-333333333333',name:'Ayu',role:'Teknisi',availability:'reachable'}];
 const h=setup({state:null,contacts,handle:body=>body.method==='pollVoiceCalls'?{mediaEnabled:true,calls:[],contacts:contacts.map(user=>({...user,availability:'offline'}))}:undefined});
 await h.root.GDAP_VOICE.load();const list=h.elements.get('voiceDirectoryList');
 assert.equal(list.children[0].children[1].textContent,'Tidak dapat dihubungi');assert.equal(list.children[0].children[2].disabled,true);
 assert.equal(h.elements.get('voiceContact').children[1].disabled,true);
});
test('poll without confirmed statuses clears stale reachable state',async()=>{
 const contacts=[{id:'33333333-3333-4333-8333-333333333333',name:'Ayu',role:'Teknisi',availability:'reachable'}];
 const h=setup({state:null,contacts,handle:body=>body.method==='pollVoiceCalls'?{mediaEnabled:true,calls:[]}:undefined});
 await h.root.GDAP_VOICE.load();const list=h.elements.get('voiceDirectoryList');
 assert.equal(list.children[0].children[1].textContent,'Status belum diketahui');assert.equal(list.children[0].children[2].disabled,true);
});
test('permission denial leaves manual recovery and never retries microphone from polling',async()=>{
 let accepted=false;const h=setup({microphone:()=>{throw Error('NotAllowedError');},handle:body=>{if(body.method==='acceptVoiceCall'){accepted=true;return call;}if(body.method==='pollVoiceCalls')return {mediaEnabled:true,calls:[{...call,state:accepted?'accepted':'ringing'}]};}});
 await h.root.GDAP_VOICE.load();await h.find('Terima').events.click();await new Promise(setImmediate);
 assert.equal(h.rooms.length,1);assert(h.rooms[0].disconnected);assert(h.find('Sambungkan audio'));
 await [...h.timers.values()][0]();await new Promise(setImmediate);assert.equal(h.rooms.length,1);
});
test('hangup during pending join-token request prevents late room and microphone creation',async()=>{
 let finish;const h=setup({handle:body=>body.method==='getVoiceCallToken'?new Promise(resolve=>finish=resolve):body.method==='endVoiceCall'?{...call,state:'ended'}:undefined});
 await h.root.GDAP_VOICE.load();const pending=h.find('Sambungkan audio').events.click();await new Promise(setImmediate);
 assert.equal(h.find('Tutup panggilan').disabled,false);await h.find('Tutup panggilan').events.click();
 finish({serverUrl:'wss://fixture.example',token:'LATE_TOKEN'});await pending;assert.equal(h.rooms.length,0);
});
test('autoplay denial offers sound-only recovery without a second microphone enable',async()=>{
 let blocked=true;const h=setup({playback:()=>{if(blocked)throw Error('NotAllowedError');}});
 await h.root.GDAP_VOICE.load();await h.find('Sambungkan audio').events.click();assert(h.find('Aktifkan suara'));assert.deepEqual(h.rooms[0].mic,[true]);
 blocked=false;await h.find('Aktifkan suara').events.click();assert.equal(h.find('Aktifkan suara'),undefined);assert.deepEqual(h.rooms[0].mic,[true]);
});
test('APK accept keeps native user-gesture join and never automatically creates browser audio',async()=>{
 let accepted=false;const h=setup({handle:body=>body.method==='acceptVoiceCall'?(accepted=true,call):body.method==='pollVoiceCalls'?{mediaEnabled:true,nativeAudioEnabled:true,calls:[{...call,state:accepted?'accepted':'ringing'}]}:undefined});
 h.root.GDAP_NATIVE_VOICE=true;await h.root.GDAP_VOICE.load();await h.find('Terima').events.click();await new Promise(setImmediate);
 assert.equal(h.rooms.length,0);assert.equal(h.find('Sambungkan audio').tag,'a');assert(!h.requests.some(r=>r.method==='getVoiceCallToken'));
});

test('connected local hangup closes media then plays one cue despite repeated ended polls',async()=>{
 let ended=false;const h=setup({handle:body=>body.method==='endVoiceCall'?(ended=true,{...call,state:'ended'}):body.method==='pollVoiceCalls'?{mediaEnabled:true,calls:ended?[]:[call]}:undefined});
 await h.root.GDAP_VOICE.load();assert.equal(h.cues.length,0);await h.find('Sambungkan audio').events.click();assert.equal(h.cues[0].plays,0);
 await h.find('Tutup panggilan').events.click();assert(h.rooms[0].disconnected);assert.equal(h.cues[0].plays,1);
 await [...h.timers.values()][0]();assert.equal(h.cues[0].plays,1);assert.match(h.cues[0].src,/gdap-call-end.wav/);
});
test('remote media disconnect followed by server expiry plays one cue only',async()=>{
 let ended=false;const h=setup({handle:body=>body.method==='pollVoiceCalls'?{mediaEnabled:true,calls:ended?[]:[call]}:undefined});
 await h.root.GDAP_VOICE.load();await h.find('Sambungkan audio').events.click();h.rooms[0].events.disconnected();await new Promise(setImmediate);assert.equal(h.cues[0].plays,1);
 ended=true;await [...h.timers.values()][0]();assert.equal(h.cues[0].plays,1);
});
test('ringing timeout and microphone failure never play a connected-call end cue',async()=>{
 let ended=false;const h=setup({handle:body=>body.method==='pollVoiceCalls'?{mediaEnabled:true,calls:ended?[]:[{...call,state:'ringing'}]}:undefined});
 await h.root.GDAP_VOICE.load();ended=true;await [...h.timers.values()][0]();assert.equal(h.cues.length,0);
 const denied=setup({microphone:()=>{throw Error('denied');}});await denied.root.GDAP_VOICE.load();await denied.find('Sambungkan audio').events.click();assert.equal(denied.cues[0].plays,0);
});
test('account switch and page exit silence cue playback; native audio produces no duplicate web cue',async()=>{
 const h=setup();await h.root.GDAP_VOICE.load();await h.find('Sambungkan audio').events.click();h.setToken('b'.repeat(64));h.root.GDAP_VOICE.sync();assert.equal(h.cues[0].plays,0);assert(h.cues[0].paused);
 const native=setup();native.root.GDAP_NATIVE_VOICE=true;await native.root.GDAP_VOICE.load();native.root.GDAP_VOICE.nativeState({id:call.id,state:'active'});native.root.GDAP_VOICE.nativeState({id:call.id,state:'ended'});assert.equal(native.cues.length,0);
});
test('blocked cue playback never blocks hangup or reopens microphone',async()=>{
 const h=setup({cueBlocked:true});await h.root.GDAP_VOICE.load();await h.find('Sambungkan audio').events.click();await h.find('Tutup panggilan').events.click();await new Promise(setImmediate);
 assert(h.rooms[0].disconnected);assert.equal(h.cues[0].plays,1);assert.deepEqual(h.rooms[0].mic,[true]);assert(h.requests.some(r=>r.method==='endVoiceCall'));
});
test('cue waits for media shutdown and is suppressed if the account changes while cleanup waits',async()=>{
 let finish;const h=setup({disconnectMedia:()=>new Promise(resolve=>finish=resolve)});
 await h.root.GDAP_VOICE.load();await h.find('Sambungkan audio').events.click();await h.find('Tutup panggilan').events.click();assert.equal(h.cues[0].plays,0);
 h.setToken('b'.repeat(64));h.root.GDAP_VOICE.sync();finish();await new Promise(setImmediate);assert.equal(h.cues[0].plays,0);
});

test('incoming browser rings once in a bounded loop, stops on accept and refreshes stale ended status',async()=>{
 let accepted=false;const h=setup({state:{...call,state:'ringing'},handle:body=>body.method==='acceptVoiceCall'?(accepted=true,call):body.method==='pollVoiceCalls'?{mediaEnabled:true,calls:[{...call,state:accepted?'accepted':'ringing',ringUntil:new Date(Date.now()+45000).toISOString()}]}:undefined});
 h.elements.get('voiceStatus').textContent='Panggilan berakhir';await h.root.GDAP_VOICE.load();assert.equal(h.rings.length,1);assert.equal(h.rings[0].loop,true);assert.match(h.elements.get('voiceStatus').textContent,/Panggilan masuk/);
 await [...h.timers.values()].at(-1)();assert.equal(h.rings.length,1);
 await h.find('Terima').events.click();await new Promise(setImmediate);assert(h.rings[0].paused);assert.deepEqual(h.rooms[0].mic,[true]);
});
test('browser ring autoplay denial offers gesture recovery without opening microphone',async()=>{
 const h=setup({state:{...call,state:'ringing'},ringDenied:true});await h.root.GDAP_VOICE.load();await new Promise(setImmediate);assert(h.find('Aktifkan dering'));assert.equal(h.rooms.length,0);
 await h.find('Aktifkan dering').events.click();assert.equal(h.rooms.length,0);h.root.GDAP_VOICE.suspend();assert(h.rings[0].paused);
});
test('ring deadline stops audio even without another server response; APK has no duplicate browser ring',async()=>{
 const h=setup({state:{...call,state:'ringing'}});await h.root.GDAP_VOICE.load();const timeout=[...h.timers.values()][0];timeout();assert(h.rings[0].paused);
 const n=setup({state:{...call,state:'ringing'}});n.root.GDAP_NATIVE_VOICE=true;await n.root.GDAP_VOICE.load();assert.equal(n.rings.length,0);
});
test('resolved startAudio with SDK playback false still exposes recovery and SDK events update it',async()=>{
 const h=setup({canPlaybackAudio:false});await h.root.GDAP_VOICE.load();await h.find('Sambungkan audio').events.click();assert(h.find('Aktifkan suara'));assert.match(h.elements.get('voiceStatus').textContent,/browser memblokir/);
 h.rooms[0].canPlaybackAudio=true;h.rooms[0].events.playback();assert.equal(h.find('Aktifkan suara'),undefined);assert(h.find('Periksa suara'));
});
test('explicit browser gesture primes shared playback context and attached remote audio survives polling',async()=>{
 const h=setup({audioContext:true});await h.root.GDAP_VOICE.load();await h.find('Sambungkan audio').events.click();assert.equal(h.contexts[0].state,'running');assert.equal(h.rooms[0].options.webAudioMix.audioContext,h.contexts[0]);
 const audio=new Element('audio');audio.play=async()=>{};h.rooms[0].events.track({kind:'audio',attach:()=>audio});
 const panel=h.doc.body.children.find(n=>n.className==='gdap-voice-panel'),box=panel.children[1];assert(box.children.includes(audio));assert.equal(audio.controls,true);
 await [...h.timers.values()].at(-1)();assert.equal(panel.children[1],box);assert(box.children.includes(audio));h.root.GDAP_VOICE.suspend();assert.equal(h.contexts[0].state,'closed');
});
test('a stale poll response cannot restore a call after the user hangs up',async()=>{
 let wait=false,finish;const h=setup({handle:body=>body.method==='pollVoiceCalls'&&wait?new Promise(resolve=>finish=resolve):body.method==='endVoiceCall'?{...call,state:'ended'}:undefined});
 await h.root.GDAP_VOICE.load();await h.find('Sambungkan audio').events.click();wait=true;
 const pending=[...h.timers.values()].at(-1)();await new Promise(setImmediate);await h.find('Tutup panggilan').events.click();
 finish({mediaEnabled:true,calls:[call]});await pending;assert.equal(h.find('Sambungkan audio'),undefined);assert.equal(h.find('Tutup panggilan'),undefined);assert(h.rooms[0].disconnected);
});
