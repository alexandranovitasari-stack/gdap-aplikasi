(function(root){
 'use strict';
 const doc=root.document;let owner='',busy=false,config,modules,registration,messaging,deviceToken='',button,status,mode='',lastAttempt=0;
 const session=()=>root.localStorage.getItem('gdap_web_token')||'';
 function installation(){let id=root.localStorage.getItem('gdap_push_installation');if(!id){id=root.crypto.randomUUID();root.localStorage.setItem('gdap_push_installation',id);}return id;}
 async function rpc(method,args,token){const res=await root.fetch(root.GDAP_CONFIG.rpcUrl,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({method,args}),signal:AbortSignal.timeout(20000)});const body=await res.json();if(!res.ok||!body.ok)throw Error(body.error?.message||'Koneksi notifikasi belum tersedia.');return body.data;}
 async function sdk(){if(modules)return modules;const [app,msg]=await Promise.all([import('https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js'),import('https://www.gstatic.com/firebasejs/13.4.0/firebase-messaging.js')]);if(!await msg.isSupported())throw Error('Browser ini belum mendukung push.');modules={app,msg};return modules;}
 function say(message){if(status)status.textContent=message;}
 function draw(){if(!button)return;button.hidden=!owner||root.GDAP_ANDROID_SHELL?.embedded;button.disabled=busy;button.textContent=mode==='active'?'Nonaktifkan notifikasi perangkat':'Aktifkan notifikasi perangkat';}
 async function enable(userGesture=false){
  if(busy||!owner||root.GDAP_ANDROID_SHELL?.embedded)return;
  const current=owner;busy=true;lastAttempt=Date.now();draw();
  try{
   if(!('Notification' in root)||!('serviceWorker' in root.navigator)||!root.isSecureContext)throw Error('Browser ini belum mendukung push.');
   // Permission must be requested directly from the user's button click,
   // before any network fetch/import can consume the activation gesture.
   const permission=userGesture?await root.Notification.requestPermission():root.Notification.permission;
   if(permission!=='granted')throw Error(permission==='denied'?'Izin notifikasi diblokir. Ubah melalui pengaturan browser.':'Izinkan notifikasi untuk perangkat ini.');
   config??=await root.fetch('./push-config.json',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error('Konfigurasi notifikasi belum tersedia.');return r.json();});
   if(!config.enabled||!config.vapidKey)throw Error('Layanan notifikasi perangkat sedang disiapkan.');
   const {app,msg}=await sdk();
   registration??=await root.navigator.serviceWorker.register('./gdap-push-sw.js',{scope:'./'});
   await root.navigator.serviceWorker.ready;
   messaging??=msg.getMessaging(app.initializeApp(config.firebase,'gdap-push'));
   deviceToken=await msg.getToken(messaging,{vapidKey:config.vapidKey,serviceWorkerRegistration:registration});
   if(current!==session()||current!==owner){await msg.deleteToken(messaging);return;}
   await rpc('registerWorkPush',[{installation:installation(),platform:'web',deviceToken}],current);
   if(current!==session()||current!==owner)return;
   root.localStorage.setItem('gdap_push_optin','1');mode='active';say('Notifikasi perangkat aktif. Detail pekerjaan tetap memerlukan login.');
   if(!root.gdapPushForegroundListening){root.gdapPushForegroundListening=true;msg.onMessage(messaging,payload=>{
    if(!owner||owner!==session()||mode!=='active'||payload.data?.gdapInbox!=='1'||!/^[a-f0-9-]{36}$/i.test(payload.data?.eventId||''))return;
    const copy=root.GDAP_NOTIFICATION_COPY.forKind(payload.data.kind,payload.data.project);
    registration.showNotification(copy.pushTitle,{body:copy.pushBody,tag:'gdap-work-'+payload.data.eventId,icon:'./push-icon.png',data:{gdapInbox:true}}).catch(()=>{});
    root.GDAP_INBOX?.refresh();say(copy.title+'. Buka kotak notifikasi untuk melihat nomor WO dan detail.');
   });}
  }catch(error){if(current===owner)say(error.message||'Notifikasi belum dapat diaktifkan.');}
  finally{busy=false;draw();}
 }
 async function disable(){if(busy||!owner)return;const current=owner;busy=true;draw();try{await rpc('unregisterWorkPush',[installation()],current);if(messaging&&modules)await modules.msg.deleteToken(messaging);registration?.active?.postMessage({type:'gdap-clear-push'});root.localStorage.removeItem('gdap_push_optin');mode='';say('Notifikasi perangkat dinonaktifkan. Lonceng tetap tersedia.');}catch(error){say(error.message);}finally{busy=false;draw();}}
 function settings(container){
  if(!container||container.dataset.notificationSettings)return;container.dataset.notificationSettings='1';
  const box=doc.createElement('div');box.className='p-3';
  const title=doc.createElement('h3');title.className='h5';title.textContent='Notifikasi perangkat';
  const description=doc.createElement('p');description.className='text-muted';description.textContent='Nada pekerjaan: GDAP Connect. Pengaturan berlaku pada perangkat ini.';
  const label=doc.createElement('p');label.textContent='Dengarkan contoh nada';label.className='mb-2';
  const audio=doc.createElement('audio');audio.controls=true;audio.preload='none';audio.src='./gdap-connect.wav';audio.style.maxWidth='100%';audio.setAttribute('aria-label','Pratinjau nada GDAP Connect');
  const actions=doc.createElement('div');actions.className='d-flex flex-wrap gap-2 mt-3';
  const action=doc.createElement(root.GDAP_ANDROID_SHELL?.embedded?'a':'button');action.className='btn btn-outline-primary';
  const note=doc.createElement('p');note.className='small text-muted mt-3 mb-0';
  if(root.GDAP_ANDROID_SHELL?.embedded){action.href='gdapmigration://notifications';action.textContent='Atur suara & notifikasi HP';note.textContent='Memerlukan APK 0.9.8 atau lebih baru. Pilihan senyap dan nada yang pernah diubah tetap dihormati. Volume dan mode Jangan Ganggu mengikuti Android. Notifikasi GPS tetap terpisah.';}
   else{action.type='button';action.textContent='Atur notifikasi browser';action.addEventListener('click',()=>root.GDAP_INBOX?.open());note.textContent='Nada notifikasi di luar halaman mengikuti browser dan sistem operasi. Contoh GDAP Connect di atas tidak mengganti suara sistem browser.';}
   note.textContent+=' Di HP OPPO, Vivo, Realme, Xiaomi, atau Samsung, aktifkan juga autostart GDAP dan setel baterai ke “Tidak dibatasi” agar tetap online di latar belakang. Untuk panggilan masuk saat layar terkunci (Android 14 ke atas), izinkan juga “Tampilan layar penuh” GDAP di Pengaturan aplikasi.';
   const download=doc.createElement('a');download.href='./gdap-connect.wav';download.download='GDAP-Connect.wav';download.className='btn btn-outline-secondary';download.textContent='Unduh nada';
   if(root.GDAP_ANDROID_SHELL?.embedded){const testCall=doc.createElement('a');testCall.href='gdapmigration://call-test';testCall.className='btn btn-outline-secondary';testCall.textContent='Tes notifikasi panggilan';const fullScreen=doc.createElement('a');fullScreen.href='gdapmigration://call-fullscreen-settings';fullScreen.className='btn btn-outline-secondary';fullScreen.textContent='Izinkan layar penuh';const diag=doc.createElement('a');diag.href='gdapmigration://call-diagnostics';diag.className='btn btn-outline-secondary';diag.textContent='Diagnostik panggilan';actions.append(testCall,fullScreen,diag);}
   actions.append(action,download);box.append(title,description,label,audio,actions,note);
   if(!root.GDAP_ANDROID_SHELL?.embedded&&/iphone|ipad|ipod/i.test(root.navigator.userAgent||'')&&root.navigator.standalone!==true){const ios=doc.createElement('p');ios.className='small text-muted mt-2 mb-0';ios.textContent='Di iPhone/iPad, GDAP dibuka lewat Safari. Ketuk tombol Bagikan lalu “Tambah ke Layar Utama” agar GDAP terpasang seperti aplikasi; notifikasi push memerlukan iOS 16.4 ke atas dan situs ditambahkan dari Safari.';box.appendChild(ios);}
   container.appendChild(box);
  audio.addEventListener('play',()=>doc.querySelectorAll('audio').forEach(other=>{if(other!==audio)other.pause();}));
 }
 function attach(container){
  if(container.querySelector('[data-push-preferences]'))return;
  const preferences=doc.createElement('details');preferences.dataset.pushPreferences='1';preferences.className='border rounded mb-3';
  const summary=doc.createElement('summary');summary.className='p-3';summary.textContent='Pengaturan notifikasi';preferences.appendChild(summary);settings(preferences);container.prepend(preferences);
  if(button||root.GDAP_ANDROID_SHELL?.embedded)return;
  const box=doc.createElement('section');box.className='border rounded p-3 mb-3';button=doc.createElement('button');button.type='button';button.className='btn btn-outline-primary';button.addEventListener('click',()=>mode==='active'?disable():enable(true));status=doc.createElement('p');status.className='small text-muted mb-0 mt-2';status.setAttribute('role','status');box.append(button,status);container.prepend(box);draw();
 }
 function sync(){const current=session();if(current===owner){draw();if(current&&!busy&&mode!=='active'&&root.localStorage.getItem('gdap_push_optin')==='1'&&Date.now()-lastAttempt>60000)enable(false);return;}const previous=owner;owner=current;mode='';say('');if(previous){rpc('unregisterWorkPush',[installation()],previous).catch(()=>{});registration?.active?.postMessage({type:'gdap-clear-push'});}draw();if(current&&root.localStorage.getItem('gdap_push_optin')==='1')enable(false);}
 root.navigator.serviceWorker?.addEventListener('message',event=>{
  if(event.data?.type==='gdap-open-inbox'){if(session())root.GDAP_INBOX?.open();else root.sessionStorage.setItem('gdap_open_inbox','1');}
  if(event.data?.type==='gdap-push-received'&&owner&&owner===session()&&mode==='active'&&/^[a-f0-9-]{36}$/i.test(event.data.eventId||'')){
   const copy=root.GDAP_NOTIFICATION_COPY.forKind(event.data.kind,event.data.project);say(copy.title+' · '+new Date().toLocaleString('id-ID',{timeZone:'Asia/Jakarta'})+' WIB.');root.GDAP_INBOX?.refresh();
  }
 });
 doc.addEventListener('DOMContentLoaded',()=>settings(doc.getElementById('deviceNotificationSettings')));
 root.addEventListener('pagehide',()=>doc.querySelectorAll('audio').forEach(audio=>audio.pause()));
 root.GDAP_PUSH=Object.freeze({sync,attach,settings});
})(window);
