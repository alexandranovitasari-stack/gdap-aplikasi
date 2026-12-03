(function(root){
 'use strict';
 const doc=root.document,validation=root.GDAP_REPORT_VALIDATION;let form=null,sequence=0,busy=false;
 const el=id=>doc.getElementById(id),token=()=>root.localStorage.getItem('gdap_web_token')||'',value=id=>String(el(id)?.value||'').trim();
 function rpc(method,args){return new Promise((ok,fail)=>root.gdapRun.withSuccessHandler(ok).withFailureHandler(fail)[method](...args));}
 function current(f){return f&&form===f&&f.owner===token()&&f.name===(root.userLogin||{}).nama;}
 function validLocation(location){if(typeof location!=='string'||!/^\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?\s*$/.test(location))return false;const parts=location.split(',').map(Number);return parts.every(Number.isFinite)&&Math.abs(parts[0])<=90&&Math.abs(parts[1])<=180&&(parts[0]!==0||parts[1]!==0);}
 const otherLocation=root.getActualLocation;root.getActualLocation=function(id){
  if(id!=='inputLokasi'){if(typeof otherLocation==='function')return otherLocation(id);return;}
  const f=form,input=el(id);if(!current(f)||busy||!input)return;
  if(!root.navigator?.geolocation){root.Swal.fire('GPS belum tersedia','Aktifkan lokasi dan izinkan akses GPS aplikasi.','warning');return;}
  const previous=input.value;input.value='Mencari GPS…';
  root.navigator.geolocation.getCurrentPosition(position=>{if(!current(f))return;const location=position.coords.latitude+', '+position.coords.longitude;if(!validLocation(location)){input.value=previous;root.Swal.fire('Lokasi belum diperoleh','Koordinat GPS belum valid. Coba ambil lokasi kembali.','warning');return;}input.value=location;root.simpanDraftLokal();},()=>{if(!current(f))return;input.value=previous;root.Swal.fire('Lokasi belum diperoleh','Periksa GPS dan izin lokasi, lalu coba kembali. Koordinat sebelumnya tetap dipertahankan.','warning');},{enableHighAccuracy:true,timeout:10000});
 };
 root.resetFotoLaporan=function(){if(!current(form))return;if(form.photos)return form.photos.select();form.photoFiles=[];form.photoCache.clear();if(el('retailPhotoStatus'))el('retailPhotoStatus').textContent='Foto pilihan akan disiapkan saat laporan dikirim.';};
 function draftKey(f){return 'gdap_report_draft_'+encodeURIComponent(f.name)+'_'+encodeURIComponent(f.id);}
 const showStatus=root.cekStatus;root.cekStatus=function(){if(typeof showStatus==='function')showStatus();if(el('formMediaFile'))el('formMediaFile').style.display='block';};
 root.simpanDraftLokal=function(){if(!current(form)||busy)return;try{const fields={};['inputSnMac','inputOdpAktual','inputPortOdp','inputSinyal','inputCatatan','inputStatusAkhir','inputMedia','inputLokasi'].forEach(id=>fields[id]=value(id));if(!validLocation(fields.inputLokasi)){try{const previous=JSON.parse(root.localStorage.getItem(draftKey(form))||'null')?.fields?.inputLokasi;fields.inputLokasi=validLocation(previous)?previous:'';}catch{fields.inputLokasi='';}}root.localStorage.setItem(draftKey(form),JSON.stringify({fields,pelaksana:form.participantInputs.filter(input=>input.checked).map(input=>input.value),at:Date.now()}));if(el('draftIndikator')){el('draftIndikator').style.display='block';el('draftIndikator').textContent='Draft tersimpan di perangkat ini';}}catch{}};
 root.openCloseModal=async function(id){
  if(busy)return;const run=++sequence,owner=token(),name=(root.userLogin||{}).nama;form=null;
  try{
   if(!owner)throw Error('Silakan login kembali.');
   const [record,session]=await Promise.all([rpc('getWorkOrderById',[String(id)]),rpc('getSesiAkses',[])]);if(run!==sequence||owner!==token()||name!==(root.userLogin||{}).nama)return;
   if(!record)throw Error('WO tidak ditemukan.');form={id:String(id),owner,name,team:String(record.Nama_Teknisi||''),photoFiles:[],photoCache:new Map()};
   const fields={modalWoId:id,modalNamaPelanggan:record.Nama_Pelanggan||'',modalJenisTiket:record.Jenis_Masalah||'',inputStatusAkhir:'Selesai',inputSnMac:'',inputOdpAktual:record.No_ODP||'',inputPortOdp:'',inputSinyal:'',inputCatatan:'',inputLokasi:''};Object.entries(fields).forEach(([key,v])=>{if(el(key))el(key).value=v;});
   form.participantInputs=[];const teamBox=el('retailAssignedTeam'),options=Array.isArray(record.Pilihan_Pelaksana)?record.Pilihan_Pelaksana:[],selected=String(record.Tim_Pelaksana||form.team).split(',').map(name=>name.trim());
   if(teamBox){teamBox.replaceChildren();options.forEach(name=>{const label=doc.createElement('label'),input=doc.createElement('input'),span=doc.createElement('span');label.className='retail-participant';input.type='checkbox';input.className='form-check-input';input.value=name;input.checked=selected.includes(name);input.addEventListener('change',()=>root.simpanDraftLokal());span.textContent=name;label.append(input,span);teamBox.append(label);form.participantInputs.push(input);});const help=doc.createElement('p');help.className='small text-muted mb-0 mt-2';help.textContent=options.length?'Centang karyawan yang ikut mengerjakan. Penugasan WO tetap mengikuti admin.':'Daftar pelaksana belum tersedia. Buka ulang laporan saat internet tersambung.';teamBox.append(help);}
   if(el('draftIndikator'))el('draftIndikator').style.display='none';
   try{const draft=JSON.parse(root.localStorage.getItem(draftKey(form))||'null');if(draft&&Date.now()-draft.at<86400000&&draft.fields){if(Array.isArray(draft.pelaksana))form.participantInputs.forEach(input=>input.checked=draft.pelaksana.includes(input.value));Object.entries(draft.fields).forEach(([key,v])=>{if(Object.prototype.hasOwnProperty.call(fields,key)&&typeof v==='string'&&el(key))el(key).value=v;});if(el('draftIndikator')){el('draftIndikator').style.display='block';el('draftIndikator').textContent='Draft laporan akun Anda dipulihkan';}}}catch{}
   el('inputFotoMulti').value='';root.resetFotoLaporan();el('inputFotoMulti').accept='image/jpeg,image/png,image/webp';el('inputCatatan').maxLength=4000;el('dynamicMaterialContainer').replaceChildren();root.addMaterialRow();root.cekStatus();
   if(root.GDAP_REPORT_PHOTOS&&session&&typeof session.username==='string'&&session.username){const f=form;f.photos=root.GDAP_REPORT_PHOTOS.createController({key:'retail:'+encodeURIComponent(session.username)+':'+encodeURIComponent(f.id),current:()=>current(f),input:el('inputFotoMulti'),box:el('retailSavedPhotos'),status:el('retailPhotoStatus'),compress:file=>root.compressImageAsync(file),validate:files=>validation.files(files,false),onBusy:working=>{if(current(f)&&!busy)el('btnSubmitClose').disabled=working;}});await f.photos.restore();if(!current(f))return;}
   el('btnSubmitClose').disabled=false;root.modalTech.show();
  }catch(error){if(owner===token())root.Swal.fire('Laporan belum dapat dibuka',error.message,'warning');}
 };
 root.submitCloseTicket=async function(){
  if(busy)return;const f=form,button=el('btnSubmitClose');
  try{
   if(!current(f)||value('modalWoId')!==f.id)throw Error('Sesi atau tugas berubah. Buka ulang formulir laporan.');
   const files=Array.from(el('inputFotoMulti').files||[]),data={woId:f.id,namaTeknisi:f.team,statusAkhir:value('inputStatusAkhir'),snMac:value('inputSnMac'),odpAktual:value('inputOdpAktual'),portOdp:value('inputPortOdp'),media:value('inputMedia'),sinyal:value('inputSinyal'),catatan:value('inputCatatan'),lokasiAktual:value('inputLokasi')};
   data.pelaksana=f.participantInputs.filter(input=>input.checked).map(input=>input.value);if(!data.pelaksana.length||data.pelaksana.length>20)throw Error('Pilih minimal satu pelaksana (maksimal 20).');
   data.material=validation.material(Array.from(doc.querySelectorAll('.material-row')).map(row=>({name:row.querySelector('.mat-name').value,quantity:row.querySelector('.mat-qty').value})));validation.fields(data,false);validation.files(files,!!f.photos?.count);
   busy=true;button.disabled=true;button.textContent='Memproses foto…';data.fotoArray=[];
   if(f.photos){data.fotoArray=await f.photos.prepare(files);if(!current(f))throw Error('Sesi berubah. Buka ulang laporan.');}
   else{
   if(files.length!==f.photoFiles.length||files.some((file,i)=>['name','size','type','lastModified'].some(key=>file[key]!==f.photoFiles[i][key]))){f.photoFiles=files.slice();f.photoCache.clear();}
   for(const [i,file] of files.entries()){let encoded=f.photoCache.get(i);if(!encoded){try{encoded=await root.compressImageAsync(file);}catch(error){throw Error('Foto "'+String(file.name||'pilihan Anda')+'" tidak dapat dibaca. Pilih ulang foto tersebut atau ambil foto baru. Isian laporan dan pilihan tim tetap tersedia.');}if(!current(f))throw Error('Sesi berubah. Buka ulang laporan setelah login kembali.');f.photoCache.set(i,encoded);}data.fotoArray.push(encoded);}
   if(el('retailPhotoStatus'))el('retailPhotoStatus').textContent='Foto sudah disiapkan. Jika koneksi terputus, kirim ulang tanpa memilih foto lagi selama formulir tetap terbuka.';
   }
   button.textContent='Menyimpan laporan…';const result=await rpc('closeTicket',[data]);if(!current(f))return;
   try{root.localStorage.removeItem(draftKey(f));}catch{}if(f.photos){try{await f.photos.sent();}catch{}}if(!current(f))return;form=null;root.modalTech.hide();if(typeof root.loadTechData==='function')root.loadTechData();
   await root.Swal.fire('Laporan tersimpan',typeof result==='string'?result:'Laporan berhasil disimpan.','success');
  }catch(error){if(!f||f.owner===token()){const uncertain=error.code==='TIMEOUT'||/timeout|network|failed to fetch|melewati batas waktu/i.test(error.message||'');await root.Swal.fire(uncertain?'Status laporan belum pasti':'Laporan belum tersimpan',error.message+(uncertain?' Isian dan foto tetap tersedia. Periksa daftar tugas sebelum mengirim ulang.':''),'warning');}}
  finally{busy=false;if(!form||current(f)){button.disabled=false;button.textContent='Kirim laporan kerja';}}
 };
})(window);
