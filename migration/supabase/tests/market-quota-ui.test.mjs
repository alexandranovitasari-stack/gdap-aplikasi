import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import vm from 'node:vm';
const html=await fs.readFile(new URL('../app-source/JS_Admin_WO.html',import.meta.url),'utf8'),start=html.indexOf('async function lemparKeBursa('),source=html.slice(start,html.indexOf('\nfunction bukaEditModal',start));
test('bursa dialog offers current quota and sends validated choice once',async()=>{
 const calls=[],dialogs=[];let complete;const root={localStorage:{getItem:()=> 'OWNER'},woStoreHas:()=>true,globalAdminData:[{ID_WO:'WO-1',Kuota_Teknisi:4}],loadAdminData(){},Swal:{fire:async(...args)=>{dialogs.push(args);return args[0]?.input?{isConfirmed:true,value:'3'}:{};},showLoading(){}},gdapRun:{withSuccessHandler(ok){complete=ok;return this;},withFailureHandler(){return this;},eksekusiLemparBursa(...args){calls.push(args);}}};
 vm.createContext(root);vm.runInContext(source,root);const first=root.lemparKeBursa('WO-1');await new Promise(setImmediate);await root.lemparKeBursa('WO-1');assert.equal(calls.length,1);assert.deepEqual(calls[0],['WO-1',3]);assert.equal(dialogs[0][0].inputValue,4);assert.match(dialogs[0][0].text,/Semua pengguna aktif/);
 for(const v of ['',0,21,1.5,'bad'])assert.ok(dialogs[0][0].inputValidator(v));assert.equal(dialogs[0][0].inputValidator('2'),undefined);complete('Tersimpan');await first;
});
test('cancelled quota dialog never changes a ticket',async()=>{
 const root={localStorage:{getItem:()=> 'OWNER'},woStoreHas:()=>true,globalAdminData:[],Swal:{fire:async()=>({isConfirmed:false})}};vm.createContext(root);vm.runInContext(source,root);await root.lemparKeBursa('WO-1');assert.equal(root.lemparKeBursa.pending.size,0);
});
