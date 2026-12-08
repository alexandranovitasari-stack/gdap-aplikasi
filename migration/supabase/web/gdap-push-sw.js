/* Push only: this worker never caches private pages, reports or API replies. */
'use strict';
importScripts('./work-notification-copy.js?v=20261208-announcement');
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('push',event=>{
 let payload;try{payload=event.data.json();}catch{return;}
 const data=payload.data||{};
 if(data.gdapInbox!=='1'||!/^[a-f0-9-]{36}$/i.test(data.eventId||''))return;
 const reminder=data.kind==='announcement'&&data.reminder==='1',copy=self.GDAP_NOTIFICATION_COPY.forKind(data.kind,data.project,reminder,data.priority);
 event.waitUntil((async()=>{await self.registration.showNotification(copy.pushTitle,{
  body:copy.pushBody,
  tag:'gdap-work-'+data.eventId,icon:'./push-icon.png',data:{gdapInbox:true}
 });
 const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
 for(const client of clients)if(new URL(client.url).origin===self.location.origin)client.postMessage({type:'gdap-push-received',eventId:data.eventId,kind:data.kind,project:data.project,reminder,priority:data.priority});
 })());
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 const destination=new URL('./?gdap_inbox=1',self.registration.scope).href;
 event.waitUntil((async()=>{
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  const own=windows.find(w=>new URL(w.url).origin===self.location.origin&&new URL(w.url).pathname==='/');
  if(own){await own.focus();own.postMessage({type:'gdap-open-inbox'});}else await self.clients.openWindow(destination);
 })());
});
self.addEventListener('message',event=>{
 if(event.data?.type==='gdap-clear-push')event.waitUntil(self.registration.getNotifications().then(items=>items.forEach(item=>item.close())));
});
