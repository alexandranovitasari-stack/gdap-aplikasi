(function(root){
 'use strict';
 const doc=root.document,labels={ringing:'Sedang berdering',accepted:'Panggilan diterima',declined:'Panggilan ditolak',cancelled:'Panggilan dibatalkan',ended:'Panggilan berakhir',expired:'Panggilan tidak dijawab'};
 let owner='',generation=0,audioAttempt=0,autoAudioId='',ending=false,playbackBlocked=false,timer,enabled=false,mediaEnabled=false,nativeEnabled=false,nativeId='',active,room,connecting=false,busy=false,polling=false,startRequest,sdkPromise,panel,audioBox,muted=false,contacts=[],autoPresenceLoaded=false;
 let connectedCallId='',endCue;const endCuePlayed=new Set();
 let panelContent,audioContext,ringAudio,ringId='',ringTimer,ringBlocked=false,ringExpiredId='',mutation=0;
 const get=id=>doc.getElementById(id),token=()=>root.localStorage.getItem('gdap_web_token')||'';
 const el=(tag,text,classes='')=>{const e=doc.createElement(tag);if(text!==undefined)e.textContent=text;e.className=classes;return e;};
 function status(text){if(get('voiceStatus'))get('voiceStatus').textContent=text;}
 function primePlayback(){if(root.GDAP_NATIVE_VOICE)return;try{const Context=root.AudioContext||root.webkitAudioContext;if(Context){if(!audioContext||audioContext.state==='closed')audioContext=new Context();audioContext.resume().catch(()=>{});}}catch{}}
 function stopRing(){root.clearTimeout(ringTimer);ringTimer=null;ringAudio?.pause();ringAudio=null;ringId='';ringBlocked=false;}
 function syncRing(){
  const incoming=!!active&&active.state==='ringing'&&active.direction==='incoming'&&active.canControl;
  const outgoing=!!active&&active.state==='ringing'&&active.direction==='outgoing'&&active.canControl;
  if(root.GDAP_NATIVE_VOICE||busy||(!incoming&&!outgoing)){stopRing();return;}
  if(ringId===active.id||ringExpiredId===active.id||typeof root.Audio!=='function')return;
  stopRing();const id=active.id,run=generation;ringId=id;
  const until=Date.parse(active.ringUntil),remaining=Number.isFinite(until)?Math.min(45000,until-Date.now()):45000;
  if(remaining<=0){ringExpiredId=id;stopRing();return;}
  ringTimer=root.setTimeout(()=>{ringExpiredId=id;stopRing();},remaining);
  try{ringAudio=new root.Audio('./gdap-connect.wav');ringAudio.loop=true;ringAudio.volume=outgoing?0.35:0.55;ringAudio.play().catch(()=>{if(run===generation&&ringId===id){ringBlocked=true;render();}});}catch{ringBlocked=true;}
 }
 async function enableSound(){
  primePlayback();const currentRoom=room,run=generation;
  try{if(currentRoom){await currentRoom.startAudio();if(run!==generation||room!==currentRoom)return;playbackBlocked=currentRoom.canPlaybackAudio===false;if(playbackBlocked)throw Error('blocked');status('Suara percakapan diaktifkan.');}
   if(ringAudio){await ringAudio.play();if(run!==generation)return;ringBlocked=false;}render();
  }catch{if(run===generation)status('Suara masih diblokir. Periksa izin suara situs, volume media, dan mode senyap HP/laptop.');}
 }
 function cueReady(){if(root.GDAP_NATIVE_VOICE||typeof root.Audio!=='function')return;try{if(!endCue){endCue=new root.Audio('./gdap-call-end.wav?v=20261129');endCue.preload='auto';endCue.volume=.65;endCue.load();}return endCue;}catch{return;}}
 function endSound(id){if(!id||root.GDAP_NATIVE_VOICE||owner!==token()||endCuePlayed.has(id))return;endCuePlayed.add(id);if(endCuePlayed.size>32)endCuePlayed.delete(endCuePlayed.values().next().value);try{const audio=cueReady();if(audio){audio.pause();audio.currentTime=0;audio.play().catch(()=>{});}}catch{/* Sound is optional; never delay media shutdown or bypass browser settings. */}}
 function disconnect(playCue=false){audioAttempt++;const completed=connectedCallId,run=generation,t=token();connectedCallId='';const wasConnecting=connecting,old=room;room=null;muted=false;playbackBlocked=false;connecting=false;if(wasConnecting&&!ending)busy=false;let stopped;try{stopped=old?.disconnect();}catch{}audioBox?.replaceChildren();if(playCue&&completed)Promise.resolve(stopped).catch(()=>{}).then(()=>{if(run===generation&&t===token()&&!room&&!connectedCallId)endSound(completed);});}
 function clear(){generation++;mutation++;stopRing();ringExpiredId='';try{audioContext?.close().catch(()=>{});}catch{}audioContext=null;root.clearTimeout(timer);timer=null;enabled=false;mediaEnabled=false;nativeEnabled=false;nativeId='';autoAudioId='';ending=false;active=null;contacts=[];startRequest=null;busy=false;polling=false;connecting=false;autoPresenceLoaded=false;disconnect();endCue?.pause();endCue=null;endCuePlayed.clear();panel?.remove();panel=null;panelContent=null;audioBox=null;get('voiceHistory')?.replaceChildren();get('voiceContact')?.replaceChildren(el('option','Pilih rekan'));if(get('voiceDirectorySearch'))get('voiceDirectorySearch').value='';if(get('voiceDialForm'))get('voiceDialForm').hidden=true;renderDirectory();status('Buka Pusat Komando untuk memeriksa telepon.');}
 function sync(){const t=token();if(t!==owner){clear();owner=t;}return t;}
 async function rpc(method,input){const t=token();if(!t)throw Error('Silakan login kembali.');const response=await root.fetch(root.GDAP_CONFIG.rpcUrl,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+t},body:JSON.stringify({method,args:input===undefined?[]:[input]}),signal:AbortSignal.timeout(25000)});const body=await response.json();if(t!==token())throw Error('Akun berubah.');if(!response.ok||!body.ok)throw Error(body.error?.message||'Panggilan belum dapat diproses.');return body.data;}
 function button(text,fn,classes='btn btn-outline-primary'){const b=el('button',text,classes);b.type='button';b.addEventListener('click',fn);b.disabled=busy;return b;}
 function icon(name){const node=el('i',undefined,name);node.setAttribute('aria-hidden','true');return node;}
 function actionButton(text,iconName,fn,classes='btn btn-outline-primary'){const b=el('button',text,classes);b.type='button';if(iconName)b.replaceChildren(icon(iconName),el('span',text));b.addEventListener('click',fn);b.disabled=busy;return b;}
 function nativeLink(text,target){const link=el('a',text,'btn btn-outline-primary');link.href=target;link.replaceChildren(icon('bx bx-mobile-alt'),el('span',text));return link;}
 function initials(name){const words=String(name||'').replace(/<[^>]*>/g,' ').replace(/[^\p{L}\p{N}\s]/gu,' ').trim().split(/\s+/).filter(Boolean);const letters=words.slice(0,2).map(word=>Array.from(word)[0]).join('').toUpperCase();return letters||'?';}
 function callDuration(call){if(!call||call.state!=='accepted'||!call.acceptedAt)return '';const start=Date.parse(call.acceptedAt);if(!Number.isFinite(start))return '';const total=Math.max(0,Math.floor((Date.now()-start)/1000)),pad=value=>String(value).padStart(2,'0'),hours=Math.floor(total/3600);return (hours?hours+':'+pad(Math.floor(total%3600/60)):Math.floor(total%3600/60))+':'+pad(total%60);}
 function renderDirectory(){
  const list=get('voiceDirectoryList');if(!list)return;const statusNode=get('voiceDirectoryStatus');list.replaceChildren();
  const query=(get('voiceDirectorySearch')?.value||'').trim().toLowerCase();
  const matches=contacts.filter(user=>(String(user.name||'')+' '+String(user.role||'')).toLowerCase().includes(query));
  const summary=get('communicationCallsSummary');
  if(summary){
   if(!contacts.length)summary.textContent=enabled&&mediaEnabled?'Belum ada rekan aktif':'Status rekan belum tersedia';
   else {const online=contacts.filter(user=>user.online===true).length;summary.textContent=online?online+' rekan online':'Tidak ada rekan online';}
  }
  if(!contacts.length){if(statusNode)statusNode.textContent=enabled&&mediaEnabled?'Belum ada akun aktif lain yang dapat dihubungi.':'Direktori telepon akan tersedia setelah layanan telepon diaktifkan untuk akun ini.';return;}
  if(statusNode)statusNode.textContent=enabled&&mediaEnabled?`${contacts.length} akun aktif dapat dicari.`:'Daftar akun dimuat, tetapi layanan telepon belum aktif untuk akun ini.';
  if(!matches.length){list.append(el('p','Tidak ada rekan yang cocok dengan pencarian.','small text-muted'));return;}
  for(const user of matches){
   const card=el('article',undefined,'voice-contact-card'),details=el('div',undefined,'voice-contact-details');
   details.append(el('h5',user.name||'Anggota GDAP','h6 mb-1'),el('p',user.role||'Anggota','small text-muted mb-0'));
   const availabilityBusy=user.availability==='busy'||user.availability==='ringing';
   const isBusy=active?.peer?.id===user.id||availabilityBusy;
   const isRinging=(active?.peer?.id===user.id&&active.state==='ringing')||(!active&&user.availability==='ringing');
   const statusText=isRinging?(user.online===false?'Memanggil...':'Sedang berdering'):isBusy?'Sedang ada panggilan':user.online===true?'Online':'Offline';
   const stateChip=el('span',statusText,'voice-contact-status'+(isBusy?' is-busy':user.online===true?' is-online':' is-offline'));stateChip.title=statusText;
   card.append(details,stateChip);
   // The label never changes so the card keeps its width when a call starts.
   const call=button('Telepon',()=>startCall(user.id),'btn btn-outline-primary voice-contact-call');call.disabled=busy||!!active||!enabled||!mediaEnabled||isBusy;call.setAttribute('aria-label',(isRinging?'Sedang berdering ke ':isBusy?'Panggilan sedang berlangsung dengan ':'Telepon ')+(user.name||'anggota GDAP'));card.append(call);list.append(card);
  }
 }
 function render(){
  root.GDAP_WALKIE_ROOMS?.callState?.(!!active&&['ringing','accepted'].includes(active.state));
  syncRing();renderDirectory();
  if(get('voiceDial'))get('voiceDial').disabled=busy||!!active||!enabled||!mediaEnabled;
  if(!active){autoAudioId='';panel?.remove();panel=null;panelContent=null;audioBox=null;disconnect();return;}
  if(!panel){panel=el('section',undefined,'gdap-voice-panel');panel.setAttribute('role','region');panel.setAttribute('aria-label','Panggilan GDAP');panelContent=el('div',undefined,'gdap-voice-panel__body');audioBox=el('div',undefined,'gdap-voice-panel__audio');panel.append(panelContent,audioBox);(get('mainApp')||doc.body).append(panel);}
  if(!audioBox)audioBox=el('div',undefined,'gdap-voice-panel__audio');
  const ringing=active.state==='ringing',live=active.state==='accepted'&&!!room,name=active.peer?.name||'Rekan GDAP';
  const head=el('div',undefined,'gdap-voice-panel__head'+(ringing?' is-ringing':live?' is-live':''));
  const avatar=el('span',initials(name),'gdap-voice-panel__avatar');avatar.setAttribute('aria-hidden','true');
  const meta=el('div',undefined,'gdap-voice-panel__meta');
  const peerOnline=contacts.find(user=>user.id===active.peer?.id)?.online===true;
  const outgoingRinging=ringing&&active.direction==='outgoing';
  meta.append(
   el('h3',name,'gdap-voice-panel__name'),
   el('p',(active.direction==='incoming'?'Dari rekan • ':'Ke rekan • ')+(outgoingRinging?(peerOnline?'Sedang berdering':'Memanggil...'):labels[active.state]),'gdap-voice-panel__state')
  );
  head.append(avatar,meta);
  const elapsed=callDuration(active);if(elapsed)head.append(el('span',elapsed,'gdap-voice-panel__timer'));
  const actions=el('div',undefined,'gdap-voice-panel__actions'),notes=[];
  if(nativeId===active.id&&active.state==='accepted'){
   actions.append(nativeLink('Kontrol panggilan APK','gdapmigration://voice/controls'));
   notes.push('Audio ditangani APK dan dapat tetap berjalan saat layar dikunci.');
  }else if(!active.canControl){
   notes.push('Panggilan ini sedang digunakan pada perangkat lain.');
  }else if(ringing){
   if(active.direction==='incoming'){
    actions.append(actionButton('Terima','bx bx-phone-incoming',()=>change('acceptVoiceCall'),'btn btn-success'),actionButton('Tolak','bx bx-phone-off',()=>change('declineVoiceCall'),'btn btn-outline-danger'));
    if(ringBlocked)actions.append(actionButton('Aktifkan dering','bx bx-volume-full',enableSound,'btn btn-outline-primary'));
   }else{
    actions.append(actionButton('Batalkan','bx bx-phone-off',()=>change('endVoiceCall'),'btn btn-outline-danger'));
    if(ringBlocked)actions.append(actionButton('Aktifkan nada dering','bx bx-volume-full',enableSound,'btn btn-outline-primary'));
   }
  }else if(active.state==='accepted'){
   if(!room&&root.GDAP_NATIVE_VOICE){
    if(nativeEnabled){const link=nativeLink('Sambungkan audio','gdapmigration://voice/join?call='+active.id);link.addEventListener('click',()=>{nativeId=active.id;});actions.append(link);}
    else {const wait=actionButton('Audio APK belum diaktifkan',null,()=>{},'btn btn-outline-secondary');wait.disabled=true;actions.append(wait);}
   }
   else if(!room)actions.append(actionButton(connecting?'Menyambungkan…':'Sambungkan audio','bx bx-headphone',connect,'btn btn-primary'));
   else actions.append(actionButton(muted?'Aktifkan mikrofon':'Senyapkan mikrofon',muted?'bx bx-microphone':'bx bx-microphone-off',toggleMute,muted?'btn btn-outline-primary':'btn btn-outline-secondary'),actionButton(playbackBlocked?'Aktifkan suara':'Periksa suara','bx bx-volume-full',enableSound,'btn btn-outline-primary'));
   const end=actionButton('Tutup panggilan','bx bx-phone-off',()=>change('endVoiceCall'),'btn btn-danger');if(connecting&&!ending)end.disabled=false;actions.append(end);
  }
  const parts=[head];
  if(actions.children.length)parts.push(actions);
  for(const text of notes)parts.push(el('p',text,'gdap-voice-panel__note small mb-0'));
  panelContent.replaceChildren(...parts);
 }
 function schedule(){root.clearTimeout(timer);if(enabled&&owner&&owner===token()&&!doc.hidden)timer=root.setTimeout(poll,5000);}
 async function ensurePresence(){const t=sync();if(!t||doc.hidden||busy||polling||connecting)return;if(!enabled){if(autoPresenceLoaded)return;autoPresenceLoaded=true;await load();return;}await poll();}
 async function poll(){const t=sync(),run=generation,revision=mutation;if(!enabled||!t||polling)return;polling=true;
  try{const result=await rpc('pollVoiceCalls');if(run!==generation||revision!==mutation)return;mediaEnabled=result.mediaEnabled;nativeEnabled=result.nativeAudioEnabled===true;if(Array.isArray(result.contacts))contacts=result.contacts;const next=result.calls[0],changed=active?.id!==next?.id||active?.state!==next?.state,previous=active;if(active?.id!==next?.id||next?.state!=='accepted'&&connectedCallId){disconnect(true);if(autoAudioId!==next?.id)autoAudioId='';}active=next;if(changed)status(next?(next.direction==='incoming'&&next.state==='ringing'?'Panggilan masuk. Pilih Terima atau Tolak.':callLabel(next)):previous?'Panggilan berakhir.':'Telepon siap.');render();if(active?.state==='accepted'&&active.canControl&&nativeId!==active.id)await rpc('heartbeatVoiceCall',{id:active.id});autoConnect();}
  catch(error){if(run===generation){autoAudioId='';disconnect(true);status(error.message+' Audio dihentikan sampai tersambung kembali.');render();}}
  finally{if(run===generation){polling=false;schedule();}}
 }
 async function load(){const t=sync(),run=generation;if(!t||busy)return;status('Memeriksa layanan telepon…');
  try{const context=await rpc('getVoiceCallContext');if(run!==generation)return;enabled=context.signallingEnabled;mediaEnabled=context.mediaEnabled;nativeEnabled=context.nativeAudioEnabled===true;contacts=Array.isArray(context.contacts)?context.contacts.filter(user=>user&&typeof user.id==='string'&&typeof user.name==='string'):[];const select=get('voiceContact'),selected=select?.value;if(select){select.replaceChildren(el('option','Pilih rekan'));select.firstChild.value='';for(const user of contacts){const option=el('option',user.name+' · '+(user.role||'Anggota'));option.value=user.id;select.append(option);}if(contacts.some(u=>u.id===selected))select.value=selected;}
   renderDirectory();
  if(get('voiceDialForm'))get('voiceDialForm').hidden=!enabled||!mediaEnabled;status(enabled&&mediaEnabled?'Telepon siap. Panggilan akan tersambung setelah rekan menerima.':context.providerVerified?'LiveKit terverifikasi. Telepon belum diaktifkan; integrasi audio sedang diuji.':'Layanan telepon belum siap. Administrator dapat memeriksa koneksi LiveKit.');if(enabled)await poll();else{root.clearTimeout(timer);render();if(!doc.hidden&&owner&&owner===token())timer=root.setTimeout(()=>{autoPresenceLoaded=false;ensurePresence().catch(()=>{});},20000);}
  }catch(error){if(run===generation){contacts=[];enabled=false;mediaEnabled=false;const summary=get('communicationCallsSummary');if(summary)summary.textContent='Status rekan belum tersedia';renderDirectory();status(error.message);}}
 }
 async function change(method){if((busy&&!(method==='endVoiceCall'&&connecting))||ending||!active?.canControl)return;const id=active.id,t=sync(),run=generation;mutation++;busy=true;if(method==='acceptVoiceCall'){primePlayback();stopRing();}if(method==='declineVoiceCall')stopRing();if(method==='endVoiceCall'){ending=true;autoAudioId='';disconnect(true);}render();
  try{const result=await rpc(method,{id});if(t!==token()||run!==generation)return;active=['ringing','accepted'].includes(result.state)?result:null;if(method==='acceptVoiceCall'&&result.state==='accepted'&&!root.GDAP_NATIVE_VOICE)autoAudioId=id;status(callLabel(result)||'Panggilan diperbarui.');}
  catch(error){if(run===generation)status(error.message+' Periksa status sebelum mencoba kembali.');}
  finally{if(run===generation){ending=false;busy=false;render();await poll();autoConnect();}}
 }
 function callLabel(item){if(item?.state==='ringing'&&item.direction==='outgoing'){const peerOnline=contacts.find(user=>user.id===item.peer?.id)?.online===true;return peerOnline?'Sedang berdering':'Memanggil...';}return labels[item?.state]||'';}
 async function startCall(target){const t=sync(),run=generation;if(busy||active||!enabled||!mediaEnabled||!contacts.some(user=>user.id===target&&user.availability!=='busy'&&user.availability!=='ringing'))return;
  mutation++;primePlayback();
  if(!startRequest||startRequest.target!==target)startRequest={target,requestId:root.crypto.randomUUID()};busy=true;render();
  try{const result=await rpc('startVoiceCall',startRequest);if(t!==token()||run!==generation)return;startRequest=null;active=result;if(!root.GDAP_NATIVE_VOICE)autoAudioId=result.id;status(callLabel(result));render();}
  catch(error){if(run===generation)status(error.message+' Jika jawaban server terputus, permintaan yang sama dipakai saat mencoba lagi.');}
  finally{if(run===generation){busy=false;render();await poll();}}
 }
 async function dial(event){event.preventDefault();await startCall(get('voiceContact')?.value);}
 function sdk(){if(root.LivekitClient)return Promise.resolve(root.LivekitClient);if(!sdkPromise)sdkPromise=new Promise((resolve,reject)=>{const script=doc.createElement('script');script.src='./vendor/livekit-client-2.25.0.js';script.onload=()=>root.LivekitClient?resolve(root.LivekitClient):reject(Error('Audio belum siap.'));script.onerror=()=>reject(Error('Modul audio gagal dimuat.'));doc.head.append(script);}).catch(error=>{sdkPromise=null;throw error;});return sdkPromise;}
 // This intent is memory-only and belongs to one call started/accepted by a click.
 // Loading, polling, push-open or restoring a session never creates this intent.
 function autoConnect(){if(autoAudioId&&autoAudioId===active?.id&&active.state==='accepted'&&active.canControl&&!root.GDAP_NATIVE_VOICE&&!busy&&!room&&!connecting){autoAudioId='';return connect();}}
 async function connect(){const t=sync(),id=active?.id,run=generation;if(busy||connecting||room||!mediaEnabled||active?.state!=='accepted'||!active.canControl)return;autoAudioId='';connecting=true;busy=true;const attempt=++audioAttempt;render();let candidate;
  const current=()=>run===generation&&attempt===audioAttempt&&t===token()&&active?.id===id&&active.state==='accepted'&&active.canControl;
  try{primePlayback();cueReady();const lk=await sdk();if(!current())return;const credentials=await rpc('getVoiceCallToken',{id});if(!current())return;
   candidate=new lk.Room(audioContext?{webAudioMix:{audioContext}}:undefined);room=candidate;
   if(lk.RoomEvent.AudioPlaybackStatusChanged)candidate.on(lk.RoomEvent.AudioPlaybackStatusChanged,()=>{if(room===candidate&&current()){playbackBlocked=candidate.canPlaybackAudio===false;if(playbackBlocked)status('Suara rekan diblokir browser. Tekan Aktifkan suara.');render();}});
   candidate.on(lk.RoomEvent.TrackSubscribed,track=>{if(room!==candidate||run!==generation||track.kind!==lk.Track.Kind.Audio)return;const audio=track.attach();audio.autoplay=true;audio.controls=true;audio.setAttribute('aria-label','Suara rekan');audioBox.append(audio);audio.play().catch(()=>{if(room===candidate&&current()){playbackBlocked=true;status('Tekan Aktifkan suara untuk mendengar rekan.');render();}});});candidate.on(lk.RoomEvent.TrackUnsubscribed,track=>{for(const element of track.detach())element.remove();});candidate.on(lk.RoomEvent.Disconnected,()=>{if(room===candidate){disconnect(true);status('Audio terputus. Anda dapat menyambungkan kembali selama panggilan masih aktif.');render();}});
   await candidate.connect(credentials.serverUrl,credentials.token);if(!current()||room!==candidate){candidate.disconnect();return;}
   await candidate.localParticipant.setMicrophoneEnabled(true);if(!current()||room!==candidate){candidate.disconnect();return;}connectedCallId=id;await candidate.startAudio().catch(()=>{if(current())playbackBlocked=true;});if(current()){playbackBlocked=playbackBlocked||candidate.canPlaybackAudio===false;status(playbackBlocked?'Mikrofon aktif. Tekan Aktifkan suara karena browser memblokir pemutaran.':'Audio tersambung. Mikrofon aktif.');}
  }catch(error){candidate?.disconnect();if(current()){disconnect();status('Audio belum tersambung. Izinkan mikrofon, lalu tekan Sambungkan audio untuk mencoba lagi.');render();}}
  finally{if(run===generation&&attempt===audioAttempt){connecting=false;busy=ending;render();}}
 }
 async function toggleMute(){if(!room||busy)return;const current=room,run=generation;busy=true;try{await current.localParticipant.setMicrophoneEnabled(muted);if(run===generation&&room===current)muted=!muted;}catch{status('Pengaturan mikrofon belum berhasil.');}finally{if(run===generation){busy=false;render();}}}
 async function history(){const t=sync(),run=generation;if(!t)return;try{const data=await rpc('getVoiceCallHistory',{});if(run!==generation)return;get('voiceHistory').replaceChildren(...data.items.map(item=>el('p',item.peer.name+' · '+labels[item.state]+' · '+new Date(item.createdAt).toLocaleString('id-ID',{timeZone:'Asia/Jakarta'}))));if(!data.items.length)get('voiceHistory').append(el('p','Belum ada riwayat panggilan.'));}catch(error){if(run===generation)status(error.message);}}
 async function openIncoming(id){
  if(typeof id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)||!sync())return;
  const run=generation;root.switchView?.('komandoView');
  try{await load();if(run!==generation)return;const item=await rpc('getVoiceCall',{id});if(run!==generation)return;
   if(item.direction!=='incoming'||!['ringing','accepted'].includes(item.state)){if(active?.id===id){disconnect(true);active=null;render();}status('Panggilan ini sudah berakhir. Periksa riwayat telepon.');return;}
   if(active&&active.id!==item.id)disconnect();active=item;render();status(item.canControl?(root.GDAP_NATIVE_VOICE?'Panggilan masuk. Pilih Terima, lalu Sambungkan audio untuk menggunakan mikrofon.':'Panggilan masuk. Pilih Terima untuk menyambungkan audio. Izinkan mikrofon jika diminta.'):'Panggilan sudah digunakan pada perangkat lain.');
  }catch(error){if(run===generation)status(error.message||'Panggilan sudah tidak tersedia.');}
 }
 function nativeState(data){sync();if(!data||typeof data!=='object'||!token())return;
  if(['connecting','active','reconnecting'].includes(data.state)&&typeof data.id==='string'&&/^[a-f0-9-]{36}$/i.test(data.id)){nativeId=data.id;disconnect();status(data.state==='active'?(data.muted?'Audio APK tersambung. Mikrofon disenyapkan.':'Audio APK tersambung. Mikrofon aktif.'):'APK sedang menyambungkan audio…');}
  else if(data.state==='ended'||data.state==='idle'){nativeId='';status('Audio APK tidak aktif. Periksa status panggilan sebelum menyambungkan kembali.');}
  render();
 }
 function suspend(){root.GDAP_VOICE_ROOMS?.suspend();const c=active,t=token();disconnect();if(c?.canControl&&c.state==='accepted'&&nativeId!==c.id)root.fetch(root.GDAP_CONFIG.rpcUrl,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+t},body:JSON.stringify({method:'endVoiceCall',args:[{id:c.id}]}),keepalive:true}).catch(()=>{});clear();}
 doc.addEventListener('DOMContentLoaded',()=>{get('voiceRefresh')?.addEventListener('click',load);get('voiceDialForm')?.addEventListener('submit',dial);get('voiceDirectorySearch')?.addEventListener('input',renderDirectory);get('voiceHistoryRefresh')?.addEventListener('click',history);});root.addEventListener('pagehide',suspend);doc.addEventListener('visibilitychange',()=>{if(doc.hidden){root.clearTimeout(timer);return;}ensurePresence().catch(()=>{});});root.addEventListener('focus',()=>{ensurePresence().catch(()=>{});});
 root.GDAP_VOICE=Object.freeze({load,sync(){const t=sync();if(t&&!doc.hidden)ensurePresence().catch(()=>{});return t;},suspend,openIncoming,nativeState});
})(window);
