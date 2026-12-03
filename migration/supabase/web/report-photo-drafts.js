(function(root){
 'use strict';
 const ttl=86400000,maxBytes=2000000;let database;
 function valid(photos){return Array.isArray(photos)&&photos.length>0&&photos.length<=10&&photos.every(p=>p&&typeof p.name==='string'&&p.name.length<=200&&typeof p.data==='string'&&p.data.length<=maxBytes&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p.data));}
 function open(){
  if(!root.indexedDB)return Promise.reject(Error('Penyimpanan foto lokal tidak tersedia.'));
  if(database)return database;
  database=new Promise((resolve,reject)=>{let settled=false;const request=root.indexedDB.open('gdap-report-photo-drafts',1),timer=root.setTimeout(()=>finish(Error('Penyimpanan foto lokal belum siap.')),8000);
   function finish(error,db){if(settled){if(db)db.close();return;}settled=true;root.clearTimeout(timer);if(error){database=null;reject(error);}else resolve(db);}
   request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains('drafts'))request.result.createObjectStore('drafts',{keyPath:'key'});};
   request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>{db.close();database=null;};finish(null,db);};request.onerror=()=>finish(request.error||Error('Penyimpanan foto gagal dibuka.'));
  });return database;
 }
 async function transaction(mode,operation){const db=await open();return new Promise((resolve,reject)=>{const tx=db.transaction('drafts',mode);let result;try{operation(tx.objectStore('drafts'),v=>result=v);}catch(error){tx.abort();reject(error);return;}tx.oncomplete=()=>resolve(result);tx.onerror=tx.onabort=()=>reject(tx.error||Error('Foto belum tersimpan pada perangkat.'));});}
 const store={
  async get(key){const record=await transaction('readonly',(s,set)=>{const q=s.get(key);q.onsuccess=()=>set(q.result);});if(!record)return [];if(!Number.isFinite(record.at)||Date.now()-record.at>=ttl||record.at>Date.now()+60000||!valid(record.photos)){await store.remove(key);return [];}return record.photos;},
  async put(key,photos){if(typeof key!=='string'||!key||!valid(photos))throw Error('Foto draft tidak valid atau terlalu besar.');await transaction('readwrite',s=>{s.put({key,photos,at:Date.now()});const q=s.openCursor();q.onsuccess=()=>{const c=q.result;if(!c)return;if(!Number.isFinite(c.value.at)||Date.now()-c.value.at>=ttl)c.delete();c.continue();};});},
  async remove(key){await transaction('readwrite',s=>s.delete(key));}
 };
 function createController(options){
  const storage=options.store||store;let saved=[],cache=[],filesBefore=[],generation=0,working=null,storageFailed=false;
  const active=()=>options.current(),notice=message=>{if(active())options.status.textContent=message;};
  function render(){if(!active())return;options.box.replaceChildren();saved.forEach((photo,i)=>{const image=root.document.createElement('img');image.src=photo.data;image.alt='Foto draft '+(i+1);image.style.cssText='width:88px;height:88px;object-fit:cover;border-radius:8px;margin:4px';options.box.append(image);});if(saved.length){const remove=root.document.createElement('button');remove.type='button';remove.className='btn btn-sm btn-outline-danger d-block mt-2';remove.textContent='Hapus foto draft';remove.addEventListener('click',()=>clear());options.box.append(remove);}}
  async function restore(){try{const photos=await storage.get(options.key);if(!active())return;saved=photos;render();notice(saved.length?saved.length+' foto dipulihkan dari draft HP. Tidak perlu memilih ulang.':'Pilih foto. Tunggu sampai ada keterangan foto tersimpan di draft HP.');}catch{storageFailed=true;notice('Draft foto belum dapat dibaca dari HP. Pilih foto untuk laporan ini.');}}
  async function process(files,run){
   if(files.length!==filesBefore.length||files.some((f,i)=>['name','size','type','lastModified'].some(k=>f[k]!==filesBefore[i][k]))){cache=[];filesBefore=files.slice();}
   const photos=[];
   for(const [i,file] of files.entries()){let data=cache[i];if(!data){data=await options.compress(file);if(!active()||run!==generation)throw Error('Pilihan foto atau sesi berubah. Periksa laporan kembali.');cache[i]=data;}photos.push({name:String(file.name||'foto.jpg').slice(0,200),data});}
   if(!valid(photos))throw Error('Foto belum dapat disiapkan. Pilih JPEG, PNG atau WebP yang valid.');
   if(!active()||run!==generation)throw Error('Pilihan foto atau sesi berubah. Periksa laporan kembali.');
   saved=photos;render();
   try{await storage.put(options.key,photos);if(active()&&run===generation){storageFailed=false;notice(photos.length+' foto tersimpan di draft HP. Foto akan pulih saat laporan ini dibuka kembali.');}}
   catch{if(active()&&run===generation){storageFailed=true;notice('Foto siap dikirim, tetapi BELUM tersimpan di draft HP. Penyimpanan lokal mungkin penuh. Jangan tutup formulir.');}}
   return photos;
  }
  async function select(){
   if(!active())return;const files=Array.from(options.input.files||[]),run=++generation;cache=[];filesBefore=[];
   if(!files.length){render();notice(saved.length?saved.length+' foto draft tetap tersedia.':'Belum ada foto draft.');return;}
   try{options.validate(files);options.onBusy(true);notice('Menyiapkan dan menyimpan foto ke draft HP…');const promise=process(files,run);working=promise;await promise;}
   catch(error){if(run===generation)notice('Foto pilihan belum berhasil disimpan: '+error.message+' Pilih ulang foto yang dapat dibaca.');}
   finally{if(run===generation){working=null;if(active())options.onBusy(false);}}
  }
  async function prepare(files){if(working)await working;if(!active())throw Error('Sesi berubah. Buka ulang laporan.');if(files.length)return (await process(files,generation)).map(p=>p.data);if(!saved.length)throw Error('Pilih minimal satu foto.');return saved.map(p=>p.data);}
  async function clear(){if(!active())return;++generation;options.onBusy(true);try{await storage.remove(options.key);if(!active())return;options.input.value='';saved=[];cache=[];filesBefore=[];render();notice('Foto draft dihapus. Pilih foto untuk laporan ini.');}catch{notice('Foto draft belum berhasil dihapus. Coba kembali.');}finally{if(active())options.onBusy(false);}}
  async function sent(){++generation;await storage.remove(options.key);saved=[];cache=[];filesBefore=[];}
  return Object.freeze({restore,select,prepare,sent,clear,get count(){return saved.length;},get storageFailed(){return storageFailed;}});
 }
 root.GDAP_REPORT_PHOTOS=Object.freeze({store,createController,valid,ttl});
})(window);
