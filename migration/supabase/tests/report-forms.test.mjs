import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import vm from 'node:vm';
const source=await fs.readFile(new URL('../web/report-forms.js',import.meta.url),'utf8'),validation=await fs.readFile(new URL('../web/report-validation.js',import.meta.url),'utf8'),tick=()=>new Promise(setImmediate);
async function setup(options={}){
 const nodes=new Map(),calls=[],alerts=[],store=new Map(),rows=[];let owner='session-A',compressResolve;
 const makeNode=()=>({children:[],style:{},value:'',checked:false,append(...children){this.children.push(...children);},addEventListener(){}});
 const get=id=>{if(!nodes.has(id))nodes.set(id,{...makeNode(),files:[],style:{},replaceChildren(){this.children=[];if(id==='dynamicMaterialContainer')rows.length=0;}});return nodes.get(id);};
 const root={document:{createElement:()=>makeNode(),getElementById:get,querySelectorAll:s=>s==='.material-row'?rows:[]},localStorage:{getItem:k=>k==='gdap_web_token'?owner:store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},userLogin:{nama:'Fixture'},Swal:{fire:async(...args)=>alerts.push(args)},modalTech:{show(){},hide(){}},loadTechData(){},cekStatus(){},addMaterialRow(){rows.push({name:'',quantity:'',querySelector(s){const key=s==='.mat-name'?'name':'quantity',row=this;return {get value(){return row[key]},set value(v){row[key]=v;}};}});},compressImageAsync:()=>new Promise(resolve=>compressResolve=resolve)};
 function run(ok,fail){return new Proxy({},{get(_,key){if(key==='withSuccessHandler')return f=>run(f,fail);if(key==='withFailureHandler')return f=>run(ok,f);return (...args)=>{calls.push({method:key,args,ok,fail});if(key==='getSesiAkses')queueMicrotask(()=>ok({username:'fixture-user'}));if(key==='getWorkOrderById')queueMicrotask(()=>ok({Nama_Pelanggan:'Literal <img src=x>',Nama_Teknisi:'Fixture',Tim_Pelaksana:'',Pilihan_Pelaksana:['Fixture','Partner'],No_ODP:'ODP',Jenis_Masalah:'Gangguan'}));};}});}root.gdapRun=run();vm.runInNewContext(validation,{window:root});if(options.photoStore){vm.runInNewContext(await fs.readFile(new URL('../web/report-photo-drafts.js',import.meta.url),'utf8'),{window:root});const api=root.GDAP_REPORT_PHOTOS;root.GDAP_REPORT_PHOTOS={createController:settings=>api.createController({...settings,store:options.photoStore})};}vm.runInNewContext(source,{window:root});await root.openCloseModal('WO-FIXTURE');
 get('inputStatusAkhir').value='Selesai';get('inputSinyal').value='-20.5';get('inputCatatan').value='Catatan valid';get('inputLokasi').value='-7.5,112.7';get('inputFotoMulti').files=[{type:'image/jpeg',size:100,name:'fixture.jpg'}];
 return {root,get,calls,alerts,rows,store,resolvePhoto:()=>compressResolve('data:image/jpeg;base64,fixture'),switchOwner(){owner='session-B';root.userLogin.nama='Other';}};
}
test('retail validates files, GPS and complete material rows before processing images',async()=>{
 for(const kind of ['empty-photo','too-many','type','size','gps','signal','partial','negative']){const h=await setup();if(kind==='empty-photo')h.get('inputFotoMulti').files=[];if(kind==='too-many')h.get('inputFotoMulti').files=Array(11).fill({type:'image/jpeg',size:100});if(kind==='type')h.get('inputFotoMulti').files=[{type:'text/html',size:100}];if(kind==='size')h.get('inputFotoMulti').files=[{type:'image/jpeg',size:5242881}];if(kind==='gps')h.get('inputLokasi').value='0,0';if(kind==='signal')h.get('inputSinyal').value='0x10';if(kind==='partial')h.rows[0].name='Kabel';if(kind==='negative'){h.rows[0].name='Kabel';h.rows[0].quantity='-2m';}await h.root.submitCloseTicket();assert.equal(h.calls.filter(c=>c.method==='closeTicket').length,0,kind);assert.equal(h.alerts.length,1,kind);}
});
test('retail captures validated fields before compression and blocks double clicks',async()=>{
 const h=await setup(),first=h.root.submitCloseTicket();await h.root.submitCloseTicket();h.get('inputCatatan').value='Changed during compression';h.resolvePhoto();await tick();const writes=h.calls.filter(c=>c.method==='closeTicket');assert.equal(writes.length,1);assert.equal(writes[0].args[0].catatan,'Catatan valid');writes[0].ok('Saved');await first;assert.equal(h.get('btnSubmitClose').disabled,false);
});
test('uncertain failure retains the form and photos for deliberate retry',async()=>{
 const h=await setup(),first=h.root.submitCloseTicket();h.resolvePhoto();await tick();h.calls.find(c=>c.method==='closeTicket').fail(Error('Timeout'));await first;assert.equal(h.get('btnSubmitClose').disabled,false);assert.equal(h.get('inputFotoMulti').files.length,1);assert.equal(h.get('inputCatatan').value,'Catatan valid');
});
test('a session switch during compression blocks sending the previous employee report',async()=>{const h=await setup(),first=h.root.submitCloseTicket();h.switchOwner();h.resolvePhoto();await first;assert.equal(h.calls.filter(c=>c.method==='closeTicket').length,0);});
test('materials allow an empty unused row and positive quantities with units',async()=>{const h=await setup(),v=h.root.GDAP_REPORT_VALIDATION;assert.equal(v.material([{name:'',quantity:''}]),'');assert.equal(v.material([{name:'Kabel',quantity:'0.5 m'}]),'Kabel (0.5 m)');assert(v.fields({statusAkhir:'Selesai',catatan:'Done',lokasiAktual:'-7,112',sinyal:'-20',material:'Kabel (0.5 m)'},false));});
test('cancelled reports retain access to the required evidence picker',async()=>{const h=await setup();h.get('inputStatusAkhir').value='Batal';h.root.cekStatus();assert.equal(h.get('formMediaFile').style.display,'block');});


