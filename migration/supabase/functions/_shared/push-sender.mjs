import {voicePushMessage} from './voice-push.mjs';
const NOTIFICATION_TYPES = {
  "announcement": {"title":"Pengumuman tim","message":"Ada pengumuman internal untuk Anda.","category":"Pusat Komando","tone":"blue","icon":"bi-megaphone","action":"Buka pengumuman"},
  "created": {
    "title": "Tugas baru untuk Anda",
    "message": "Ada pekerjaan baru yang ditugaskan kepada Anda.",
    "category": "Penugasan",
    "tone": "blue",
    "icon": "bi-clipboard-plus",
    "action": "Lihat tugas"
  },
  "assigned": {
    "title": "Penugasan diperbarui",
    "message": "Tim atau penanggung jawab pekerjaan telah diperbarui.",
    "category": "Penugasan",
    "tone": "blue",
    "icon": "bi-people",
    "action": "Lihat penugasan"
  },
  "market_open": {
    "title": "Tiket baru di bursa",
    "message": "Ada pekerjaan yang tersedia di bursa tiket.",
    "category": "Bursa tiket",
    "tone": "purple",
    "icon": "bi-ticket-perforated",
    "action": "Lihat bursa"
  },
  "claimed": {
    "title": "Tiket bursa diambil",
    "message": "Tiket dari bursa telah diambil dan penugasannya diperbarui.",
    "category": "Bursa tiket",
    "tone": "purple",
    "icon": "bi-person-check",
    "action": "Lihat penugasan"
  },
  "pending": {
    "title": "Pekerjaan berstatus pending",
    "message": "Laporan pending telah dikirim. Pekerjaan belum selesai dan perlu ditinjau.",
    "category": "Laporan · Pending",
    "tone": "amber",
    "icon": "bi-pause-circle",
    "action": "Lihat laporan"
  },
  "completed": {
    "title": "Pekerjaan selesai",
    "message": "Laporan penyelesaian pekerjaan telah dikirim.",
    "category": "Laporan · Selesai",
    "tone": "green",
    "icon": "bi-check-circle",
    "action": "Lihat laporan"
  },
  "cancelled": {
    "title": "Pekerjaan dibatalkan",
    "message": "Laporan pembatalan pekerjaan telah dikirim.",
    "category": "Laporan · Pembatalan",
    "tone": "red",
    "icon": "bi-x-circle",
    "action": "Lihat laporan"
  },
  "report_updated": {
    "title": "Laporan pekerjaan diperbarui",
    "message": "Isi laporan pekerjaan telah diperbarui.",
    "category": "Laporan · Pembaruan",
    "tone": "blue",
    "icon": "bi-file-earmark-text",
    "action": "Lihat laporan"
  }
};
const UNKNOWN_NOTIFICATION = {"title":"Notifikasi pekerjaan","message":"Ada kejadian pekerjaan yang jenisnya belum diketahui.","category":"Pembaruan","tone":"neutral","icon":"bi-bell","action":"Buka pekerjaan"};
function notificationCopy(kind, project) {
 const info=Object.prototype.hasOwnProperty.call(NOTIFICATION_TYPES,kind)?NOTIFICATION_TYPES[kind]:UNKNOWN_NOTIFICATION;
 const workType=kind==='announcement'?'':project===true||project==='1'?'Proyek':project===false||project==='0'?'Tiket ritel':'';
 return {...info,workType,title:info.title,pushTitle:'GDAP · '+info.title,pushBody:(workType?workType+': ':'')+info.message+' Buka GDAP untuk detail.'};
}
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const encoder=new TextEncoder();
function b64(bytes){return btoa(String.fromCharCode(...bytes)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');}
function json64(value){return b64(encoder.encode(JSON.stringify(value)));}
export function pushMessage(job){
 if(!job||!UUID.test(job.eventId)||!['android','web'].includes(job.platform)||typeof job.token!=='string'||job.token.length<20||job.token.length>4096)throw Error('Invalid delivery');
 const copy=notificationCopy(job.kind,job.project);
 const kind=Object.prototype.hasOwnProperty.call(NOTIFICATION_TYPES,job.kind)?job.kind:'unknown';
 const reminder=job.reminder===true&&kind==='announcement';
 const reminderPriority=job.priority==='important'?'important':'urgent',reminderTitle=reminderPriority==='important'?'Pengingat Penting':'Pengingat Darurat';
 const notification={title:reminder?'GDAP · '+reminderTitle:copy.pushTitle,body:reminder?(reminderPriority==='important'?'Pengumuman Penting masih berlaku. Buka GDAP untuk melihatnya.':'Pengumuman Darurat masih berlaku. Buka GDAP untuk melihatnya.'):copy.pushBody};
 const data={gdapInbox:'1',eventId:job.eventId,kind,project:job.project===true?'1':job.project===false?'0':'unknown',...(reminder?{reminder:'1',priority:reminderPriority}:{})};
 const androidNotification={title:reminder?reminderTitle:copy.title,body:notification.body};
 return {token:job.token,notification,data,
  android:{priority:'HIGH',ttl:'3600s',data:{...data,...androidNotification},notification:{...androidNotification,channel_id:'gdap-work-connect-v2',tag:'gdap-work-'+job.eventId,icon:'ic_notification',color:'#00A6B2',sound:'default'}},
  webpush:{headers:{TTL:'3600',Urgency:'normal'},notification:{...notification,tag:'gdap-work-'+job.eventId,icon:'/push-icon.png'},fcm_options:{link:'https://gdap-dev-team.movingdrum16.chatgpt.site/?gdap_inbox=1'}}};
}
export function createPushSender({serviceAccount,fetchImpl=fetch,cryptoImpl=crypto,now=()=>Date.now()}){
 if(!serviceAccount||serviceAccount.project_id!=='gdap-team-dev'||typeof serviceAccount.client_email!=='string'||!serviceAccount.client_email.endsWith('@gdap-team-dev.iam.gserviceaccount.com')||typeof serviceAccount.private_key!=='string')throw Error('FCM not configured');
 let cached,expires=0,authPromise;
 async function accessToken(){
  if(cached&&expires>now()+60000)return cached;
  if(authPromise)return authPromise;
  authPromise=(async()=>{
   const iat=Math.floor(now()/1000),content=json64({alg:'RS256',typ:'JWT'})+'.'+json64({iss:serviceAccount.client_email,scope:'https://www.googleapis.com/auth/firebase.messaging',aud:'https://oauth2.googleapis.com/token',iat,exp:iat+3600});
   const der=Uint8Array.from(atob(serviceAccount.private_key.replace(/-----[^-]+-----|\s/g,'')),c=>c.charCodeAt(0));
   const key=await cryptoImpl.subtle.importKey('pkcs8',der,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
   const sig=new Uint8Array(await cryptoImpl.subtle.sign('RSASSA-PKCS1-v1_5',key,encoder.encode(content)));
   const res=await fetchImpl('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:content+'.'+b64(sig)}),signal:AbortSignal.timeout(15000)});
   const data=await res.json();if(!res.ok||typeof data.access_token!=='string'||!Number.isFinite(data.expires_in))throw Error('FCM authentication unavailable');
   cached=data.access_token;expires=now()+Math.min(3600,data.expires_in)*1000;return cached;
  })();try{return await authPromise;}finally{authPromise=null;}
 }
 return async job=>{
  const message=job?.voice===true?voicePushMessage(job,now()):pushMessage(job);
  if(!message)return 'expired';
  try{
   const access=await accessToken();
   const res=await fetchImpl('https://fcm.googleapis.com/v1/projects/'+serviceAccount.project_id+'/messages:send',{method:'POST',headers:{Authorization:'Bearer '+access,'Content-Type':'application/json'},body:JSON.stringify({message}),signal:AbortSignal.timeout(15000)});
   if(res.ok)return 'sent';
   const data=await res.json().catch(()=>({}));
   const codes=(data.error?.details||[]).filter(d=>d['@type']==='type.googleapis.com/google.firebase.fcm.v1.FcmError').map(d=>d.errorCode);
   if(codes.includes('UNREGISTERED'))return 'unregistered';
   if(res.status===401){cached=null;expires=0;return 'retry';}
   if([403,429,500,502,503,504].includes(res.status))return 'retry';
   return 'failed';
  }catch{return 'retry';}
 };
}
