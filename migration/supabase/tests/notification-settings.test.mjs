import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import vm from 'node:vm';
const source=await fs.readFile(new URL('../web/work-push.js',import.meta.url),'utf8');
function setup(embedded){
 const events={},all=[];function node(tag){const n={tag,style:{},dataset:{},children:[],events:{},append(...items){this.children.push(...items);},appendChild(item){this.append(item);},prepend(item){this.children.unshift(item);},setAttribute(){},addEventListener(name,fn){this.events[name]=fn;},querySelector(selector){return this.children.find(x=>x.dataset.pushPreferences==='1');},pause(){this.paused=true;}};all.push(n);return n;}
 const host=node('section');let opens=0,network=0;const doc={createElement:node,getElementById:id=>id==='deviceNotificationSettings'?host:null,addEventListener:(name,fn)=>events[name]=fn,querySelectorAll:tag=>all.filter(x=>x.tag===tag)};
 const root={document:doc,GDAP_ANDROID_SHELL:{embedded},GDAP_INBOX:{open(){opens++;}},navigator:{},localStorage:{getItem:()=>''},addEventListener:(name,fn)=>events[name]=fn,fetch(){network++;throw Error('Settings must not call backend');}};
 vm.runInNewContext(source,{window:root});events.DOMContentLoaded();return {root,host,all,node,events,get opens(){return opens;},get network(){return network;}};
}
test('APK settings preview is user-controlled and opens fixed native notification settings without backend writes',()=>{
 const c=setup(true),audio=c.all.find(x=>x.tag==='audio');assert.equal(audio.preload,'none');assert.equal(audio.controls,true);assert.equal(audio.autoplay,undefined);assert.equal(audio.src,'./gdap-connect.wav');
 assert(c.all.some(x=>x.href==='gdapmigration://notifications'));assert.equal(c.network,0);c.root.GDAP_PUSH.settings(c.host);assert.equal(c.host.children.length,1);
 c.events.pagehide();assert.equal(audio.paused,true);
});
test('employees can reach device preferences through inbox without gaining admin settings access',()=>{
 const c=setup(true),inbox=c.node('div');c.root.GDAP_PUSH.attach(inbox);c.root.GDAP_PUSH.attach(inbox);
 assert.equal(inbox.children.length,1);assert.equal(inbox.children[0].tag,'details');assert.equal(c.network,0);
});
test('browser settings explain OS sound limits and use existing inbox opt-in controls',()=>{
 const c=setup(false),action=c.all.find(x=>x.textContent==='Atur notifikasi browser');assert(action);assert(!c.all.some(x=>x.href==='gdapmigration://notifications'));
 action.events.click();assert.equal(c.opens,1);assert.equal(c.network,0);
});
