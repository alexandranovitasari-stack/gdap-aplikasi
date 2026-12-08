(function(root){
 'use strict';
 const doc=root.document,get=id=>doc.getElementById(id),token=()=>root.localStorage.getItem('gdap_web_token')||'';
 const endpoint=()=>root.GDAP_CONFIG.rpcUrl.replace(/\/gdap-compatible$/,'/gdap-voice-rooms');
 let owner='',epoch=0,context=null,active=null,room=null,loading=false,creating=false,busy=false,timer,sdkPromise,audioContext,muted=true,soundBlocked=false,createRequest=null,ptt=false,keyboardPttHeld=false,pointerPttHeld=false,buttonSpaceHeld=false,pttQueue=Promise.resolve(),floor=false,nativeRoom=false,nativePending=null,nativeStateValue=null,loadError='',menuChannelCount=null,menuChannelCountFailed=false;
 let publisherRoom=null,preparedPublisher=null,burstId='',pressVersion=0,floorTimer=null,standbyButton=null,localCall=false;
 const el=(tag,text,classes='')=>{const e=doc.createElement(tag);e.className=classes;if(text!==undefined)e.textContent=text;return e;};
 const button=(text,fn,cls='btn btn-outline-primary')=>{const b=el('button',text,cls);b.type='button';b.addEventListener('click',fn);return b;};
 const status=value=>{const e=get('walkieStatus');if(e)e.textContent=value;};
 const visible=()=>!doc.hidden&&get('komandoView')?.classList.contains('active-view');
 const canMaintainSession=()=>!doc.hidden&&(visible()||!!active);
 async function rpc(operation,input={},t=token(),keepalive=false){
  if(!t)throw Error('Silakan login kembali.');
  const response=await root.fetch(endpoint(),{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+t},body:JSON.stringify({operation,input}),...(keepalive?{keepalive:true}:{signal:AbortSignal.timeout(12000)})});
  let data;try{data=await response.json();}catch{throw Error('Respons Walkie Talkie tidak tersedia.');}
  if(!response.ok||!data.ok)throw Error(data.error?.message||'Walkie Talkie belum dapat diproses.');
  return data.data;
 }
 function stopPublisher(){
  root.clearTimeout(floorTimer);floorTimer=null;const previous=publisherRoom;publisherRoom=null;floor=false;muted=true;
  if(previous){try{for(const p of previous.localParticipant?.audioTrackPublications?.values()||[])p.track?.stop();}catch{}try{Promise.resolve(previous.disconnect()).catch(()=>{});}catch{}}
 }
 function discardPreparedPublisher(){
  const previous=preparedPublisher;preparedPublisher=null;
  if(previous)try{Promise.resolve(previous.room.disconnect()).catch(()=>{});}catch{}
 }
 function preparePublisher(){
  const lk=root.LivekitClient,seat=active;
  if(preparedPublisher||nativeRoom||!seat?.connected||seat.pausedForCall||localCall||!room||!lk?.Room?.prototype?.prepareConnection)return;
  const prepared={room:new lk.Room(),owner:seat.owner,roomId:seat.roomId,ready:false};preparedPublisher=prepared;
  // DNS/TLS only: no token, media connection, permission prompt or microphone.
  Promise.resolve(prepared.room.prepareConnection('wss://gdap-team-dev-enwiygsx.livekit.cloud')).then(()=>{
   if(preparedPublisher===prepared)prepared.ready=true;
  }).catch(()=>{if(preparedPublisher===prepared)discardPreparedPublisher();});
 }
 function stopLocal(){
  pressVersion++;stopPublisher();discardPreparedPublisher();burstId='';
  const previous=room;room=null;muted=true;ptt=false;keyboardPttHeld=false;pointerPttHeld=false;buttonSpaceHeld=false;floor=false;soundBlocked=false;
  if(previous){try{for(const p of previous.localParticipant?.audioTrackPublications?.values()||[])p.track?.stop();}catch{}try{Promise.resolve(previous.disconnect()).catch(()=>{});}catch{}}
  get('walkieAudio')?.replaceChildren();
  if(audioContext){try{audioContext.close().catch(()=>{});}catch{}audioContext=null;}
 }
 function detach(message,notify=true){
  const previous=active,wasNative=nativeRoom;active=null;nativeRoom=false;nativePending=null;nativeStateValue=null;epoch++;busy=false;loading=false;creating=false;root.clearTimeout(timer);stopLocal();
  if(previous&&notify){if(wasNative)nativeCommand('leave',previous.roomId);else rpc('walkieLeave',{roomId:previous.roomId,requestId:previous.requestId},previous.owner,true).catch(()=>{});}
  if(message)status(message);
  render();
 }
 function sync(){
  const t=token();
  if(t!==owner){detach('',true);owner=t;context=null;loadError='';menuChannelCount=null;menuChannelCountFailed=false;createRequest=null;localCall=false;const form=get('walkieCreateForm');if(form){form.hidden=true;form.reset();}render();}
  return t;
 }
 function updateMenuChannelCount(count,failed=false){
  const badge=get('communicationWalkieCount'),summary=get('communicationWalkieSummary'),label=count!==null?count+' kanal aktif':failed?'Jumlah kanal tidak tersedia':'Memuat kanal…';
  if(badge){badge.textContent=count!==null?String(count):failed?'!':'…';badge.hidden=count===null||count===0;badge.title=label;}
  if(summary)summary.textContent=label;
  root.GDAP_COMMUNICATION_COUNTS?.set('walkie',count);
 }
 async function refreshMenuCount(){
  const t=sync();if(!t)return;
  try{const data=await rpc('walkieList',{},t);if(t!==token())return;if(!Array.isArray(data.rooms))throw Error('Daftar kanal belum dapat dimuat.');menuChannelCount=data.rooms.length;menuChannelCountFailed=false;loadError='';updateMenuChannelCount(menuChannelCount);}
  catch(error){if(t===token()){menuChannelCount=null;menuChannelCountFailed=true;updateMenuChannelCount(null,true);status(error.message||'Jumlah kanal tidak tersedia.');}}
 }
 function schedule(delay=15000){root.clearTimeout(timer);if(owner===token()&&owner&&canMaintainSession())timer=root.setTimeout(()=>refresh(),delay);}
 function participants(item){
  const wrap=el('div',undefined,'walkie-participants'),speaker=item.speaker?.identity;
  if(!item.participants.length)wrap.append(el('p','Belum ada peserta di ruang ini.','text-muted small mb-0'));
  for(const person of item.participants){
   const speaking=person.speaking===true||person.identity===speaker;
   const line=el('div',undefined,'walkie-person');const avatar=el('span',(person.name||'?').trim().slice(0,2).toUpperCase(),'walkie-avatar');
   const info=el('div',undefined,'walkie-person-info');info.append(el('strong',person.name),el('small',speaking?'Sedang berbicara':person.connected?'Mendengarkan':'Sedang masuk'));
   const flag=el('span',speaking?'ON MIC':person.connected?'HADIR':'MENGHUBUNGKAN','walkie-person-state');
   if(speaking)flag.classList.add('walkie-speaking');
   line.append(avatar,info,flag);wrap.append(line);
  }
  return wrap;
 }
 function render(){
  renderStandby();
  const list=get('walkieRoomList'),panel=get('walkieActivePanel'),create=get('walkieCreate'),refreshBtn=get('walkieRefresh');if(!list||!panel)return;
  if(refreshBtn)refreshBtn.disabled=loading||busy;
  if(create){create.hidden=!context?.canCreate;create.disabled=!context?.ready||!!active||busy;}
  const rooms=context?.rooms||[],count=menuChannelCount!==null||menuChannelCountFailed?menuChannelCount:context?rooms.length:null;
  updateMenuChannelCount(count,menuChannelCountFailed||(!context&&!!loadError));
  list.replaceChildren();
  if(!rooms.length){
   if(context)list.append(el('div',context.ready?'Belum ada kanal. Tekan Buat kanal, lalu ajak rekan bergabung.':'Belum ada kanal yang dapat digunakan. Pembuatan kanal tersedia setelah layanan siap.','walkie-empty'));
   else if(loading)list.append(el('div','Memeriksa ruang Walkie Talkie…','walkie-empty'));
   else if(loadError){const empty=el('div','Kanal belum dapat dimuat. '+loadError,'walkie-empty');empty.append(button('Coba lagi',refresh,'btn btn-outline-primary'));list.append(empty);}
   else list.append(el('div','Kanal belum dimuat. Tekan Muat kanal untuk memeriksa.','walkie-empty'));
  }
  for(const item of rooms){
   const card=el('article',undefined,'walkie-card');if(active?.roomId===item.id)card.classList.add('walkie-card-active');
   const heading=el('div',undefined,'walkie-card-heading'),title=el('h4',item.title,'h6 mb-0'),count=el('span',item.participants.length+' peserta','walkie-count');
   heading.append(title,count);card.append(heading);
   const speaker=item.speaker?.name;
   card.append(el('p',speaker?'Sedang digunakan oleh '+speaker:'Kanal kosong — tekan dan tahan untuk bicara.','small text-muted mb-2'),participants(item));
   const actions=el('div',undefined,'walkie-actions');
   if(active?.roomId===item.id)actions.append(el('span',(nativeRoom?nativeStateValue?.state==='active':!!room)?'Anda berada di kanal ini':'Menyambungkan…','walkie-live'));
   else if(item.mySeat)actions.append(el('span','Sesi kanal ini sudah digunakan.','small text-muted'));
   else{
    const join=button('Gabung kanal',()=>joinRoom(item),'btn btn-primary');
    join.disabled=!!active||busy||!context.ready||item.participants.length>=item.capacity;actions.append(join);
   }
   if(item.canClose){const close=button('Tutup kanal',()=>closeRoom(item),'btn btn-outline-danger');close.disabled=busy||!!active;actions.append(close);}
   card.append(actions);list.append(card);
  }
  panel.hidden=!active;
  if(active){
   get('walkieActiveName').textContent=active.title;
   const connected=active.connected&&(nativeRoom?nativeStateValue?.state==='active':!!room);
   const speaker=context?.rooms?.find(r=>r.id===active.roomId)?.speaker?.name;
   get('walkieActiveState').textContent=(active.pausedForCall||nativeStateValue?.state==='paused')?'Telepon mendapat prioritas. Walkie dijeda; akan kembali sebagai pendengar.':connected?(!muted?'MIC AKTIF — lepaskan Spasi atau tombol untuk mute.':ptt?'Menyiapkan giliran bicara. Mikrofon masih senyap.':speaker?speaker+' sedang berbicara. Tunggu giliran, atau tahan tombol untuk mencoba bicara.':'Terhubung. Tahan Spasi atau tombol untuk bicara.'):(nativeStateValue?.state==='reconnecting'?'Jaringan berubah. Mikrofon disenyapkan; menyambungkan kembali…':'Menyambungkan audio…');
   const pttButton=get('walkiePtt');if(pttButton){pttButton.disabled=!connected||!active.canPublish;pttButton.textContent=ptt?(muted?'Menyiapkan mikrofon… tetap tahan':'MIC AKTIF · lepas untuk mute'):'Tekan & tahan untuk bicara';pttButton.setAttribute('aria-label',ptt?(muted?'Menyiapkan mikrofon, tetap tahan tombol':'Mikrofon aktif, lepaskan tombol untuk mute'):'Tekan dan tahan untuk bicara');pttButton.setAttribute('aria-pressed',String(ptt));}
   get('walkieSound').hidden=nativeRoom||!room;
   get('walkieSound').textContent=soundBlocked?'Aktifkan suara':'Periksa suara';
  }
 }
 function renderStandby(){
  const host=get('mainApp')||doc.body;if(!host)return;
  if(!standbyButton){standbyButton=button('',()=>{if(typeof root.switchView==='function')root.switchView('komandoView');get('walkieActivePanel')?.scrollIntoView({behavior:'smooth',block:'center'});},'btn btn-outline-primary walkie-standby-banner');standbyButton.setAttribute('aria-live','polite');host.append(standbyButton);}
  const connected=active&&active.owner===token()&&(nativeRoom?!!nativeStateValue:!!room);
  standbyButton.hidden=!connected;
  if(connected){const state=nativeRoom?nativeStateValue?.state:(active.pausedForCall?'paused':active.connected?'active':'connecting');standbyButton.textContent='Walkie aktif · '+active.title+' · '+(state==='paused'?'Dijeda':state==='active'?(muted?'Mendengarkan':'Sedang berbicara'):'Menghubungkan')+' · Buka kontrol';}
 }
 async function refresh(){
  const t=sync();if(!t||!canMaintainSession()||loading||(busy&&!active?.connected)||creating)return;
  const run=epoch,seat=active,pulseBurst=burstId;loading=true;loadError='';
  if(!context)status('Memuat kanal Walkie Talkie…');
  render();
  try{
   const webSeat=seat?.connected&&!nativeRoom;
   const data=await rpc(webSeat?'walkiePulse':'walkieList',webSeat?{roomId:seat.roomId,requestId:seat.requestId,talking:ptt&&floor,burstId:pulseBurst}:{},t);
   if(run!==epoch||t!==token()||!canMaintainSession())return;
   if(webSeat&&pulseBurst===burstId&&floor&&(!data.floorHeld||!ptt)){pressVersion++;ptt=false;stopPublisher();status('Giliran bicara berakhir. Tekan kembali untuk mencoba.');}
   if(webSeat&&pulseBurst===burstId&&floor&&ptt){root.clearTimeout(floorTimer);floorTimer=root.setTimeout(()=>{if(floor){setPtt(false);status('Konfirmasi giliran terlambat. Mikrofon disenyapkan.');}},4500);}
   context=data;loadError='';
   if(webSeat&&(data.pausedForCall||localCall))pauseBrowserForCall(seat);
   else if(webSeat&&seat.pausedForCall){loading=false;await connectBrowserListener(seat);return;}
   if(seat&&!nativeRoom&&(!data.rooms.some(r=>r.id===seat.roomId&&r.mySeat?.mine&&r.mySeat.requestId===seat.requestId)||!data.ready)){
    detach('Kanal ditutup atau sesi berakhir. Audio dihentikan.');schedule();return;
   }
   if(!data.ready)status(data.message||'Layanan Walkie belum siap. Tekan Muat kanal untuk memeriksa kembali.');
   else if(!seat)status('Pilih atau buat kanal, lalu gabung sebagai pendengar. Tahan tombol hanya saat ingin berbicara.');
   render();
  }catch(e){if(run===epoch&&t===token()){if(seat){detach('Koneksi kanal terputus. Audio dihentikan; gabung lagi untuk melanjutkan.');schedule();}else{loadError=e.message;status(e.message);}}}
  finally{if(run===epoch){loading=false;render();schedule(seat?(seat.pausedForCall?2500:ptt&&floor?2000:8000):15000);}}
 }
 function sdk(){
  if(root.LivekitClient)return Promise.resolve(root.LivekitClient);
  if(!sdkPromise)sdkPromise=new Promise((resolve,reject)=>{const s=doc.createElement('script');s.src='./vendor/livekit-client-2.25.0.js';s.onload=()=>root.LivekitClient?resolve(root.LivekitClient):reject(Error('Modul audio belum siap.'));s.onerror=()=>reject(Error('Modul audio gagal dimuat.'));doc.head.append(s);}).catch(e=>{sdkPromise=null;throw e;});
  return sdkPromise;
 }
 function prime(){
  try{const C=root.AudioContext||root.webkitAudioContext;if(C&&!audioContext){audioContext=new C();audioContext.resume().catch(()=>{});}}catch{}
 }
 async function joinRoom(item){
  const t=sync();if(!visible()||!context?.ready||active||busy||!t)return;
  if(root.GDAP_ANDROID_APP?.applicationId==='id.gdap.woabsensi.dev'&&(root.GDAP_ANDROID_APP?.capabilities?.walkieRoomSessionOwner!==2||root.GDAP_ANDROID_APP?.capabilities?.walkieCallPriority!==1)){status('Perbarui APK GDAP DEV untuk Walkie dengan prioritas telepon.');return;}
  const seat={roomId:item.id,requestId:root.crypto.randomUUID(),owner:t,title:item.title,connected:false};active=seat;busy=true;loading=false;
  if(root.GDAP_ANDROID_APP?.applicationId==='id.gdap.woabsensi.dev'&&root.GDAP_ANDROID_APP?.capabilities?.walkieRoomSessionOwner===2){
   nativeRoom=true;nativePending=seat;nativeStateValue={state:'connecting',walkie:true};busy=false;render();status('Meminta izin mikrofon untuk menyambungkan Walkie Talkie…');
   root.location.href='gdapmigration://voice-room/join?roomId='+encodeURIComponent(seat.roomId)+'&requestId='+encodeURIComponent(seat.requestId)+'&title='+encodeURIComponent(seat.title)+'&mode=walkie';
   return;
  }
  return connectBrowserListener(seat);
 }
 function pauseBrowserForCall(seat){
  if(seat.pausedForCall)return;
  seat.pausedForCall=true;seat.canPublish=false;pressVersion++;ptt=false;keyboardPttHeld=false;pointerPttHeld=false;buttonSpaceHeld=false;discardPreparedPublisher();
  const burst=burstId;burstId='';stopPublisher();const previous=room;room=null;
  if(previous)try{Promise.resolve(previous.disconnect()).catch(()=>{});}catch{}
  get('walkieAudio')?.replaceChildren();
  if(burst)rpc('walkieTalk',{roomId:seat.roomId,requestId:seat.requestId,enabled:false,burstId:burst},seat.owner).catch(()=>{});
  status('Telepon mendapat prioritas. Walkie dijeda; akan kembali sebagai pendengar.');
 }
 async function connectBrowserListener(seat){
  const t=seat.owner;busy=true;seat.pausedForCall=false;
  const run=++epoch,current=()=>run===epoch&&active===seat&&t===token()&&canMaintainSession();
  prime();render();status('Menyambungkan ke kanal…');let candidate;
  try{
   const lk=await sdk();if(!current())return;
   const keys=await rpc('walkieJoin',{roomId:seat.roomId,requestId:seat.requestId},t);
   if(!current()){rpc('walkieLeave',{roomId:seat.roomId,requestId:seat.requestId},t,true).catch(()=>{});return;}
   if(keys.protocol!==2||keys.canPublish!==false||!keys.canTalk)throw Error('Perbarui aplikasi untuk Walkie Talkie versi baru.');
   candidate=new lk.Room(audioContext?{webAudioMix:{audioContext}}:undefined);room=candidate;
   candidate.on(lk.RoomEvent.TrackSubscribed,track=>{
    if(!current()||room!==candidate||track.kind!==lk.Track.Kind.Audio)return;
    const audio=track.attach();audio.autoplay=true;audio.controls=false;get('walkieAudio')?.append(audio);
    audio.play().catch(()=>{if(current()){soundBlocked=true;status('Tekan Aktifkan suara untuk mendengar peserta.');render();}});
   });
   candidate.on(lk.RoomEvent.TrackUnsubscribed,track=>{for(const element of track.detach())element.remove();});
   candidate.on(lk.RoomEvent.AudioPlaybackStatusChanged,()=>{if(current()){soundBlocked=candidate.canPlaybackAudio===false;render();}});
   candidate.on(lk.RoomEvent.Disconnected,()=>{if(current()&&room===candidate){detach('Audio terputus. Silakan gabung kembali.');schedule();}});
   candidate.on(lk.RoomEvent.Reconnecting,()=>{if(current()&&room===candidate){detach('Jaringan tidak stabil. Audio dihentikan.');schedule();}});
   await candidate.connect(keys.serverUrl,keys.token);
   if(!current()||room!==candidate){candidate.disconnect();return;}
   await candidate.startAudio().catch(()=>{if(current())soundBlocked=true;});
   if(!current()||room!==candidate){candidate.disconnect();return;}
   seat.connected=true;seat.canPublish=keys.canTalk===true;muted=true;busy=false;preparePublisher();status(soundBlocked?'Terhubung. Tekan Aktifkan suara jika peserta belum terdengar.':'Terhubung. Mikrofon senyap. Tahan Spasi atau tombol untuk bicara.');render();get('walkieActivePanel')?.scrollIntoView?.({behavior:'smooth',block:'center'});await refresh();
  }catch(e){
   if(candidate&&room!==candidate)candidate.disconnect().catch(()=>{});
   if(current()){detach(e.message||'Belum dapat bergabung. Periksa jaringan.');schedule();}
  }finally{if(current()){busy=false;render();schedule(active?.connected?8000:15000);}}
 }
 async function activateSound(){if(!room||!active?.connected)return;const candidate=room,run=epoch;try{await candidate.startAudio();if(run===epoch){soundBlocked=candidate.canPlaybackAudio===false;status(soundBlocked?'Browser masih memblokir suara.':'Suara kanal diaktifkan.');render();}}catch{if(run===epoch)status('Periksa izin suara browser.');}}
 function nativeCommand(action,roomId){root.location.href='gdapmigration://voice-room/'+action+'?roomId='+encodeURIComponent(roomId);}
 async function setPtt(enabled){
  const seat=active,listener=room,run=epoch;
  if(!seat?.connected||!seat.canPublish||ptt===enabled)return;
  ptt=enabled;const version=++pressVersion;render();
  if(nativeRoom){nativeCommand(enabled?'talk-on':'talk-off',seat.roomId);return;}
  const release=id=>id?rpc('walkieTalk',{roomId:seat.roomId,requestId:seat.requestId,enabled:false,burstId:id},seat.owner,true).catch(()=>{}):Promise.resolve();
  if(!enabled){const previousBurst=burstId;burstId='';stopPublisher();preparePublisher();await release(previousBurst);if(run===epoch){status('Mikrofon senyap.');await refresh();}return;}
  if(!listener||doc.hidden){ptt=false;return;}
  const id=root.crypto.randomUUID();burstId=id;
  const current=()=>run===epoch&&version===pressVersion&&active===seat&&room===listener&&seat.owner===token()&&ptt&&!doc.hidden;
  let candidate;
  try{
   const grant=await rpc('walkieTalk',{roomId:seat.roomId,requestId:seat.requestId,enabled:true,burstId:id},seat.owner);
   if(!current()){await release(id);return;}
   if(!grant.granted){ptt=false;burstId='';const message=grant.speaker?grant.speaker+' sedang berbicara. Tunggu sampai kanal kosong.':grant.releasing?'Pembicara sebelumnya sedang menyelesaikan giliran. Tunggu sebentar.':'Kanal sedang digunakan. Tunggu sampai giliran tersedia.';status(message);render();return;}
   const keys=grant.publisher;
   if(!keys||keys.burstId!==id||keys.canPublish!==true||keys.canPublishCamera!==false)throw Error('Izin bicara tidak valid.');
   floor=true;floorTimer=root.setTimeout(()=>{setPtt(false);status('Konfirmasi giliran terlambat. Mikrofon disenyapkan.');},4500);schedule(2000);
   const lk=await sdk();if(!current()){await release(id);return;}
   const prepared=preparedPublisher;
   if(prepared?.ready&&prepared.owner===seat.owner&&prepared.roomId===seat.roomId){candidate=prepared.room;preparedPublisher=null;}
   else {discardPreparedPublisher();candidate=new lk.Room();}
   publisherRoom=candidate;
   const lost=()=>{if(current()&&publisherRoom===candidate){setPtt(false);status('Sambungan bicara terputus. Mikrofon disenyapkan.');}};
   candidate.on(lk.RoomEvent.Disconnected,lost);candidate.on(lk.RoomEvent.Reconnecting,lost);
   await candidate.connect(keys.serverUrl,keys.token);
   if(!current()||publisherRoom!==candidate){candidate.disconnect();await release(id);return;}
   await candidate.localParticipant.setMicrophoneEnabled(true);
   if(!current()||publisherRoom!==candidate){for(const p of candidate.localParticipant.audioTrackPublications?.values()||[])p.track?.stop();candidate.disconnect();await release(id);return;}
   muted=false;status('MIC AKTIF — lepaskan tombol atau Spasi untuk mute.');
  }catch(error){
   if(current()){ptt=false;burstId='';stopPublisher();status(error.message||'Mikrofon belum dapat diaktifkan.');}
   if(candidate&&publisherRoom!==candidate){try{candidate.disconnect();}catch{}}
   await release(id);
  }finally{if(run===epoch){render();if(active?.connected)schedule(ptt&&floor?2000:8000);}}
 }
 function updatePttFromControls(){return setPtt(pointerPttHeld||keyboardPttHeld||buttonSpaceHeld);}
 async function leaveRoom(){
  if(!active)return;const seat=active;
  if(nativeRoom){root.location.href='gdapmigration://voice-room/leave?roomId='+encodeURIComponent(seat.roomId);status('Menutup sesi Walkie Talkie…');return;}
  detach('Keluar dari kanal. Audio dihentikan.',false);status('Menyelesaikan sesi kanal…');const run=epoch;let confirmed=false;
  try{await rpc('walkieLeave',{roomId:seat.roomId,requestId:seat.requestId},seat.owner,true);confirmed=true;}catch{}
  if(run===epoch){status(confirmed?'Anda telah keluar.':'Audio lokal berhenti. Server akan membersihkan sesi.');await refresh();}
 }
 function openCreate(){
  if(!context?.canCreate||creating||active||busy)return;const form=get('walkieCreateForm');form.hidden=!form.hidden;if(form.hidden)return;get('walkieTitleInput')?.focus();
 }
 async function createRoom(event){
  event.preventDefault();const t=sync();if(!context?.canCreate||creating||busy||active||!visible())return;
  const title=get('walkieTitleInput').value.trim();if(!title){status('Masukkan nama kanal.');return;}
  if(createRequest?.title!==title)createRequest={title,id:root.crypto.randomUUID()};
  creating=true;const run=epoch;get('walkieCreateSubmit').disabled=true;status('Membuat ruang Walkie Talkie…');
  try{context=await rpc('walkieCreate',{title,requestId:createRequest.id},t);if(run!==epoch||t!==token())return;createRequest=null;get('walkieCreateForm').reset();get('walkieCreateForm').hidden=true;status('Kanal berhasil dibuat. Semua anggota dapat bergabung tanpa kursi.');render();}
  catch(e){if(run===epoch)status(e.message+' Isian dipertahankan.');}
  finally{if(run===epoch){creating=false;get('walkieCreateSubmit').disabled=false;schedule();}}
 }
 async function closeRoom(item){
  if(!item.canClose||busy||active||!root.confirm('Tutup kanal "'+item.title+'"? Semua sesi di kanal ini akan diakhiri.'))return;
  const t=sync(),run=epoch;busy=true;render();
  try{await rpc('walkieClose',{roomId:item.id},t);if(run===epoch)status('Kanal Walkie Talkie telah ditutup.');}
  catch(e){if(run===epoch)status(e.message);}
  finally{if(run===epoch){busy=false;await refresh();}}
 }
 function nativeState(value){
  if(!value||value.walkie!==true||typeof value.state!=='string')return;
  // Adopt the current account before restoring the service snapshot. Otherwise
  // the first load after rebuilding the WebView mistakes this for an old login
  // and sends leave to a still-active native listener.
  if(!sync())return;
  if(value.state==='idle'||value.state==='ended'){
   if(!nativeRoom&&!nativePending)return;
   if(value.id&&active&&value.id!==active.roomId)return;
   const message=value.message||'Sesi Walkie Talkie telah berakhir.';
   active=null;nativeRoom=false;nativePending=null;nativeStateValue=null;ptt=false;muted=true;epoch++;stopLocal();status(message);render();schedule(100);return;
  }
  if(!['connecting','active','reconnecting','paused'].includes(value.state)||!value.id||!value.requestId)return;
  if(nativePending&&value.id!==nativePending.roomId)return;
  if(active&&active.roomId!==value.id)return;
  if(!active)active={roomId:value.id,requestId:value.requestId,owner:token(),title:value.title||'Walkie Talkie',connected:false,canPublish:false};
  nativeRoom=true;nativePending=value.state==='active'?null:nativePending;nativeStateValue=value;
  active.title=value.title||active.title;active.connected=value.state==='active';active.canPublish=value.canPublish===true;
  ptt=value.muted===false;muted=!ptt;status(value.message||(active.connected?'Walkie Talkie terhubung.':'Menyambungkan Walkie Talkie…'));render();schedule(active.connected?8000:15000);
 }
 function nativeError(roomId,message){
  if(!nativePending||nativePending.roomId!==roomId)return;
  active=null;nativeRoom=false;nativePending=null;nativeStateValue=null;ptt=false;muted=true;status(message||'Izin Walkie Talkie belum diberikan.');render();
 }
 function suspend(){
  keyboardPttHeld=false;pointerPttHeld=false;buttonSpaceHeld=false;
  if(nativeRoom){setPtt(false);root.clearTimeout(timer);return;}
  if(active)detach('Sesi Walkie Talkie dihentikan. Gabung kembali untuk melanjutkan.');
  root.clearTimeout(timer);
 }
 function callState(inProgress){
  const previous=localCall;localCall=inProgress===true;
  if(!localCall||previous||!active)return;
  if(nativeRoom)nativeCommand('pause-call',active.roomId);
  else {pauseBrowserForCall(active);render();schedule(2500);}
 }
 function keyboardTarget(target){return target?.closest?.('input,textarea,select,[contenteditable="true"]');}
 doc.addEventListener('DOMContentLoaded',()=>{
  get('walkieRefresh')?.addEventListener('click',refresh);get('walkieCreate')?.addEventListener('click',openCreate);
  get('walkieCreateForm')?.addEventListener('submit',createRoom);get('walkieCreateCancel')?.addEventListener('click',()=>{get('walkieCreateForm').hidden=true;});
  get('walkieSound')?.addEventListener('click',activateSound);get('walkieLeave')?.addEventListener('click',leaveRoom);
  const pttButton=get('walkiePtt');
  pttButton?.addEventListener('pointerdown',event=>{if(event.isPrimary===false)return;event.preventDefault();pointerPttHeld=true;try{pttButton.setPointerCapture(event.pointerId);}catch{}return updatePttFromControls();});
  const releasePointer=()=>{pointerPttHeld=false;return updatePttFromControls();};
  pttButton?.addEventListener('pointerup',releasePointer);pttButton?.addEventListener('pointercancel',releasePointer);pttButton?.addEventListener('lostpointercapture',releasePointer);pttButton?.addEventListener('blur',releasePointer);
  doc.addEventListener('keydown',event=>{
   if(event.code!=='Space'||!active?.connected||nativeRoom||keyboardTarget(event.target))return;
   event.preventDefault();
   if(event.ctrlKey||event.altKey||event.metaKey||event.shiftKey||event.repeat)return;
   keyboardPttHeld=true;return updatePttFromControls();
  });
  doc.addEventListener('keyup',event=>{if(keyboardPttHeld&&event.code==='Space'){keyboardPttHeld=false;event.preventDefault();return updatePttFromControls();}});
  pttButton?.addEventListener('keydown',event=>{if(event.code==='Space'&&!event.repeat){buttonSpaceHeld=true;event.preventDefault();return updatePttFromControls();}});
  pttButton?.addEventListener('keyup',event=>{if(event.code==='Space'){buttonSpaceHeld=false;event.preventDefault();return updatePttFromControls();}});
 });
 doc.addEventListener('visibilitychange',()=>{if(doc.hidden)suspend();else if(visible())refresh();});
 root.addEventListener('blur',()=>{keyboardPttHeld=false;pointerPttHeld=false;buttonSpaceHeld=false;setPtt(false);});
 root.addEventListener('pagehide',suspend);
 root.addEventListener('storage',event=>{if(event.key==='gdap_web_token')sync();});
 root.GDAP_WALKIE_ROOMS=Object.freeze({load:refresh,refreshMenuCount,sync,suspend,nativeState,nativeError,callState});
 if(token())root.GDAP_COMMAND?.refreshCounts?.();
})(window);
