import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import vm from 'node:vm';
const source=await fs.readFile(new URL('../web/android-shell.js',import.meta.url),'utf8');
function setup(hash='',remembered=false){
 const elements=new Map(),classes=new Set(),events={},timers=new Map();let next=0;
 function element(tag){return {tag,children:[],setAttribute(){},appendChild(node){this.children.push(node);if(node.id)elements.set(node.id,node);},remove(){elements.delete(this.id);},textContent:''};}
 elements.set('webAdminLogin',element('details'));elements.set('loginSubtitle',element('p'));
 const document={readyState:'loading',documentElement:{classList:{add(v){classes.add(v);},remove(v){classes.delete(v);}}},body:element('body'),getElementById:id=>elements.get(id),createElement:element,addEventListener:(name,fn)=>events[name]=fn};
 const window={document,location:{hash},sessionStorage:{getItem:()=>remembered?'1':null},setTimeout(fn){timers.set(++next,fn);return next;},clearTimeout(id){timers.delete(id);}};
 vm.runInNewContext(source,{window});return {shell:window.GDAP_ANDROID_SHELL,classes,elements,timers,loaded:()=>events.DOMContentLoaded()};
}
test('web login retains QR presentation and opens the dashboard first',()=>{
 const c=setup();assert.equal(c.shell.embedded,false);assert.equal(c.classes.size,0);c.loaded();assert.equal(c.elements.get('webAdminLogin').open,undefined);
 assert.equal(c.shell.firstView(()=>true,{dashboardView:1,odcView:1}),'dashboardView');
});
test('APK login hides web presentation before load and exposes its credential form',()=>{
 const c=setup('#gdap_android_login='+'a'.repeat(64)+'&embedded=1&start_work=1');assert(c.classes.has('gdap-android'));assert(!c.classes.has('gdap-android-handoff'));c.loaded();assert.equal(c.elements.get('webAdminLogin').open,true);assert.equal(c.elements.get('loginSubtitle').textContent,'Masuk ke akun GDAP Anda');
});
test('handoff stays masked until authenticated startup, then clears loading state',()=>{
 const c=setup('#gdap_android='+'b'.repeat(64)+'&embedded=1');assert(c.classes.has('gdap-android-handoff'));c.loaded();assert(c.elements.has('androidSessionStatus'));assert.equal(c.timers.size,1);c.shell.ready();assert(!c.classes.has('gdap-android-handoff'));assert(!c.elements.has('androidSessionStatus'));assert.equal(c.timers.size,0);
});
test('failed or timed-out Android handoff offers native login, never a web login fallback',()=>{
 const c=setup('#gdap_android='+'b'.repeat(64)+'&embedded=1');c.loaded();[...c.timers.values()][0]();assert(c.classes.has('gdap-android-handoff'));const panel=c.elements.get('androidSessionStatus');assert.equal(panel.children.at(-1).href,'gdapmigration://logout');assert.equal(c.timers.size,0);
});
test('web and APK default to dashboard with permission-respecting fallback',()=>{
 const routes={odcView:1,dashboardView:1,techView:1,absensiView:1};
 for(const embedded of [false,true]){
  const c=setup('',embedded);
  for(const [grants,expected] of [[['dashboardView','odcView'],'dashboardView'],[['techView','odcView'],'techView'],[['odcView'],'odcView'],[['absensiView'],'absensiView'],[[],undefined]])assert.equal(c.shell.firstView(v=>grants.includes(v),routes),expected);
 }
});
test('actual SPA startup waits for access verification before revealing dashboard',async()=>{
 const file=await fs.readFile(new URL('../app-source/JS_Utama.html',import.meta.url),'utf8');
 const fn=file.slice(file.indexOf('function jalankanSesiSistem('),file.indexOf('function switchView('));
 for(const embedded of [false,true]){
 const c=setup('',embedded),nodes={loginScreen:{style:{}},mainApp:{style:{}}};let verify,opened,ready=0;
 const shell={...c.shell,ready(){ready++;}},context={window:{GDAP_ANDROID_SHELL:shell},GDAP_ANDROID_SHELL:shell,document:{getElementById:id=>nodes[id]},userLogin:{nama:'Fixture',role:'Administrator'},localStorage:{getItem:()=> '1'},hentikanQrLoginWeb(){},perbaruiSesiAkses(done){verify=done;},terapkanMenuAkses(){},bolehMenu:v=>['dashboardView','odcView'].includes(v),aksesRute:{odcView:'jaringan',dashboardView:'dashboard'},switchView:v=>opened=v};
 vm.createContext(context);vm.runInContext(fn,context);context.jalankanSesiSistem();assert.equal(ready,0);assert.equal(opened,undefined);verify();assert.equal(ready,1);assert.equal(opened,'dashboardView');assert.equal(nodes.mainApp.style.display,'block');
 }
});
test('assembled page loads APK presentation guard before the original application scripts',async()=>{
 const html=await fs.readFile(new URL('../web/index.html',import.meta.url),'utf8');assert(html.indexOf('./android-shell.js')<html.indexOf('./gas-transport.js'));assert(html.includes('GDAP_ANDROID_SHELL.firstView(bolehMenu,aksesRute)'));
});
