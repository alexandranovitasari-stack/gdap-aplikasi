import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import vm from 'node:vm';
const source=await fs.readFile(new URL('../web/work-inbox.js',import.meta.url),'utf8');
const copy=await fs.readFile(new URL('../web/work-notification-copy.js',import.meta.url),'utf8');
class Element{constructor(tag){this.tag=tag;this.dataset={};this.children=[];this.listeners={};this.attrs={};this.textContent='';}set innerHTML(_){throw Error('HTML sink forbidden');}append(...items){this.children.push(...items);}appendChild(e){this.children.push(e);return e;}replaceChildren(...items){this.children=items;this.textContent='';}setAttribute(k,v){this.attrs[k]=v;}addEventListener(k,v){this.listeners[k]=v;}querySelectorAll(){return [];}getAttribute(k){return this.attrs[k];}}
function all(e){return [e,...e.children.flatMap(all)];}
function setup(){let token='A';const calls=[],timers=[],docEvents={},body=new Element('body'),button=new Element('button'),badge=new Element('span');
 const root={document:{body,hidden:false,createElement:tag=>new Element(tag),getElementById:id=>id==='workInboxButton'?button:id==='workInboxBadge'?badge:null,addEventListener:(k,v)=>{docEvents[k]=v;}},localStorage:{getItem:()=>token},setTimeout:fn=>{timers.push(fn);return timers.length;},clearTimeout(){},addEventListener(){},bootstrap:{Modal:{getOrCreateInstance:e=>({show(){},hide(){e.listeners['hidden.bs.modal']?.();}}),getInstance:()=>null}},bolehMenu:()=>false,Swal:{fire(){}}};
 function runner(ok,fail){return new Proxy({},{get(_,key){if(key==='withSuccessHandler')return fn=>runner(fn,fail);if(key==='withFailureHandler')return fn=>runner(ok,fn);return(...args)=>calls.push({method:key,args,ok,fail});}});}
 root.location={href:'https://gdap.example/'};root.sessionStorage={getItem:()=>null,removeItem(){}};root.history={replaceState(){}};
 root.gdapRun=runner();vm.runInNewContext(copy,{self:root});vm.runInNewContext(source,{window:root,URL});return {root,calls,button,badge,body,timers,docEvents,setToken:t=>{token=t;},get text(){return all(body).map(e=>e.textContent).join('\n');}};
}
const item={id:'11111111-1111-4111-8111-111111111111',woId:'WO-<script>literal</script>',kind:'assigned',at:'2026-11-28T01:00:00Z',read:false};
test('inbox defaults to unread notices and lets users display read history explicitly',async()=>{
 const h=setup();h.root.GDAP_INBOX.open();assert.equal(h.calls.at(-1).args[0].unreadOnly,true);h.calls.at(-1).ok({items:[],unread:0,nextCursor:null});await new Promise(setImmediate);
 const filter=all(h.body).find(e=>e.id==='workInboxUnread');assert.equal(filter.checked,true);filter.checked=false;filter.listeners.change();assert.equal(h.calls.at(-1).args[0].unreadOnly,false);h.calls.at(-1).ok({items:[{...item,read:true}],unread:0,nextCursor:null});await new Promise(setImmediate);assert.match(h.text,/Sudah dibaca/);assert.equal(h.badge.hidden,true);
});
test('inbox starts only for a session, renders literal IDs, and stops background polling',async()=>{
 const h=setup();assert.equal(h.calls.length,0);h.root.GDAP_INBOX.sync();assert.equal(h.calls[0].method,'getWorkInbox');h.calls[0].ok({items:[],unread:1,nextCursor:null});await new Promise(setImmediate);assert.equal(h.badge.textContent,'1');
 h.root.GDAP_INBOX.open();h.calls.at(-1).ok({items:[item],unread:1,nextCursor:null});await new Promise(setImmediate);assert.match(h.text,/<script>literal/);assert.ok(all(h.body).some(e=>e.tag==='article'));
 h.root.document.hidden=true;const before=h.calls.length;h.docEvents.visibilitychange();assert.equal(h.calls.length,before);
});
test('account changes discard stale private inbox results and reset the badge',async()=>{
 const h=setup();h.root.GDAP_INBOX.open();const previous=h.calls.at(-1);h.setToken('B');h.root.GDAP_INBOX.sync();previous.ok({items:[item],unread:9,nextCursor:null});await new Promise(setImmediate);assert.equal(h.badge.hidden,true);assert.doesNotMatch(h.text,/literal/);
});
test('read receipt failure retains unread notification and permits retry',async()=>{
 const h=setup();h.root.GDAP_INBOX.open();h.calls.at(-1).ok({items:[item],unread:1,nextCursor:null});await new Promise(setImmediate);
 const button=all(h.body).find(e=>e.tag==='button'&&e.textContent==='Tandai dibaca');const pending=button.listeners.click();assert.equal(h.calls.at(-1).method,'markWorkInboxRead');h.calls.at(-1).fail(Error('Offline'));await pending;assert.match(h.text,/Offline/);assert.match(h.text,/WO-<script>literal/);
});
test('marketplace opening rechecks server state and does not open a taken ticket',async()=>{
 const h=setup(),alerts=[];h.root.Swal.fire=(...args)=>alerts.push(args);h.root.switchView=()=>assert.fail('Taken ticket must not open');
 h.root.GDAP_INBOX.open();h.calls.at(-1).ok({items:[{...item,kind:'market_open',marketState:'available'}],unread:1,nextCursor:null});await new Promise(setImmediate);
 assert.match(h.text,/Tiket baru di bursa/);const b=all(h.body).find(e=>e.textContent==='Lihat bursa');const pending=b.listeners.click();
 h.calls.at(-1).ok({unread:0,kind:'market_open',marketState:'unavailable'});await new Promise(setImmediate);
 assert.match(alerts[0][1],/Sudah diambil atau kuota penuh/);assert.equal(h.calls.at(-1).method,'getWorkInbox');h.calls.at(-1).ok({items:[],unread:0,nextCursor:null});await pending;
});
test('announcement inbox opens the private command detail without treating open as confirmation',async()=>{
 const h=setup(),opened=[];h.root.GDAP_COMMAND={open:id=>opened.push(id),sync(){}};
 h.root.GDAP_INBOX.open();h.calls.at(-1).ok({items:[{...item,kind:'announcement'}],unread:1,nextCursor:null});await new Promise(setImmediate);
 assert.match(h.text,/Judul pengumuman/);assert.doesNotMatch(h.text,/Nomor WO/);const before=h.calls.length;all(h.body).find(e=>e.textContent==='Buka pengumuman').listeners.click();assert.deepEqual(opened,[item.id]);assert.equal(h.calls.length,before);
});
test('marketplace is available without a task-menu permission and rechecks before claim',async()=>{
 const h=setup();h.root.crypto={randomUUID:()=>item.id};h.root.Swal.fire=async()=>({isConfirmed:true});h.root.switchView=()=>assert.fail('Marketplace must not depend on a private module');
 h.root.GDAP_INBOX.open();h.calls.at(-1).ok({items:[{...item,kind:'market_open',marketState:'available'}],unread:1,nextCursor:null});await new Promise(setImmediate);
 const pending=all(h.body).find(e=>e.textContent==='Lihat bursa').listeners.click();h.calls.at(-1).ok({unread:0,kind:'market_open',marketState:'available'});await new Promise(setImmediate);
 assert.equal(h.calls.at(-1).method,'getMarketTickets');h.calls.at(-1).ok({items:[{woId:item.woId,title:'Tiket uji',marketState:'available'}],nextCursor:null});await pending;
 const claim=all(h.body).find(e=>e.textContent==='Ambil tiket').listeners.click();await new Promise(setImmediate);assert.equal(h.calls.at(-1).method,'claimMarketTicket');assert.equal(h.calls.at(-1).args[1],item.id);
 h.calls.at(-1).ok({message:'Tiket berhasil diambil.'});await new Promise(setImmediate);assert.equal(h.calls.at(-1).method,'getMarketTickets');h.calls.at(-1).ok({items:[],nextCursor:null});await claim;assert.match(h.text,/Belum ada tiket bursa/);
});
