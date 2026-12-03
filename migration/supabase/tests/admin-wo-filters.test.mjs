import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
const source=await fs.readFile(new URL('../app-source/JS_ManajemenWO.html',import.meta.url),'utf8');
function harness(){
 const elements=new Map();
 function element(){return {value:'',children:[],attrs:{},getAttribute(key){return this.attrs[key]??null;},setAttribute(key,value){this.attrs[key]=value;},replaceChildren(){this.children=[];this.value='';},appendChild(child){this.children.push(child);if(this.children.length===1)this.value=child.value;}};}
 for(const id of ['filterStatus','filterProyek','filterRekapBulan','filterRekapTanggal','filterRekapKategori','filterRekapTeknisi','searchBox'])elements.set(id,element());
 const context={document:{getElementById:id=>elements.get(id)||null,createElement:element},currentAdminTab:'Aktif',timerPencarian:0,clearTimeout(){}};
 vm.createContext(context);vm.runInContext(source.replace(/<\/?script>/g,''),context);return {context,elements};
}
test('pending filter cannot empty completed history and active options return when tab changes',()=>{
 const h=harness(),select=h.elements.get('filterStatus');select.value='pending';h.context.woSyncStatusFilter();assert.equal(select.value,'pending');
 h.context.currentAdminTab='Selesai';h.context.woSyncStatusFilter();assert.equal(select.value,'semua');assert.equal(select.disabled,true);assert.equal(h.context.woFilters().status,'semua');assert.equal(select.children.length,1);
 h.context.currentAdminTab='Aktif';h.context.woSyncStatusFilter();assert.equal(select.disabled,false);assert.equal(select.children.length,5);assert.equal(select.value,'semua');
});
test('reset clears all narrowing filters while retaining the chosen project/list context',()=>{
 const h=harness();for(const id of ['filterStatus','filterRekapBulan','filterRekapTanggal','filterRekapKategori','filterRekapTeknisi','searchBox'])h.elements.get(id).value='old-filter';
 h.elements.get('filterProyek').checked=true;let loads=0;h.context.woLoadPage=()=>{loads++;};h.context.resetFilterRekapWO();
 const filters=h.context.woFilters();assert.equal(filters.status,'semua');for(const key of ['month','date','category','technician','search'])assert.equal(filters[key],'');assert.equal(filters.project,true);assert.equal(loads,1);
});
