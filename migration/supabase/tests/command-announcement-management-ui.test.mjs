
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs/promises';
const source=await fs.readFile(new URL('../web/command-center.js',import.meta.url),'utf8');
class Element{
 constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.events={};this.value='';}
 append(...items){this.children.push(...items);}
 replaceChildren(...items){this.children=items;}
 setAttribute(){}
 addEventListener(name,fn){this.events[name]=fn;}
 focus(){}
}
function setup(detail){
 const body=new Element('body'),calls=[],find=(predicate,e=body)=>predicate(e)?e:e.children.map(v=>find(predicate,v)).find(Boolean);
 const root={document:{body,createElement:tag=>new Element(tag),getElementById:()=>null,addEventListener(){}},
  localStorage:{getItem:()=> 'fixture'},bootstrap:{Modal:{getOrCreateInstance:()=>({show(){},hide(){}})}},
  GDAP_CONFIG:{rpcUrl:'https://fixture.example'},addEventListener(){},fetch:async(url,opts)=>{
   const request=JSON.parse(opts.body);calls.push(request);
   return Response.json({ok:true,data:request.method==='getCommandAnnouncement'?detail:{changed:false}});
  }};
 vm.runInNewContext(source,{window:root,AbortSignal});
 return {root,calls,find,get:text=>find(e=>e.textContent===text)};
}
const fixture={id:'fixture',revision:1,title:'Judul Uji',body:'Isi Uji',priority:'normal',author:'Admin',recipient:true};
test('regular recipient can confirm but cannot manage announcements',async()=>{
 const h=setup(fixture);await h.root.GDAP_COMMAND.open(fixture.id);
 assert.ok(h.get('Saya sudah membaca'));assert.equal(h.get('Edit'),undefined);assert.equal(h.get('Tarik'),undefined);assert.equal(h.get('Hapus Permanen'),undefined);
});
test('manager sees edit and withdraw with explicit actions, but not permanent deletion',async()=>{
 const h=setup({...fixture,canManage:true});await h.root.GDAP_COMMAND.open(fixture.id);
 assert.equal(h.get('Hapus Permanen'),undefined);
 h.get('Edit').events.click();assert.equal(h.find(e=>e.id==='commandEditTitle').value,fixture.title);
 await h.find(e=>e.tag==='form').events.submit({preventDefault(){}});
 assert.equal(h.calls.at(-1).method,'editCommandAnnouncement');
 h.get('Tarik').events.click();assert.ok(h.get('Ya, tarik pengumuman'));
 assert.equal(h.calls.filter(c=>['editCommandAnnouncement','withdrawCommandAnnouncement','deleteCommandAnnouncement'].includes(c.method)).length,1);
});
test('Administrator must type HAPUS; withdrawn items cannot be edited or confirmed',async()=>{
 const h=setup({...fixture,revision:3,canManage:true,canDelete:true,withdrawnAt:'2026-12-08T00:00:00Z'});await h.root.GDAP_COMMAND.open(fixture.id);
 assert.equal(h.get('Edit'),undefined);assert.equal(h.get('Tarik'),undefined);assert.equal(h.get('Saya sudah membaca'),undefined);
 h.get('Hapus Permanen').events.click();const form=h.find(e=>e.tag==='form'),typed=h.find(e=>e.id==='commandDeleteConfirmation'),submit=()=>form.events.submit({preventDefault(){}});
 await submit();assert.equal(h.calls.filter(c=>c.method==='deleteCommandAnnouncement').length,0);typed.value='HAPUS';await submit();
 assert.deepEqual(h.calls.find(c=>c.method==='deleteCommandAnnouncement'),{method:'deleteCommandAnnouncement',args:[{id:fixture.id,revision:3,confirmation:'HAPUS'}]});
});
