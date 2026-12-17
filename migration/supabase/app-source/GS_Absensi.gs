// =========================================================================
// FUNGSI PENGIRIM NOTIFIKASI KHUSUS GRUP LEMBUR & SIDAK
// =========================================================================
function kirimNotifLemburKeTelegram_(pesan) {
  if (!pesan || !getAturanAbsensi_().notifikasi_lembur) return;
  
  try {
    var setting = getPengaturanSistem_();
    var token = setting['token_telegram'];
    
    // PERBAIKAN: Arahkan ke grup yang sama dengan tempat foto dikirim (Prioritas Teknisi)
    var rawGrupTarget = setting['chatid_teknisi'] ? setting['chatid_teknisi'] : setting['chatid_noc'];
    var grupAbsenLembur = String(rawGrupTarget).trim();
    
    if (!token || !grupAbsenLembur) return;
    
    var url = "https://api.telegram.org/bot" + token + "/sendMessage";
    
    var options = {
      "method": "post",
      "contentType": "application/json",
      "payload": JSON.stringify({
        "chat_id": grupAbsenLembur,
        "text": pesan,
        "parse_mode": "HTML"
      }),
      "muteHttpExceptions": true
    };
    
    UrlFetchApp.fetch(url, options);
  } catch (e) {
    console.log("Error Notif Lembur Telegram: " + e.message);
  }
}

// =========================================================================
// FUNGSI UTAMA PENYIMPAN ABSENSI
// =========================================================================
function simpanDataAbsen_(data) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Server absensi sedang sibuk. Silakan coba kembali.');
  try { return simpanDataAbsenDenganKunci_(data); }
  finally { lock.releaseLock(); }
}

