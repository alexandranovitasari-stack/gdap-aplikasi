import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
const root=new URL('../',import.meta.url);
const manifest=JSON.parse(await readFile(new URL('baseline-manifest.json',root),'utf8'));
const html=await readFile(new URL('web/index.html',root),'utf8');
test('all 92 production source files remain byte identical',async()=>{
 assert.equal(manifest.files.length,92);
 for(const file of manifest.files){const bytes=await readFile(new URL('baseline/'+file.name,root));assert.equal(createHash('sha256').update(bytes).digest('hex'),file.sha256,file.name);}
});
test('assembled SPA has no unresolved GAS templates and retains all original view IDs',async()=>{
 assert.equal(/<\?/.test(html),false);
 const original=await readFile(new URL('baseline/Index.html',root),'utf8');
 for(const [,id] of original.matchAll(/id="([^"]+View)"/g))assert.ok(html.includes('id="'+id+'"'),id);
 assert.ok(html.indexOf('gas-transport.js')<html.indexOf('var gdapRun='));
});
test('assembled inline scripts are syntactically valid',()=>{
 let count=0;
 for(const [,attrs,code] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){
  if(/\bsrc\s*=/.test(attrs)||/type\s*=\s*["']application\/json/.test(attrs))continue;
  new vm.Script(code,{filename:'inline-'+(++count)+'.js'});
 }
 assert.ok(count>25);
});
test('deferred modules match active sources, declared order and their content revision',async()=>{
 const expected={
  'network-ui-v1':['JS_NetworkVisual','JS_GIS_AssetAudit','JS_GIS_MapSearchLayers','JS_GIS_InventoryViews','JS_GIS_NetworkReadModel','JS_GIS_ManagementViews','JS_GIS_MapInspector','JS_GIS_MapLayout'],
  'core-editor-v1':['JS_GIS_CoreDraft','JS_GIS_CoreRpc','JS_GIS_CoreEditor']
 };
 for(const key of ['network-ui-v1','core-editor-v1']){
  const bundle=JSON.parse(await readFile(new URL('web/modules/'+key+'.json',root),'utf8'));
  assert.equal(bundle.bundle,key);assert.equal(createHash('sha256').update(JSON.stringify(bundle.files)).digest('hex'),bundle.revision);
  assert.deepEqual(bundle.files.map(file=>file.name),expected[key]);
  for(const file of bundle.files)assert.equal(file.content,await readFile(new URL('app-source/'+file.name+'.html',root),'utf8'),file.name);
 }
});
test('migrated radar replaces the Firebase client at document end',async()=>{
 assert.equal(html.includes('firebase-app-compat.js'),false);assert.equal(html.includes('firebase.initializeApp('),false);
 assert.ok(html.lastIndexOf('migration-overrides.js')>html.lastIndexOf("function renderRadarPengguna"));
 new vm.Script(await readFile(new URL('web/migration-overrides.js',root),'utf8'));
});
