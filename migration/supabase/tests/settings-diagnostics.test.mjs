import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
const source=await fs.readFile(new URL('../app-source/JS_Settings.html',import.meta.url),'utf8');
const script=[...source.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(x=>x[1]).find(x=>x.includes("getElementById('apiPerformanceProbe')"));
function harness(){
 const elements={apiPerformanceProbe:{addEventListener(event,fn){this[event]=fn;}},apiPerformanceStatus:{}};
 const pending=[];
 const runner={withSuccessHandler(fn){this.ok=fn;return this;},withFailureHandler(fn){this.fail=fn;return this;},getMaintenanceStatus(){pending.push({ok:this.ok,fail:this.fail});}};
 vm.runInNewContext(script,{document:{getElementById:id=>elements[id]},performance:{now:()=>123},google:{script:{run:runner}}});
 return {elements,pending};
}
test('settings probe uses authenticated read-only Supabase status without claiming database query timing',()=>{
 const h=harness();h.elements.apiPerformanceProbe.click();h.elements.apiPerformanceProbe.click();
 assert.equal(h.pending.length,1);assert.equal(h.elements.apiPerformanceProbe.disabled,true);
 h.pending[0].ok({});assert.equal(h.elements.apiPerformanceProbe.disabled,false);
 assert.match(h.elements.apiPerformanceStatus.textContent,/bukan waktu query database saja/);
});
test('failed settings probe shows error and allows a deliberate retry',()=>{
 const h=harness();h.elements.apiPerformanceProbe.click();h.pending[0].fail({message:'Akses ditolak.'});
 assert.equal(h.elements.apiPerformanceStatus.textContent,'Akses ditolak.');
 assert.equal(h.elements.apiPerformanceProbe.disabled,false);
 h.elements.apiPerformanceProbe.click();assert.equal(h.pending.length,2);
});
