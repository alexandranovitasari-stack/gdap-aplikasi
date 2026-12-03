import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import vm from 'node:vm';
const source=await fs.readFile(new URL('../web/ticket-ui.js',import.meta.url),'utf8');
const marketSource=await fs.readFile(new URL('../web/market-policy.js',import.meta.url),'utf8');
const attack='<img src=x onerror="window.auditExecuted=1"> & \' " </button><script>audit()</script>';
const validPhoto='https://ynfqolxzidbjvrujkbda.supabase.co/storage/v1/object/sign/gdap-private/fixture.jpg?token=fixture';
class Element{
 constructor(tag){this.tagName=tag.toUpperCase();this.children=[];this.attrs={};this.style={};this.listeners={};this._text='';}
 set innerHTML(value){throw Error('Unsafe HTML sink: '+value);}get innerHTML(){throw Error('HTML serialization not used');}
 set textContent(value){this._text=String(value);this.children=[];}get textContent(){return this._text+this.children.map(c=>c.textContent).join('');}
 appendChild(child){this.children.push(child);return child;}replaceChildren(...nodes){this._text='';this.children=nodes;}
 addEventListener(name,fn){this.listeners[name]=fn;}click(){return this.listeners.click?.();}
 setAttribute(name,value){assert.ok(!/^on/i.test(name));this.attrs[name]=String(value);}removeAttribute(name){delete this.attrs[name];if(name==='href')delete this.href;}
}
function descendants(node){return [node,...node.children.flatMap(descendants)];}
function setup(){const elements=new Map(),calls=[],pending=[];const get=id=>{if(!elements.has(id))elements.set(id,new Element('div'));return elements.get(id);};
 const window={document:{createElement:tag=>new Element(tag),getElementById:get},localStorage:{getItem:()=> 'fixture-session'},userLogin:{nama:'Fixture Tech'},globalAdminData:[],woStoreHas:()=>true,bootstrap:{Modal:{getOrCreateInstance:()=>({show(){calls.push(['show']);}}),getInstance:()=>({hide(){}})}},setTimeout:fn=>fn(),location:{href:'https://migration.example/index.html',assign:value=>calls.push(['navigate',value])},isOverdue:()=>false,claimTugas:id=>calls.push(['claim',id]),openCloseModal:id=>calls.push(['report',id]),psbFotoRumahWO:id=>calls.push(['psb-photo',id]),lihatBASTTeknisi:id=>calls.push(['bast',id]),Swal:{fire(){}}};
 const runner={withSuccessHandler(fn){this.ok=fn;return this;},withFailureHandler(fn){this.fail=fn;return this;}};window.gdapRun=new Proxy(runner,{get(target,key){return key in target?target[key]:(...args)=>pending.push({method:key,args,ok:target.ok,fail:target.fail});}});
 vm.runInNewContext(marketSource,{window});vm.runInNewContext(source,{window,URL,Number,Array,String,parseInt,Object});return {window,get,calls,pending};
}
test('new ticket remains claimable by another user until its quota is full',()=>{
 const h=setup(),row={ID_WO:'WO-REMAINING',Status_Pengerjaan:'Baru',Nama_Teknisi:'Other Tech',Kuota_Teknisi:2};
 h.window.renderTechList([row]);let claim=descendants(h.get('techTaskList')).find(e=>e.tagName==='BUTTON'&&e.textContent==='Gabung & ambil tugas');assert.ok(claim);assert.match(h.get('techTaskList').textContent,/1\/2 Org/);claim.click();assert.equal(h.calls.at(-1)[0],'claim');
 row.Nama_Teknisi='Fixture Tech';h.window.renderTechList([row]);assert.ok(descendants(h.get('techTaskList')).some(e=>e.textContent==='Buat Laporan'));assert.ok(!descendants(h.get('techTaskList')).some(e=>e.textContent==='Gabung & ambil tugas'));
 assert.equal(h.window.GDAP_MARKET_POLICY.state({...row,Nama_Teknisi:'Other Tech, Another Tech'}).open,false);
 assert.equal(h.window.GDAP_MARKET_POLICY.state({...row,Status_Pengerjaan:'Selesai'}).open,false);
});
test('admin details render malicious field values as text without any HTML sink',()=>{
 const h=setup();h.window.globalAdminData=[{ID_WO:attack,Nama_Pelanggan:attack,Alamat:attack,Catatan_Laporan:attack,No_ODP:attack,Nama_Teknisi:attack,Foto_KTP_Admin:'javascript:alert(1)',Foto_Rumah_Admin:validPhoto,No_WhatsApp:'081200000000'}];
 h.window.lihatDetailAdmin(attack);const nodes=descendants(h.get('adminDetailBody'));assert.ok(h.get('adminDetailBody').textContent.includes(attack));assert.equal(nodes.some(n=>n.tagName==='IMG'||n.tagName==='SCRIPT'),false);
 const links=nodes.filter(n=>n.tagName==='A');assert.equal(links.length,1);assert.equal(links[0].href,validPhoto);assert.equal(links[0].rel,'noopener noreferrer');
 nodes.find(n=>n.tagName==='BUTTON'&&n.textContent==='Hubungi Pelanggan (WA)').click();assert.ok(h.get('waTemplateBody').textContent.includes(attack));
});
test('technician cards bind exact raw IDs without inline JavaScript',()=>{
 const h=setup();h.window.renderTechList([{ID_WO:attack,Nama_Pelanggan:attack,Alamat:attack,Keterangan_Admin:attack,Nama_Teknisi:'Bebas',Foto_Rumah_Admin:'data:text/html,attack'}]);
 const box=h.get('techTaskList'),nodes=descendants(box);assert.ok(box.textContent.includes(attack));assert.equal(nodes.some(n=>n.tagName==='IMG'||n.tagName==='SCRIPT'),false);nodes.find(n=>n.textContent==='Gabung & ambil tugas'&&n.tagName==='BUTTON').click();assert.deepEqual(h.calls.find(c=>c[0]==='claim'),['claim',attack]);
});

