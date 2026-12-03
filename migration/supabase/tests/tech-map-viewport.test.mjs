import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
const source=await fs.readFile(new URL('../app-source/JS_Tech_Peta.html',import.meta.url),'utf8');
function setup(width=0,height=0){
 const frames=[],calls=[];let observer,resize;
 const context={requestAnimationFrame:fn=>frames.push(fn),ResizeObserver:class{constructor(fn){observer=fn;}observe(){}}};
 vm.createContext(context);
 vm.runInContext(source.slice(source.indexOf('function koordinatPetaTeknisi'),source.indexOf('// Ikon vektor')),context);
 const rect={width,height},map={on(name,fn){resize=fn;},invalidateSize(){calls.push(['invalidate']);resize();},fitBounds(points){calls.push(['fit',JSON.parse(JSON.stringify(points))]);},setView(point,zoom){calls.push(['default',Array.from(point),zoom]);}};
 const viewport=context.buatViewportPetaTeknisi(map,{getBoundingClientRect:()=>rect});
 return {context,viewport,map,rect,calls,observe:()=>observer(),flush(){while(frames.length)frames.shift()();}};
}
test('hidden container defers fit until it acquires a visible size',()=>{
 const t=setup();t.viewport.request([[-7.5,112.7]]);t.flush();assert.equal(t.calls.length,0);
 t.rect.width=360;t.rect.height=380;t.observe();assert.deepEqual(t.calls,[['invalidate'],['fit',[[-7.5,112.7]]]]);
});
test('navigation before a delayed layout uses the latest task coordinates',()=>{
 const t=setup(360,380);t.viewport.request([[-7.1,112.1]]);t.viewport.request([[-7.6,112.8]]);t.flush();
 assert.deepEqual(t.calls.filter(c=>c[0]==='fit'),[['fit',[[-7.6,112.8]]]]);
});
test('a later resize does not reset a user-adjusted viewport',()=>{
 const t=setup(360,380);t.viewport.request([[-7.5,112.7]]);t.flush();const count=t.calls.length;t.observe();assert.equal(t.calls.length,count);
});
test('missing task coordinates use the work area rather than a world view',()=>{
 const t=setup(360,380);t.viewport.request([[999,112],['',112],[0,0]]);t.flush();assert.deepEqual(t.calls.at(-1),['default',[-7.559659,112.725372],12]);
});
test('valid personal GPS is included but invalid personal GPS is excluded',()=>{
 const t=setup(360,380);t.map.markerLokasiSaya={getLatLng:()=>({lat:-7.55,lng:112.72})};t.viewport.request([]);t.flush();assert.deepEqual(t.calls.at(-1),['fit',[[-7.55,112.72]]]);
 t.map.markerLokasiSaya={getLatLng:()=>({lat:0,lng:0})};t.viewport.request([[-7.5,112.7]]);t.flush();assert.deepEqual(t.calls.at(-1),['fit',[[-7.5,112.7]]]);
});
test('coordinate validation rejects partial numbers, extra fields and out-of-range values',()=>{
 const t=setup();for(const value of ['-7.5garbage,112.7','-7.5,112.7,1','91,112','-7,181','0,0',',112',null])assert.equal(t.context.koordinatPetaTeknisi(value),null);
 assert.deepEqual(Array.from(t.context.koordinatPetaTeknisi(' -7.5, 112.7 ')),[-7.5,112.7]);
});
