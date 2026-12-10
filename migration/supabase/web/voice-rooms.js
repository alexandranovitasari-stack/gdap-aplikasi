(function(root){
 'use strict';
 const doc=root.document,get=id=>doc.getElementById(id),token=()=>root.localStorage.getItem('gdap_web_token')||'';
 const endpoint=()=>root.GDAP_CONFIG.rpcUrl.replace(/\/gdap-compatible$/,'/gdap-voice-rooms');
 let owner='',epoch=0,context=null,active=null,room=null,loading=false,creating=false,busy=false,timer,sdkPromise,audioContext,muted=true,soundBlocked=false,speakers=new Set(),createRequest=null,nativeRoom=false,nativePending=null,nativeStateValue=null,roomListFailed=false,menuRoomCount=null,menuRoomCountFailed=false,passwordRoomId='';
 const el=(tag,text,classes='')=>{const e=doc.createElement(tag);e.className=classes;if(text!==undefined)e.textContent=text;return e;};
 const button=(text,fn,cls='btn btn-outline-primary')=>{const b=el('button',text,cls);b.type='button';b.addEventListener('click',fn);return b;};
 async function passwordFingerprint(value){
  if(!value)return '';
  if(!root.crypto?.subtle||!root.TextEncoder)throw Error('Perangkat belum mendukung pembuatan ruang dengan sandi.');
  const digest=await root.crypto.subtle.digest('SHA-256',new root.TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
 }
 const status=(value)=>{const e=get('vrStatus');if(e)e.textContent=value;};
 const revealRoom=()=>get('vrActivePanel')?.scrollIntoView?.({behavior:'smooth',block:'center'});
 const visible=()=>!doc.hidden&&get('komandoView')?.classList.contains('active-view');
 let cameraOn=false,cameraBusy=false,chatTimer,chatRoom='',chatOwner='',chatSending=false,chatRequest=null,chatLoading=false,chatRun=0,chatMore=false,chatSignature='',chatCanModerate=false,chatRevision=null,ownerTransfer=null,roomChatElement=null;
 const videoTiles=new Map(),chatMessages=new Map();
 function socialUI(){
  const panel=get('vrActivePanel');if(!panel||get('vrChat'))return;
  const actions=el('div',undefined,'vr-actions mt-3');
  const camera=button('Aktifkan kamera',toggleCamera);camera.id='vrCamera';camera.setAttribute('aria-pressed','false');
  const nativeVideo=button('Buka video ruang',()=>{if(active?.connected&&nativeRoom)nativeCommand('video',active.roomId);});nativeVideo.id='vrNativeVideo';nativeVideo.hidden=true;
  actions.append(camera,nativeVideo);panel.append(actions,el('p','Kamera hanya untuk pemegang kursi dan awalnya mati. Video tampil langsung di kartu kursi.','small text-muted mt-2'));
  const chat=el('section',undefined,'vr-chat');chat.id='vrChat';chat.setAttribute('aria-label','Chat umum ruang');
  const heading=el('h5','Chat ruang','h6'),more=button('Pesan sebelumnya',()=>loadChat(true));more.id='vrChatMore';more.hidden=true;
  const messages=el('div',undefined,'vr-messages');messages.id='vrMessages';messages.setAttribute('role','log');messages.setAttribute('aria-label','Pesan ruang');
  const state=el('p','Pesan hanya tersedia bagi peserta di ruang ini.','small text-muted');state.id='vrChatStatus';state.setAttribute('role','status');
  const form=el('form',undefined,'vr-chat-compose'),label=el('label','Pesan','visually-hidden'),input=el('textarea');form.id='vrChatForm';input.id='vrChatInput';input.className='form-control';input.rows=2;input.maxLength=2000;input.placeholder='Tulis pesan ke semua peserta ruang…';label.htmlFor=input.id;
  const send=el('button','Kirim','btn btn-primary');send.type='submit';send.id='vrChatSend';form.append(label,input,send);form.addEventListener('submit',sendChat);
  chat.append(heading,more,messages,state,form);roomChatElement=chat;panel.append(chat);
 }
 function clearSocial(){
  root.clearTimeout(chatTimer);chatRun++;chatRoom='';chatOwner='';chatSending=false;chatRequest=null;chatLoading=false;chatSignature='';chatCanModerate=false;chatRevision=null;chatMessages.clear();
  get('vrMessages')?.replaceChildren();if(get('vrChatInput'))get('vrChatInput').value='';
  for(const tile of videoTiles.values())tile.remove();videoTiles.clear();cameraOn=false;cameraBusy=false;
 }
 function renderSocial(){
  socialUI();const ready=!!active?.connected&&!busy;
  const currentRoom=context?.rooms?.find(item=>item.id===active?.roomId);
  const chatSessionReady=nativeRoom||(currentRoom?.mySeat?.mine===true&&currentRoom.mySeat.requestId===active?.requestId);
  if(currentRoom&&chatCanModerate&&!currentRoom.canClose){chatCanModerate=false;chatSignature='';showMessages();}
  if(get('vrCamera')){get('vrCamera').hidden=nativeRoom;get('vrCamera').disabled=!ready||!active?.canPublish||cameraBusy;get('vrCamera').textContent=cameraOn?'Matikan kamera':'Aktifkan kamera';get('vrCamera').setAttribute('aria-pressed',String(cameraOn));}
  if(get('vrNativeVideo')){get('vrNativeVideo').hidden=!nativeRoom;get('vrNativeVideo').disabled=!ready||root.GDAP_ANDROID_APP?.capabilities?.roomVideo!==1;get('vrNativeVideo').textContent=root.GDAP_ANDROID_APP?.capabilities?.roomVideo===1?'Buka video ruang':'Perbarui APK untuk video ruang';}
  if(get('vrChatSend'))get('vrChatSend').disabled=!ready||chatSending;
  if(active?.connected&&chatSessionReady&&(chatRoom!==active.roomId||chatOwner!==active.owner)){
   if(chatRoom)clearSocial();chatRoom=active.roomId;chatOwner=active.owner;loadChat();
  }
 }
 function messageStatus(text){if(get('vrChatStatus'))get('vrChatStatus').textContent=text;}
 function showMessages(older=false){
  const list=get('vrMessages');if(!list)return;const messages=[...chatMessages.values()].sort((a,b)=>BigInt(a.id)<BigInt(b.id)?-1:1),signature=JSON.stringify([chatCanModerate,messages]);if(signature===chatSignature)return;chatSignature=signature;
  const previousTop=list.scrollTop,previousHeight=list.scrollHeight,bottom=previousHeight-previousTop-list.clientHeight<70;
  list.replaceChildren();
  for(const msg of messages){
   const card=el('article',undefined,'vr-message'+(msg.mine?' vr-message-mine':''));const heading=el('div',undefined,'vr-message-heading');heading.append(el('strong',msg.name),el('small',new Date(msg.createdAt).toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'})));card.append(heading,el('p',msg.deleted?'Pesan dihapus oleh pengelola.':msg.body));
   if(chatCanModerate&&!msg.deleted){const remove=button('Hapus pesan',()=>deleteChatMessage(msg),'btn btn-sm btn-outline-danger');remove.setAttribute('aria-label','Hapus pesan '+msg.id);card.append(remove);}list.append(card);
  }
  list.scrollTop=older?previousTop+list.scrollHeight-previousHeight:bottom?list.scrollHeight:previousTop;
 }
 async function loadChat(older=false){
  root.clearTimeout(chatTimer);const seat=active,run=chatRun;if(!seat?.connected||!visible()||chatLoading||busy)return;
  chatLoading=true;const input={roomId:seat.roomId,requestId:seat.requestId,before:older?([...chatMessages.keys()].sort((a,b)=>BigInt(a)<BigInt(b)?-1:1)[0]||'0'):'0'};
  try{
   let reset=false,data=await rpc('messages',input,seat.owner);if(run!==chatRun||active?.requestId!==seat.requestId||seat.owner!==token())return;
   if(chatRevision!==null&&data.revision!==undefined&&data.revision!==chatRevision){chatMessages.clear();chatSignature='';reset=true;if(older){data=await rpc('messages',{...input,before:'0'},seat.owner);if(run!==chatRun||active?.requestId!==seat.requestId||seat.owner!==token())return;older=false;}}
   if(data.revision!==undefined)chatRevision=data.revision;chatCanModerate=data.canModerate===true;
   for(const msg of data.messages)chatMessages.set(msg.id,msg);
   // Keep a bounded in-memory history; older messages can be loaded again.
   if(chatMessages.size>500){const ids=[...chatMessages.keys()].sort((a,b)=>BigInt(a)<BigInt(b)?-1:1);for(const id of (older?ids.slice(500):ids.slice(0,-500)))chatMessages.delete(id);}
   if(older||reset||!get('vrMessages')?.children?.length)chatMore=data.hasMore;
   if(get('vrChatMore'))get('vrChatMore').hidden=!chatMore;showMessages(older);messageStatus('Chat untuk semua peserta ruang ini.');
  }catch(e){if(run===chatRun)messageStatus(e.message+' Pesan yang diketik tetap tersedia.');}
  finally{if(run===chatRun){chatLoading=false;if(active?.connected&&visible())chatTimer=root.setTimeout(()=>loadChat(),4000);}}
 }
 async function sendChat(event){
  event.preventDefault();const seat=active,input=get('vrChatInput'),body=input?.value.trim(),run=chatRun;
  if(!body||!seat?.connected||busy||chatSending||!visible())return;
  if(chatRequest?.body!==body)chatRequest={body,clientId:root.crypto.randomUUID()};const request=chatRequest;
  chatSending=true;renderSocial();messageStatus('Mengirim pesan…');
  try{const msg=await rpc('sendMessage',{roomId:seat.roomId,requestId:seat.requestId,...request},seat.owner);if(run!==chatRun||seat.owner!==token())return;chatMessages.set(msg.id,msg);if(input.value.trim()===body)input.value='';chatRequest=null;showMessages();messageStatus('Pesan terkirim.');}
  catch(e){if(run===chatRun)messageStatus(e.message+' Tekan Kirim lagi untuk mencoba tanpa menggandakan pesan.');}
  finally{if(run===chatRun){chatSending=false;renderSocial();}}
 }
 async function deleteChatMessage(msg){
  const seat=active;if(!seat?.connected||!chatCanModerate||busy||msg.deleted||!root.confirm('Hapus pesan dari '+msg.name+' untuk seluruh peserta ruang?'))return;
  const success=await ownerAction('deleteMessage',{roomId:seat.roomId,messageId:msg.id});
  if(success&&active?.roomId===seat.roomId){const previous=chatMessages.get(msg.id);if(previous)chatMessages.set(msg.id,{...previous,deleted:true,body:'Pesan dihapus oleh pengelola.'});chatSignature='';showMessages();loadChat();}
 }
 function videoTile(track,identity,local=false){
  const key=identity+':'+track.sid;if(videoTiles.has(key))return;
  const tile=el('article',undefined,'vr-video-tile'),video=track.attach();video.autoplay=true;video.playsInline=true;video.muted=true;
  const person=context?.rooms?.find(r=>r.id===active?.roomId)?.participants?.find(p=>p.identity===identity);
  const caption=el('div',undefined,'vr-video-caption'),zoom=button('Perbesar',()=>{const expanded=tile.classList.toggle('vr-video-expanded');zoom.textContent=expanded?'Perkecil':'Perbesar';zoom.setAttribute('aria-pressed',String(expanded));},'btn btn-sm btn-outline-primary');zoom.setAttribute('aria-pressed','false');caption.append(el('span',local?'Anda':person?.name||'Peserta'),zoom);tile.append(video,caption);tile.voiceIdentity=identity;videoTiles.set(key,tile);mountVideoTiles(context?.rooms?.find(item=>item.id===active?.roomId)||{participants:[]});
 }
 function mountVideoTiles(item){
  for(const tile of videoTiles.values()){
   const person=item.participants?.find(p=>p.identity===tile.voiceIdentity&&p.speakerSeat);
   const chair=person&&get('vr-chair-'+item.id+'-'+person.speakerSeat);
   if(chair)chair.prepend(tile);
  }
 }
 function removeVideo(track){for(const element of track.detach())element.remove();for(const [key,tile]of videoTiles)if(key.endsWith(':'+track.sid)){tile.remove();videoTiles.delete(key);}}
 async function toggleCamera(){
  const seat=active,candidate=room,run=epoch;if(!seat?.connected||!seat.canPublish||busy||cameraBusy||!candidate||nativeRoom||!visible())return;
  cameraBusy=true;renderSocial();const enabled=!cameraOn;
  try{  const publication=await candidate.localParticipant.setCameraEnabled(enabled,{resolution:{width:640,height:360,frameRate:15}});if(run!==epoch||room!==candidate||!visible()){await candidate.localParticipant.setCameraEnabled(false);return;}cameraOn=enabled;if(publication?.track){if(enabled)videoTile(publication.track,seat.identity||candidate.localParticipant.identity,true);else removeVideo(publication.track);}status(enabled?'Kamera aktif. Peserta ruang dapat melihat Anda.':'Kamera dimatikan.');}
  catch{if(run===epoch)status('Kamera belum dapat diaktifkan. Periksa izin kamera.');}
  finally{if(run===epoch){cameraBusy=false;renderSocial();}}
 }
 async function rpc(operation,input={},t=token(),keepalive=false){
  if(!t)throw Error('Silakan login kembali.');
  const response=await root.fetch(endpoint(),{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+t},body:JSON.stringify({operation,input}),...(keepalive?{keepalive:true}:{signal:AbortSignal.timeout(12000)})});
  let data;try{data=await response.json();}catch{throw Error('Respons Voice Room tidak tersedia.');}
  if(!response.ok||!data.ok)throw Error(data.error?.message||'Voice Room belum dapat diproses.');
  return data.data;
 }
 function requirePasswordAccess(result){
  if(result?.passwordRejected===true)throw Error('Sandi ruang salah atau percobaan sementara dibatasi.');
  if(result?.passwordRequired===true)throw Error('Masukkan sandi ruang untuk bergabung.');
  return result;
 }
 function stopLocal(){
  clearSocial();
  const previous=room;room=null;muted=true;soundBlocked=false;speakers.clear();
  if(previous){try{for(const p of previous.localParticipant?.trackPublications?.values()||[])p.track?.stop();}catch{}try{Promise.resolve(previous.disconnect()).catch(()=>{});}catch{}}
  get('vrAudio')?.replaceChildren();
  if(audioContext){try{audioContext.close().catch(()=>{});}catch{}audioContext=null;}
 }
 function detach(message,notify=true){
  const previous=active,wasNative=nativeRoom;active=null;nativeRoom=false;nativePending=null;nativeStateValue=null;epoch++;busy=false;loading=false;creating=false;root.clearTimeout(timer);stopLocal();
  if(previous&&notify){if(wasNative)nativeCommand('leave',previous.roomId);else rpc('leave',{roomId:previous.roomId,requestId:previous.requestId},previous.owner,true).catch(()=>{});}
  if(message)status(message);
  render();
 }
 function sync(){
  const t=token();
  if(t!==owner){detach('',true);owner=t;context=null;roomListFailed=false;menuRoomCount=null;menuRoomCountFailed=false;createRequest=null;ownerTransfer=null;passwordRoomId='';const form=get('vrCreateForm');if(form){form.hidden=true;form.reset();}get('vrMembers')?.replaceChildren();render();}
  return t;
 }
 function updateMenuRoomCount(count,failed=false){
  const badge=get('communicationRoomCount'),summary=get('communicationRoomSummary'),label=count!==null?count+' grup aktif':failed?'Jumlah grup tidak tersedia':'Memuat grup aktif…';
  if(badge){badge.textContent=count!==null?String(count):failed?'!':'…';badge.hidden=count===null||count===0;badge.title=label;}
  if(summary)summary.textContent=label;
  root.GDAP_COMMUNICATION_COUNTS?.set('rooms',count);
 }
 async function refreshMenuCount(){
  const t=sync();if(!t)return;
  try{const data=await rpc('list',{},t);if(t!==token())return;if(!Array.isArray(data.rooms))throw Error('Daftar ruang belum dapat dimuat.');menuRoomCount=data.rooms.length;menuRoomCountFailed=false;roomListFailed=false;updateMenuRoomCount(menuRoomCount);}
  catch(error){if(t===token()){menuRoomCount=null;menuRoomCountFailed=true;updateMenuRoomCount(null,true);status(error.message||'Jumlah ruang tidak tersedia.');}}
 }
 function schedule(delay=15000){root.clearTimeout(timer);if(owner===token()&&owner&&visible())timer=root.setTimeout(()=>refresh(),delay);}
 function participantRows(item){
  const joined=active?.roomId===item.id&&active.connected;
  const wrap=el('div',undefined,'vr-participants');
  for(const p of item.participants||[]){
   const line=el('div',undefined,'vr-person');const avatar=el('span',(p.name||'?').trim().slice(0,2).toUpperCase(),'vr-avatar');
   const state=p.speakerSeat&&!joined?'Hadir':joined&&p.speakerSeat?'Kursi '+p.speakerSeat:p.connected?'Pendengar':'Sedang masuk';
   const info=el('div',undefined,'vr-person-info');info.append(el('strong',p.name),el('small',state));
   const flag=el('span',speakers.has(p.identity)?'Berbicara':p.connected?'Hadir':'Menghubungkan','vr-person-state');
   if(speakers.has(p.identity))flag.classList.add('vr-speaking');
   line.append(avatar,info,flag);wrap.append(line);
   if(item.canClose&&p.subject!==context?.me&&p.subject!==item.ownerSubject){const kick=button('Keluarkan',()=>kickParticipant(item,p),'btn btn-sm btn-outline-danger');kick.disabled=busy;kick.setAttribute('aria-label','Keluarkan '+p.name);line.append(kick);}
  }return wrap;
 }
 function participants(item){
  const people=item.participants||[],preview=el('div',undefined,'vr-member-preview'),faces=el('div',undefined,'vr-member-faces');
  for(const person of people.slice(0,5)){
   const avatar=el('span',(person.name||'?').trim().slice(0,2).toUpperCase(),'vr-avatar vr-avatar-preview');
   avatar.title=person.name||'Peserta';avatar.setAttribute('aria-label',person.name||'Peserta');faces.append(avatar);
  }
  if(people.length>5)faces.append(el('span','+'+(people.length-5),'vr-avatar vr-member-overflow'));
  preview.append(faces,el('span',people.length+' orang di ruang','vr-member-count'));
  if(!people.length)preview.append(el('span','Belum ada peserta','vr-member-empty'));
  else{const details=el('details',undefined,'vr-participant-details');details.append(el('summary',item.canClose?'Kelola peserta':'Lihat peserta'),participantRows(item));preview.append(details);}
  return preview;
 }
 function roomPasswordForm(item){
  const form=el('form',undefined,'vr-password-form'),field=el('div'),label=el('label','Sandi untuk bergabung','form-label'),input=el('input');
  input.id='vrRoomPassword-'+item.id;input.className='form-control';input.type='password';input.autocomplete='current-password';input.required=true;label.htmlFor=input.id;field.append(label,input);
  const submit=el('button','Gabung dengan sandi','btn btn-primary');submit.type='submit';const cancel=button('Batal',()=>{passwordRoomId='';render();});
  form.append(field,submit,cancel);form.addEventListener('submit',event=>{event.preventDefault();const password=input.value;input.value='';return joinRoom(item,password);});return form;
 }
 function render(){
  const list=get('vrRoomList'),panel=get('vrActivePanel'),create=get('vrCreate'),createPassword=get('vrCreatePassword'),refreshBtn=get('vrRefresh');if(!list||!panel)return;
  socialUI();
  const chatInput=get('vrChatInput'),restoreChatFocus=chatInput&&doc.activeElement===chatInput,selectionStart=restoreChatFocus?chatInput.selectionStart:null,selectionEnd=restoreChatFocus?chatInput.selectionEnd:null;
  const passwordInput=passwordRoomId?get('vrRoomPassword-'+passwordRoomId):null,passwordValue=passwordInput?.value,restorePasswordFocus=passwordInput&&doc.activeElement===passwordInput;
  if(roomChatElement)panel.append(roomChatElement);
  if(refreshBtn)refreshBtn.disabled=loading||busy;
  if(create){create.hidden=false;create.disabled=!!active||busy;}
  if(createPassword){createPassword.hidden=false;createPassword.disabled=!!active||busy;}
  const allRooms=context?.rooms||[],rooms=active?allRooms.filter(item=>item.id===active.roomId):allRooms,count=menuRoomCount!==null||menuRoomCountFailed?menuRoomCount:context?allRooms.length:null;
  if(passwordRoomId&&!allRooms.some(item=>item.id===passwordRoomId))passwordRoomId='';
  updateMenuRoomCount(count,menuRoomCountFailed||(!context&&roomListFailed));
  list.replaceChildren();
  if(!rooms.length)list.append(el('div',active?'Ruang yang sedang Anda masuki tidak tersedia.':context?'Belum ada ruang. Buat ruang komunitas untuk tim.':'Memeriksa ruang suara…','vr-empty'));
  for(const item of rooms){
   const card=el('article',undefined,'vr-card');if(active?.roomId===item.id)card.classList.add('vr-card-active');
   const privatePreview=item.privatePreview===true;
   const joined=active?.roomId===item.id&&active.connected;
   const heading=el('div',undefined,'vr-card-heading'),title=el('h4',item.title,'h6 mb-0'),count=el('span',privatePreview?'Ruang privat':item.participants.length+' peserta'+(joined?' · '+item.speakerSeats+' kursi':''),'vr-count'),layout=el('span',item.layout==='grid'?'Grid':'Sorotan','vr-layout-badge');
   heading.append(title,count,layout);
   card.append(heading,el('p',privatePreview?'Ruang dilindungi sandi. Daftar peserta hanya terlihat setelah berhasil bergabung.':item.ownerName?'Pemilik: '+item.ownerName:item.participants.length?'Ruang sedang digunakan':'Ruang tersedia','small text-muted mb-2'));
   if(!privatePreview)card.append(participants(item));
   const actions=el('div',undefined,'vr-actions');
   if(active?.roomId===item.id){actions.append(el('span',(nativeRoom?nativeStateValue?.state==='active':!!room)?'Anda berada di ruang ini':'Sedang menyambungkan…','vr-live'));}
   else if(item.mySeat)actions.append(el('span','Sesi ruang sudah digunakan; tunggu sesi sebelumnya berakhir.','small text-muted'));
   else{
    const join=button(item.blocked?'Akses ruang dibatasi':item.passwordProtected?(passwordRoomId===item.id?'Tutup':'Masukkan sandi'):'Gabung ruang',()=>{
     if(item.passwordProtected){passwordRoomId=passwordRoomId===item.id?'':item.id;render();return;}
     return joinRoom(item);
    },'btn btn-primary');
    join.disabled=item.blocked||!!active||busy||!context.ready||item.participants.length>=item.capacity;actions.append(join);
   }
   if(item.canClose){const close=button('Tutup ruang',()=>closeRoom(item),'btn btn-outline-danger');close.disabled=busy||!!active;actions.append(close);}
   card.append(actions);
   if(item.passwordProtected&&passwordRoomId===item.id&&!item.blocked)card.append(roomPasswordForm(item));
   communityControls(card,item);list.append(card);
  }
  panel.hidden=!active;
  if(active){
   get('vrActiveName').textContent=active.title;
   const connected=active.connected&&(nativeRoom?nativeStateValue?.state==='active':!!room);
   const chairLabel=active.speakerSeat?'Kursi '+active.speakerSeat:'Pemegang kursi';
   get('vrActiveState').textContent=connected?(active.canPublish?(muted?chairLabel+' · mikrofon senyap':chairLabel+' · mikrofon aktif'):'Terhubung sebagai pendengar. Tekan kursi kosong untuk mulai berbicara.'):(nativeStateValue?.state==='reconnecting'?'Jaringan berubah. Mikrofon disenyapkan; menyambungkan kembali…':'Menyambungkan audio…');
   const muteButton=get('vrMute');if(muteButton){muteButton.disabled=!connected||!active.canPublish||busy;muteButton.textContent=muted?'Aktifkan mikrofon':'Senyapkan mikrofon';muteButton.setAttribute('aria-label',muted?'Aktifkan mikrofon':'Senyapkan mikrofon');muteButton.setAttribute('aria-pressed',String(!muted));}
   get('vrSound').hidden=nativeRoom||!room;
   get('vrSound').textContent=soundBlocked?'Aktifkan suara':'Periksa suara';
  }
  renderSocial();
  if(active){const item=rooms.find(roomItem=>roomItem.id===active.roomId);if(item)mountVideoTiles(item);}
  if(restoreChatFocus){chatInput.focus();if(selectionStart!==null&&selectionEnd!==null)chatInput.setSelectionRange(selectionStart,selectionEnd);}
  if(passwordValue!==undefined){const input=get('vrRoomPassword-'+passwordRoomId);if(input){input.value=passwordValue;if(restorePasswordFocus)input.focus();}}
 }
 async function refresh(){
  const t=sync();if(!t||!visible()||loading||(busy&&!active?.connected)||creating)return;
  const run=epoch,seat=active;loading=true;
  if(!context)status('Memuat ruang suara…');
  try{
   // Native audio owns an Android session; this WebView token is a child session.
   // Only the native service may pulse/control its reservation.
   const webSeat=seat?.connected&&!nativeRoom;
   const data=await rpc(webSeat?'pulse':'list',webSeat?{roomId:seat.roomId,requestId:seat.requestId}:{},t);
   if(run!==epoch||t!==token()||!visible())return;
   context=data;roomListFailed=false;
   if(seat&&!nativeRoom&&(!data.rooms.some(r=>r.id===seat.roomId&&r.mySeat?.mine&&r.mySeat.requestId===seat.requestId)||!data.ready)){
    detach('Ruang ditutup atau sesi berakhir. Audio dihentikan.');schedule();return;
   }
   if(!data.ready)status('Layanan audio belum tersedia. Hubungi administrator.');
   else if(!seat)status('Pilih ruang untuk bergabung. Mikrofon akan tetap bisu.');
   render();
  }catch(e){if(run===epoch&&t===token()){roomListFailed=true;if(seat&&!nativeRoom){detach('Koneksi ruang terputus. Audio dihentikan; gabung lagi untuk melanjutkan.');schedule();}else status(e.message);}}
  finally{if(run===epoch){loading=false;render();schedule(seat?8000:15000);if(active?.connected&&visible())loadChat();}}
 }
 function sdk(){
  if(root.LivekitClient)return Promise.resolve(root.LivekitClient);
  if(!sdkPromise)sdkPromise=new Promise((resolve,reject)=>{const s=doc.createElement('script');s.src='./vendor/livekit-client-2.25.0.js';s.onload=()=>root.LivekitClient?resolve(root.LivekitClient):reject(Error('Modul audio belum siap.'));s.onerror=()=>reject(Error('Modul audio gagal dimuat.'));doc.head.append(s);}).catch(e=>{sdkPromise=null;throw e;});
  return sdkPromise;
 }
 function prime(){
  try{const C=root.AudioContext||root.webkitAudioContext;if(C&&!audioContext){audioContext=new C();audioContext.resume().catch(()=>{});}}catch{}
 }
 async function joinRoom(item,password){
  const t=sync();if(!visible()||!context?.ready||active||busy||!t||item.blocked)return;
  const protectedRoom=item.passwordProtected===true;
  if(protectedRoom&&!password){status('Isi sandi ruang untuk bergabung.');return;}
  const seat={roomId:item.id,requestId:root.crypto.randomUUID(),owner:t,title:item.title,connected:false};active=seat;busy=true;loading=false;
  if(root.GDAP_ANDROID_APP?.applicationId==='id.gdap.woabsensi.dev'&&root.GDAP_ANDROID_APP?.capabilities?.voiceRoomSessionOwner===1){
   nativeRoom=true;nativePending=seat;nativeStateValue={state:'connecting'};busy=false;render();status('Meminta izin mikrofon untuk menyambungkan Voice Room…');
   if(protectedRoom){
    try{requirePasswordAccess(await rpc('authorizeJoin',{roomId:seat.roomId,requestId:seat.requestId,password},t));}
    catch(error){if(active===seat){passwordRoomId=item.id;detach(error.message,false);schedule();}return;}
    if(t!==token()||active!==seat||!visible())return;
   }
   passwordRoomId='';
   root.location.href='gdapmigration://voice-room/join?roomId='+encodeURIComponent(seat.roomId)+'&requestId='+encodeURIComponent(seat.requestId)+'&title='+encodeURIComponent(seat.title);
   return;
  }
  const run=++epoch,current=()=>run===epoch&&active===seat&&t===token()&&visible();
  prime();render();status('Meminta izin bergabung…');let candidate;
  try{
   const lk=await sdk();if(!current())return;
   const keys=requirePasswordAccess(await rpc('join',{roomId:seat.roomId,requestId:seat.requestId,...(protectedRoom?{password}:{})},t));
   if(!current()){rpc('leave',{roomId:seat.roomId,requestId:seat.requestId},t,true).catch(()=>{});return;}
   passwordRoomId='';
   candidate=new lk.Room({adaptiveStream:true,dynacast:true,...(audioContext?{webAudioMix:{audioContext}}:{})});room=candidate;
   candidate.on(lk.RoomEvent.TrackSubscribed,(track,publication,participant)=>{
    if(!current()||room!==candidate)return;
    if(track.kind===lk.Track.Kind.Video){videoTile(track,participant.identity);return;}
    if(track.kind!==lk.Track.Kind.Audio)return;
    const audio=track.attach();audio.autoplay=true;audio.controls=false;get('vrAudio')?.append(audio);
    audio.play().catch(()=>{if(current()){soundBlocked=true;status('Tekan Aktifkan suara untuk mendengar peserta.');render();}});
   });
   candidate.on(lk.RoomEvent.TrackUnsubscribed,removeVideo);
   candidate.on(lk.RoomEvent.TrackMuted,publication=>{if(publication.track?.kind===lk.Track.Kind.Video)removeVideo(publication.track);});
   candidate.on(lk.RoomEvent.TrackUnmuted,(publication,participant)=>{if(current()&&publication.track?.kind===lk.Track.Kind.Video)videoTile(publication.track,participant.identity);});
   candidate.on(lk.RoomEvent.ActiveSpeakersChanged,people=>{if(current()){speakers=new Set(people.map(p=>p.identity));render();}});
   candidate.on(lk.RoomEvent.AudioPlaybackStatusChanged,()=>{if(current()){soundBlocked=candidate.canPlaybackAudio===false;render();}});
   candidate.on(lk.RoomEvent.Disconnected,()=>{if(current()&&room===candidate){detach('Audio terputus. Silakan gabung kembali.');schedule();}});
   candidate.on(lk.RoomEvent.Reconnecting,async()=>{
    if(!current()||room!==candidate)return;
    status('Jaringan tidak stabil. Menghubungkan kembali…');render();
    if(!seat.canPublish)return;
    try{await candidate.localParticipant.setMicrophoneEnabled(false);}
    catch{if(current()&&room===candidate){detach('Koneksi tidak stabil. Audio dihentikan.');schedule();}return;}
    if(current()&&room===candidate){muted=true;render();}
   });
   candidate.on(lk.RoomEvent.Reconnected,()=>{if(current()&&room===candidate){status(muted?'Koneksi pulih. Mikrofon tetap senyap.':'Koneksi pulih.');render();}});
   await candidate.connect(keys.serverUrl,keys.token);
   if(!current()||room!==candidate){candidate.disconnect();return;}
   // Joining never activates the microphone.
   await candidate.startAudio().catch(()=>{if(current())soundBlocked=true;});
   if(!current()||room!==candidate){candidate.disconnect();return;}
   seat.connected=true;seat.canPublish=keys.canPublish===true;seat.speakerSeat=keys.speakerSeat;seat.identity=keys.identity;muted=true;busy=false;status(soundBlocked?'Tekan Aktifkan suara jika peserta belum terdengar.':seat.canPublish?'Terhubung sebagai pemegang kursi. Mikrofon tetap senyap.':'Terhubung sebagai pendengar. Tekan kursi kosong untuk mulai berbicara.');render();revealRoom();await refresh();
  }catch(e){
   if(candidate&&room!==candidate)candidate.disconnect().catch(()=>{});
   if(current()){if(protectedRoom)passwordRoomId=item.id;detach(e.message||'Belum dapat bergabung. Periksa jaringan.');schedule();}
  }finally{if(current()){busy=false;render();schedule(active?.connected?8000:15000);}}
 }
 async function activateSound(){if(!room||!active?.connected)return;const candidate=room,run=epoch;try{await candidate.startAudio();if(run===epoch){soundBlocked=candidate.canPlaybackAudio===false;status(soundBlocked?'Browser masih memblokir suara.':'Suara ruang diaktifkan.');render();}}catch{if(run===epoch)status('Periksa izin suara browser.');}}
 function nativeCommand(action,roomId){root.location.href='gdapmigration://voice-room/'+action+'?roomId='+encodeURIComponent(roomId);}
 async function toggleMic(){
  const seat=active,candidate=room,run=epoch;
  if(!seat?.connected||!seat.canPublish||busy||seat.owner!==token())return;
  const enabled=muted;
  if(nativeRoom){muted=!enabled;render();nativeCommand(enabled?'talk-on':'talk-off',seat.roomId);return;}
  if(!candidate)return;
  busy=true;render();
  try{
   await candidate.localParticipant.setMicrophoneEnabled(enabled);
   if(run!==epoch||room!==candidate||!visible()){candidate.disconnect();return;}
   muted=!enabled;status(muted?'Mikrofon disenyapkan.':'Mikrofon aktif. Peserta dapat mendengar Anda.');
  }catch{if(run===epoch)status('Mikrofon belum diizinkan. Periksa izin mikrofon pada browser dan perangkat.');}
  finally{if(run===epoch){busy=false;render();schedule(8000);}}
 }
 async function leaveRoom(){if(!active)return;const seat=active; if(nativeRoom){root.location.href='gdapmigration://voice-room/leave?roomId='+encodeURIComponent(seat.roomId);status('Menutup sesi Voice Room…');return;}detach('Keluar dari ruang. Audio dihentikan.',false);status('Menyelesaikan sesi ruang…');const run=epoch;let confirmed=false;try{await rpc('leave',{roomId:seat.roomId,requestId:seat.requestId},seat.owner,true);confirmed=true;}catch{}if(run===epoch){status(confirmed?'Anda telah keluar.':'Audio lokal berhenti. Server akan membersihkan sesi.');await refresh();}}
 function openCreate(mode='open'){
  if(creating||active||busy)return;const form=get('vrCreateForm'),members=get('vrMembers');form.hidden=false;const access=get('vrAccessMode');if(access)access.value=mode;
  updatePasswordFields();
  form.scrollIntoView?.({behavior:'smooth',block:'start'});get('vrTitle')?.focus({preventScroll:true});
 }
 function updatePasswordFields(){
  const protectedRoom=get('vrAccessMode')?.value==='password',field=get('vrPasswordField'),password=get('vrPassword');
  doc.querySelectorAll?.('input[name="vrAccessChoice"]').forEach(choice=>{choice.checked=choice.value===(protectedRoom?'password':'open');});
  if(field)field.hidden=!protectedRoom;
  if(password){password.required=protectedRoom;if(!protectedRoom)password.value='';}
  get('vrMembers')?.replaceChildren(el('p',protectedRoom?'Ruang dengan sandi: peserta harus mengisi sandi yang benar sebelum bergabung.':'Ruang tanpa sandi: semua akun yang memiliki akses Voice Room dapat langsung bergabung.','text-muted small'));
 }
 async function createRoom(event){
  event.preventDefault();const t=sync();if(creating||busy||active||!visible())return;
  const fields={title:get('vrTitle').value.trim(),speakerSeats:Number(get('vrCapacity').value),layout:get('vrLayout').value};
  const passwordProtected=get('vrAccessMode')?.value==='password',password=passwordProtected?get('vrPassword')?.value||'':'';
  if(!fields.title){status('Masukkan nama ruang.');return;}
  if(!Number.isInteger(fields.speakerSeats)||fields.speakerSeats<1||fields.speakerSeats>20){status('Jumlah kursi harus 1 sampai 20.');return;}
  if(passwordProtected&&!password){status('Isi sandi ruang, atau pilih akses default tanpa sandi.');get('vrPassword')?.focus();return;}
  let fingerprint;
  try{fingerprint=JSON.stringify({...fields,passwordProtected})+':'+await passwordFingerprint(password);}catch(error){status(error.message);return;}
  if(createRequest?.fingerprint!==fingerprint)createRequest={fingerprint,id:root.crypto.randomUUID()};
  creating=true;const run=epoch;get('vrCreateSubmit').disabled=true;status('Membuat Voice Room…');
  try{const data=await rpc('create',{...fields,requestId:createRequest.id,...(passwordProtected?{password}:{})},t);if(run!==epoch||t!==token())return;context=data;createRequest=null;get('vrCreateForm').reset();get('vrAccessMode').value='open';updatePasswordFields();get('vrCreateForm').hidden=true;status('Ruang berhasil dibuat. Anggota dapat memilih kursi kosong untuk berbicara.');render();}
  catch(e){if(run===epoch)status(e.message+' Isian dipertahankan.');}
  finally{if(run===epoch){creating=false;get('vrCreateSubmit').disabled=false;schedule();}}
 }
 async function closeRoom(item){
  if(!item.canClose||busy||active||!root.confirm('Tutup ruang "'+item.title+'"? Semua sesi di ruang ini akan diakhiri.'))return;
  const t=sync(),run=epoch;busy=true;render();
  try{await rpc('close',{roomId:item.id},t);if(run===epoch)status('Ruang telah ditutup.');}catch(e){if(run===epoch)status(e.message);}
  finally{if(run===epoch){busy=false;await refresh();}}
 }
 function communityControls(card,item){
  const here=active?.roomId===item.id&&active.connected;
  const compatible=!nativeRoom||root.GDAP_ANDROID_APP?.capabilities?.directRoomChairs===1;
  if(here){
   const grid=el('div',undefined,'vr-chairs');grid.setAttribute('data-layout',item.layout==='grid'?'grid':'spotlight');
   for(let number=1;number<=item.speakerSeats;number++){
    const occupied=(item.chairs||[]).find(chair=>chair.seat===number),speaker=item.participants?.find(person=>person.speakerSeat===number);
    const locked=(item.lockedSeats||[]).includes(number);let chair;
    if(!occupied){
     chair=button('',()=>changeChair(item,number),'vr-chair vr-chair-empty');
     chair.setAttribute('aria-label','Naik ke kursi '+number);
     chair.disabled=locked||busy||active?.canPublish||!compatible;
     chair.append(el('strong','Kursi '+number),el('span',locked?'Terkunci':'Kosong · tekan untuk naik','small'));
    }else{
     chair=el('div',undefined,'vr-chair');chair.append(el('strong','Kursi '+number),el('span',occupied.name,'small'));
     if(speaker&&speakers.has(speaker.identity)){chair.classList.add('vr-chair-speaking');const speaking=el('span','Sedang berbicara','vr-speaking-indicator');speaking.setAttribute('aria-label',occupied.name+' sedang berbicara');chair.append(speaking);}
     if(occupied.subject===context?.me){const down=button('Turun',()=>changeChair(item,0),'btn btn-sm btn-outline-primary');down.disabled=busy||!compatible;chair.append(down);}
     else if(item.canClose){const demote=button('Turunkan',()=>roomAction('demote',{roomId:item.id,subject:occupied.subject}),'btn btn-sm btn-outline-danger');demote.disabled=busy;chair.append(demote);}
    }
    const slot=el('div',undefined,'vr-chair-slot');slot.id='vr-chair-'+item.id+'-'+number;if(speaker&&speakers.has(speaker.identity))slot.classList.add('vr-chair-speaking');slot.append(chair);
    if(item.canClose&&!occupied){const lock=button(locked?'Buka kunci':'Kunci kursi',()=>ownerAction('lockSeat',{roomId:item.id,seat:number,locked:!locked}),'btn btn-sm btn-outline-secondary');lock.disabled=busy;lock.setAttribute('aria-label',(locked?'Buka kunci kursi ':'Kunci kursi ')+number);slot.append(lock);}grid.append(slot);
   }
   const roomLayout=el('div',undefined,'vr-community-live');roomLayout.append(grid);if(roomChatElement)roomLayout.append(roomChatElement);card.append(roomLayout);
   if(!compatible)card.append(el('p','Perbarui APK untuk naik dan turun kursi langsung.','small text-muted'));
  }
  if(item.canClose){
   if(here){
   const label=el('label','Jumlah kursi bicara','form-label mt-3'),count=el('select',undefined,'form-select');count.setAttribute('aria-label','Jumlah kursi '+item.title);
   for(let number=1;number<=20;number++){const option=el('option',String(number));option.value=String(number);option.selected=number===item.speakerSeats;count.append(option);}
   const save=button('Atur kursi',()=>roomAction('setSeats',{roomId:item.id,speakerSeats:Number(count.value)}));save.disabled=busy;card.append(label,count,save);
   }
   if(item.blocks?.length){const blocked=el('details',undefined,'vr-owner-controls');blocked.append(el('summary','Peserta yang dikeluarkan'));for(const person of item.blocks){const row=el('div',undefined,'vr-actions');const allow=button('Izinkan masuk kembali',()=>ownerAction('unblock',{roomId:item.id,subject:person.subject}));allow.disabled=busy;row.append(el('span',person.name),allow);blocked.append(row);}card.append(blocked);}
  }
  if(item.owner){
   const candidates=item.participants.filter(p=>p.subject!==context?.me&&p.connected);
   if(candidates.length){const details=el('details',undefined,'vr-owner-controls');details.append(el('summary','Serahkan kepemilikan ruang'));const target=el('select',undefined,'form-select');target.setAttribute('aria-label','Pemilik baru '+item.title);for(const person of candidates){const option=el('option',person.name);option.value=person.subject;target.append(option);}
    const transfer=button('Serahkan ruang',()=>transferRoom(item,target.value),'btn btn-outline-primary');transfer.disabled=busy;details.append(el('p','Pemilik baru dapat mengatur ruang. Hak pemilik Anda akan berakhir.','small text-muted'),target,transfer);card.append(details);}
  }
 }
 async function kickParticipant(item,person){if(!root.confirm('Keluarkan '+person.name+' dari '+item.title+'? Ia tidak dapat masuk kembali sampai diizinkan pengelola.'))return;await ownerAction('kick',{roomId:item.id,subject:person.subject});}
 async function transferRoom(item,subject){
  const person=item.participants.find(p=>p.subject===subject);if(!item.owner||!person||!root.confirm('Serahkan kepemilikan '+item.title+' kepada '+person.name+'? Hak khusus pemilik Anda berakhir; hak admin tetap mengikuti peran.'))return;
  const key=token()+':'+item.id+':'+subject;if(ownerTransfer?.key!==key)ownerTransfer={key,requestId:root.crypto.randomUUID()};
  if(await ownerAction('transferOwner',{roomId:item.id,subject,requestId:ownerTransfer.requestId}))ownerTransfer=null;
 }
 async function ownerAction(operation,input){
  const t=sync(),run=epoch;if(busy||!visible()||!t)return false;busy=true;render();let success=false;
  try{const data=await rpc(operation,input,t);if(run!==epoch||t!==token())return false;context=data;success=true;status(operation==='kick'?'Peserta dikeluarkan dan akses masuknya dibatasi.':operation==='unblock'?'Peserta diizinkan masuk kembali.':operation==='transferOwner'?'Kepemilikan ruang sudah diserahkan.':operation==='deleteMessage'?'Pesan dihapus untuk peserta ruang.':input.locked?'Kursi dikunci.':'Kunci kursi dibuka.');}
  catch(error){if(run===epoch)status(error.message);}
  finally{if(run===epoch){busy=false;render();schedule(active?.connected?8000:15000);}}
  return success;
 }
 async function roomAction(operation,input){
  const t=sync(),run=epoch;if(busy||!visible()||!t)return;busy=true;render();
  try{
   const data=await rpc(operation,input,t);if(run!==epoch||t!==token())return;context=data;
   status(operation==='approveSeat'?'Kursi disetujui. Peserta perlu mengaktifkannya sebelum berbicara.':operation==='demote'?'Hak bicara dicabut. Peserta kembali menjadi pendengar.':'Pengaturan kursi diperbarui.');
  }catch(error){if(run===epoch)status(error.message);}
  finally{if(run===epoch){busy=false;render();schedule(active?.connected?8000:15000);}}
 }
 async function changeChair(item,number){
  const seat=active,t=token();if(!seat?.connected||seat.roomId!==item.id||busy||seat.owner!==t||number&&(item.lockedSeats||[]).includes(number))return;
  if(nativeRoom){
   if(root.GDAP_ANDROID_APP?.capabilities?.directRoomChairs!==1){status('Perbarui APK untuk mengubah kursi.');return;}
   const next=root.crypto.randomUUID();nativePending={...seat,requestId:next};busy=true;seat.connected=false;render();
   root.location.href='gdapmigration://voice-room/'+(number?'take-seat':'drop-seat')+'?roomId='+encodeURIComponent(seat.roomId)+'&requestId='+encodeURIComponent(next)+(number?'&seat='+number:'');
   status(number?'Naik ke kursi '+number+'…':'Turun menjadi pendengar…');return;
  }
  detach(number?'Naik ke kursi '+number+'…':'Turun menjadi pendengar…',false);const run=epoch;busy=true;render();
  try{
   await rpc(number?'claimSeat':'dropSeat',{roomId:seat.roomId,requestId:seat.requestId,...(number?{seat:number}:{})},t);
   if(run!==epoch||t!==token()||!visible())return;
   busy=false;await refresh();
   const current=context?.rooms?.find(roomItem=>roomItem.id===seat.roomId);
   if(current&&run===epoch)await joinRoom(current);
  }catch(error){
   rpc('leave',{roomId:seat.roomId,requestId:seat.requestId},t,true).catch(()=>{});
   if(run===epoch){busy=false;status(error.message+' Audio dihentikan; muat ulang dan gabung kembali bila diperlukan.');render();schedule();}
  }
 }
 function nativeState(value){
  if(!value||value.walkie===true||typeof value.state!=='string')return;
  if(value.state==='idle'||value.state==='ended'){
   if(!nativeRoom&&!nativePending)return;
   if(value.id&&active&&value.id!==active.roomId)return;
   if(value.requestId&&active&&value.requestId!==active.requestId&&value.requestId!==nativePending?.requestId)return;
   const message=value.message||'Sesi Voice Room telah berakhir.';
   active=null;nativeRoom=false;nativePending=null;nativeStateValue=null;muted=true;busy=false;epoch++;stopLocal();status(message);render();schedule(100);
   return;
  }
  if(!['connecting','active','reconnecting'].includes(value.state)||!value.id||!value.requestId)return;
  if(nativePending&&(value.id!==nativePending.roomId||value.requestId!==nativePending.requestId))return;
  if(active&&active.roomId!==value.id)return;
  if(active&&active.requestId!==value.requestId&&nativePending?.requestId!==value.requestId)return;
  if(!active)active={roomId:value.id,requestId:value.requestId,owner:token(),title:value.title||'Voice Room',connected:false,canPublish:false};
  const justConnected=value.state==='active'&&(!active.connected||active.requestId!==value.requestId);
  nativeRoom=true;nativePending=value.state==='active'?null:nativePending;nativeStateValue=value;if(value.state==='active')busy=false;
  active.requestId=value.requestId;active.title=value.title||active.title;active.connected=value.state==='active';active.canPublish=value.canPublish===true;active.speakerSeat=value.speakerSeat;
  muted=value.muted!==false;status(value.message||(active.connected?(active.canPublish?'Voice Room terhubung. Mikrofon senyap.':'Terhubung sebagai pendengar.'):'Menyambungkan Voice Room…'));render();if(justConnected)revealRoom();schedule(active.connected?8000:15000);
 }
 function nativeError(roomId,message){
  if(!nativePending||nativePending.roomId!==roomId)return;
  active=null;nativeRoom=false;nativePending=null;nativeStateValue=null;muted=true;busy=false;status(message||'Izin Voice Room belum diberikan.');render();
 }
 function suspend(){
  root.clearTimeout(chatTimer);
  if(nativeRoom){if(!muted&&active)nativeCommand('talk-off',active.roomId);muted=true;render();root.clearTimeout(timer);return;}
  if(active)detach('Sesi Voice Room dihentikan. Gabung kembali untuk melanjutkan.');
  root.clearTimeout(timer);
 }
 function initialize(){
  socialUI();
  get('vrRefresh')?.addEventListener('click',refresh);get('vrCreate')?.addEventListener('click',()=>openCreate('open'));get('vrCreatePassword')?.addEventListener('click',()=>openCreate('password'));
  get('vrAccessMode')?.addEventListener('change',updatePasswordFields);
  doc.querySelectorAll?.('input[name="vrAccessChoice"]').forEach(choice=>choice.addEventListener('change',()=>{if(!choice.checked)return;const mode=get('vrAccessMode');if(mode)mode.value=choice.value;updatePasswordFields();}));
  get('vrCreateForm')?.addEventListener('submit',createRoom);get('vrCreateCancel')?.addEventListener('click',()=>{get('vrPassword').value='';get('vrAccessMode').value='open';updatePasswordFields();get('vrCreateForm').hidden=true;});
  get('vrMute')?.addEventListener('click',toggleMic);get('vrSound')?.addEventListener('click',activateSound);get('vrLeave')?.addEventListener('click',leaveRoom);
 }
 if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',initialize,{once:true});
 else initialize();
 doc.addEventListener('visibilitychange',()=>{if(doc.hidden)suspend();else if(visible())refresh();});
 root.addEventListener('pagehide',suspend);
 root.addEventListener('storage',event=>{if(event.key==='gdap_web_token')sync();});
 root.GDAP_VOICE_ROOMS=Object.freeze({load:refresh,refreshMenuCount,sync,suspend,nativeState,nativeError});
 if(token())root.GDAP_COMMAND?.refreshCounts?.();
})(window);
