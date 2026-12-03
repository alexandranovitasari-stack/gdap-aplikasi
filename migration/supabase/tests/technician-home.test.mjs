import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import vm from 'node:vm';
const modelSource=await fs.readFile(new URL('../web/technician-home-model.js',import.meta.url),'utf8'),uiSource=await fs.readFile(new URL('../web/technician-home.js',import.meta.url),'utf8'),view=await fs.readFile(new URL('../app-source/View_TechnicianHome.html',import.meta.url),'utf8');
const context={};vm.createContext(context);vm.runInContext(await fs.readFile(new URL('../web/market-policy.js',import.meta.url),'utf8'),context);vm.runInContext(modelSource,context);const model=context.GDAP_TECH_HOME_MODEL;
test('home counts a partially claimed new ticket as market work for the remaining account',()=>{
 const row={ID_WO:'WO-OPEN',Status:'Baru',Nama_Teknisi:'A',Kuota_Teknisi:2};assert.equal(model.summary([row],'B').market,1);assert.equal(model.summary([row],'A').market,0);assert.equal(model.summary([{...row,Nama_Teknisi:'A, B'}],'C').market,0);
});
test('assembled inline scripts compile and home modules are outside printable document strings',async()=>{
 const html=await fs.readFile(new URL('../web/index.html',import.meta.url),'utf8');let checked=0;
 for(const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){
  if(/\bsrc=/.test(match[1])||/type=["'](?:application\/json|text\/template)/.test(match[1]))continue;
  assert.doesNotThrow(()=>new vm.Script(match[2]));checked++;
 }
 assert(checked>0);assert.equal((html.match(/<script src="\.\/technician-home-model.js"><\/script>/g)||[]).length,1);
});
test('personal summary includes exact team membership and never another technician’s tasks',()=>{
 const rows=[{ID_WO:'mine',Nama_Teknisi:'Zainul, Budi',Status:'Pending'},{ID_WO:'other',Nama_Teknisi:'Zainul Arif',Status:'Darurat'},{ID_WO:'free',Nama_Teknisi:'Bebas',Status:'Baru'},{ID_WO:'closed',Nama_Teknisi:'Zainul',Status:'Batal'}];
 const data=model.summary(rows,'zainul','2026-11-23T03:00:00Z');assert.equal(data.active,1);assert.equal(data.mine[0].ID_WO,'mine');assert.equal(data.pending,1);assert.equal(data.market,1);
});
test('completed today uses completion time in WIB for retail and project rows',()=>{
 const rows=[{Nama_Teknisi:'Zainul',Status:'Selesai',Waktu_Selesai:'2026-11-22T17:15:00Z'},{Nama_Teknisi:'Zainul',Status:'Closed',Waktu_Selesai:'23/11/2026 10:00'},{Nama_Teknisi:'Zainul',Status:'Selesai',Waktu_Selesai:'22/11/2026 10:00'},{Nama_Teknisi:'Other',Status:'Selesai',Waktu_Selesai:'23/11/2026 10:00'}];
 const data=model.summary(rows,'Zainul','2026-11-23T01:00:00Z');assert.equal(data.done,2);assert.equal(data.active,0);
});
test('urgent and pending assigned work are prioritized without losing older active tasks',()=>{
 const data=model.summary(['Baru','Pending','Darurat'].map(Status=>({Nama_Teknisi:'A',Status})),'A');assert.equal(data.mine.map(r=>r.Status).join(','),'Darurat,Pending,Baru');
});
test('attendance distinguishes unverified status and closed or absent sessions',()=>{
 assert.equal(model.attendance(null).title,'Status belum diketahui');assert.equal(model.attendance({status:'MASUK',jamMasuk:'08:00'}).action,'Buka absensi pulang');assert.match(model.attendance({status:'PULANG'}).detail,/tidak bekerja/);assert.equal(model.attendance({status:'BELUM'}).tone,'warning');
});
test('route destination rejects malformed GPS and falls back to a safe address value',()=>{
 assert.equal(model.destination({Lokasi_Aktual_GPS:'999,112',Koordinat_Awal:'-7.5,112.7'}),'-7.5,112.7');assert.equal(model.destination({Koordinat_Awal:'0,0',Alamat:'Jalan contoh'}),'Jalan contoh');assert.equal(model.destination({Koordinat_Awal:'-7foo,112'}),'');
});
function setup(role='Teknisi',grants=['techView','absensiView']){
 class Element{constructor(tag='div'){this.tag=tag;this.children=[];this.events={};this.dataset={};this.hidden=false;this.textContent='';}set innerHTML(_){throw Error('Unsafe HTML sink');}appendChild(e){this.children.push(e);return e;}append(...es){this.children.push(...es);}replaceChildren(...es){this.children=es;}addEventListener(k,f){this.events[k]=f;}}
 const elements=new Map([...view.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],new Element()]));for(const id of ['operationsHome','headerTitle'])elements.set(id,new Element());
 const calls=[];let token='session-A';const root={document:{getElementById:id=>elements.get(id),createElement:tag=>new Element(tag)},userLogin:{role,nama:'Zainul'},localStorage:{getItem:()=>token},bolehMenu:v=>grants.includes(v),navigator:{},location:{href:'https://gdap-team-development.invalid/'}};
 function runner(ok,fail){return new Proxy({},{get(_,key){if(key==='withSuccessHandler')return f=>runner(f,fail);if(key==='withFailureHandler')return f=>runner(ok,f);return (...args)=>calls.push({method:key,args,ok,fail});}});}root.gdapRun=runner();
 vm.runInNewContext(modelSource,{window:root});vm.runInNewContext(uiSource,{window:root,URL});return {root,elements,calls,open:()=>root.GDAP_TECH_HOME.open(),switchOwner(){token='session-B';root.userLogin.nama='Budi';}};
}
test('administrator retains operational dashboard without personal data requests',()=>{const t=setup('Administrator');assert.equal(t.open(),false);assert.equal(t.calls.length,0);assert.equal(t.elements.get('technicianHome').hidden,true);assert.equal(t.elements.get('operationsHome').hidden,false);});
test('denied task and attendance permissions cause no requests or report actions',()=>{const t=setup('Teknisi',[]);t.open();assert.equal(t.calls.length,0);assert.equal(t.elements.get('thAllTasks').hidden,true);assert.equal(t.elements.get('thAttendanceAction').hidden,true);assert.equal(t.elements.get('thActive').textContent,'—');});
test('late callbacks from an old session cannot populate a new employee’s home',()=>{const t=setup();t.open();const old=t.calls.find(c=>c.method==='getWorkOrders');t.switchOwner();t.open();old.ok([{ID_WO:'secret',Nama_Teknisi:'Zainul'}]);assert.equal(t.elements.get('thActive').textContent,'—');assert.equal(t.elements.get('thTaskList').children.length,1);});
test('task errors retain unknown counters instead of reporting zero and expose retry',()=>{const t=setup();t.open();t.calls.find(c=>c.method==='getWorkOrders').fail({message:'Offline'});t.calls.find(c=>c.method==='cekStatusAbsenHariIni').fail({});assert.equal(t.elements.get('thActive').textContent,'—');assert.match(t.elements.get('thError').textContent,/Offline/);assert.equal(t.elements.get('thRefresh').disabled,false);});
test('untrusted task text is rendered as text and report actions retain exact IDs',()=>{const t=setup();let reported;t.root.openCloseModal=id=>reported=id;t.open();const id="WO-'exact'";t.calls.find(c=>c.method==='getWorkOrders').ok([{ID_WO:id,Nama_Teknisi:'Zainul',Nama_Pelanggan:'<img src=x onerror=alert(1)>',Alamat:'Jalan contoh'}]);const card=t.elements.get('thTaskList').children[0];assert.equal(card.children[1].textContent,'<img src=x onerror=alert(1)>');card.children.at(-1).children.at(-1).events.click();assert.equal(reported,id);});
test('GPS is checked only on request and a failed check never claims tracking is active',()=>{const t=setup();let request;t.root.navigator.geolocation={getCurrentPosition(ok,fail){request={ok,fail};}};t.open();assert.equal(request,undefined);t.elements.get('thCheckGps').events.click();request.fail({code:1});assert.equal(t.elements.get('thGps').textContent,'Izin lokasi belum diberikan');assert.equal(t.elements.get('thCheckGps').disabled,false);});
test('real navigation gives an attendance-only technician a personal Home without dashboard permission',async()=>{
 const html=await fs.readFile(new URL('../app-source/Index.html',import.meta.url),'utf8'),acl=html.slice(html.indexOf('var aksesRute='),html.indexOf('// Retry read-only session checks.'));
 const t=setup('Teknisi',[]),links=Array.from({length:2},()=>({label:{textContent:'Home'},onclick:"navigasiAman('dashboardView', this)",classList:{toggle(){}},setAttribute(k,v){this[k]=v;},getAttribute(k){return this[k];},querySelector(){return this.label;}}));
 t.root.document.querySelectorAll=selector=>selector==='[data-gdap-home]'||selector==='[onclick]'?links:[];
 const ctx={window:t.root,GDAP_TECH_HOME:t.root.GDAP_TECH_HOME,document:t.root.document,userLogin:t.root.userLogin,sesiAksesSiap:true,aksesSaya:{dashboard:{lihat:false},absensi:{lihat:true},tugas:{lihat:false}}};vm.createContext(ctx);vm.runInContext(acl,ctx);t.root.bolehMenu=ctx.bolehMenu;
 ctx.terapkanMenuAkses();assert.equal(ctx.bolehMenu('technicianHomeView'),true);assert.equal(ctx.bolehMenu('dashboardView'),false);assert.equal(ctx.bolehMenu('adminView'),false);
 for(const link of links){assert.equal(link.hidden,false);assert.match(link.onclick,/technicianHomeView/);assert.equal(link.label.textContent,'Beranda');}
 t.open();assert.deepEqual(t.calls.map(c=>c.method),['cekStatusAbsenHariIni']);
 const shell=await fs.readFile(new URL('../web/android-shell.js',import.meta.url),'utf8'),fn=shell.slice(shell.indexOf('function firstView('),shell.indexOf('function loaded('));vm.runInContext(fn,ctx);assert.equal(ctx.firstView(ctx.bolehMenu,ctx.aksesRute),'technicianHomeView');
 ctx.sesiAksesSiap=false;assert.equal(ctx.bolehMenu('technicianHomeView'),false);
 ctx.sesiAksesSiap=true;ctx.userLogin.role='Administrator';ctx.aksesSaya.dashboard.lihat=true;ctx.terapkanMenuAkses();assert.equal(ctx.bolehMenu('technicianHomeView'),false);assert.equal(ctx.firstView(ctx.bolehMenu,ctx.aksesRute),'dashboardView');assert.match(links[0].onclick,/dashboardView/);
});
