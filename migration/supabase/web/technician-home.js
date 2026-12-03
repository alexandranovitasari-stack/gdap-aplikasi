(function(root){
 'use strict';
 const doc=root.document,model=root.GDAP_TECH_HOME_MODEL;let requestId=0,gpsId=0;
 const el=id=>doc.getElementById(id),text=v=>String(v==null?'':v),can=view=>typeof root.bolehMenu==='function'&&root.bolehMenu(view);
 function put(id,value){el(id).textContent=text(value);}
 function node(tag,css,value){const e=doc.createElement(tag);if(css)e.className=css;if(value!=null)e.textContent=text(value);return e;}
 function button(label,css,action){const b=node('button',css,label);b.type='button';b.addEventListener('click',action);return b;}
 function go(view){if(can(view))root.navigasiAman(view);}
 function report(row){
  if(!can('techView'))return;
  if(text(row.Tipe_Tiket).toUpperCase()==='PROYEK'){const url=new URL('./lapor-proyek.html',root.location.href);url.searchParams.set('id',text(row.ID_WO));root.location.assign(url.href);}
  else if(typeof root.openCloseModal==='function')root.openCloseModal(row.ID_WO);
 }
 function renderTasks(data){
  const box=el('thTaskList');box.replaceChildren();
  if(!data.mine.length)box.appendChild(node('p','th-empty','Tidak ada tugas aktif yang ditugaskan kepada Anda. Periksa bursa tugas atau hubungi koordinator.'));
  data.mine.slice(0,3).forEach(row=>{
   const card=node('article','th-task'),top=node('div','th-task-top');top.append(node('strong',null,row.ID_WO),node('span','th-task-status',row.Status_Pengerjaan||row.Status||'Baru'));card.appendChild(top);
   card.append(node('h4',null,row.Nama_Pelanggan||row.Judul_Pekerjaan||'Pekerjaan jaringan'),node('p',null,row.Alamat||row.Lokasi_Kerja||'Alamat belum tercatat'));
   card.appendChild(node('p','th-task-team','Tim: '+text(row.Nama_Teknisi)));
   if(root.GDAP_TASK_FLOW)root.GDAP_TASK_FLOW.mount(card,row,()=>{const view=el('technicianHomeView');if(view&&view.classList.contains('active-view'))open();});
   if(root.GDAP_WO_TIMELINE)root.GDAP_WO_TIMELINE.button(card,row.ID_WO);
   const actions=node('div','th-task-actions'),destination=model.destination(row);
   if(destination){const route=node('a','btn btn-outline-primary','Buka rute');const url=new URL('https://www.google.com/maps/dir/');url.searchParams.set('api','1');url.searchParams.set('destination',destination);route.href=url.href;route.target='_blank';route.rel='noopener noreferrer';actions.appendChild(route);}
   actions.appendChild(button('Kirim laporan','btn btn-primary',()=>report(row)));card.appendChild(actions);box.appendChild(card);
  });
  put('thWorkSummary',data.active>3?'Menampilkan 3 dari '+data.active+' tugas aktif. Buka semua tugas untuk daftar lengkap.':data.active+' tugas aktif ditugaskan kepada Anda.');
  ['Active','Pending','Done'].forEach((suffix,i)=>put('th'+suffix,[data.active,data.pending,data.done][i]));
  el('thMarket').hidden=!data.market;put('thMarketTitle',data.market+' tugas tersedia di bursa');
 }
 function checkGps(){
  const current=++gpsId,owner=root.localStorage.getItem('gdap_web_token');
  const owned=()=>current===gpsId&&owner===root.localStorage.getItem('gdap_web_token')&&model.isTechnician(root.userLogin&&root.userLogin.role);
  if(!root.navigator.geolocation){put('thGps','Lokasi tidak tersedia');put('thGpsDetail','Perangkat ini tidak menyediakan pemeriksaan lokasi.');return;}
  el('thCheckGps').disabled=true;put('thGps','Memeriksa lokasi…');put('thGpsDetail','Menunggu hasil dari perangkat.');
  root.navigator.geolocation.getCurrentPosition(position=>{
   if(!owned())return;el('thCheckGps').disabled=false;
   const age=Date.now()-position.timestamp,coords=position.coords||{};
   if(!Number.isFinite(age)||age>120000||age< -60000||!Number.isFinite(coords.accuracy)||coords.accuracy<0||!Number.isFinite(coords.latitude)||!Number.isFinite(coords.longitude)||Math.abs(coords.latitude)>90||Math.abs(coords.longitude)>180){put('thGps','Lokasi belum diperbarui');put('thGpsDetail','Perangkat belum mengembalikan lokasi yang valid dan terbaru. Coba lagi di area terbuka.');return;}
   put('thGps','Lokasi berhasil diperoleh');put('thGpsDetail','Diperiksa '+new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',hour:'2-digit',minute:'2-digit'}).format(new Date())+' WIB · akurasi ±'+Math.round(position.coords.accuracy)+' m.');
  },error=>{
   if(!owned())return;el('thCheckGps').disabled=false;put('thGps',error.code===1?'Izin lokasi belum diberikan':'Lokasi belum diperoleh');
   put('thGpsDetail',error.code===1?'Periksa izin lokasi aplikasi atau browser.':'Pastikan lokasi HP aktif. Coba lagi di area terbuka.');
  },{enableHighAccuracy:true,maximumAge:0,timeout:15000});
 }
 function open(){
  const active=model.isTechnician(root.userLogin&&root.userLogin.role);el('technicianHome').hidden=!active;
  const current=++requestId;++gpsId;if(!active)return false;
  const owner=root.localStorage.getItem('gdap_web_token'),name=root.userLogin.nama;
  const owned=()=>current===requestId&&owner===root.localStorage.getItem('gdap_web_token')&&name===(root.userLogin||{}).nama&&model.isTechnician((root.userLogin||{}).role);
  const today=new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(new Date());
  put('thDate',today+' · RUANG KERJA TEKNISI');put('thTitle','Selamat bekerja, '+name+'.');put('headerTitle','Beranda Teknisi');
  put('thGps','Belum diperiksa');put('thGpsDetail','Periksa apakah lokasi perangkat bisa diperoleh.');el('thCheckGps').disabled=false;
  put('thAttendance','Memeriksa absensi…');el('thAttendance').dataset.tone='neutral';put('thAttendanceDetail','Mengambil status dari server.');el('thAttendanceAction').textContent='Buka absensi';el('thAttendanceAction').hidden=!can('absensiView');
  ['thTasks','thAllTasks','thHistory'].forEach(id=>el(id).hidden=!can('techView'));
  el('thMarket').hidden=true;el('thError').hidden=true;put('thWorkSummary','');put('thUpdated','Memperbarui data…');
  ['thActive','thPending','thDone'].forEach(id=>put(id,'—'));el('thTaskList').replaceChildren(node('p','th-empty','Memuat tugas Anda…'));
  let remaining=2;el('thRefresh').disabled=true;function done(){if(!owned())return;if(--remaining===0){el('thRefresh').disabled=false;put('thUpdated','Pemeriksaan terakhir '+new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',hour:'2-digit',minute:'2-digit'}).format(new Date())+' WIB.');}}
  if(can('absensiView'))root.gdapRun.withSuccessHandler(value=>{if(!owned())return;const state=model.attendance(value);put('thAttendance',state.title);put('thAttendanceDetail',state.detail);put('thAttendanceAction',state.action);el('thAttendance').dataset.tone=state.tone;done();}).withFailureHandler(()=>{if(!owned())return;put('thAttendance','Status belum dapat dimuat');put('thAttendanceDetail','Periksa koneksi lalu tekan Muat ulang.');done();}).cekStatusAbsenHariIni(name);
  else {put('thAttendance','Akses absensi belum diberikan');put('thAttendanceDetail','Hubungi administrator untuk akses fitur absensi.');done();}
  if(can('techView'))root.gdapRun.withSuccessHandler(rows=>{if(!owned())return;if(!Array.isArray(rows)){el('thTaskList').replaceChildren(node('p','th-empty','Daftar tugas belum tersedia.'));put('thError','Format data tugas belum dapat dibaca. Tekan Muat ulang.');el('thError').hidden=false;done();return;}renderTasks(model.summary(rows,name));done();}).withFailureHandler(error=>{if(!owned())return;el('thTaskList').replaceChildren(node('p','th-empty','Daftar tugas belum tersedia.'));put('thError','Tugas gagal dimuat: '+text(error.message||'Periksa koneksi dan coba kembali.'));el('thError').hidden=false;done();}).getWorkOrders();
  else {el('thTaskList').replaceChildren(node('p','th-empty','Akses tugas belum diberikan. Hubungi administrator.'));done();}
  return true;
 }
 el('thRefresh').addEventListener('click',open);el('thAttendanceAction').addEventListener('click',()=>go('absensiView'));
 ['thTasks','thAllTasks','thMarketAction'].forEach(id=>el(id).addEventListener('click',()=>go('techView')));
 el('thHistory').addEventListener('click',()=>{if(can('techView')&&typeof root.bukaRiwayatTeknisi==='function')root.bukaRiwayatTeknisi();});
 el('thCheckGps').addEventListener('click',checkGps);
 function navigation(){
  const personal=model.isTechnician(root.userLogin&&root.userLogin.role),route=personal?'technicianHomeView':'dashboardView';
  doc.querySelectorAll('[data-gdap-home]').forEach(link=>{link.setAttribute('onclick',"navigasiAman('"+route+"', this)");const label=link.querySelector('[data-home-label]');if(label)label.textContent=personal?'Beranda':'Dashboard';});
 }
 root.loadTechnicianHome=open;
 root.GDAP_TECH_HOME=Object.freeze({open,navigation});
})(window);
