// Audit evidence only. Uses isolated in-memory data; does not call any server.
import fs from 'node:fs/promises';import vm from 'node:vm';import assert from 'node:assert/strict';
import {createOperationalWrites} from '../functions/_shared/domain/operational-writes.mjs';
const root=new URL('../',import.meta.url),findings=[];
const ui=await fs.readFile(new URL('baseline/JS_Admin_WO.html',root),'utf8');
const start=ui.indexOf('function lihatDetailAdmin(woId)'),end=ui.indexOf('async function kirimTiketManual()',start);
const detail={innerHTML:''},marker='<b data-audit="unescaped">Audit fixture</b>';
const scope={woStoreHas:()=>true,globalAdminData:[{ID_WO:'AUDIT-ONLY',Nama_Pelanggan:marker}],document:{getElementById:id=>id==='adminDetailBody'?detail:null},idTiketDipilih:null};
vm.runInNewContext(ui.slice(start,end),scope);scope.lihatDetailAdmin('AUDIT-ONLY');assert.ok(detail.innerHTML.includes(marker));
findings.push({id:'A01',reproduced:true,result:'Archived legacy renderer accepts raw markup; inert markup used. Current candidate removes this renderer and uses ticket-ui.js; see ticket-ui.test.mjs.'});

const directory=new URL('exports/source-20261121/',root),manifest=JSON.parse(await fs.readFile(new URL('manifest.json',directory),'utf8')),tables={};
for(const item of manifest.sheets.filter(s=>!s.historical)){const sheet=JSON.parse(await fs.readFile(new URL(item.file,directory),'utf8'));tables[item.name]={values:sheet.values};}
tables.Users.values=tables.Users.values.map((row,i)=>i?row.map((v,j)=>j===1?'':v):row);
for(const row of tables.Data_Settings.values)if(/token|chatid/.test(row[0]))row[1]='AUDIT_ONLY';
const rolePolicy=JSON.parse(await fs.readFile(new URL('role-policy-mapped.json',directory),'utf8'));
const context={tables,rolePolicy,actor:{username:'audit-only',nama:'Audit Only',role:'Administrator'},permissions:rolePolicy.roles.Administrator};
const form={pelanggan:'Audit retry fixture',wa:'0000000000',alamat:'Audit address',paket:'Fixture',masalah:'Fixture',keterangan:'Fixture',assignTo:'',kuota:1,requestId:'audit-stable-request'};
const first=createOperationalWrites(context).execute('createTicket',[form]);
await new Promise(resolve=>setTimeout(resolve,20));
const next=structuredClone(context);next.tables.WorkOrders=first.changes.WorkOrders;
const second=createOperationalWrites(next).execute('createTicket',[form]);
assert.equal(second.changes.WorkOrders.rows.filter(row=>row[2]===form.pelanggan).length,2);
findings.push({id:'A02',reproduced:true,result:'The legacy domain planner alone produces two candidate rows. The current Edge gateway requires an outer request ID and uses transactional database receipts before this planner; see wo-idempotency tests and live-wo-retry.mjs.'});

const photoSource=await fs.readFile(new URL('web/photo-refresh.js',root),'utf8');
const photo=exp=>'https://ynfqolxzidbjvrujkbda.supabase.co/storage/v1/object/sign/gdap-private/audit.jpg?token=x.'+Buffer.from(JSON.stringify({exp})).toString('base64url')+'.x';
function photos(){const events={},calls=[],image={tagName:'IMG',dataset:{},isConnected:true,src:photo(Date.now()/1000+900),getAttribute(){return this.src;},setAttribute(k,v){this.src=v;},getBoundingClientRect:()=>({top:0,bottom:100,width:100})};
 const runner={withSuccessHandler(fn){this.ok=fn;return this;},withFailureHandler(fn){this.fail=fn;return this;}};
 const window={localStorage:{getItem:()=> 'audit-session'},innerHeight:800,atob:s=>Buffer.from(s,'base64').toString(),document:{hidden:false,addEventListener:(name,fn)=>{events[name]=fn;},querySelectorAll:()=>[image]},addEventListener:(name,fn)=>{events[name]=fn;},setInterval:fn=>{events.scan=fn;},google:{script:{get run(){return new Proxy({...runner},{get(target,key){return key in target?target[key]:(...args)=>{calls.push(key);target.fail(Error('offline'));};}});}}}};
 vm.runInNewContext(photoSource,{window,URL,Set,Map,Date});return {window,events,calls,image};}
const a=photos(),old=photo(1),fresh=photo(Date.now()/1000+900);a.window.GDAP_PHOTOS.remember('getFotoPSB',['audit'],old);a.window.GDAP_PHOTOS.remember('getFotoPSB',['audit'],fresh);
assert.equal(await a.window.GDAP_PHOTOS.refresh(old),fresh);assert.equal(a.calls.length,0);
findings.push({id:'A03',reproduced:false,resolved:true,result:'The current candidate returns the fresh cached URL instead of an older expired URL; related DOM elements are covered by photo-refresh tests.'});
const b=photos();b.window.GDAP_PHOTOS.remember('getFotoPSB',['audit'],b.image.src);b.events.error({target:b.image});await new Promise(setImmediate);assert.equal(b.calls.length,1);assert.equal(b.image.dataset.gdapPhotoRetry,'1');
b.events.focus();await new Promise(setImmediate);assert.equal(b.calls.length,1);assert.equal(b.image.dataset.gdapPhotoRetry,'1');
b.events.online();await new Promise(setImmediate);assert.equal(b.calls.length,2);
findings.push({id:'A04',reproduced:false,resolved:true,result:'The current candidate retries a failed forced read on online recovery even while its URL is still fresh; rapid focus events are throttled.'});
await fs.writeFile(new URL('build/audit-reproductions.json',root),JSON.stringify({findings,serverCalls:0,productionWrites:0},null,2));
console.log(JSON.stringify({confirmed:findings.length,findings,serverCalls:0,productionWrites:0}));