test('retail participant checkboxes require a selection and snapshot the selected team before compression',async()=>{
 const h=await setup(),labels=h.get('retailAssignedTeam').children.filter(n=>n.children.length===2);assert.equal(labels.length,2);assert.equal(labels[0].children[0].type,'checkbox');assert.equal(labels[0].children[0].checked,true);labels[0].children[0].checked=false;
 await h.root.submitCloseTicket();assert.match(h.alerts[0][1],/Pilih minimal satu pelaksana/);assert.equal(h.calls.filter(c=>c.method==='closeTicket').length,0);
 labels[1].children[0].checked=true;const saved=h.root.submitCloseTicket();labels[1].children[0].checked=false;h.resolvePhoto();await tick();const write=h.calls.find(c=>c.method==='closeTicket');assert.deepEqual(Array.from(write.args[0].pelaksana),['Partner']);write.ok('Saved');await saved;
});

test('retail participant selections are restored from the current account draft',async()=>{
 const h=await setup(),labels=h.get('retailAssignedTeam').children.filter(n=>n.children.length===2);labels[0].children[0].checked=false;labels[1].children[0].checked=true;h.root.simpanDraftLokal();await h.root.openCloseModal('WO-FIXTURE');const restored=h.get('retailAssignedTeam').children.filter(n=>n.children.length===2);assert.equal(restored[0].children[0].checked,false);assert.equal(restored[1].children[0].checked,true);
});


test('retail retry reuses prepared photos after network failure without reading the original Android file again',async()=>{
 const h=await setup(),first=h.root.submitCloseTicket();h.resolvePhoto();await tick();h.calls.find(c=>c.method==='closeTicket').fail(Error('Failed to fetch'));await first;let rereads=0;h.root.compressImageAsync=async()=>{rereads++;throw Error('Android file handle expired');};
 const retry=h.root.submitCloseTicket();await tick();const writes=h.calls.filter(c=>c.method==='closeTicket');assert.equal(writes.length,2);assert.equal(rereads,0);assert.deepEqual(writes[0].args[0].fotoArray,writes[1].args[0].fotoArray);writes[1].ok('Saved');await retry;
});

test('retail reselecting a different file with the same filename discards the previous prepared photo',async()=>{
 const h=await setup(),first=h.root.submitCloseTicket();h.resolvePhoto();await tick();h.calls.find(c=>c.method==='closeTicket').fail(Error('Failed to fetch'));await first;
 h.get('inputFotoMulti').files=[{type:'image/jpeg',size:100,name:'fixture.jpg'}];h.root.resetFotoLaporan();let reads=0;h.root.compressImageAsync=async()=>{reads++;return 'data:image/jpeg;base64,replacement';};const retry=h.root.submitCloseTicket();await tick();const writes=h.calls.filter(c=>c.method==='closeTicket');assert.equal(reads,1);assert.equal(writes[1].args[0].fotoArray[0],'data:image/jpeg;base64,replacement');writes[1].ok('Saved');await retry;
});

