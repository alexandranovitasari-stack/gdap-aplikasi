function getPengaturanSistem_() {
  var ss = SpreadsheetApp.openByUrl(DB_URL);
  var sheet = ss.getSheetByName("Data_Settings");
  
  // Jika Sheet belum ada, otomatis buatkan
  if (!sheet) {
    sheet = ss.insertSheet("Data_Settings");
    sheet.appendRow(["Kunci", "Nilai", "Keterangan"]);
    sheet.getRange("A1:C1").setFontWeight("bold").setBackground("#0d6efd").setFontColor("white");
    return aturanPerusahaanAbsensi_({});
  }
  
  var data = sheet.getDataRange().getValues();
  var settingObj = {};
  for (var i = 1; i < data.length; i++) {
    if(data[i][0]&&!['token_telegram','chatid_noc','chatid_teknisi'].includes(String(data[i][0]))) settingObj[data[i][0]] = data[i][1] instanceof Date ? Utilities.formatDate(data[i][1], 'Asia/Jakarta', data[i][0]==='tanggal_libur'?'yyyy-MM-dd':'HH:mm') : data[i][1];
  }
  return aturanPerusahaanAbsensi_(settingObj);
}

function simpanPengaturanSistem_(objData) {
  if(!objData||typeof objData!=='object'||Array.isArray(objData))throw new Error('Pengaturan tidak valid.');
  if(['token_telegram','chatid_noc','chatid_teknisi'].some(function(key){return Object.prototype.hasOwnProperty.call(objData,key);}))throw new Error('Integrasi Telegram sudah dinonaktifkan. Muat ulang aplikasi.');
  if(Object.prototype.hasOwnProperty.call(objData,'logo_perusahaan'))validasiLogoPerusahaan_(objData.logo_perusahaan);
  var sebelumnya=getPengaturanSistem_(),merged=aturanPerusahaanAbsensi_(Object.assign({},sebelumnya,objData)),aturan=normalisasiAturanAbsensi_(merged,true);
  Object.keys(DEFAULT_ATURAN_ABSENSI_).forEach(function(k){objData[k]=aturan[k];});
  var ss = SpreadsheetApp.openByUrl(DB_URL);
  var sheet = ss.getSheetByName("Data_Settings");
  if (!sheet) {
    sheet = ss.insertSheet("Data_Settings");
    sheet.appendRow(["Kunci", "Nilai", "Keterangan"]);
  }
  
  var data = sheet.getDataRange().getValues();
  var keyRowMap = {};
  for (var i = 1; i < data.length; i++) {
    if(data[i][0]) keyRowMap[data[i][0]] = i + 1;
  }

  for (var key in objData) {
    if (keyRowMap[key]) {
      // Update data jika sudah ada
      sheet.getRange(keyRowMap[key], 2).setValue(objData[key]);
    } else {
      // Tambah baris baru jika belum ada
      sheet.appendRow([key, objData[key], "Otomatis dibuat oleh sistem SPA"]);
    }
  }
  return "Pengaturan berhasil diperbarui dan tersimpan di server!";
}
// Role administration and authenticated web RPC.
var AKSES_MODUL_ = [["dashboard","Dashboard"],["tugas","Tugas & Peta Rute"],["radar","Radar Pasukan"],["jaringan","Radar Jaringan / GIS"],["tiket","Manajemen Tiket / WO"],["proyek","WO Proyek"],["pelanggan","Data Pelanggan"],["absensi","Absensi"],["lembur","Validasi Lembur"],["komando","Pusat Komando"],["akun","Manajemen Akun"],["jadwal","Jadwal & Aturan Absensi"],["pengaturan","Pengaturan Sistem"]];
function normalisasiRole_(r) { r=String(r||'').trim(); return /^(noc|administrator)$/i.test(r)?'Administrator':r; }
function buatSesiWeb_(username, password, androidHash, authRef, authEpoch) {
 var cfg=credentialConfig_(),token=Utilities.getUuid().replace(/-/g,'')+Utilities.getUuid().replace(/-/g,'');
 username=String(username).trim().toLowerCase();
 var reference=authRef||credentialAccountRef_(username);
 CacheService.getScriptCache().put('WEB_'+androidGpsHash_(token),JSON.stringify({username:username,androidHash:androidHash||null,credential:reference,credentialScheme:reference.indexOf('stored-v1:')===0?'stored-v1':'legacy-v1',credentialEpoch:authEpoch||cfg.epoch,expires:Date.now()+21600000}),21600);
 return token;
}
function sesiWeb_(token) {
 if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token)) throw new Error('Sesi berakhir. Silakan login kembali.');
 var raw=CacheService.getScriptCache().get('WEB_'+androidGpsHash_(token)); var session=raw&&JSON.parse(raw);
 if(!session||session.expires<=Date.now()) throw new Error('Sesi berakhir. Silakan login kembali.');
 var rows=SpreadsheetApp.openByUrl(DB_URL).getSheetByName('Users').getDataRange().getValues();
 for(var i=1;i<rows.length;i++) if(String(rows[i][0]).trim().toLowerCase()===session.username) {
  if(!credentialSessionMatches_(session,String(rows[i][1]),!!session.androidHash)) break;
  var role=normalisasiRole_(rows[i][3]);
  if(['Administrator','Super Admin','Admin','Teknisi','Sales Utama'].indexOf(role)<0) break;
   if(role!=='Administrator'&&!session.androidHash)throw new Error('Silakan login ulang melalui QR dari APK.');
   if(session.androidHash){
    var parent=androidGpsSessionHash_(session.androidHash).value;
    if(parent.username!==session.username)throw new Error('Sesi web tidak sesuai dengan akun HP.');
   }
   return {username:session.username,nama:String(rows[i][2]),role:role,salesUtama:akunSalesValue_(rows[0],rows[i])};
 }
 throw new Error('Akun berubah atau dihapus. Silakan login kembali.');
}
function defaultAkses_() {
 var result={}; ['Administrator','Super Admin','Admin','Teknisi','Sales Utama'].forEach(function(role){
  result[role]={}; AKSES_MODUL_.forEach(function(pair){var k=pair[0];
   var allowed=(role==='Sales Utama'&&k==='pelanggan')||role==='Administrator'||(role==='Super Admin'&&['akun','pengaturan'].indexOf(k)<0)||(role==='Admin'&&['dashboard','tugas','tiket','proyek','pelanggan','absensi'].indexOf(k)>=0)||(role==='Teknisi'&&['tugas','proyek','absensi'].indexOf(k)>=0);
   result[role][k]={lihat:allowed,tambah:allowed,edit:allowed,hapus:allowed&&role!=='Teknisi'&&role!=='Sales Utama'};
  });
 }); return result;
}
function bacaAkses_() {
 var defaults=defaultAkses_(); var raw=PropertiesService.getScriptProperties().getProperty('ROLE_ACCESS_V1');
 if(!raw)return {version:0,roles:defaults};
 var saved=JSON.parse(raw); Object.keys(defaults).forEach(function(role){AKSES_MODUL_.forEach(function(m){
  ['lihat','tambah','edit','hapus'].forEach(function(a){if(saved.roles&&saved.roles[role]&&saved.roles[role][m[0]]&&typeof saved.roles[role][m[0]][a]==='boolean')defaults[role][m[0]][a]=saved.roles[role][m[0]][a];});
 });}); defaults.Administrator=defaultAkses_().Administrator; return {version:saved.version,roles:defaults};
}
function bolehAkses_(user,modul,aksi) {
 if(user.role==='Administrator')return true;if(modul==='pelanggan'&&user.salesUtama===true&&['lihat','tambah','edit'].indexOf(aksi)>=0)return true;if(user.role==='Sales Utama'&&(modul!=='pelanggan'||aksi==='hapus'))return false;
 if(modul==='pengaturan')return false;
 var p=bacaAkses_().roles[user.role]; return !!(p&&p[modul]&&p[modul].lihat&&p[modul][aksi]);
}
function getSesiAkses(token) {var u=sesiWeb_(token),p=bacaAkses_(),access=p.roles[u.role];if(u.salesUtama){access.pelanggan.lihat=true;access.pelanggan.tambah=true;access.pelanggan.edit=true;var root=getSalesPSB_().filter(function(s){return s.aktif&&!s.upline&&s.akun===u.username;});access.pelanggan.koordinatorId=root.length===1?root[0].id:'';}access.pelanggan.validasi=psbOpsCan_(u,'edit');return {nama:u.nama,role:u.role,username:u.username,salesUtama:u.salesUtama,permissions:access,version:p.version};}
function getHakAksesRole(token) {var u=sesiWeb_(token);if(u.role!=='Administrator')throw new Error('Hanya Administrator yang dapat mengatur hak akses.');var p=bacaAkses_();return {modules:AKSES_MODUL_,roles:p.roles,version:p.version};}
function simpanHakAksesRole(token,payload) {
 var u=sesiWeb_(token);if(u.role!=='Administrator')throw new Error('Hanya Administrator yang dapat mengatur hak akses.');
 var lock=LockService.getScriptLock();lock.waitLock(10000);try{
  var before=bacaAkses_();if(!payload||payload.version!==before.version)throw new Error('Pengaturan telah berubah. Muat ulang sebelum menyimpan.');
  var clean=defaultAkses_();['Super Admin','Admin','Teknisi'].forEach(function(role){AKSES_MODUL_.forEach(function(m){var p=payload.roles&&payload.roles[role]&&payload.roles[role][m[0]];
   if(!p)throw new Error('Data izin tidak lengkap.');['lihat','tambah','edit','hapus'].forEach(function(a){if(typeof p[a]!=='boolean')throw new Error('Format izin tidak valid.');clean[role][m[0]][a]=m[0]==='pengaturan'?false:(p.lihat&&p[a]);});
  });});
  PropertiesService.getScriptProperties().setProperty('ROLE_ACCESS_V1',JSON.stringify({version:before.version+1,roles:clean,updatedBy:u.username,updatedAt:new Date().toISOString()}));
  return 'Hak akses berhasil disimpan. Izin server berlaku pada permintaan berikutnya.';
 }finally{lock.releaseLock();}
}
function logoutSesiWeb(token) {if(typeof token==='string')CacheService.getScriptCache().remove('WEB_'+androidGpsHash_(token));}
function panggilDenganAkses(token,method,args) {
 var user=sesiWeb_(token);
 if(method==='getGisFrontendBundle'){
  if(!Array.isArray(args)||args.length!==1)throw new Error('Permintaan antarmuka tidak valid.');
  return gisFrontendBundle_(args[0],user);
 }
 if(method==='getWorkOrderPage'||method==='getWorkOrderDetail'){
  if(!Array.isArray(args)||args.length!==1)throw Error('Permintaan WO tidak valid.');
  if(!bolehAkses_(user,'tiket','lihat'))throw Error('Akses Manajemen WO ditolak.');
  return method==='getWorkOrderPage'?getWorkOrderPage_(args[0]):getWorkOrderDetail_(args[0]);
 }
 var psbRoutes={getDaftarPelanggan:['lihat',getPSBScope_],getAkunSalesPSB:['edit',getAkunSalesPSB_],tautkanAkunSalesPSB:['edit',tautkanAkunSalesPSB_],kelolaLinkSalesPSB:['edit',kelolaLinkSalesPSB_],getFotoRumahPSBWO:['lihat',getFotoRumahPSBWO_],getSalesPSB:['lihat',getSalesPSB_],simpanSalesPSB:['edit',simpanSalesPSB_],simpanPendaftaranPSB:['tambah',simpanPendaftaranPSB_],getFotoPSB:['lihat',getFotoPSB_],validasiPendaftaranPSB:['edit',validasiPendaftaranPSB_],aktivasiPendaftaranPSB:['edit',aktivasiPendaftaranPSB_]};
 if(Object.prototype.hasOwnProperty.call(psbRoutes,method)){
  if(!Array.isArray(args)||args.length>3)throw new Error('Permintaan PSB tidak valid.');
  if(method==='getFotoRumahPSBWO')return getFotoRumahPSBWO_(args[0],user);
  var action=method==='simpanPendaftaranPSB'&&args[0]&&args[0].id?'edit':psbRoutes[method][0];
  if(!bolehAkses_(user,'pelanggan',action))throw new Error('Akses PSB ditolak.');
  if(method==='validasiPendaftaranPSB'||method==='aktivasiPendaftaranPSB')psbRequireAdmin_(user);if(method==='validasiPendaftaranPSB'&&args[0]&&args[0].decision==='Setujui'&&!bolehAkses_(user,'tiket','tambah'))throw new Error('Persetujuan PSB memerlukan izin membuat tiket.');
  if(method==='getFotoPSB')return getFotoPSB_(args[0],args[1],user);
  if(method==='getSalesPSB')return getSalesPSBScope_(user);if(method==='getDaftarPelanggan')return getPSBScope_(user);
  return psbRoutes[method][1](args[0],user);
 }
 if(user.role==='Sales Utama'&&['getIdentitasPerusahaan','getAppUrl','getScriptAppUrl'].indexOf(method)<0)throw new Error('Role Sales Utama hanya memiliki akses Data PSB tim sendiri.');var rules={"pratinjauCatatJaringan":["jaringan","tambah"],"simpanCatatJaringan":["jaringan","tambah"],"statusCatatJaringan":["jaringan","tambah"],"getAreaGIS":["jaringan","lihat"],"tambahAreaGIS":["jaringan","tambah"],"updateAreaGIS":["jaringan","edit"],"pratinjauManuverGIS":["jaringan","edit"],"simpanManuverGIS":["jaringan","edit"],"getJadwalKehadiranKaryawan":["jadwal","lihat"],"getAturanOperasional":["jadwal","lihat"],"simpanAturanOperasional":["jadwal","edit"],"pratinjauMatriksVisualGIS":["jaringan","edit"],"simpanMatriksVisualGIS":["jaringan","edit"],"pratinjauPindahPonGIS":["jaringan","edit"],"pindahPonGIS":["jaringan","edit"],"pratinjauPenggantianSegmenGIS":["jaringan","edit"],"gantiSegmenGIS":["jaringan","edit"],"getRiwayatPenggantianGIS":["jaringan","lihat"],"getGoogleEarthDraft":["jaringan","lihat"],"saveGoogleEarthDraft":["jaringan","edit"],"getPusatJadwal":["jadwal","lihat"],"simpanTimJadwal":["jadwal","edit"],"simpanJadwalMassal":["jadwal","edit"],"getJadwalMingguanKaryawan":["jadwal","lihat"],"simpanJadwalMingguanKaryawan":["jadwal","edit"],"getPengaturanSistem":["pengaturan","lihat"],"simpanPengaturanSistem":["pengaturan","edit"],"getUsersListFull":["akun","lihat"],"createNewUser":["akun","tambah"],"updateUserApp":["akun","edit"],"deleteUserApp":["akun","hapus"],"getRekapHarian":["dashboard","lihat"],"getDashboardData":["dashboard","lihat"],"getWorkOrders":["tiket","lihat"],"getRiwayatPelanggan":["tiket","lihat"],"eksekusiLemparBursa":["tiket","edit"],"kirimPengumumanAdministrator":["komando","tambah"],"claimTicket":["tugas","edit"],"closeTicket":["tugas","edit"],"getWorkOrderById":["proyek","lihat"],"getRiwayatPekerjaanTeknisi":["tugas","lihat"],"simpanWOProyek":["proyek","tambah"],"updateTicketProyek":["proyek","edit"],"updateLaporanProyek":["proyek","edit"],"simpanDataAbsen":["absensi","tambah"],"getPendingLembur":["lembur","lihat"],"prosesValidasiLembur":["lembur","edit"],"cekStatusAbsenHariIni":["absensi","lihat"],"getDaftarPelanggan":["pelanggan","lihat"],"simpanDataPSBBackend":["pelanggan","tambah"],"createTicket":["tiket","tambah"],"updateTicket":["tiket","edit"],"deleteTicket":["tiket","hapus"],"getInfrastrukturGIS":["jaringan","lihat"],"uploadFotoKeDriveGIS":["jaringan","edit"],"simpanDataNode":["jaringan","tambah"],"updateDataNode":["jaringan","edit"],"hapusDataNode":["jaringan","hapus"],"simpanDataKabel":["jaringan","tambah"],"hapusDataKabel":["jaringan","hapus"],"potongJalurKabel":["jaringan","edit"],"perbaikiSinkronisasiGIS":["jaringan","edit"],"pratinjauSinkronisasiGIS":["jaringan","lihat"],"simpanMatriksCoreNode":["jaringan","edit"],"sinkronkanSeluruhJejakHuluHilirOtomatis":["jaringan","edit"],"sendTelegramMessage":["komando","tambah"],"jalankanSidakAbsensi":["lembur","edit"]}; var shared=["getJadwalAbsensiSaya","getAturanAbsensi","getIdentitasPerusahaan","getAppUrl","getScriptAppUrl","getUsersListForDropdown","kirimSOSTelegram","saveFileToDrive"];
 if(!Array.isArray(args)||args.length>15)throw new Error('Permintaan tidak valid.');
 var taskRead=['getWorkOrders','getWorkOrderById','getRiwayatPelanggan'].indexOf(method)>=0&&bolehAkses_(user,'tugas','lihat');
 if(Object.prototype.hasOwnProperty.call(rules,method)) {if(!taskRead&&!bolehAkses_(user,rules[method][0],rules[method][1]))throw new Error('Akses ditolak untuk role '+user.role+'.');}
 else if(shared.indexOf(method)<0)throw new Error('Fungsi tidak diizinkan.');
 if(method==='getUsersListForDropdown'&&!['tiket','proyek','tugas'].some(function(m){return bolehAkses_(user,m,'lihat');}))throw new Error('Akses daftar tim ditolak.');
 if(method==='saveFileToDrive'&&!['tugas','absensi','proyek'].some(function(m){return bolehAkses_(user,m,'edit')||bolehAkses_(user,m,'tambah');}))throw new Error('Akses unggah ditolak.');
 if(method==='createNewUser'&&normalisasiRole_(args[3])==='Administrator'&&user.role!=='Administrator')throw new Error('Hanya Administrator dapat membuat Administrator.');
 if(method==='updateUserApp'||method==='deleteUserApp') {
  var rows=SpreadsheetApp.openByUrl(DB_URL).getSheetByName('Users').getDataRange().getValues();
  var target=rows.slice(1).find(function(r){return String(r[0]).toLowerCase()===String(args[0]).toLowerCase();});
  if(!target)throw new Error('Akun tidak ditemukan.');
  if(method==='deleteUserApp'&&String(args[0]).toLowerCase()===user.username)throw new Error('Akun sendiri tidak boleh dihapus.');
  if(user.role!=='Administrator'&&(normalisasiRole_(target[3])==='Administrator'||normalisasiRole_(args[3])==='Administrator'))throw new Error('Akun Administrator hanya dapat dikelola Administrator.');
  if(normalisasiRole_(target[3])==='Administrator'&&(method==='deleteUserApp'||normalisasiRole_(args[3])!=='Administrator')&&rows.slice(1).filter(function(r){return normalisasiRole_(r[3])==='Administrator';}).length<=1)throw new Error('Administrator terakhir tidak boleh dihapus atau diturunkan.');
 }
 if(['claimTicket','getRiwayatPekerjaanTeknisi','cekStatusAbsenHariIni'].indexOf(method)>=0)args[method==='claimTicket'?1:0]=user.nama;
 if(method==='kirimSOSTelegram')args[0]=user.nama;
 if(method==='kirimPengumumanAdministrator')args[2]=user.nama;
 if(method==='simpanDataAbsen'&&args[0]){args[0].nama=user.nama;args[0].role=user.role;args[0].username=user.username;}
 if(method==='getAturanOperasional')return getAturanOperasional_();
 if(method==='simpanAturanOperasional')return simpanAturanOperasional_(args[0]);
 if(method==='getPengaturanSistem'){var settings=getPengaturanSistem_();settings.kebijakan_absensi=kebijakanAbsensiPerusahaan_();return settings;}
 if(method==='getAturanAbsensi')return aturanUntukKaryawan_(user.username,new Date());
 if(method==='getJadwalAbsensiSaya')args[0]=user.username;
 if(['simpanJadwalMingguanKaryawan','simpanTimJadwal','simpanJadwalMassal'].includes(method))args[1]=user.username;
 if(method==='pindahPonGIS')args[1]=user.username;
 if(method==='simpanManuverGIS')args[1]=user.username;
 if(['tambahAreaGIS','updateAreaGIS'].includes(method))args[1]=user.username;
 if(['pratinjauCatatJaringan','simpanCatatJaringan'].includes(method)&&args[0]&&args[0].sourcePort&&!bolehAkses_(user,'jaringan','edit'))throw Error('Alokasi sambungan memerlukan izin Edit jaringan.');
 if(['simpanCatatJaringan','statusCatatJaringan'].includes(method))args[1]=user.username;
 if(method==='simpanMatriksVisualGIS')args[1]=user.username;
 if(method==='gantiSegmenGIS'){if(!bolehAkses_(user,'jaringan','hapus'))throw new Error('Penggantian memerlukan izin Edit dan Hapus jaringan.');args[1]=user.username;}
 var handlers={"pratinjauCatatJaringan":pratinjauCatatJaringan_,"simpanCatatJaringan":simpanCatatJaringan_,"statusCatatJaringan":statusCatatJaringan_,"getAreaGIS":getAreaGIS_,"tambahAreaGIS":tambahAreaGIS_,"updateAreaGIS":updateAreaGIS_,"pratinjauManuverGIS":pratinjauManuverGIS_,"simpanManuverGIS":simpanManuverGIS_,"getJadwalKehadiranKaryawan":getJadwalKehadiranKaryawan_,"pratinjauMatriksVisualGIS":pratinjauMatriksVisualGIS_,"simpanMatriksVisualGIS":simpanMatriksVisualGIS_,"pratinjauPindahPonGIS":pratinjauPindahPonGIS_,"pindahPonGIS":pindahPonGIS_,"pratinjauPenggantianSegmenGIS":pratinjauPenggantianSegmenGIS_,"gantiSegmenGIS":gantiSegmenGIS_,"getRiwayatPenggantianGIS":getRiwayatPenggantianGIS_,"getGoogleEarthDraft":getGoogleEarthDraft_,"saveGoogleEarthDraft":saveGoogleEarthDraft_,"getPusatJadwal":getPusatJadwal_,"simpanTimJadwal":simpanTimJadwal_,"simpanJadwalMassal":simpanJadwalMassal_,"getJadwalMingguanKaryawan":getJadwalMingguanKaryawan_,"simpanJadwalMingguanKaryawan":simpanJadwalMingguanKaryawan_,"getJadwalAbsensiSaya":getJadwalAbsensiSaya_,"getAturanAbsensi":getAturanAbsensi_,"getIdentitasPerusahaan":getIdentitasPerusahaan_,"getPengaturanSistem":getPengaturanSistem_,"simpanPengaturanSistem":simpanPengaturanSistem_,"getUsersListFull":getUsersListFull_,"createNewUser":createNewUser_,"updateUserApp":updateUserApp_,"deleteUserApp":deleteUserApp_,"getRekapHarian":getRekapHarian_,"getDashboardData":getDashboardData_,"getWorkOrders":getWorkOrders_,"getRiwayatPelanggan":getRiwayatPelanggan_,"eksekusiLemparBursa":eksekusiLemparBursa_,"kirimPengumumanAdministrator":kirimPengumumanAdministrator_,"claimTicket":claimTicket_,"closeTicket":closeTicket_,"getWorkOrderById":getWorkOrderById_,"getRiwayatPekerjaanTeknisi":getRiwayatPekerjaanTeknisi_,"simpanWOProyek":simpanWOProyek_,"updateTicketProyek":updateTicketProyek_,"updateLaporanProyek":updateLaporanProyek_,"simpanDataAbsen":simpanDataAbsen_,"getPendingLembur":getPendingLembur_,"prosesValidasiLembur":prosesValidasiLembur_,"cekStatusAbsenHariIni":cekStatusAbsenHariIni_,"getDaftarPelanggan":getDaftarPelanggan_,"simpanDataPSBBackend":simpanDataPSBBackend_,"createTicket":createTicket_,"updateTicket":updateTicket_,"deleteTicket":deleteTicket_,"getInfrastrukturGIS":getInfrastrukturGIS_,"uploadFotoKeDriveGIS":uploadFotoKeDriveGIS_,"simpanDataNode":simpanDataNode_,"updateDataNode":updateDataNode_,"hapusDataNode":hapusDataNode_,"simpanDataKabel":simpanDataKabel_,"hapusDataKabel":hapusDataKabel_,"potongJalurKabel":potongJalurKabel_,"perbaikiSinkronisasiGIS":perbaikiSinkronisasiGIS_,"pratinjauSinkronisasiGIS":pratinjauSinkronisasiGIS_,"simpanMatriksCoreNode":simpanMatriksCoreNode_,"sinkronkanSeluruhJejakHuluHilirOtomatis":sinkronkanSeluruhJejakHuluHilirOtomatis_,"sendTelegramMessage":sendTelegramMessage_,"jalankanSidakAbsensi":jalankanSidakAbsensi_,"getAppUrl":getAppUrl_,"getScriptAppUrl":getScriptAppUrl_,"getUsersListForDropdown":getUsersListForDropdown_,"kirimSOSTelegram":kirimSOSTelegram_,"saveFileToDrive":saveFileToDrive_};
 
 var restrictedTasks=!bolehAkses_(user,'tiket','lihat');
 if(restrictedTasks&&['getWorkOrderById','getRiwayatPelanggan','claimTicket','closeTicket','updateLaporanProyek'].indexOf(method)>=0){
  var id=method==='getRiwayatPelanggan'?args[1]:method==='closeTicket'?(args[0]||{}).woId:method==='updateLaporanProyek'?(args[0]||{}).idProyek:args[0];
  var task=getWorkOrders_().find(function(r){return String(r.ID_WO)===String(id)&&tugasTerlihat_(r,user);});
  if(!task)throw new Error('Tugas tidak tersedia untuk akun ini.');
  if(['closeTicket','updateLaporanProyek'].indexOf(method)>=0&&!String(task.Nama_Teknisi||'').split(',').map(function(s){return s.trim();}).includes(user.nama))throw new Error('Ambil tugas terlebih dahulu sebelum melapor.');
  if(method==='getRiwayatPelanggan')args[0]=task.Nama_Pelanggan;
 }
 var result=handlers[method].apply(null,args);
 if(method==='getWorkOrders'&&restrictedTasks)result=result.filter(function(r){return tugasTerlihat_(r,user);});
 return result;
}