function simpanDataAbsenDenganKunci_(data) {
  if (!data || !data.nama) { return "Diabaikan: Data absensi kosong."; }
  const sheet = SpreadsheetApp.openByUrl(DB_URL).getSheetByName("Absensi");
  const tanggal = Utilities.formatDate(new Date(), "GMT+7", "dd/MM/yyyy");
  const waktu = Utilities.formatDate(new Date(), "GMT+7", "HH:mm:ss");
  const barisTerakhir = sheet.getLastRow();
  const dataSheet = sheet.getDataRange().getDisplayValues();
  if (data.statusKehadiran === 'Hadir' && data.tipeAbsen === 'Masuk' && cekStatusAbsenHariIni_(data.nama).status === 'MASUK') return 'Sesi kerja sudah aktif. Melanjutkan absensi yang sama.';

  var aturan=aturanDataKaryawan_(data);
  if(data.statusKehadiran==='Hadir'&&data.tipeAbsen==='Pulang'){
    var rowAktif=-1;for(var a=dataSheet.length-1;a>=1;a--){if(String(dataSheet[a][0]).trim()===tanggal&&String(dataSheet[a][1]).trim()===String(data.nama).trim()&&!String(dataSheet[a][6]).trim()){rowAktif=a+1;break;}}
    if(rowAktif<0)throw new Error('Anda belum absen masuk atau sesi sudah ditutup.');
    aturan=aturanSesiAbsensi_(sheet,rowAktif,aturan);
    if(data.isLembur===true&&!hitungJamKerja_(dataSheet[rowAktif-1][3],waktu,aturan).layakLembur)throw new Error('Durasi belum memenuhi minimum lembur. Pilih pulang tanpa lembur.');
  }
  if(data.statusKehadiran!=='Hadir'&&cekStatusAbsenHariIni_(data.nama).status!=='BELUM')throw new Error('Sesi hari ini sudah aktif atau ditutup. Izin tidak dapat mengganti sesi tersebut.');
  validasiDataAbsensi_(data,aturan,new Date());
  if(data.statusKehadiran==='Hadir'&&data.tipeAbsen==='Masuk'&&cekStatusAbsenHariIni_(data.nama).status==='PULANG')throw new Error('Sesi absensi hari ini sudah ditutup.');
  let linkFoto = "";
  if (data.fotoBase64 && data.fotoBase64 !== "") {
    let namaFile = "Absen_" + data.nama.replace(/\s/g, "_") + "_" + new Date().getTime() + ".jpg";
    linkFoto = saveFileToDrive_(data.fotoBase64, namaFile);
  }
  if (data.fotoLampiran && data.fotoLampiran !== "") {
    validasiFotoAbsensi_(data.fotoLampiran, false);
    let linkLampiran = saveFileToDrive_(data.fotoLampiran, "Lampiran_" + String(data.nama || "Karyawan").replace(/\s/g, "_") + "_" + new Date().getTime() + ".jpg");
    data.catatan = (data.catatan ? data.catatan + "\n" : "") + "[Lampiran foto: " + linkLampiran + "]";
  }

  if (data.statusKehadiran !== "Hadir") {
    sheet.appendRow([tanggal, data.nama, data.role, waktu, data.lokasi, linkFoto, "-", "-", "-", "0 Jam", "0 Jam", "0 Jam", "0 Jam", data.statusKehadiran, "", "", data.catatan]);
    SpreadsheetApp.flush(); akhiriRadarKerja_(data.nama);
    notifAbsensiDiizinkan_(data.nama, data.statusKehadiran, data.catatan, data.fotoBase64, data.lokasi); 
    return "Surat Izin/Sakit berhasil dikirim!";
  }

  if (data.tipeAbsen === "Masuk") {
    sheet.appendRow([tanggal, data.nama, data.role, waktu, data.lokasi, linkFoto, "", "", "", "", "", "", "", "", "", "", data.catatan || ""]);
    sheet.getRange(sheet.getLastRow(),kolomAturanAbsensi_(sheet)).setValue(JSON.stringify(aturan));
    notifAbsensiDiizinkan_(data.nama, "MASUK KERJA", "Memulai Sesi", data.fotoBase64, data.lokasi); 
    return "Absen Masuk berhasil dicatat!";
  }

  if (data.tipeAbsen === "Pulang") {
    for (let i = barisTerakhir - 1; i >= 1; i--) {
      let tglDatabase = String(dataSheet[i][0]).trim(); let namaDatabase = String(dataSheet[i][1]).trim(); let jamPulangDatabase = String(dataSheet[i][6]).trim(); let namaKirim = String(data.nama).trim();
      if (namaDatabase === namaKirim && tglDatabase === tanggal && jamPulangDatabase === "") {
        const jamMasuk = dataSheet[i][3]; const kalkulasi = hitungJamKerja_(jamMasuk, waktu, aturan); const rowUpdate = i + 1;
        let finalJamLembur = kalkulasi.jamLembur + " Jam"; let finalStatusWaktu = kalkulasi.status; let finalPersetujuan = ""; let finalIDWO = data.idWO ? data.idWO : ""; 
        if (data.isLembur === true && aturan.lembur_persetujuan) {
            finalJamLembur = "0 Jam"; finalStatusWaktu = "🟡 PENDING LEMBUR"; finalPersetujuan = "PENDING";
            let pesanLembur = "⚠️ <b>PENGAJUAN LEMBUR BARU</b> ⚠️\n\n👷 <b>Teknisi:</b> " + data.nama + "\n🎫 <b>ID Tiket:</b> " + finalIDWO + "\n📍 <b>Lokasi:</b> <a href='https://www.google.com/maps/search/?api=1&query=" + data.lokasi + "'>Cek GPS</a>\n📝 <b>Alasan:</b> " + data.catatan + "\n\n<i>Silakan Koordinator melakukan ACC/TOLAK.</i>";
            kirimNotifLemburKeTelegram_(pesanLembur); 
        } else if(data.isLembur===true){finalPersetujuan='APPROVED';finalStatusWaktu=kalkulasi.status;
        } else {
            finalJamLembur = "0 Jam"; if (kalkulasi.layakLembur) { finalStatusWaktu = "🟢 TEPAT WAKTU"; }
        }
        // Write the same eleven checkout cells together under the existing lock.
        sheet.getRange(rowUpdate, 7, 1, 11).setValues([[waktu, data.lokasi, linkFoto, kalkulasi.jamEfektif + " Jam", "0 Jam", finalJamLembur, kalkulasi.durasiTotal + " Jam", finalStatusWaktu, finalIDWO, finalPersetujuan, data.catatan]]);
        SpreadsheetApp.flush(); akhiriRadarKerja_(data.nama);
        notifAbsensiDiizinkan_(data.nama, "PULANG (" + finalStatusWaktu + ")", `Efektif: ${kalkulasi.jamEfektif} Jam | Lembur: ${finalJamLembur}\n📝 Catatan: ${data.catatan}`, data.fotoBase64, data.lokasi);
        return "Absen Pulang berhasil dicatat!";
      }
    }
    throw new Error("Gagal: Anda belum Absen Masuk atau sesi ditutup!");
  }
}

