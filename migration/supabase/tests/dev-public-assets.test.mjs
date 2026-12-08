import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import vm from 'node:vm';
const root=new URL('../',import.meta.url);
test('DEV public metadata does not configure primary push or advertise unavailable APK artifacts',async()=>{
 const push=JSON.parse(await fs.readFile(new URL('web/push-config.json',root),'utf8'));
 const apk=JSON.parse(await fs.readFile(new URL('web/android-release.json',root),'utf8'));
 assert.equal(push.enabled,false);assert.equal(push.firebase,undefined);assert.equal(push.vapidKey,undefined);
 assert.equal(apk.applicationId,'id.gdap.woabsensi.dev');assert.equal(apk.available,false);assert.equal(apk.artifacts,undefined);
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