function tugasTerlihat_(row,user){var status=String(row.Status_Pengerjaan||row.Status||'Baru').trim().toUpperCase(),tim=String(row.Nama_Teknisi||'').trim(),members=!tim||/^(bebas|-)$/i.test(tim)?[]:tim.split(',').map(function(n){return n.trim();}).filter(Boolean),quota=Math.max(1,parseInt(row.Kuota_Teknisi,10)||1),project=row.Tipe_Tiket==='PROYEK'||String(row.ID_WO||'').toUpperCase().indexOf('PRJ-')===0;return members.indexOf(user.nama)>=0||(!/^(SELESAI|CLOSED|BATAL)$/.test(status)&&(!members.length||!project&&['BARU','PROSES','DIKERJAKAN','IN PROGRESS','DARURAT'].indexOf(status)>=0&&members.length<quota));}

// A small raster logo is stored in Data_Settings; no Drive sharing is needed.
function validasiLogoPerusahaan_(value){
 if(value==='')return;
 if(typeof value!=='string'||value.length>45000)throw new Error('Ukuran logo tidak valid. Pilih ulang logo.');
 var match=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
 if(!match)throw new Error('Format logo harus PNG, JPG, atau WebP.');
 var b;try{b=Utilities.base64Decode(match[2]).map(function(x){return x&255;});}catch(e){throw new Error('Data logo tidak valid.');}
 var png=b.length>=24&&[137,80,78,71,13,10,26,10].every(function(x,i){return b[i]===x;});
 var jpg=b.length>=4&&b[0]===255&&b[1]===216&&b[b.length-2]===255&&b[b.length-1]===217;
 var webp=b.length>=20&&b[0]===82&&b[1]===73&&b[2]===70&&b[3]===70&&b[8]===87&&b[9]===69&&b[10]===66&&b[11]===80;
 if(!(match[1]==='png'&&png||match[1]==='jpeg'&&jpg||match[1]==='webp'&&webp))throw new Error('Isi file logo tidak sesuai format gambar.');
}
function getIdentitasPerusahaan_(){var data=getPengaturanSistem_();return {nama_perusahaan:String(data.nama_perusahaan||''),logo_perusahaan:String(data.logo_perusahaan||'')};}