test('admin project detail separates instructions and report and exposes all safe evidence links',()=>{
 const h=setup();h.window.globalAdminData=[{ID_WO:'PRJ-test',Tipe_Tiket:'PROYEK',Catatan_Tugas:'Instruction\n[HASIL]: '+attack,Material_Digunakan:'Material uji (1)',Bukti_Foto_Pekerjaan:validPhoto+' \n'+validPhoto+'&second=1\njavascript:attack()'}];
 h.window.lihatDetailAdmin('PRJ-test');const box=h.get('adminDetailBody'),nodes=descendants(box),rows=box.children;
 assert.equal(rows.find(n=>n.textContent.startsWith('Catatan Admin / Instruksi')).children[1].textContent,'Instruction');
 assert.equal(rows.find(n=>n.textContent.startsWith('Laporan Teknisi / Solusi')).children[1].textContent,attack);
 assert.ok(box.textContent.includes('Material uji (1)'));assert.equal(box.textContent.includes('Belum ada foto.'),false);
 const links=nodes.filter(n=>n.tagName==='A');assert.equal(links.length,2);assert.equal(links[0].href,validPhoto);assert.equal(links[1].href,validPhoto+'&second=1');
 assert.equal(nodes.some(n=>n.tagName==='IMG'||n.tagName==='SCRIPT'),false);
});

test('admin review distinguishes assignment from reported participants and exposes actual report GPS only',()=>{
 const h=setup();h.window.globalAdminData=[{ID_WO:'PRJ-review',Tipe_Tiket:'PROYEK',Status_Pengerjaan:'Pending',Nama_Teknisi:'Assigned technician',Tim_Pelaksana:'Reported participant',Koordinat_Aktual:'-7.5, 112.7',Koordinat_Awal:'-8, 110'}];
 h.window.lihatDetailAdmin('PRJ-review');const box=h.get('adminDetailBody'),rows=box.children;
 assert.equal(rows.find(n=>n.textContent.startsWith('Status pekerjaan')).children[1].textContent,'Pending');
 assert.equal(rows.find(n=>n.textContent.startsWith('Tim Lapangan')).children[1].textContent,'Assigned technician');
 assert.equal(rows.find(n=>n.textContent.startsWith('Pelaksana yang dilaporkan')).children[1].textContent,'Reported participant');
 const map=descendants(box).find(n=>n.tagName==='A'&&n.textContent==='Buka lokasi laporan');assert.equal(new URL(map.href).searchParams.get('query'),'-7.5, 112.7');
});