test('retail unreadable photo keeps the report editable with a specific reselect instruction',async()=>{
 const h=await setup();h.root.compressImageAsync=async()=>{throw Error('decode error');};await h.root.submitCloseTicket();assert.match(h.alerts[0][1],/Pilih ulang foto/);assert.equal(h.get('inputCatatan').value,'Catatan valid');assert.equal(h.get('btnSubmitClose').disabled,false);assert.equal(h.calls.filter(c=>c.method==='closeTicket').length,0);
});


test('retail retry tolerates a new File wrapper for the same unchanged selection',async()=>{
 const h=await setup(),first=h.root.submitCloseTicket();h.resolvePhoto();await tick();h.calls.find(c=>c.method==='closeTicket').fail(Error('Failed to fetch'));await first;
 h.get('inputFotoMulti').files=[{type:'image/jpeg',size:100,name:'fixture.jpg'}];h.root.compressImageAsync=async()=>{throw Error('Must not read the unchanged selection again');};const retry=h.root.submitCloseTicket();await tick();const writes=h.calls.filter(c=>c.method==='closeTicket');assert.equal(writes.length,2);assert.match(h.get('retailPhotoStatus').textContent,/Foto sudah disiapkan/);writes[1].ok('Saved');await retry;
});

test('assembled report script URL is bound to the current photo retry source',async()=>{
 const {createHash}=await import('node:crypto');const html=await fs.readFile(new URL('../web/index.html',import.meta.url),'utf8');assert.ok(html.includes('./report-forms.js?v='+createHash('sha256').update(source).digest('hex').slice(0,16)));
});


test('offline GPS success automatically saves the location to the account/task draft and restores it',async()=>{
 const h=await setup();let position;h.root.navigator={onLine:false,geolocation:{getCurrentPosition:success=>position=success}};h.root.getActualLocation('inputLokasi');position({coords:{latitude:-7.56,longitude:112.72}});const draft=JSON.parse([...h.store.values()][0]);assert.equal(draft.fields.inputLokasi,'-7.56, 112.72');await h.root.openCloseModal('WO-FIXTURE');assert.equal(h.get('inputLokasi').value,'-7.56, 112.72');assert.equal(h.calls.filter(c=>c.method==='closeTicket').length,0);
});

test('manual coordinates are saved in drafts and searching GPS does not erase the previous valid coordinate',async()=>{
 const h=await setup();h.get('inputLokasi').value='-7.6,112.8';h.root.simpanDraftLokal();h.get('inputLokasi').value='Mencari GPS…';h.root.simpanDraftLokal();await h.root.openCloseModal('WO-FIXTURE');assert.equal(h.get('inputLokasi').value,'-7.6,112.8');
});

test('late GPS callback cannot write to another opened report or another account',async()=>{
 for(const change of ['task','account']){const h=await setup();let position;h.root.navigator={geolocation:{getCurrentPosition:success=>position=success}};h.root.getActualLocation('inputLokasi');if(change==='task')await h.root.openCloseModal('WO-OTHER');else h.switchOwner();const before=h.get('inputLokasi').value;position({coords:{latitude:-7.7,longitude:112.9}});assert.equal(h.get('inputLokasi').value,before);assert.equal(h.store.size,0);}
});

test('failed GPS preserves the previous coordinate without overwriting the draft with a placeholder',async()=>{
 const h=await setup();h.root.simpanDraftLokal();let fail;h.root.navigator={geolocation:{getCurrentPosition:(_,failure)=>fail=failure}};h.root.getActualLocation('inputLokasi');fail();assert.equal(h.get('inputLokasi').value,'-7.5,112.7');assert.match(h.alerts[0][1],/sebelumnya tetap dipertahankan/);
});


test('retail reopened report submits restored draft photos and deletes them only after success',async()=>{
 const records=new Map(),photoStore={async get(k){return records.get(k)||[];},async put(k,v){records.set(k,v);},async remove(k){records.delete(k);}};const h=await setup({photoStore});h.root.simpanDraftLokal();const selected=h.root.resetFotoLaporan();h.resolvePhoto();await selected;assert.equal(records.size,1);assert.match(h.get('retailPhotoStatus').textContent,/tersimpan di draft HP/);
 await h.root.openCloseModal('WO-FIXTURE');h.get('inputFotoMulti').files=[];assert.match(h.get('retailPhotoStatus').textContent,/dipulihkan/);h.root.compressImageAsync=async()=>{throw Error('Original photo unavailable');};const sending=h.root.submitCloseTicket();await tick();const write=h.calls.find(c=>c.method==='closeTicket');assert.ok(write);assert.equal(write.args[0].fotoArray[0],'data:image/jpeg;base64,fixture');assert.equal(records.size,1);write.ok('Saved');await sending;assert.equal(records.size,0);
});
