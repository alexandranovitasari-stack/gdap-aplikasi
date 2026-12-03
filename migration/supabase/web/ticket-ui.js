(function(root){
 'use strict';
 var doc=root.document,historyRequest=0;
 function text(value,fallback){return value==null||value===''?(fallback||''):String(value);}
 function node(tag,classes,value){var e=doc.createElement(tag);if(classes)e.className=classes;if(value!==undefined)e.textContent=text(value);return e;}
 function button(label,classes,action){var e=node('button',classes,label);e.type='button';if(action)e.addEventListener('click',action);return e;}
 function link(label,url,classes){var e=node('a',classes,label);e.href=url;e.target='_blank';e.rel='noopener noreferrer';return e;}
 function photoUrl(value){
  if(typeof value!=='string'||/[\u0000-\u0020\\]/.test(value))return null;
  try{var u=new URL(value);if(u.protocol!=='https:'||u.username||u.password)return null;
   if(u.origin==='https://ynfqolxzidbjvrujkbda.supabase.co'&&u.pathname.indexOf('/storage/v1/object/sign/gdap-private/')===0)return u.href;
   if(u.origin==='https://drive.google.com'&&/^\/(file\/d\/|open(?:\/|$)|uc(?:\/|$)|thumbnail(?:\/|$))/.test(u.pathname))return u.href;
  }catch{}return null;
 }
 function gpsUrl(value,fallback){var u=new URL('https://www.google.com/maps/search/');u.searchParams.set('api','1');u.searchParams.set('query',text(value||fallback));return u.href;}
 function field(parent,label,value,classes){var row=node('div','detail-item');row.appendChild(node('div','detail-label',label));var body=node('div','detail-value '+(classes||''),value);body.style.whiteSpace='pre-wrap';row.appendChild(body);parent.appendChild(row);return body;}
 function show(id){var e=doc.getElementById(id);if(e)root.bootstrap.Modal.getOrCreateInstance(e).show();}
 function phone(value){var number=text(value).replace(/\D/g,'');if(number.startsWith('0'))number='62'+number.slice(1);return number;}
 function photoLink(parent,label,value){var url=photoUrl(value);if(url)parent.appendChild(link(label,url,'btn btn-sm btn-outline-primary me-2'));else parent.appendChild(node('span','text-muted me-2',value?'Tautan foto tidak tersedia.':'Belum ada foto.'));}

 root.lihatDetailAdmin=function(woId){
  if(!root.woStoreHas(woId)){root.woLoadDetail(woId,function(){root.lihatDetailAdmin(woId);});return;}
  var t=root.globalAdminData.find(function(row){return row.ID_WO===woId;}),box=doc.getElementById('adminDetailBody');if(!t||!box)return;
  root.idTiketDipilih=woId;box.replaceChildren();
  field(box,'Nomor WO',text(t.ID_WO,'-'),'text-primary fw-bold');
  field(box,'Status pekerjaan',text(t.Status_Pengerjaan||t.Status,'Baru'),'fw-bold');
  field(box,'Waktu Masuk & Selesai',text(t.Waktu||t.Tanggal_Dibuat,'-')+'\n'+text(t.Waktu_Selesai,'Belum selesai'));
  if(t.Waktu_Mulai)field(box,'Mulai pengerjaan',root.GDAP_TASK_FLOW?root.GDAP_TASK_FLOW.time(t.Waktu_Mulai):t.Waktu_Mulai);
  if(t.Dimulai_Oleh)field(box,'Dimulai oleh',t.Dimulai_Oleh);
  if(t.Waktu_Dilanjutkan)field(box,'Terakhir dilanjutkan',root.GDAP_TASK_FLOW?root.GDAP_TASK_FLOW.time(t.Waktu_Dilanjutkan):t.Waktu_Dilanjutkan);
  if(t.Dilanjutkan_Oleh)field(box,'Dilanjutkan oleh',t.Dilanjutkan_Oleh);
  if(root.GDAP_WO_TIMELINE)root.GDAP_WO_TIMELINE.button(box,t.ID_WO);
  var customer=field(box,'Pelanggan',text(t.Nama_Pelanggan,'-'));customer.appendChild(node('span','badge bg-secondary ms-1',text(t.Paket_Layanan,'-')));
  var project=t.Tipe_Tiket==='PROYEK',projectNotes=text(t.Catatan_Tugas),reportMarker=projectNotes.indexOf('\n[HASIL]: '),projectReport=reportMarker<0?'':projectNotes.slice(reportMarker+10),instruction=reportMarker<0?projectNotes:projectNotes.slice(0,reportMarker);
  if(!project){var photos=field(box,'File Pendukung','');
  if(t.ID_PSB&&t.Foto_Rumah_Admin)photos.appendChild(button('Lihat foto rumah PSB','btn btn-sm btn-outline-primary me-2',function(){root.psbFotoRumahWO(t.ID_WO);}));else photoLink(photos,'Buka Rumah',t.Foto_Rumah_Admin);
  photoLink(photos,'Buka KTP',t.Foto_KTP_Admin);}
  if(t.Bukti_Foto_Pekerjaan){var evidence=field(box,'Bukti foto pekerjaan','');text(t.Bukti_Foto_Pekerjaan).split(/\s+/).filter(Boolean).forEach(function(value,i){photoLink(evidence,'Buka foto '+(i+1),value);});}
  [['Alamat Lengkap',t.Alamat||t.Lokasi_Kerja],['Jenis Masalah / Kategori',t.Jenis_Masalah||t.Detail_Keluhan||t.Kategori],['No. ODP / Target Area',text(t.No_ODP,'-')+(t.Port_ODP?' (Port '+text(t.Port_ODP)+')':'')],['Catatan Admin / Instruksi',(project?instruction:t.Keterangan_Admin||t.Catatan_Tugas)||'Tidak ada catatan admin.'],['Tim Lapangan',t.Nama_Teknisi||'Belum ditugaskan'],['Material Terpakai',t.Material_Digunakan||t.Material_Terpakai],['Laporan Teknisi / Solusi',(project?projectReport:t.Catatan_Laporan||t.Laporan_Teknisi||t.Solusi)||'Belum ada laporan dari teknisi.']].forEach(function(pair){field(box,pair[0],text(pair[1],'-'));});
  field(box,'Pelaksana yang dilaporkan',t.Tim_Pelaksana||'Belum dicatat pada laporan ini.');
  var actual=text(t.Lokasi_Aktual_GPS||t.Koordinat_Aktual).trim(),location=field(box,'Lokasi GPS laporan',actual||'Belum dicatat pada laporan ini.');
  var coordinates=/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/.exec(actual);
  if(coordinates&&Math.abs(Number(coordinates[1]))<=90&&Math.abs(Number(coordinates[2]))<=180&&(Number(coordinates[1])!==0||Number(coordinates[2])!==0)){
   location.appendChild(node('br'));location.appendChild(link('Buka lokasi laporan',gpsUrl(actual),'btn btn-sm btn-outline-primary mt-2'));
  }
  field(box,'Tentang tim pekerjaan','Tim Lapangan adalah penugasan admin. Pelaksana yang dilaporkan mencatat siapa yang ikut bekerja; laporan tidak mengubah penugasan.','small text-muted');
  if((t.Status_Pengerjaan||t.Status)==='Pending'&&t.Foto_Perangkat)photoLink(field(box,'Bukti Chat Pending',''),'Lihat Bukti Chat',t.Foto_Perangkat);
  var number=phone(t.No_WhatsApp);if(number)box.appendChild(button('Hubungi Pelanggan (WA)','btn btn-outline-success fw-bold w-100 mt-3',function(){var e=doc.getElementById('adminDetailModal'),instance=e&&root.bootstrap.Modal.getInstance(e);if(instance)instance.hide();root.setTimeout(function(){root.bukaModalWA('Admin',text(t.Nama_Pelanggan),number,t.ID_WO,text(t.Jenis_Masalah),text(t.Nama_Teknisi),text(t.Catatan_Laporan||t.Keterangan_Admin));},500);}));
  show('adminDetailModal');
 };
 root.renderTechList=function(rows){
  var box=doc.getElementById('techTaskList');if(!box)return;box.replaceChildren();
  rows.forEach(function(t){
   var status=text(t.Status_Pengerjaan||t.Status),assigned=text(t.Nama_Teknisi),market=root.GDAP_MARKET_POLICY.state(t),free=!market.occupied,bursa=market.open,joined=market.members.includes(root.userLogin&&root.userLogin.nama);
   var overdue=typeof root.isOverdue==='function'&&root.isOverdue(t.Tanggal_Dibuat),card=node('div','card tech-card p-3 shadow-sm '+(bursa?'border-danger border-3':overdue?'tech-card-danger':''));
   card.setAttribute('data-inbox-wo',t.ID_WO);
   var heading=node('div','d-flex justify-content-between mb-2');heading.appendChild(node('span','text-primary fw-bold',t.ID_WO));heading.appendChild(node('span','status-badge '+(status==='Pending'?'bg-pending':status==='Darurat'?'bg-danger text-white':'bg-baru'),status));card.appendChild(heading);
   card.appendChild(node('h5','fw-bold mb-1 text-dark',(t.Tipe_Tiket==='PROYEK'?'[PROYEK] ':'')+text(t.Nama_Pelanggan)));
   var count=market.occupied,quota=market.quota;
   card.appendChild(node('span','badge '+(bursa?'bg-danger':'bg-primary')+' mb-2',bursa?(status==='Darurat'?'BURSA DARURAT':'Bebas Ambil')+' ('+count+'/'+quota+' Org)':assigned.split(', ').length>1?'Tim: '+assigned:'Tugas Anda'));
   var description=node('p','text-muted small mb-2',text(t.Alamat)+'\n'+text(t.Paket_Layanan,'-')+' | ODP: '+text(t.No_ODP));description.style.whiteSpace='pre-wrap';card.appendChild(description);
   if(Number.isFinite(Number(t.jarakReal))&&Number(t.jarakReal)>=0&&Number(t.jarakReal)<99999999)card.appendChild(node('p','small text-danger fw-bold','Berjarak: '+(Number(t.jarakReal)/1000).toFixed(2)+' Km dari Anda'));
   card.appendChild(button('Riwayat masalah','btn btn-sm btn-outline-info fw-bold w-100 mb-2',function(){root.lihatRiwayat(text(t.Nama_Pelanggan),t.ID_WO);}));
   if(t.ID_PSB&&t.Foto_Rumah_Admin)card.appendChild(button('Lihat foto lokasi PSB','btn btn-sm btn-info w-100 mb-2',function(){root.psbFotoRumahWO(t.ID_WO);}));
   else {var canPhoto=photoUrl(t.Foto_Rumah_Admin)||photoUrl(t.Foto_KTP_Admin),photo=button(canPhoto?'Lihat Foto Admin':'Tidak Ada Foto Admin','btn btn-sm btn-'+(canPhoto?'info':'secondary')+' w-100 mb-2',canPhoto?function(){root.bukaFotoAdmin(t.Foto_Rumah_Admin,t.Foto_KTP_Admin);}:null);photo.disabled=!canPhoto;card.appendChild(photo);}
   var number=phone(t.No_WhatsApp);if(number)card.appendChild(button('WA Pelanggan','btn btn-sm btn-success mb-2 w-100 fw-bold',function(){root.bukaModalWA('Teknisi',text(t.Nama_Pelanggan),number,t.ID_WO,'','','');}));
   var note=node('div','alert alert-warning p-2 small mb-2 text-dark border-warning','Pesan/Tugas: '+text(t.Keterangan_Admin,'-'));note.style.whiteSpace='pre-wrap';card.appendChild(note);
   var actions=node('div','d-flex gap-2 mt-2');
   if(root.GDAP_TASK_FLOW)root.GDAP_TASK_FLOW.mount(card,t,function(){var view=doc.getElementById('techView');if(view&&view.classList.contains('active-view')&&typeof root.loadTechData==='function')root.loadTechData();});
   if(root.GDAP_WO_TIMELINE)root.GDAP_WO_TIMELINE.button(card,t.ID_WO);
   if(bursa&&!joined){var claim=button('Gabung & ambil tugas','btn btn-danger flex-fill fw-bold py-3',function(){root.claimTugas(t.ID_WO);});actions.appendChild(claim);}
   else {actions.appendChild(link('Rute GPS',gpsUrl(t.Koordinat_Awal,t.Alamat),'btn btn-outline-primary flex-fill fw-bold'));actions.appendChild(button(t.Tipe_Tiket==='PROYEK'?'Buka Laporan Proyek':'Buat Laporan','btn btn-success flex-fill fw-bold',function(){if(t.Tipe_Tiket==='PROYEK'){var url=new URL('./lapor-proyek.html',root.location.href);url.searchParams.set('id',text(t.ID_WO));root.location.assign(url.href);}else root.openCloseModal(t.ID_WO);}));}
   card.appendChild(actions);box.appendChild(card);
  });
  if(root.GDAP_INBOX)root.GDAP_INBOX.focusTask(box);
 };
 root.bukaFotoAdmin=function(rumah,ktp){[['linkFotoRumahAwal',rumah],['linkFotoKtpAwal',ktp]].forEach(function(pair){var e=doc.getElementById(pair[0]);if(!e)return;var url=photoUrl(pair[1]);e.removeAttribute('href');e.style.display=url?'inline-block':'none';e.target='_blank';e.rel='noopener noreferrer';if(url)e.href=url;});show('fotoAdminModal');};
 var convertDrive=root.konversiLinkDrive;root.konversiLinkDrive=function(value){var safe=photoUrl(value);return safe?photoUrl(typeof convertDrive==='function'?convertDrive(safe):safe)||'':'';};
 root.lihatRiwayat=function(nama,id){var box=doc.getElementById('bodyRiwayat'),run=++historyRequest,owner=root.localStorage.getItem('gdap_web_token');box.textContent='Memuat riwayat work order…';show('riwayatModal');root.gdapRun.withSuccessHandler(function(rows){if(run!==historyRequest||owner!==root.localStorage.getItem('gdap_web_token'))return;box.replaceChildren();if(!rows||!rows.length){box.textContent='Tidak ada riwayat masalah sebelumnya.';return;}rows.forEach(function(r){var card=node('div','card wo-history-card p-2 mb-2 border-start border-4 '+(r.status==='Selesai'?'border-success':'border-danger'));[['Tanggal',r.tanggal],['Nomor WO',r.wo],['Masalah',r.masalah],['Catatan',r.catatan],['Tim',r.teknisi]].forEach(function(pair){field(card,pair[0],text(pair[1],'-'));});box.appendChild(card);});}).withFailureHandler(function(error){if(run===historyRequest&&owner===root.localStorage.getItem('gdap_web_token'))box.textContent='Gagal memuat: '+text(error.message);}).getRiwayatPelanggan(nama,id);};
 root.renderDaftarRiwayatTeknisi=function(rows){var box=doc.getElementById('bodyRiwayatTeknisi');box.replaceChildren();if(!rows.length){box.textContent='Pencarian tidak ditemukan.';return;}rows.forEach(function(r){var card=node('div','card wo-history-card p-3 mb-3 border-start border-5 border-success');[['Tanggal',r.tanggal],['Nomor WO',r.woId],['Pelanggan',r.pelanggan],['Alamat',r.alamat],['Masalah',r.masalah],['ODP',r.odp],['Redaman',text(r.redaman,'-')+' dBm'],['Catatan',r.kendala]].forEach(function(pair){field(card,pair[0],text(pair[1],'-'));});if(root.GDAP_WO_TIMELINE)root.GDAP_WO_TIMELINE.button(card,r.woId);var actions=node('div','d-flex gap-2');actions.appendChild(button('BAST','btn btn-sm btn-outline-info',function(){root.lihatBASTTeknisi(r.woId);}));actions.appendChild(link('Maps',gpsUrl(r.lokasiAktual||r.koordinatAwal,r.alamat||r.pelanggan),'btn btn-sm btn-outline-danger'));card.appendChild(actions);box.appendChild(card);});};
 root.bukaRiwayatTeknisi=function(){var box=doc.getElementById('bodyRiwayatTeknisi'),search=doc.getElementById('cariRiwayatTeknisi'),run=++historyRequest,owner=root.localStorage.getItem('gdap_web_token');box.textContent='Memuat riwayat pekerjaan…';search.style.display='none';search.value='';show('riwayatTeknisiModal');root.gdapRun.withSuccessHandler(function(rows){if(run!==historyRequest||owner!==root.localStorage.getItem('gdap_web_token'))return;root.globalRiwayatTeknisiData=rows||[];search.style.display=rows&&rows.length?'block':'none';root.renderDaftarRiwayatTeknisi(root.globalRiwayatTeknisiData);}).withFailureHandler(function(error){if(run===historyRequest&&owner===root.localStorage.getItem('gdap_web_token'))box.textContent='Gagal memuat: '+text(error.message);}).getRiwayatPekerjaanTeknisi(root.userLogin.nama);};
 root.bukaModalWA=function(role,nama,raw,id,masalah,teknisi,catatan){
  var number=phone(raw);if(!number){root.Swal.fire('Gagal','Nomor WA tidak valid!','error');return;}var box=doc.getElementById('waTemplateBody');box.replaceChildren(node('p','small text-muted mb-3 text-center','Chat WhatsApp ke: '+text(nama)));
  var messages=role==='Teknisi'?[
   ['Teknisi menuju lokasi','Halo Bapak/Ibu '+nama+', saya '+root.userLogin.nama+' dari tim teknisi internet sedang meluncur ke lokasi untuk penanganan tiket '+id+'. Mohon dipastikan ada orang di rumah ya. Terima kasih.'],
   ['Sudah tiba di lokasi','Halo Bapak/Ibu '+nama+', kami dari tim teknisi sudah sampai di depan lokasi Anda. Mohon dibukakan pintu/pagar. Terima kasih.'],
   ['Minta titik lokasi','Halo Bapak/Ibu '+nama+', tim teknisi sedang mencari alamat Anda. Boleh minta Share Location WA atau patokan rumah terdekat? Terima kasih.']
  ]:[
   ['Info Berangkat','Halo Bapak/Ibu '+nama+', dari Admin PT Global Data Akses Persada. Tim teknisi ('+(teknisi||'Tim Lapangan')+') sedang menuju lokasi Anda untuk penanganan tiket '+id+' ('+masalah+'). Terima kasih.'],
   ['Follow Up (Pending)','Halo Bapak/Ibu '+nama+'. Jadwal kunjungan teknisi kami saat ini tertunda (Pending) karena: *'+(catatan||'Tidak ada orang di rumah')+'*. Kira-kira kapan bisa dijadwalkan ulang?'],
   ['Konfirmasi Selesai','Halo Bapak/Ibu '+nama+', pemasangan/perbaikan internet Anda (Tiket: '+id+') sudah SELESAI. Jika ada kendala lagi, silakan hubungi kami.']
  ];messages.forEach(function(pair){var u=new URL('https://wa.me/'+number);u.searchParams.set('text',pair[1]);box.appendChild(link(pair[0],u.href,'btn btn-primary w-100 mb-2 fw-bold text-start'));});box.appendChild(link('Buka chat WhatsApp','https://wa.me/'+number,'btn btn-outline-success w-100 fw-bold'));show('waTemplateModal');
 };
 function popup(t,lat,lon,mode){
  var box=node('div','wo-map-popup');box.style.minWidth='220px';var id=mode==='history'?t.woId:t.ID_WO;
  [['Nomor WO',id],['Pelanggan',t.Nama_Pelanggan||t.Judul_Pekerjaan||t.pelanggan],['Alamat',t.Lokasi||t.Alamat||t.Lokasi_Kerja||t.alamat],['Masalah',t.Detail_Masalah||t.Jenis_Masalah||t.Jenis_Pekerjaan||t.Detail_Keluhan||t.masalah],['Waktu',t.Waktu||t.Tanggal_Dibuat||t.tanggal],['Status',mode==='history'?'Selesai':t.Status_Pengerjaan||t.Status||'Baru'],['Tim',t.Nama_Teknisi||t.teknisi],['Catatan',t.Keterangan_Admin||t.Catatan_Tugas||t.catatan]].forEach(function(pair){if(pair[1])field(box,pair[0],pair[1]);});
  if(mode==='admin')box.appendChild(button('DETAIL','btn btn-sm btn-primary me-1',function(){root.lihatDetailAdmin(id);}));
  else if(mode==='history')box.appendChild(button('BAST','btn btn-sm btn-success me-1',function(){root.lihatBASTTeknisi(id);}));
  else if(root.GDAP_MARKET_POLICY.state(t).open)box.appendChild(button('AMBIL TUGAS INI','btn btn-sm btn-danger w-100 mb-2',function(){root.claimTugas(id);}));
  if(Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180)box.appendChild(link('Rute Maps',gpsUrl(lat+','+lon),'btn btn-sm btn-outline-success'));
  return box;
 }
 root.GDAP_TICKET_UI=Object.freeze({photoUrl:photoUrl,popup:popup});
})(window);
