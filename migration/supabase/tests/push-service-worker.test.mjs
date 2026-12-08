import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import fs from 'node:fs/promises';
const source=await fs.readFile(new URL('../web/gdap-push-sw.js',import.meta.url),'utf8');
const copy=await fs.readFile(new URL('../web/work-notification-copy.js',import.meta.url),'utf8');
test('push worker displays only generic work notices and opens the authenticated inbox on its own origin',async()=>{
 const events={},shown=[],opened=[];
 const root={addEventListener:(key,fn)=>events[key]=fn,location:{origin:'https://gdap.example'},registration:{scope:'https://gdap.example/',showNotification:async(...args)=>shown.push(args),getNotifications:async()=>[]},clients:{matchAll:async()=>[],openWindow:async url=>opened.push(url)}};
 const context=vm.createContext({self:root,URL});context.importScripts=()=>vm.runInContext(copy,context);vm.runInContext(source,context);let pending;
 events.push({data:{json:()=>({notification:{body:'PRIVATE_CUSTOMER'},data:{gdapInbox:'1',eventId:'11111111-1111-4111-8111-111111111111',gps:'PRIVATE_GPS'}})},waitUntil:p=>pending=p});await pending;
 assert.equal(shown.length,1);assert.doesNotMatch(JSON.stringify(shown),/PRIVATE_/);
 events.push({data:{json:()=>({data:{gdapInbox:'1',eventId:'22222222-2222-4222-8222-222222222222',kind:'announcement',reminder:'1',priority:'urgent'}})},waitUntil:p=>pending=p});await pending;
 assert.equal(shown[1][0],'GDAP · Pengingat Darurat');assert.match(shown[1][1].body,/masih berlaku/);
 events.push({data:{json:()=>({data:{gdapInbox:'1',eventId:'33333333-3333-4333-8333-333333333333',kind:'announcement',reminder:'1',priority:'important'}})},waitUntil:p=>pending=p});await pending;
 assert.equal(shown[2][0],'GDAP · Pengingat Penting');assert.match(shown[2][1].body,/masih berlaku/);
 events.push({data:{json:()=>({data:{gdapInbox:'1',eventId:'invalid'}})},waitUntil(){throw Error('Invalid event displayed');}});
 events.notificationclick({notification:{close(){}},waitUntil:p=>pending=p});await pending;assert.equal(opened[0],'https://gdap.example/?gdap_inbox=1');
 assert.doesNotMatch(source,/caches\.|addEventListener\('fetch'/);
});
