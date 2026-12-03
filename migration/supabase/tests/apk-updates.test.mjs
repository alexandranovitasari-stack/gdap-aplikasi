import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import vm from 'node:vm';import crypto from 'node:crypto';
const policy=await fs.readFile(new URL('../web/apk-update-policy.js',import.meta.url),'utf8'),ui=await fs.readFile(new URL('../web/apk-updates.js',import.meta.url),'utf8'),release=JSON.parse(await fs.readFile(new URL('../web/android-release.json',import.meta.url),'utf8')),origin='https://gdap-team-development.invalid';
const model={};vm.runInNewContext(policy,{window:model,URL});
const installed={applicationId:release.applicationId,versionName:'0.9.14-supabase-dev',versionCode:28,abis:['armeabi-v7a']};
test('APK release rejects foreign origins, wrong signatures/package, duplicate ABIs and malformed metadata',()=>{
 assert.equal(model.GDAP_APK_POLICY.release(release,origin).versionCode,release.versionCode);
 const cases=[v=>v.applicationId='other.app',v=>v.signingCertificateSha256='a'.repeat(64),v=>v.versionCode=-1,v=>v.artifacts[0].url='https://evil.example/file.apk',v=>v.artifacts[0].url+='?token=x',v=>v.artifacts[0].sha256='wrong',v=>v.artifacts[0].bytes=999999999,v=>v.artifacts[0].abi=v.artifacts[1].abi,v=>v.artifacts[0].url='./releases/../other.apk',v=>v.notes=['x'.repeat(401)]];
 for(const edit of cases){const copy=structuredClone(release);edit(copy);assert.throws(()=>model.GDAP_APK_POLICY.release(copy,origin));}
});
test('native ABI selection follows device order and never silently chooses an incompatible fallback',()=>{
 const p=model.GDAP_APK_POLICY,r=p.release(release,origin);assert.equal(p.choose(r,p.device(installed),'arm64-v8a').abi,'armeabi-v7a');assert.equal(p.choose(r,null,'x86').abi,'x86');assert.equal(p.choose(r,null,''),null);assert.equal(p.device({...installed,applicationId:'other'}),null);
});
class E{constructor(tag){this.tag=tag;this.children=[];this.events={};this.attrs={};this.value='';}append(...n){this.children.push(...n);}replaceChildren(...n){this.children=n;}setAttribute(k,v){this.attrs[k]=v;}removeAttribute(k){delete this.attrs[k];if(k==='href')delete this.href;}addEventListener(k,v){this.events[k]=v;}get firstChild(){return this.children[0];}set innerHTML(v){assert.fail('Must use safe text nodes');}}
function setup(current=installed,{offline=false,embedded=true}={}){const box=new E('section'),events={},requests=[];const root={document:{querySelectorAll:()=>[box],createElement:t=>new E(t),addEventListener:(e,f)=>events[e]=f},GDAP_ANDROID_APP:current,GDAP_ANDROID_SHELL:{embedded},fetch:async(url,opts)=>{requests.push({url,opts});if(offline)throw Error('offline');return {ok:true,text:async()=>JSON.stringify(release)};}};const context=vm.createContext({window:root,URL,AbortSignal});vm.runInContext(policy,context);vm.runInContext(ui,context);events.DOMContentLoaded();const all=(e=box)=>[e,...e.children.flatMap(n=>all(n))];const find=t=>all().find(e=>e.textContent===t);return {root,box,requests,all,find};}
test('employee update selects compatible APK and checks public metadata without credentials',async()=>{
 const h=setup();await h.find('Periksa pembaruan').events.click();const link=h.find('Unduh APK terbaru');assert.match(link.href,/armeabi-v7a.apk$/);assert.equal(h.all().find(e=>e.tag==='select').hidden,true);assert.equal(h.requests[0].opts.credentials,'omit');assert.equal(h.requests[0].opts.redirect,'error');assert.equal(h.requests[0].opts.cache,'no-store');
});
test('newer installed version offers no downgrade; current release permits explicit re-download',async()=>{
 const h=setup({...installed,versionCode:release.versionCode+1});await h.root.GDAP_APK_UPDATE.check();assert.equal(h.find('Unduh APK terbaru'),undefined);assert(h.find('Versi HP Anda lebih baru dari rilis ini. Tidak perlu memasang versi yang lebih lama.'));
 const same=setup({...installed,versionCode:release.versionCode});await same.root.GDAP_APK_UPDATE.check();assert(same.find('Unduh ulang APK'));assert(same.find('Aplikasi sudah menggunakan versi terbaru.'));
});
test('old APK/browser requires manual ABI choice and metadata failure leaves no download',async()=>{
 const h=setup(null);await h.root.GDAP_APK_UPDATE.check();const link=h.find('Unduh APK terbaru');assert.equal(link.href,undefined);const select=h.all().find(e=>e.tag==='select');select.value='arm64-v8a';select.events.change();assert.match(link.href,/arm64-v8a.apk$/);
 const failed=setup(installed,{offline:true});await failed.root.GDAP_APK_UPDATE.check();assert.equal(failed.find('Unduh APK terbaru'),undefined);assert(failed.find('Pembaruan belum dapat diperiksa. Periksa internet lalu coba lagi.'));
});
test('employee device page requires a session and does not grant system settings access',async()=>{
 const index=await fs.readFile(new URL('../app-source/Index.html',import.meta.url),'utf8'),fn=index.slice(index.indexOf('function bolehMenu('),index.indexOf('function terapkanMenuAkses('));
 const ctx=vm.createContext({sesiAksesSiap:true,userLogin:{role:'Teknisi'},aksesSaya:{pengaturan:{lihat:true}},aksesRute:{settingsView:'pengaturan'}});vm.runInContext(fn,ctx);assert.equal(vm.runInContext("bolehMenu('deviceSettingsView')",ctx),true);assert.equal(vm.runInContext("bolehMenu('settingsView')",ctx),false);ctx.sesiAksesSiap=false;assert.equal(vm.runInContext("bolehMenu('deviceSettingsView')",ctx),false);
});
test('published APK variants match metadata hashes and stay below hosting limits',async()=>{
 for(const file of release.artifacts){const bytes=await fs.readFile(new URL('../web/'+file.url,import.meta.url));assert.equal(bytes.length,file.bytes);assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),file.sha256);assert(bytes.length<25*1024*1024);assert.equal(bytes.toString('ascii',0,2),'PK');}
});