// =========================================================================
// FUNGSI BACKEND VALIDASI LEMBUR Administrator 
// =========================================================================
function getPendingLembur_() {
  const sheet = SpreadsheetApp.openByUrl(DB_URL).getSheetByName("Absensi"); const data = sheet.getDataRange().getDisplayValues(); let hasil = [];
  for (let i = data.length - 1; i >= 1; i--) { if (data[i][13] === "🟡 PENDING LEMBUR") { hasil.push({ rowIdx: i + 1, tanggal: String(data[i][0]).trim(), nama: String(data[i][1]).trim(), jamMasuk: String(data[i][3]).trim(), jamPulang: String(data[i][6]).trim(), foto: data[i][8], idWO: data[i][14], catatan: data[i][16] }); } }
  return hasil;
}

function prosesValidasiLembur_(rowIdx,aksi){
 var lock=LockService.getScriptLock();lock.waitLock(30000);
 try{return prosesValidasiLemburDenganKunci_(rowIdx,aksi);}finally{lock.releaseLock();}
}
function prosesValidasiLemburDenganKunci_(rowIdx, aksi) {
  if(!Number.isInteger(Number(rowIdx))||Number(rowIdx)<2||['ACC','TOLAK'].indexOf(aksi)<0)throw new Error('Validasi lembur tidak valid.');
  const sheet = SpreadsheetApp.openByUrl(DB_URL).getSheetByName("Absensi"); const nama = sheet.getRange(rowIdx, 2).getValue(); const jamMasuk = sheet.getRange(rowIdx, 4).getDisplayValue(); const jamPulang = sheet.getRange(rowIdx, 7).getDisplayValue();
  if(Number(rowIdx)>sheet.getLastRow()||String(sheet.getRange(rowIdx,16).getValue())!=='PENDING')throw new Error('Pengajuan ini tidak lagi menunggu validasi.');
  sheet.getRange(rowIdx,10).setValue(hitungJamKerja_(jamMasuk,jamPulang,aturanSesiAbsensi_(sheet,Number(rowIdx))).jamEfektif+' Jam');
  if (aksi === 'ACC') {
    const kalkulasi = hitungJamKerja_(jamMasuk, jamPulang, aturanSesiAbsensi_(sheet,Number(rowIdx))); if(!kalkulasi.layakLembur)throw new Error('Durasi + belum mencapai 2 jam (minimal 10 jam kotor).'); sheet.getRange(rowIdx, 12).setValue(kalkulasi.jamLembur + " Jam"); sheet.getRange(rowIdx, 14).setValue("🔵 LEMBUR TERUKUR"); sheet.getRange(rowIdx, 16).setValue("APPROVED");
    kirimNotifLemburKeTelegram_("✅ <b>LEMBUR DI-ACC</b>\n 👤 <b>Teknisi:</b> " + nama + "\n⏱ <b>Durasi Sah:</b> " + kalkulasi.jamLembur + " Jam.");
    return "Lembur sah.";
  } else if (aksi === 'TOLAK') {
    sheet.getRange(rowIdx, 12).setValue("0 Jam"); sheet.getRange(rowIdx, 14).setValue("🟢 TEPAT WAKTU"); sheet.getRange(rowIdx, 16).setValue("REJECTED");
    kirimNotifLemburKeTelegram_("❌ <b>LEMBUR DITOLAK</b>\n 👤 <b>Teknisi:</b> " + nama + "\n🔒 Jam lembur tidak disahkan.");
    return "Lembur ditolak.";
  }
}