// Employee schedules are keyed by username. '*' is the recurring weekly pattern.
function tanggalJadwal_(date){return Utilities.formatDate(date||new Date(),'Asia/Jakarta','yyyy-MM-dd');}
function tanggalJadwalValid_(v){if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||isNaN(Date.parse(v+'T00:00:00+07:00'))||new Date(v+'T00:00:00Z').toISOString().slice(0,10)!==v)throw new Error('Tanggal minggu tidak valid.');return v;}
function tambahHariJadwal_(date,n){tanggalJadwalValid_(date);return Utilities.formatDate(new Date(Date.parse(date+'T00:00:00+07:00')+n*86400000),'Asia/Jakarta','yyyy-MM-dd');}
function seninJadwal_(date){date=tanggalJadwalValid_(date||tanggalJadwal_());var hari=Number(Utilities.formatDate(new Date(date+'T00:00:00+07:00'),'Asia/Jakarta','u'));return tambahHariJadwal_(date,1-hari);}
function scopeJadwal_(scope){if(scope==='*')return scope;scope=tanggalJadwalValid_(scope);if(seninJadwal_(scope)!==scope)throw new Error('Minggu jadwal harus dimulai pada hari Senin.');return scope;}
function akunJadwal_(){var sheet=SpreadsheetApp.openByUrl(DB_URL).getSheetByName('Users');if(!sheet)throw new Error('Database akun tidak ditemukan.');return sheet.getDataRange().getValues().slice(1).filter(function(r){return String(r[0]).trim();}).map(function(r){return {username:String(r[0]).trim().toLowerCase(),nama:String(r[2]).trim(),role:normalisasiRole_(r[3])};});}
function bacaBarisJadwal_(){var sheet=SpreadsheetApp.openByUrl(DB_URL).getSheetByName('Data_Jadwal_Karyawan');return sheet?sheet.getDataRange().getValues().slice(1):[];}
function hariJadwalKosong_(){var days={};for(var i=1;i<=7;i++)days[i]={status:'umum'};return days;}
function recordJadwal_(rows,username,scope){var found=null;rows.forEach(function(r,i){if(String(r[0]).trim().toLowerCase()===username&&(r[1] instanceof Date?Utilities.formatDate(r[1],'Asia/Jakarta','yyyy-MM-dd'):String(r[1]))===scope){var days;try{days=JSON.parse(r[2]);}catch(e){throw new Error('Data jadwal karyawan rusak. Hubungi Administrator.');}found={days:validasiHariJadwal_(days),version:Number(r[3])||0,row:i+2};}});return found||{days:hariJadwalKosong_(),version:0,row:0};}
function getJadwalMingguanKaryawan_(username,scope){
 var users=akunJadwal_().filter(function(u){return u.role!=='Administrator';});if(!users.length)throw new Error('Belum ada akun karyawan.');username=String(username||users[0].username).trim().toLowerCase();if(!users.some(function(u){return u.username===username;}))throw new Error('Akun karyawan tidak ditemukan.');scope=scopeJadwal_(scope||seninJadwal_());var rows=bacaBarisJadwal_(),rec=recordJadwal_(rows,username,scope);
 return {users:users,username:username,scope:scope,days:rec.days,version:rec.version,global:getAturanAbsensi_(),pattern:recordJadwal_(rows,username,'*').days,teamPattern:(timUntukJadwal_(username)||{days:hariJadwalKosong_()}).days};
}
function validasiHariJadwal_(days){
 if(!days||typeof days!=='object'||Array.isArray(days)||Object.keys(days).length!==7)throw new Error('Jadwal harus memuat tujuh hari.');
 var result={},policy=kebijakanAbsensiPerusahaan_();
 for(var i=1;i<=7;i++){var day=days[i];if(!day||['umum','kerja','libur'].indexOf(day.status)<0)throw new Error('Status hari tidak valid.');result[i]={status:day.status};if(day.status==='kerja')['jam_masuk','jam_pulang','istirahat_mulai','istirahat_selesai'].forEach(function(k){result[i][k]=policy[k];});}
 return result;
}
function simpanJadwalMingguanKaryawan_(payload,actor){
 if(!payload||typeof payload.username!=='string')throw new Error('Pilih karyawan.');var username=payload.username.trim().toLowerCase();if(!akunJadwal_().some(function(u){return u.username===username&&u.role!=='Administrator';}))throw new Error('Akun karyawan tidak ditemukan atau tidak termasuk peserta jadwal.');var scope=scopeJadwal_(payload.scope),days=validasiHariJadwal_(payload.days);if(!Number.isInteger(payload.version)||payload.version<0)throw new Error('Versi jadwal tidak valid.');
 var lock=LockService.getScriptLock();lock.waitLock(10000);try{
  var old=recordJadwal_(bacaBarisJadwal_(),username,scope);if(old.version!==payload.version)throw new Error('Jadwal telah diubah pengguna lain. Muat ulang sebelum menyimpan.');
  var ss=SpreadsheetApp.openByUrl(DB_URL),sheet=ss.getSheetByName('Data_Jadwal_Karyawan');if(!sheet){sheet=ss.insertSheet('Data_Jadwal_Karyawan');sheet.appendRow(['Username','Minggu_Mulai','Jadwal_JSON','Versi','Diperbarui_Pada','Diperbarui_Oleh']);}
  sheet.getRange('A:C').setNumberFormat('@');
  var values=[username,scope,JSON.stringify(days),old.version+1,new Date().toISOString(),String(actor)];if(old.row)sheet.getRange(old.row,1,1,6).setValues([values]);else sheet.appendRow(values);
  return {version:old.version+1,message:'Jadwal karyawan berhasil disimpan. Perubahan berlaku saat absen masuk berikutnya.'};
 }finally{lock.releaseLock();}
}
function aturanDenganJadwal_(username,date,base,rows,teamState){
 date=tanggalJadwalValid_(date);var weekday=String(Utilities.formatDate(new Date(date+'T00:00:00+07:00'),'Asia/Jakarta','u'));var week=seninJadwal_(date),weekly=recordJadwal_(rows,username,week).days[weekday],pattern=recordJadwal_(rows,username,'*').days[weekday];
 var team=timUntukJadwal_(username,teamState),teamDay=team&&team.days[weekday];var selected=weekly&&weekly.status!=='umum'?weekly:pattern&&pattern.status!=='umum'?pattern:teamDay&&teamDay.status!=='umum'?teamDay:null;var source=selected===weekly&&selected?'Minggu terpilih':selected===pattern&&selected?'Pola mingguan':selected?'Tim: '+team.name:'Jadwal umum';var result=Object.assign({},base),globalHoliday=String(base.tanggal_libur).split(',').includes(date);
 if(selected&&selected.status==='kerja'){['jam_masuk','jam_pulang','istirahat_mulai','istirahat_selesai'].forEach(function(k){result[k]=selected[k];});var days=result.hari_kerja.split(',');if(!days.includes(weekday))days.push(weekday);result.hari_kerja=days.join(',');}
 if(selected&&selected.status==='libur')result.tanggal_libur=[...new Set((result.tanggal_libur?result.tanggal_libur.split(','):[]).concat([date]))].join(',');
 result=aturanPerusahaanAbsensi_(result);
 var working=!result.tanggal_libur.split(',').includes(date)&&result.hari_kerja.split(',').includes(weekday);
 result.jadwal_karyawan={username:username,tanggal:date,minggu:week,hari:Number(weekday),masuk:working,sumber:globalHoliday?'Libur khusus perusahaan':source};return result;
}
function aturanUntukKaryawan_(username,date){return aturanDenganJadwal_(String(username).trim().toLowerCase(),tanggalJadwal_(date),getAturanAbsensi_(),bacaBarisJadwal_());}
function aturanDataKaryawan_(data){var username=String(data.username||'').trim().toLowerCase();if(!username){var candidates=akunJadwal_().filter(function(u){return u.nama===String(data.nama).trim();});if(candidates.length!==1)throw new Error('Identitas karyawan belum dapat dipastikan. Login kembali.');username=candidates[0].username;}return aturanUntukKaryawan_(username,new Date());}
function getJadwalAbsensiSaya_(username){var base=getAturanAbsensi_(),rows=bacaBarisJadwal_(),week=seninJadwal_(),teamState=bacaTimJadwal_();var days=[];for(var i=0;i<7;i++){var date=tambahHariJadwal_(week,i),p=aturanDenganJadwal_(username,date,base,rows,teamState);days.push({tanggal:date,hari:i+1,masuk:p.jadwal_karyawan.masuk,jam_masuk:p.jam_masuk,jam_pulang:p.jam_pulang,istirahat_mulai:p.istirahat_mulai,istirahat_selesai:p.istirahat_selesai,sumber:p.jadwal_karyawan.sumber});}return {minggu:week,days:days};}

