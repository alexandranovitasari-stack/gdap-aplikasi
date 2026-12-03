import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

const source=await fs.readFile(new URL('../web/maintenance.js',import.meta.url),'utf8');
function harness(){
 const elements=new Map(),pending=[],downloads=[];
 function element(id){return {id,disabled:false,parentNode:{nextElementSibling:{},appendChild(child){elements.set(child.id,child);}},querySelector(){return {};},addEventListener(event,fn){this[event]=fn;},cloneNode(){return element(id);},replaceWith(next){elements.set(id,next);},replaceChildren(){},appendChild(){},click(){downloads.push(this.download||this.href);}};}
 const byId=id=>{if(!elements.has(id))elements.set(id,element(id));return elements.get(id);};
 const context={window:{},document:{getElementById:byId,createElement:()=>element('')},Swal:{fire:async()=>({isConfirmed:true})},URL,Blob,setTimeout};
 context.URL=class extends URL{static createObjectURL(){downloads.push('blob-created');return 'blob:fixture';}static revokeObjectURL(){}};
 const runner={withSuccessHandler(fn){this.success=fn;return this;},withFailureHandler(fn){this.failure=fn;return this;}};
 context.google={script:{get run(){return new Proxy({...runner},{get(target,key){return key in target?target[key]:(...args)=>pending.push({method:key,args,resolve:target.success,reject:target.failure});}});}}};
 vm.runInNewContext(source,context);return {context,byId,pending,downloads};
}

test('recovery key response arriving after logout cannot create a download',async()=>{
 const h=harness(),request=h.byId('maintenanceRecoveryKey').click();
 await new Promise(setImmediate);assert.equal(h.pending[0].method,'getBackupRecoveryKey');
 h.context.window.maintenanceReset();h.pending[0].resolve({key:'synthetic-not-a-secret'});
 await request;assert.deepEqual(h.downloads,[]);
});

test('backup response arriving after logout cannot display success or reload private rows',async()=>{
 const h=harness(),request=h.byId('maintenanceBackup').click();
 await new Promise(setImmediate);assert.equal(h.pending[0].method,'backupDatabaseSpreadsheet');
 h.context.window.maintenanceReset();h.pending[0].resolve({notice:'OLD-SESSION-SUCCESS'});
 await request;assert.equal(h.pending.length,1);assert.doesNotMatch(h.byId('maintenanceStatus').textContent,/OLD-SESSION-SUCCESS/);
});