function hitungJamKerja_(jamMasukStr,jamPulangStr,aturan){
 aturan=aturanPerusahaanAbsensi_(aturan||getAturanAbsensi_());
 var masuk=menitAbsensi_(jamMasukStr),pulang=menitAbsensi_(jamPulangStr);
 var mulai=menitAbsensi_(aturan.jam_masuk),standar=aturan.jam_kerja_standar*60;
 var awal=Math.max(masuk,mulai),kotor=Math.max(0,pulang-awal);
 var istirahat=kotor>aturan.istirahat_setelah_jam*60?aturan.durasi_istirahat_menit:0,efektif=Math.max(0,kotor-istirahat);
 var layak=kotor>=aturan.durasi_kotor_minimal_lembur_menit,lembur=layak?Math.max(0,efektif-standar):0,telat=Math.max(0,masuk-mulai-aturan.toleransi_absen),cepat=pulang<menitAbsensi_(aturan.jam_pulang);
 var status=telat>0?(cepat?'🔴 TELAT & PULANG CEPAT':'🔴 TERLAMBAT'):(cepat?'🟡 PULANG CEPAT':'🟢 TEPAT WAKTU');
 return {durasiTotal:(kotor/60).toFixed(2),jamEfektif:(Math.min(standar,efektif)/60).toFixed(2),jamLembur:(lembur/60).toFixed(2),jamTerlambat:(telat/60).toFixed(2),status:status,layakLembur:layak,istirahatMenit:istirahat};
}

// Kebijakan perusahaan yang telah disetujui berlaku juga pada snapshot sesi lama.
function kebijakanAbsensiPerusahaan_(){
 var p={jam_masuk:'08:00',jam_pulang:'17:00',toleransi_absen:30,istirahat_mulai:'12:00',istirahat_selesai:'13:00',jam_kerja_standar:8,istirahat_setelah_jam:5,durasi_istirahat_menit:60,wajib_foto_izin:true,lembur_aktif:true,lembur_minimal_menit:60,lembur_maksimal_jam:0,lembur_wajib_wo:true,lembur_persetujuan:true};
 p.timer_ekstra_minimal_menit=p.durasi_istirahat_menit+p.lembur_minimal_menit;
 p.durasi_kotor_minimal_lembur_menit=p.jam_kerja_standar*60+p.timer_ekstra_minimal_menit;
 return p;
}
function aturanPerusahaanAbsensi_(aturan){return Object.assign({},aturan,kebijakanAbsensiPerusahaan_());}

function cekStatusAbsenHariIni_(nama) {
  var sheet = SpreadsheetApp.openByUrl(DB_URL).getSheetByName("Absensi"); var data = sheet.getDataRange().getDisplayValues(); var tglSekarang = Utilities.formatDate(new Date(), "GMT+7", "dd/MM/yyyy");
  for (var i = data.length - 1; i >= 1; i--) { 
    var tglSheet = data[i][0] instanceof Date ? Utilities.formatDate(data[i][0], "GMT+7", "dd/MM/yyyy") : String(data[i][0]).trim(); var namaSheet = String(data[i][1]).trim(); var namaKirim = String(nama).trim();
    if (tglSheet === tglSekarang && namaSheet === namaKirim) { 
      var statusKaryawan = String(data[i][13]).trim().toLowerCase(); 
      if (statusKaryawan.indexOf("izin telat") !== -1) return { status: "BELUM" }; 
      if (statusKaryawan === "izin" || statusKaryawan === "sakit" || statusKaryawan === "cuti") return { status: "PULANG", jamMasuk: "-" }; 
      var jamPulang = String(data[i][6]).trim(); var jamStr = data[i][3] instanceof Date ? Utilities.formatDate(data[i][3], "GMT+7", "HH:mm:ss") : String(data[i][3]); 
      if (jamPulang !== "" && jamPulang !== "-") return { status: "PULANG", jamMasuk: jamStr }; else return { status: "MASUK", jamMasuk: jamStr, aturan: aturanSesiAbsensi_(sheet,i+1) }; 
    } 
  } return { status: "BELUM" };
}

