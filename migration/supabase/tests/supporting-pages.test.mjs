import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import vm from 'node:vm';
const root=new URL('../web/',import.meta.url),router=await fs.readFile(new URL('page-router.js',root),'utf8');
test('supporting pages retain source forms and install the compatible transport first',async()=>{
 for(const name of ['daftar-psb.html','lapor-proyek.html']){
  const source=await fs.readFile(new URL(name,root),'utf8');assert.equal(source.includes('<?'),false);
  assert.ok(source.indexOf('./gas-transport.js')<source.indexOf('google.script'));
  for(const script of source.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g))new vm.Script(script[1],{filename:name});
 }
});
test('supporting page router preserves the PSB fragment token and project parameters',()=>{
 for(const [page,target] of [['daftar_psb','daftar-psb.html'],['lapor_proyek','lapor-proyek.html']]){
  let changed;const href='https://migration.example/?page='+page+'&id=fixture#t=opaque-fixture';
  vm.runInNewContext(router,{URL,window:{location:{href,replace:value=>{changed=new URL(value);}}}});
  assert.equal(changed.pathname,'/'+target);assert.equal(changed.hash,'#t=opaque-fixture');assert.equal(changed.searchParams.get('id'),'fixture');
 }
 let changed=false;vm.runInNewContext(router,{URL,window:{location:{href:'https://migration.example/?page=https://other.example',replace:()=>{changed=true;}}}});assert.equal(changed,false);
});
test('migrated report UI uses the actual queue result instead of claiming delivery',async()=>{
 const source=await fs.readFile(new URL('index.html',root),'utf8');
 assert.equal(source.includes('Laporan terkirim ke Telegram!'),false);
 assert.ok(source.includes("Swal.fire('Status notifikasi', res, 'info')"));
});