// Team defaults complement individual overrides; all writes use one script lock.
function pesertaTim_(){return akunJadwal_().filter(function(u){return u.role!=='Administrator';});}
function bacaTimJadwal_(){var sh=SpreadsheetApp.openByUrl(DB_URL).getSheetByName('Data_Tim_Jadwal');if(!sh||sh.getLastRow()<2)return {version:0,teams:[]};try{var data=JSON.parse(sh.getRange(2,1).getValue());if(!Array.isArray(data.teams)||!Number.isInteger(data.version))throw Error();data.teams.forEach(function(t){t.days=validasiHariJadwal_(t.days);});return data;}catch(e){throw new Error('Data tim jadwal tidak dapat dibaca. Hubungi Administrator.');}}
function timUntukJadwal_(username,state){return (state||bacaTimJadwal_()).teams.find(function(t){return t.members.indexOf(username)>=0;})||null;}
function getPusatJadwal_(week){week=scopeJadwal_(week||seninJadwal_());if(week==='*')throw new Error('Pilih minggu tertentu.');var users=pesertaTim_(),state=bacaTimJadwal_(),rows=bacaBarisJadwal_(),base=getAturanAbsensi_();return {week:week,state:state,global:base,users:users.map(function(u){var team=timUntukJadwal_(u.username,state),days=[];for(var i=0;i<7;i++){var date=tambahHariJadwal_(week,i),p=aturanDenganJadwal_(u.username,date,base,rows,state);days.push({status:p.jadwal_karyawan.masuk?'kerja':'libur',jam_masuk:p.jam_masuk,jam_pulang:p.jam_pulang,istirahat_mulai:p.istirahat_mulai,istirahat_selesai:p.istirahat_selesai,sumber:p.jadwal_karyawan.sumber});}return {username:u.username,nama:u.nama,role:u.role,team:team?team.id:'',teamName:team?team.name:'Tanpa tim',days:days,version:recordJadwal_(rows,u.username,week).version};})};}
function simpanTimJadwal_(p,actor){
 if(!p||!Number.isInteger(p.version)||typeof p.name!=='string'||!p.name.trim()||p.name.trim().length>60)throw new Error('Lengkapi nama tim (maksimal 60 karakter).');
 var days=validasiHariJadwal_(p.days),users=pesertaTim_(),members=p.members;if(!Array.isArray(members)||members.some(function(v){return typeof v!=='string'||!users.some(function(u){return u.username===v;});})||new Set(members).size!==members.length)throw new Error('Anggota tim tidak valid.');
 var lock=LockService.getScriptLock();lock.waitLock(10000);try{var state=bacaTimJadwal_();if(state.version!==p.version)throw new Error('Data tim telah diubah. Muat ulang terlebih dahulu.');var id=p.id||Utilities.getUuid(),old=state.teams.find(function(t){return t.id===id;});if(p.id&&!old)throw new Error('Tim tidak ditemukan.');if(state.teams.some(function(t){return t.id!==id&&t.name.toLowerCase()===p.name.trim().toLowerCase();}))throw new Error('Nama tim sudah digunakan.');
 // Moving members is explicit in the confirmation shown by the editor.
 state.teams.forEach(function(t){t.members=t.members.filter(function(u){return members.indexOf(u)<0;});});var team={id:id,name:p.name.trim(),members:members.slice(),days:days};if(old)Object.assign(old,team);else state.teams.push(team);state.version++;state.updatedBy=String(actor);state.updatedAt=new Date().toISOString();var json=JSON.stringify(state);if(json.length>45000)throw new Error('Kapasitas pola tim penuh.');var ss=SpreadsheetApp.openByUrl(DB_URL),sh=ss.getSheetByName('Data_Tim_Jadwal');if(!sh){sh=ss.insertSheet('Data_Tim_Jadwal');sh.appendRow(['Konfigurasi_JSON']);}sh.getRange(2,1).setValue(json);return {id:id,message:'Pola dan anggota tim berhasil disimpan.'};}finally{lock.releaseLock();}
}
function simpanJadwalMassal_(p,actor){
 if(!p||!Array.isArray(p.users)||!p.users.length||p.users.length>500||!['tim','salin','bawaan'].includes(p.mode))throw new Error('Pilih karyawan dan tindakan yang valid.');var week=scopeJadwal_(p.week);if(week==='*')throw new Error('Pilih minggu tertentu.');var names=p.users.map(function(u){return u.username;});if(new Set(names).size!==names.length)throw new Error('Karyawan terpilih ganda.');var lock=LockService.getScriptLock();lock.waitLock(10000);try{
 var state=bacaTimJadwal_();if(state.version!==p.teamVersion)throw new Error('Pola tim telah berubah. Muat ulang terlebih dahulu.');var users=pesertaTim_(),rows=bacaBarisJadwal_(),base=getAturanAbsensi_(),team=state.teams.find(function(t){return t.id===p.teamId;});if(p.mode==='tim'&&!team)throw new Error('Pilih pola tim.');var changes=p.users.map(function(u){if(!users.some(function(a){return a.username===u.username;}))throw new Error('Karyawan tidak ditemukan atau bukan peserta jadwal.');var old=recordJadwal_(rows,u.username,week);if(!Number.isInteger(u.version)||old.version!==u.version)throw new Error('Jadwal '+u.username+' telah diubah. Muat ulang terlebih dahulu.');var days=hariJadwalKosong_();if(p.mode==='tim')days=validasiHariJadwal_(team.days);if(p.mode==='salin'){for(var i=1;i<=7;i++){var date=tambahHariJadwal_(week,i-8),rule=aturanDenganJadwal_(u.username,date,base,rows,state);days[i]=rule.jadwal_karyawan.masuk?{status:'kerja',jam_masuk:rule.jam_masuk,jam_pulang:rule.jam_pulang,istirahat_mulai:rule.istirahat_mulai,istirahat_selesai:rule.istirahat_selesai}:{status:'libur'};}}return {old:old,values:[u.username,week,JSON.stringify(days),old.version+1,new Date().toISOString(),String(actor)]};});
 // Validate every employee before a single range write, so stale batches write nothing.
 changes.forEach(function(c){if(c.old.row)rows[c.old.row-2]=c.values;else rows.push(c.values);});var ss=SpreadsheetApp.openByUrl(DB_URL),sh=ss.getSheetByName('Data_Jadwal_Karyawan');if(!sh){sh=ss.insertSheet('Data_Jadwal_Karyawan');sh.appendRow(['Username','Minggu_Mulai','Jadwal_JSON','Versi','Diperbarui_Pada','Diperbarui_Oleh']);}sh.getRange('A:C').setNumberFormat('@');sh.getRange(2,1,rows.length,6).setValues(rows.map(function(r){return Array.from({length:6},function(_,i){return r[i]===undefined?'':r[i];});}));return {message:'Jadwal '+changes.length+' karyawan berhasil diperbarui.'};
 }finally{lock.releaseLock();}
}

// Operational settings use an explicit allowlist; system integration and role settings stay Administrator-only.
var KUNCI_ATURAN_OPERASIONAL_=["hari_kerja","tanggal_libur","batas_absen_awal","mode_lokasi_absen","koordinat_kantor","radius_absen","wajib_foto_masuk","wajib_foto_pulang","catatan_pulang_awal","notifikasi_absensi","notifikasi_lembur"];
function getAturanOperasional_(){var source=getAturanAbsensi_(),result={};KUNCI_ATURAN_OPERASIONAL_.forEach(function(k){result[k]=source[k];});result.kebijakan_absensi=kebijakanAbsensiPerusahaan_();return result;}
function simpanAturanOperasional_(payload){
 if(!payload||typeof payload!=="object"||Array.isArray(payload))throw new Error("Pengaturan tidak valid.");
 var clean={};Object.keys(payload).forEach(function(k){if(KUNCI_ATURAN_OPERASIONAL_.indexOf(k)<0)throw new Error("Kolom pengaturan tidak diizinkan: "+k);clean[k]=payload[k];});
 if(!Object.keys(clean).length)throw new Error("Tidak ada pengaturan untuk disimpan.");
 return simpanPengaturanSistem_(clean);
}