function jalankanSidakAbsensi_() { /* LOGIKA SIDAK UTUH */ }
// Pemicu 05.00–06.00 WIB menutup sesi hari sebelumnya.
function robotSapuBersihAbsensi(token){maintenanceAdmin_(token);return tutupSesiAbsensiTertinggal_(new Date());}
function tutupSesiAbsensiTertinggal_(now){
 var lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  var today=Utilities.formatDate(now,'Asia/Jakarta','yyyy-MM-dd');
  var sheet=SpreadsheetApp.openByUrl(DB_URL).getSheetByName('Absensi');if(!sheet)return 0;
  var rows=sheet.getDataRange().getDisplayValues(),closed=0;
  for(var i=1;i<rows.length;i++){
   var r=rows[i],match=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(r[0]).trim());
   if(!match||String(r[6]).trim()||!String(r[3]).trim()||String(r[13]).trim())continue;
   var date=match[3]+'-'+match[2]+'-'+match[1];if(date>=today)continue;
   var c=hitungJamKerja_(r[3],'17:00:00',aturanSesiAbsensi_(sheet,i+1));
   sheet.getRange(i+1,7,1,11).setValues([['17:00:00','-','-',c.jamEfektif+' Jam','0 Jam','0 Jam',c.durasiTotal+' Jam','⬛️ AUTO-CLOSE (LUPA PULANG)',r[14]||'','AUTO-CLOSE',r[16]||'']]);
   closed++;akhiriRadarKerja_(r[1]);
  }
  SpreadsheetApp.flush();return closed;
 }finally{lock.releaseLock();}
}

// =========================================================================
// PENYELAMAT NAVIGASI (HANYA INI TAMBAHANNYA)
// =========================================================================
function getScriptAppUrl_() {
  return ScriptApp.getService().getUrl();
}


