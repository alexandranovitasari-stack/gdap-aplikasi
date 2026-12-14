import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import vm from 'node:vm';import crypto from 'node:crypto';
const root=new URL('../',import.meta.url);
test('DEV public metadata does not configure primary push or advertise unavailable APK artifacts',async()=>{
 const push=JSON.parse(await fs.readFile(new URL('web/push-config.json',root),'utf8'));
 const apk=JSON.parse(await fs.readFile(new URL('web/android-release.json',root),'utf8'));
 assert.equal(push.enabled,false);assert.equal(push.firebase,undefined);assert.equal(push.vapidKey,undefined);
 assert.equal(apk.applicationId,'id.gdap.woabsensi.dev');
 if(apk.available===false){assert.equal(apk.artifacts,undefined);return;}
 assert.equal(apk.available,true);
 const ctx=vm.createContext({window:null,URL});ctx.window=ctx;
 vm.runInContext(await fs.readFile(new URL('web/apk-update-policy.js',root),'utf8'),ctx);
 const release=ctx.GDAP_APK_POLICY.release(apk,'https://gdap-dev-web.hendrik-nurdiansah5.workers.dev');
 for(const artifact of release.artifacts){
  const file=await fs.readFile(new URL('web'+new URL(artifact.url).pathname,root));
  assert.equal(file.length,artifact.bytes);
  assert.equal(crypto.createHash('sha256').update(file).digest('hex'),artifact.sha256);
 }
});
test('unpublished DEV APK status displays availability without offering stale artifacts',async()=>{
 const element=()=>({textContent:'',children:[],append(...nodes){this.children.push(...nodes);},replaceChildren(...nodes){this.children=nodes;},setAttribute(){},addEventListener(){}});
 const container=element();let calls=0;
 const doc={querySelectorAll:()=>[container],createElement:()=>element(),addEventListener(){}};
 const context=vm.createContext({window:null,AbortSignal,console});context.window=context;context.document=doc;
 context.GDAP_APK_POLICY={device:()=>null,release:()=>{throw Error('Unavailable release must not be interpreted as installable');}};
 context.fetch=async url=>{calls++;assert.equal(url,'https://gdap-dev-web.hendrik-nurdiansah5.workers.dev/android-release.json');return new Response(JSON.stringify({available:false}));};
 vm.runInContext(await fs.readFile(new URL('web/apk-updates.js',root),'utf8'),context);
 await context.GDAP_APK_UPDATE.check();assert.equal(calls,1);
 const texts=node=>[node.textContent,...node.children.flatMap(texts)];
 assert(texts(container).includes('Pembaruan APK DEV belum diterbitkan.'));
 assert(!texts(container).some(s=>s.includes('Versi tersedia:')));
});
test('web is installable on iPhone and Android browsers as a PWA with valid icons',async()=>{
 const manifest=JSON.parse(await fs.readFile(new URL('web/manifest.webmanifest',root),'utf8'));
 assert.equal(manifest.display,'standalone');assert.equal(manifest.start_url,'./');assert.equal(manifest.scope,'./');
 for(const icon of manifest.icons){const bytes=await fs.readFile(new URL('web/'+icon.src.replace(/^\.\//,''),root));assert.equal(bytes.toString('ascii',1,4),'PNG');assert(bytes.length>8000);}
 const apple=await fs.readFile(new URL('web/apple-touch-icon.png',root));assert.equal(apple.toString('ascii',1,4),'PNG');
 const index=await fs.readFile(new URL('web/index.html',root),'utf8');
 assert.match(index,/rel="manifest" href="\.\/manifest\.webmanifest"/);assert.match(index,/rel="apple-touch-icon"/);
 assert.match(index,/apple-mobile-web-app-capable/);assert.match(index,/name="theme-color"/);
 const sourceIndex=await fs.readFile(new URL('app-source/Index.html',root),'utf8');
 assert.match(sourceIndex,/rel="manifest" href="\.\/manifest\.webmanifest"/);assert.match(sourceIndex,/rel="apple-touch-icon"/);
 const push=await fs.readFile(new URL('web/work-push.js',root),'utf8');
 assert.match(push,/Tambah ke Layar Utama/);assert.match(push,/iphone\|ipad\|ipod/i);
});
