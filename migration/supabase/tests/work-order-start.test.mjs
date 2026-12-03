import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import vm from 'node:vm';import {webcrypto} from 'node:crypto';
import {createCompatibleHandler} from '../functions/_shared/compatible-handler.mjs';
const source=await fs.readFile(new URL('../web/task-workflow.js',import.meta.url),'utf8');
const headers={Origin:'https://staging.example',Authorization:'Bearer '+'a'.repeat(64)};
function setupRpc(reply){const calls=[];return {calls,run:createCompatibleHandler({supabaseUrl:'https://project.example',serverKey:'SERVER-TEST',origins:['https://staging.example'],cryptoImpl:webcrypto,fetchImpl:async(url,options)=>{calls.push({url,input:JSON.parse(options.body)});return reply(url);}})};}
function request(args,auth=true){return new Request('https://edge.example',{method:'POST',headers:auth?headers:{Origin:headers.Origin},body:JSON.stringify({method:'startWorkOrder',args})});}
test('start validates authentication and IDs before accessing the database',async()=>{
 const h=setupRpc(()=>{throw Error('Unexpected database access');});assert.equal((await h.run(request(['WO'],false))).status,401);
 for(const args of [[],[''],[null],[{}],['x'.repeat(151)],['WO','client-clock']])assert.equal((await h.run(request(args))).status,400);assert.equal(h.calls.length,0);
});
test('start uses one dedicated atomic RPC and never trusts client time or name',async()=>{
 const receipt={id:'WO',status:'Proses',startedAt:'2026-11-23T06:00:00Z',startedBy:'Fixture',alreadyStarted:false};const h=setupRpc(()=>Response.json(receipt));
 const result=await h.run(request(['WO']));assert.equal(result.status,200);assert.deepEqual((await result.json()).data,receipt);assert.equal(h.calls.length,1);assert(h.calls[0].url.endsWith('gdap_work_order_start'));assert.deepEqual(Object.keys(h.calls[0].input).sort(),['id_input','token_hash_input']);assert.notEqual(h.calls[0].input.token_hash_input,'a'.repeat(64));
});
test('start retains permission, expired-session, validation and conflict responses',async()=>{
 for(const [code,status] of [['42501',403],['28000',401],['22023',400],['40001',409]]){const h=setupRpc(()=>Response.json({code},{status:400}));assert.equal((await h.run(request(['WO']))).status,status);}
});
class Element{constructor(){this.children=[];this.style={};this.events={};this.textContent='';}set innerHTML(_){throw Error('Unsafe HTML sink');}appendChild(e){this.children.push(e);}replaceChildren(){this.children=[];}addEventListener(k,f){this.events[k]=f;}}
function ui(){const calls=[],alerts=[];let token='A';const root={crypto:webcrypto,document:{createElement:()=>new Element()},userLogin:{nama:'Fixture'},aksesSaya:{tugas:{lihat:true,edit:true}},localStorage:{getItem:()=>token},Swal:{fire:async(...args)=>{alerts.push(args);return {isConfirmed:true};}}};
 function runner(ok,fail){return new Proxy({},{get(_,key){if(key==='withSuccessHandler')return fn=>runner(fn,fail);if(key==='withFailureHandler')return fn=>runner(ok,fn);return (...args)=>calls.push({method:key,args,ok,fail});}});}root.gdapRun=runner();vm.runInNewContext(source,{window:root});return {root,calls,alerts,flow:root.GDAP_TASK_FLOW,switchOwner(){token='B';}};
}
const row=()=>({ID_WO:'<img src=x>',Nama_Teknisi:'Partner, Fixture',Status_Pengerjaan:'Baru'});
test('start button requires exact assignment, edit permission and an eligible status',()=>{
 const h=ui(),r=row();assert(h.flow.canStart(r));for(const status of ['Pending','Selesai','Batal'])assert(!h.flow.canStart({...r,Status_Pengerjaan:status}));for(const team of ['Bebas','Fixture Extra',''])assert(!h.flow.canStart({...r,Nama_Teknisi:team}));assert(!h.flow.canStart({...r,Waktu_Mulai:'2026-11-23T06:00:00Z'}));h.root.aksesSaya.tugas.edit=false;assert(!h.flow.canStart(r));
});
test('double clicks send once; receipt displays server time and refreshes the task',async()=>{
 const h=ui(),r=row(),parent=new Element();let refreshed=0;const box=h.flow.mount(parent,r,()=>refreshed++),b=box.children[0];const first=b.events.click();await b.events.click();await first;assert.equal(h.calls.length,1);assert.deepEqual([...h.calls[0].args],[r.ID_WO]);
 h.calls[0].ok({startedAt:'2026-11-23T06:00:00Z',startedBy:'Fixture',status:'Proses'});assert.equal(r.Status_Pengerjaan,'Proses');assert.equal(refreshed,1);assert.match(box.children[0].textContent,/13[.:]00.*WIB/);assert(!h.flow.canStart(r));
});
test('failure permits deliberate retry and never fabricates start time',async()=>{
 const h=ui(),r=row(),box=h.flow.mount(new Element(),r),b=box.children[0];await b.events.click();h.calls[0].fail({message:'Offline'});assert.equal(b.disabled,false);assert(!r.Waktu_Mulai);await b.events.click();assert.equal(h.calls.length,2);
});
test('responses from the previous login cannot alter a new session',async()=>{
 const h=ui(),r=row();let count=0;const box=h.flow.mount(new Element(),r,()=>count++);await box.children[0].events.click();h.switchOwner();h.calls[0].ok({startedAt:'2026-11-23T06:00:00Z',status:'Proses'});assert(!r.Waktu_Mulai);assert.equal(count,0);
});
test('existing start metadata renders as text without enabling another start',()=>{
 const h=ui(),box=h.flow.mount(new Element(),{...row(),Waktu_Mulai:'2026-11-23T06:00:00Z',Dimulai_Oleh:'<img src=x>'});assert.equal(box.children.length,1);assert.match(box.children[0].textContent,/<img src=x>/);
});
test('pending assigned work offers resume even when the initial start is already recorded',()=>{
 const h=ui(),r={...row(),Status_Pengerjaan:'Pending',Waktu_Mulai:'2026-11-23T06:00:00Z',Catatan_Laporan:'<img src=x> Kendala'};assert(h.flow.canResume(r));assert(!h.flow.canStart(r));const box=h.flow.mount(new Element(),r);assert.equal(box.children.at(-1).textContent,'Lanjutkan pengerjaan');assert.match(box.children[1].textContent,/<img src=x>/);
 for(const team of ['Other','Fixture Extra','Bebas'])assert(!h.flow.canResume({...r,Nama_Teknisi:team}));for(const status of ['Baru','Selesai','Batal','Proses'])assert(!h.flow.canResume({...r,Status_Pengerjaan:status}));h.root.aksesSaya.tugas.edit=false;assert(!h.flow.canResume(r));
});
test('resume retries reuse the same request ID and preserve the first start and pending note',async()=>{
 const h=ui(),r={...row(),Status_Pengerjaan:'Pending',Waktu_Mulai:'2026-11-23T06:00:00Z',Dimulai_Oleh:'Partner',Catatan_Laporan:'Kendala contoh'};let refreshes=0;const box=h.flow.mount(new Element(),r,()=>refreshes++),b=box.children.at(-1);await b.events.click();assert.equal(h.calls[0].method,'resumeWorkOrder');assert.match(h.calls[0].args[1],/^[a-f0-9-]{36}$/);h.calls[0].fail({message:'Timeout'});await b.events.click();assert.equal(h.calls[0].args[1],h.calls[1].args[1]);h.calls[1].ok({startedAt:r.Waktu_Mulai,startedBy:'Partner',resumedAt:'2026-11-23T07:00:00Z',resumedBy:'Fixture',status:'Proses'});assert.equal(refreshes,1);assert.equal(r.Waktu_Mulai,'2026-11-23T06:00:00Z');assert.equal(r.Dimulai_Oleh,'Partner');assert.equal(r.Catatan_Laporan,'Kendala contoh');assert.equal(r.Status_Pengerjaan,'Proses');assert.equal(r.Waktu_Dilanjutkan,'2026-11-23T07:00:00Z');assert(!h.flow.canStart(r));assert(!h.flow.canResume(r));
});
test('legacy pending task never fabricates an initial start time',async()=>{
 const h=ui(),r={...row(),Status_Pengerjaan:'Pending'};const box=h.flow.mount(new Element(),r);await box.children.at(-1).events.click();h.calls[0].ok({startedAt:'',startedBy:'',resumedAt:'2026-11-23T07:00:00Z',resumedBy:'Fixture',status:'Proses'});assert.equal(r.Waktu_Mulai,'');assert(!h.flow.canStart(r));assert(box.children.some(e=>/awal belum tercatat/.test(e.textContent)));
});
test('resume transport validates request IDs and uses only the dedicated RPC',async()=>{
 const resumeRequest=(args,auth=true)=>new Request('https://edge.example',{method:'POST',headers:auth?headers:{Origin:headers.Origin},body:JSON.stringify({method:'resumeWorkOrder',args})});
 const id='cccccccc-cccc-4ccc-8ccc-cccccccccccc',h=setupRpc(()=>Response.json({id:'WO',status:'Proses',resumedAt:'2026-11-23T07:00:00Z'}));
 assert.equal((await h.run(resumeRequest(['WO',id],false))).status,401);for(const args of [[],['WO'],['WO','invalid'],['',id],['WO',id,'client-clock']])assert.equal((await h.run(resumeRequest(args))).status,400);assert.equal(h.calls.length,0);
 assert.equal((await h.run(resumeRequest(['WO',id]))).status,200);assert.equal(h.calls.length,1);assert(h.calls[0].url.endsWith('gdap_work_order_resume'));assert.equal(h.calls[0].input.request_id_input,id);assert.notEqual(h.calls[0].input.token_hash_input,'a'.repeat(64));
 for(const [code,status] of [['42501',403],['28000',401],['22023',400],['40001',409]]){const denied=setupRpc(()=>Response.json({code},{status:400}));assert.equal((await denied.run(resumeRequest(['WO',id]))).status,status);}
});