test('admin review does not substitute planned GPS or invent participants when evidence is missing',()=>{
 const h=setup();for(const gps of ['', '0,0','91,181','javascript:attack()']){
  h.window.globalAdminData=[{ID_WO:'WO-review',Lokasi_Aktual_GPS:gps,Koordinat_Awal:'-7.5,112.7',Nama_Teknisi:'Assigned only'}];h.window.lihatDetailAdmin('WO-review');
  const box=h.get('adminDetailBody');assert.equal(descendants(box).some(n=>n.tagName==='A'&&n.textContent==='Buka lokasi laporan'),false);
  assert.equal(box.children.find(n=>n.textContent.startsWith('Pelaksana yang dilaporkan')).children[1].textContent,'Belum dicatat pada laporan ini.');
 }
});
test('report and PSB photo actions preserve their original ticket IDs',()=>{
 const h=setup();h.window.renderTechList([{ID_WO:attack,ID_PSB:'PSB-fixture',Nama_Teknisi:'Fixture Tech',Status:'Dikerjakan',Foto_Rumah_Admin:validPhoto,Koordinat_Awal:attack}]);const nodes=descendants(h.get('techTaskList'));
 nodes.find(n=>n.tagName==='BUTTON'&&n.textContent==='Buat Laporan').click();nodes.find(n=>n.tagName==='BUTTON'&&n.textContent==='Lihat foto lokasi PSB').click();assert.ok(h.calls.some(c=>c[0]==='report'&&c[1]===attack));assert.ok(h.calls.some(c=>c[0]==='psb-photo'&&c[1]===attack));assert.equal(new URL(nodes.find(n=>n.tagName==='A').href).origin,'https://www.google.com');
});
test('project report uses a same-site URL with encoded query data',()=>{
 const h=setup();h.window.renderTechList([{ID_WO:attack,Tipe_Tiket:'PROYEK',Nama_Teknisi:'Fixture Tech',Status:'Dikerjakan'}]);descendants(h.get('techTaskList')).find(n=>n.tagName==='BUTTON'&&n.textContent==='Buka Laporan Proyek').click();const url=new URL(h.calls.find(c=>c[0]==='navigate')[1]);assert.equal(url.origin,'https://migration.example');assert.equal(url.searchParams.get('id'),attack);
});
test('photo allowlist rejects executable, untrusted and credential-bearing URLs',()=>{
 const h=setup();for(const url of ['javascript:alert(1)','data:image/svg+xml,<svg onload=attack()>','//evil.example/photo','https://evil.example/photo','https://user:pass@ynfqolxzidbjvrujkbda.supabase.co/storage/v1/object/sign/gdap-private/x','https://drive.google.com.evil.example/file/d/x','https://drive.google.com/file/d/x\n'])assert.equal(h.window.GDAP_TICKET_UI.photoUrl(url),null);
 assert.equal(h.window.GDAP_TICKET_UI.photoUrl(validPhoto),validPhoto);assert.ok(h.window.GDAP_TICKET_UI.photoUrl('https://drive.google.com/file/d/fixture/view'));
 h.window.bukaFotoAdmin(validPhoto,validPhoto);h.window.bukaFotoAdmin('javascript:alert(1)','data:text/html,x');assert.equal(h.get('linkFotoRumahAwal').href,undefined);assert.equal(h.get('linkFotoKtpAwal').style.display,'none');
});
test('history, errors and WhatsApp labels remain text while actions retain data',()=>{
 const h=setup();h.window.lihatRiwayat(attack,attack);h.pending[0].ok([{tanggal:attack,wo:attack,masalah:attack,catatan:attack,teknisi:attack}]);assert.ok(h.get('bodyRiwayat').textContent.includes(attack));
 h.window.lihatRiwayat(attack,attack);h.pending[1].fail({message:attack});assert.ok(h.get('bodyRiwayat').textContent.includes(attack));
 h.window.renderDaftarRiwayatTeknisi([{woId:attack,pelanggan:attack,alamat:attack,kendala:attack}]);descendants(h.get('bodyRiwayatTeknisi')).find(n=>n.tagName==='BUTTON').click();assert.ok(h.calls.some(c=>c[0]==='bast'&&c[1]===attack));
 h.window.bukaModalWA('Admin',attack,'081200000000',attack,attack,attack,attack);const links=descendants(h.get('waTemplateBody')).filter(n=>n.tagName==='A');assert.equal(links.length,4);links.forEach(n=>{assert.equal(new URL(n.href).origin,'https://wa.me');assert.equal(n.rel,'noopener noreferrer');});assert.ok(new URL(links[0].href).searchParams.get('text').includes(attack));
});
test('assembly removes replaced legacy renderers and loads safe module before startup',async()=>{
 const html=await fs.readFile(new URL('../web/index.html',import.meta.url),'utf8');assert.ok(html.includes('<script src="./ticket-ui.js"></script>'));for(const unsafe of ['function lihatDetailAdmin(woId)','function renderTechList(dataArray)','function lihatRiwayat(nama, woId)','function renderDaftarRiwayatTeknisi(dataArray)','function bukaModalWA(role, nama, waRaw, idWo, masalah, teknisi, catatan)'])assert.equal(html.includes(unsafe),false);
});
test('ticket map popups are DOM nodes and bind admin, claim and BAST actions safely',()=>{
 const h=setup();h.window.lihatDetailAdmin=id=>h.calls.push(['detail',id]);
 for(const mode of ['admin','tech','history']){const popup=h.window.GDAP_TICKET_UI.popup({ID_WO:attack,woId:attack,Nama_Pelanggan:attack,Keterangan_Admin:attack,pelanggan:attack,Nama_Teknisi:'Bebas'},-7.5,112.7,mode);assert.ok(popup.textContent.includes(attack));assert.equal(descendants(popup).some(n=>n.tagName==='IMG'||n.tagName==='SCRIPT'),false);descendants(popup).find(n=>n.tagName==='BUTTON').click();}
 for(const action of ['detail','claim','bast'])assert.ok(h.calls.some(c=>c[0]===action&&c[1]===attack));
});