var DEFAULT_ATURAN_ABSENSI_={"jam_masuk":"08:00","jam_pulang":"17:00","toleransi_absen":30,"istirahat_mulai":"12:00","istirahat_selesai":"13:00","hari_kerja":"1,2,3,4,5,6,7","tanggal_libur":"","batas_absen_awal":0,"mode_lokasi_absen":"bebas","koordinat_kantor":"","radius_absen":100,"wajib_foto_masuk":true,"wajib_foto_pulang":true,"wajib_foto_izin":true,"catatan_pulang_awal":true,"lembur_aktif":true,"lembur_minimal_menit":0,"lembur_maksimal_jam":0,"lembur_wajib_wo":true,"lembur_persetujuan":true,"notifikasi_absensi":true,"notifikasi_lembur":true};
Object.assign(DEFAULT_ATURAN_ABSENSI_,kebijakanAbsensiPerusahaan_());
function menitAbsensi_(v){if(v instanceof Date)v=Utilities.formatDate(v,'Asia/Jakarta','HH:mm');var m=/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(v));if(!m||+m[1]>23||+m[2]>59||+(m[3]||0)>59)throw new Error('Format jam tidak valid.');return +m[1]*60+(+m[2])+(+(m[3]||0))/60;}
function normalisasiAturanAbsensi_(data,strict){
 var d=DEFAULT_ATURAN_ABSENSI_,r={};data=aturanPerusahaanAbsensi_(data||{});Object.keys(d).forEach(function(k){var v=data[k];if(strict&&v===''&&['jam_masuk','jam_pulang','istirahat_mulai','istirahat_selesai','hari_kerja'].indexOf(k)>=0)throw new Error('Jadwal dan hari kerja wajib diisi.');if(v===undefined||v===null||v==='')v=d[k];
  if(typeof d[k]==='boolean'){if(strict&&![true,false,'true','false',1,0,'1','0'].includes(v))throw new Error('Pilihan '+k+' tidak valid.');v=v===true||v==='true'||v===1||v==='1';}
  r[k]=v;
 });
 var ranges={"toleransi_absen":[0,180],"radius_absen":[10,100000],"batas_absen_awal":[0,720],"lembur_minimal_menit":[0,240],"lembur_maksimal_jam":[0,12]};Object.keys(ranges).forEach(function(k){var n=Number(r[k]);if(!Number.isFinite(n)||n<ranges[k][0]||n>ranges[k][1]||(k!=='lembur_maksimal_jam'&&!Number.isInteger(n))){if(strict)throw new Error('Nilai '+k+' di luar batas yang diizinkan.');n=d[k];}r[k]=n;});
 ['jam_masuk','jam_pulang','istirahat_mulai','istirahat_selesai'].forEach(function(k){try{menitAbsensi_(r[k]);}catch(e){if(strict)throw e;r[k]=d[k];}});
 var start=menitAbsensi_(r.jam_masuk),end=menitAbsensi_(r.jam_pulang),bs=menitAbsensi_(r.istirahat_mulai),be=menitAbsensi_(r.istirahat_selesai);
 if(end<=start||bs<start||be>end||be<bs||(be-bs)>=(end-start)){if(strict)throw new Error('Jadwal tidak valid: jam pulang harus setelah masuk, dan istirahat harus berada dalam jam kerja.');['jam_masuk','jam_pulang','istirahat_mulai','istirahat_selesai'].forEach(function(k){r[k]=d[k];});}
 var days=String(r.hari_kerja).split(',').map(function(v){return v.trim();});if(!days.length||days.some(function(v){return !/^[1-7]$/.test(v);})){if(strict)throw new Error('Pilih minimal satu hari kerja.');days=d.hari_kerja.split(',');}r.hari_kerja=Array.from(new Set(days)).sort().join(',');
 var holidays=String(r.tanggal_libur||'').split(/[\s,;]+/).filter(Boolean);holidays.forEach(function(v){if(!/^\d{4}-\d{2}-\d{2}$/.test(v)||isNaN(Date.parse(v+'T00:00:00Z'))||new Date(v+'T00:00:00Z').toISOString().slice(0,10)!==v)throw new Error('Tanggal libur harus berupa tanggal valid YYYY-MM-DD.');});r.tanggal_libur=Array.from(new Set(holidays)).sort().join(',');
 if(['bebas','kantor','masuk_kantor'].indexOf(r.mode_lokasi_absen)<0){if(strict)throw new Error('Mode lokasi tidak valid.');r.mode_lokasi_absen='bebas';}
 r.koordinat_kantor=String(r.koordinat_kantor||'').trim();if(r.mode_lokasi_absen!=='bebas')parseLokasiAbsensi_(r.koordinat_kantor);
 return aturanPerusahaanAbsensi_(r);
}
function getAturanAbsensi_(){return normalisasiAturanAbsensi_(getPengaturanSistem_(),false);}
function parseLokasiAbsensi_(v){var p=String(v||'').trim().split(',');if(p.length!==2||p.some(function(x){return !x.trim()||!Number.isFinite(Number(x));}))throw new Error('Koordinat GPS tidak valid. Gunakan latitude, longitude.');var lat=+p[0],lon=+p[1];if(Math.abs(lat)>90||Math.abs(lon)>180)throw new Error('Koordinat GPS di luar batas.');return {lat:lat,lon:lon};}
function jarakAbsensi_(a,b){var rad=Math.PI/180;var x=Math.sin((b.lat-a.lat)*rad/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lon-a.lon)*rad/2)**2;return 6371000*2*Math.atan2(Math.sqrt(x),Math.sqrt(1-x));}
function validasiFotoAbsensi_(photo,wajib){if(!photo){if(wajib)throw new Error('Foto selfie wajib diambil untuk absensi ini.');return;}if(typeof photo!=='string'||photo.length>2000000||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(photo))throw new Error('Foto absensi harus JPEG yang valid.');var b=Utilities.base64Decode(photo.split(',')[1]);if(b.length<4||(b[0]&255)!==255||(b[1]&255)!==216||(b[b.length-2]&255)!==255||(b[b.length-1]&255)!==217)throw new Error('Isi foto absensi tidak valid.');}
function validasiDataAbsensi_(data,aturan,now){
 if(['Hadir','Izin','Sakit','Cuti','Izin Telat'].indexOf(data.statusKehadiran)<0||['Masuk','Pulang'].indexOf(data.tipeAbsen)<0)throw new Error('Jenis absensi tidak valid.');
 var hadir=data.statusKehadiran==='Hadir';var masuk=data.tipeAbsen==='Masuk';
 validasiFotoAbsensi_(data.fotoBase64,hadir?(masuk?aturan.wajib_foto_masuk:aturan.wajib_foto_pulang):aturan.wajib_foto_izin);
 if(!hadir){if(!String(data.catatan||'').trim())throw new Error('Catatan izin wajib diisi.');if(data.statusKehadiran==='Izin Telat'){if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(data.estimasiJamTiba||'')))throw new Error('Jam Berapa Tiba di Lokasi wajib diisi dengan jam yang valid.');if(!String(data.catatan).includes('[Estimasi Tiba: '+data.estimasiJamTiba+' WIB]'))data.catatan+=' [Estimasi Tiba: '+data.estimasiJamTiba+' WIB]';}return;}
 var lokasi=parseLokasiAbsensi_(data.lokasi);if(aturan.mode_lokasi_absen==='kantor'||(aturan.mode_lokasi_absen==='masuk_kantor'&&masuk)){var jarak=jarakAbsensi_(lokasi,parseLokasiAbsensi_(aturan.koordinat_kantor));if(jarak>aturan.radius_absen)throw new Error('Di luar radius kantor ('+Math.round(jarak)+' meter). Batas '+aturan.radius_absen+' meter.');}
 if(masuk){var hari=Utilities.formatDate(now,'Asia/Jakarta','u'),tgl=Utilities.formatDate(now,'Asia/Jakarta','yyyy-MM-dd');if(aturan.hari_kerja.split(',').indexOf(hari)<0||aturan.tanggal_libur.split(',').indexOf(tgl)>=0)throw new Error('Hari ini jadwal libur Anda sesuai pengaturan karyawan atau perusahaan.');if(aturan.batas_absen_awal>0&&menitAbsensi_(Utilities.formatDate(now,'Asia/Jakarta','HH:mm:ss'))<menitAbsensi_(aturan.jam_masuk)-aturan.batas_absen_awal)throw new Error('Belum waktunya absen masuk.');}
 else {if(aturan.catatan_pulang_awal&&menitAbsensi_(Utilities.formatDate(now,'Asia/Jakarta','HH:mm:ss'))<menitAbsensi_(aturan.jam_pulang)&&!String(data.catatan||'').trim())throw new Error('Pulang sebelum jadwal wajib disertai catatan.');
  if(data.isLembur===true){if(!aturan.lembur_aktif)throw new Error('Pengajuan lembur sedang dinonaktifkan.');if(!String(data.catatan||'').trim())throw new Error('Catatan lembur wajib diisi.');if(aturan.lembur_wajib_wo&&data.role==='Teknisi'&&!String(data.idWO||'').trim())throw new Error('ID WO wajib diisi untuk lembur teknisi.');}
 }
}
function kolomAturanAbsensi_(sheet){var headers=sheet.getRange(1,1,1,Math.max(17,sheet.getLastColumn())).getValues()[0];var col=headers.indexOf('Aturan_Absensi_JSON')+1;if(!col){col=Math.max(18,sheet.getLastColumn()+1);sheet.getRange(1,col).setValue('Aturan_Absensi_JSON');}return col;}
function aturanSesiAbsensi_(sheet,row,fallback){var headers=sheet.getRange(1,1,1,Math.max(17,sheet.getLastColumn())).getValues()[0],col=headers.indexOf('Aturan_Absensi_JSON')+1;if(col){var raw=sheet.getRange(row,col).getValue();if(raw){try{return normalisasiAturanAbsensi_(JSON.parse(raw),true);}catch(e){throw new Error('Aturan sesi tersimpan tidak valid. Hubungi Administrator.');}}}return fallback||getAturanAbsensi_();}
function notifAbsensiDiizinkan_(nama,status,catatan,foto,lokasi){if(getAturanAbsensi_().notifikasi_absensi)kirimTelegramAbsen_(nama,status,catatan,foto,lokasi);}
