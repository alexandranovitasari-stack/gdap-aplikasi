// =========================================================================
// MODUL BACKEND: OPERASIONAL TEKNISI (KLAIM, LAPORAN, SOS, RIWAYAT)
// =========================================================================

// 1. FUNGSI MENGAMBIL / MEREBUT TIKET KERJA
// 1. FUNGSI MENGAMBIL / MEREBUT TIKET KERJA (FIXED)
function claimTicket_(woId,namaPengambil){
 if(!woId||!String(namaPengambil||'').trim())throw new Error('ID tiket dan nama pengambil wajib diisi.');
 var lock=LockService.getScriptLock();lock.waitLock(30000);try{return claimTicketLocked_(woId,String(namaPengambil).trim());}finally{lock.releaseLock();}
}
function claimTicketLocked_(woId, namaPengambil) {
  if (!woId) return "Diabaikan: ID tiket kosong.";

  var cleanWoId = String(woId).trim();
  var isProyek = cleanWoId.startsWith("PRJ-");
  var namaSheet = isProyek ? "WO_Proyek" : "WorkOrders";

  var ws = SpreadsheetApp.openByUrl(DB_URL).getSheetByName(namaSheet);
  var rows = ws.getDataRange().getValues();
  var headers = rows[0];

  var idxTeknisi = isProyek ? 7 : headers.indexOf("Nama_Teknisi"); 
  var idxStatus = isProyek ? 10 : headers.indexOf("Status_Pengerjaan"); 
  var idxKuota = isProyek ? -1 : headers.indexOf("Kuota_Teknisi"); 

  for (var i = 1; i < rows.length; i++) { 
    var sheetId = String(rows[i][0]).trim();
    
    if (sheetId === cleanWoId) {
      if(idxTeknisi<0||idxStatus<0)throw new Error('Header teknisi atau status tiket tidak ditemukan.');
      if(/^(Selesai|Closed|Batal)$/i.test(String(rows[i][idxStatus]).trim()))throw new Error('Tiket sudah ditutup.'); 
      if (isProyek) {
         var teknisiSaatIni = rows[i][idxTeknisi] ? String(rows[i][idxTeknisi]).trim() : "";
         if (teknisiSaatIni.toLowerCase() === "bebas" || teknisiSaatIni === "-" || teknisiSaatIni === "") teknisiSaatIni = "";
         var arrTeknisi = teknisiSaatIni === "" ? [] : teknisiSaatIni.split(', ');

         if (arrTeknisi.includes(namaPengambil)) throw new Error("Anda sudah ada di dalam tim proyek ini!");
         
         arrTeknisi.push(namaPengambil);
         ws.getRange(i + 1, idxTeknisi + 1).setValue(arrTeknisi.join(', ')); 
         return "Tugas Proyek berhasil Anda ambil!";
      } 
      else {
         // Ambil nilai kuota dengan aman (Default minimal 1 jika kosong/invalid)
         var rawKuota = idxKuota > -1 ? rows[i][idxKuota] : 1;
         var batasKuota = (rawKuota !== "" && !isNaN(rawKuota)) ? Math.max(1,parseInt(rawKuota)||1) : 1;
         
         var teknisiSaatIni = rows[i][idxTeknisi] ? String(rows[i][idxTeknisi]).trim() : "";
         if (teknisiSaatIni.toLowerCase() === "bebas" || teknisiSaatIni === "-") teknisiSaatIni = "";
         
         var arrTeknisi = teknisiSaatIni === "" ? [] : teknisiSaatIni.split(', ');

         if (arrTeknisi.includes(namaPengambil)) throw new Error("Anda sudah ada di dalam tiket ini!");
         
         // Jika jumlah teknisi saat ini sudah mencapai atau melebihi batas kuota
         if (arrTeknisi.length >= batasKuota) {
           throw new Error("Maaf, tiket ini sudah terisi penuh (Kuota: " + arrTeknisi.length + "/" + batasKuota + ").");
         }

         arrTeknisi.push(namaPengambil);
         ws.getRange(i + 1, idxTeknisi + 1).setValue(arrTeknisi.join(', ')); 

         if (arrTeknisi.length >= batasKuota && rows[i][idxStatus] === "Darurat") {
            ws.getRange(i + 1, idxStatus + 1).setValue("Pending");
         }
         return "Tugas Ritel berhasil Anda ambil!"; 
      }
    } 
  } 
  throw new Error("Tiket tidak ditemukan di Database. (ID: " + cleanWoId + ")"); 
}

// 2. FUNGSI PENUTUPAN TIKET RITEL (LAPORAN TEKNISI) - MODE ALBUM MULTI-FOTO
function closeTicket_(data) {
  if (!data || !data.woId) return "Diabaikan: Data form kosong.";

  var ws = SpreadsheetApp.openByUrl(DB_URL).getSheetByName("WorkOrders");
  var rows = ws.getDataRange().getValues();
  var headers = rows[0]; 
  var dateStr = Utilities.formatDate(new Date(), "GMT+7", "dd/MM/yyyy HH:mm");

  // Simpan semua foto ke Google Drive sebagai arsip utama
  var driveUrls = [];
  if (data.fotoArray && data.fotoArray.length > 0) {
    for (var f = 0; f < data.fotoArray.length; f++) {
      var fUrl = saveFileToDrive_(data.fotoArray[f], data.woId + "_Bukti_" + (f + 1) + ".jpg");
      driveUrls.push(fUrl);
    }
  }

  var rowIndex = -1;
  var namaPelanggan = "-", alamatPelanggan = "-", jenisMasalah = "-";

  for (var i = 1; i < rows.length; i++) {
    if (rows[i][0] == data.woId) {
      rowIndex = i + 1;
      var colNama = headers.indexOf("Nama_Pelanggan");
      var colAlamat = headers.indexOf("Alamat");
      var colMasalah = headers.indexOf("Jenis_Masalah");

      if(colNama > -1) namaPelanggan = rows[i][colNama] || "-";
      if(colAlamat > -1) alamatPelanggan = rows[i][colAlamat] || "-";
      if(colMasalah > -1) jenisMasalah = rows[i][colMasalah] || "-";
      break;
    }
  }

  if (rowIndex === -1) throw new Error("Tiket tidak ditemukan di Database.");

  // Mesin Suntik Sensor Otomatis ke Database
  var setCol = function(colName, value) {
    var idx = headers.indexOf(colName);
    if (idx > -1 && value !== undefined && value !== "") ws.getRange(rowIndex, idx + 1).setValue(value);
  };

  setCol("Status_Pengerjaan", data.statusAkhir);
  setCol("Waktu_Selesai", dateStr);
  setCol("Nama_Teknisi", data.namaTeknisi);
  setCol("No_ODP", data.odpAktual);
  setCol("Port_ODP", data.portOdp);
  setCol("Media", data.media);
  setCol("Nilai_Redaman_Sinyal", data.sinyal);
  setCol("SN_MAC_Perangkat", data.snMac);
  setCol("Material_Digunakan", data.material);
  setCol("Catatan_Laporan", data.catatan); 
  setCol("Laporan_Teknisi", data.catatan);
  setCol("Lokasi_Aktual_GPS", data.lokasiAktual);

  if (driveUrls[0]) setCol("Bukti_Foto_Pekerjaan", driveUrls[0]);
  if (driveUrls[1]) setCol("Foto_OPM", driveUrls[1]);
  if (driveUrls[2]) setCol("Foto_ODP", driveUrls[2]);

  var ikonStatus = data.statusAkhir === "Selesai" ? "✅" : "❌";
  var nilaiOdp = data.odpAktual ? data.odpAktual : "(ODP Tidak Terdeteksi)";
  var nilaiPeri = data.portOdp ? data.portOdp : "-";

  // Potong catatan jika sangat panjang agar Telegram tidak error
  var catatanAman = (data.catatan && data.catatan.length > 500) ? data.catatan.substring(0, 500) + " (dipotong...)" : data.catatan;

  var pesanSiana = "<b>UPDATE WORK ORDER [" + data.woId + "]</b> 📶\n\n" +
    "👤 <b>Pelanggan:</b> " + escapeHtml_(namaPelanggan) + "\n" +
    "📍 <b>Alamat:</b> " + escapeHtml_(alamatPelanggan) + "\n" +
    "🛠 <b>Kendala:</b> " + escapeHtml_(jenisMasalah) + "\n" +
    "👨‍🔧 <b>Tim:</b> " + escapeHtml_(data.namaTeknisi) + "\n" +
    "📌 <b>Status:</b> " + data.statusAkhir + " " + ikonStatus + "\n" +
    "🔌 <b>ODP:</b> " + escapeHtml_(nilaiOdp) + " (Port: " + escapeHtml_(nilaiPeri) + ")\n" +
    "📡 <b>Media & Sinyal:</b> " + escapeHtml_(data.media) + " (" + escapeHtml_(data.sinyal) + " dBm)\n" +
    "📦 <b>Material:</b> " + escapeHtml_(data.material) + "\n" +
    "📝 <b>Catatan Laporan:</b>\n" + escapeHtml_(catatanAman) + "\n\n";

  if (data.lokasiAktual) {
    pesanSiana += "🗺 <b>Lokasi Aktual GPS:</b> <a href='https://www.google.com/maps/search/?api=1&query=" + data.lokasiAktual + "'>Buka Google Maps</a>";
  }

  // MESIN ALBUM MULTI-FOTO TELEGRAM (Max 10 Foto)
  try {
    if (data.fotoArray && data.fotoArray.length > 0) {
      var setting = getPengaturanSistem_();
      var token = setting['token_telegram'];
      var chatId = setting['chatid_noc']; // <- DIPERBAIKI: Mengarah ke Grup Administrator/Operasional, bukan Absensi

      if (token && chatId) {
        var mediaGroup = [];
        var payload = { "chat_id": String(chatId).trim() };
        
        // Batasi maksimal 10 foto karena API Telegram menolak jika lebih dari 10 dalam 1 grup
        var fotoMaksimal = data.fotoArray.slice(0, 10); 

        for (var k = 0; k < fotoMaksimal.length; k++) {
          var pecah = fotoMaksimal[k].split(',');
          var b64Data = pecah.length > 1 ? pecah[1] : pecah[0];
          var blob = Utilities.newBlob(Utilities.base64Decode(b64Data), MimeType.JPEG, "foto" + k + ".jpg");

          payload["media" + k] = blob;

          // Hanya letakkan caption teks di foto urutan pertama
          if (k === 0) {
            mediaGroup.push({ type: "photo", media: "attach://media" + k, caption: pesanSiana, parse_mode: "HTML" });
          } else {
            mediaGroup.push({ type: "photo", media: "attach://media" + k });
          }
        }

        payload["media"] = JSON.stringify(mediaGroup);

        var options = {
          "method": "post",
          "payload": payload,
          "muteHttpExceptions": true
        };
        
        // Kirim sebagai grup album (sendMediaGroup)
        var response = UrlFetchApp.fetch("https://api.telegram.org/bot" + token + "/sendMediaGroup", options);
        var resJson = JSON.parse(response.getContentText());

        if (!resJson.ok) {
            sendTelegramMessage_(pesanSiana + "\n\n<i>(Foto gagal dilampirkan ke Telegram: " + resJson.description + ")</i>", false);
        }
      } else {
        sendTelegramMessage_(pesanSiana, false);
      }
    } else {
      sendTelegramMessage_(pesanSiana, false);
    }
  } catch (err) {
    sendTelegramMessage_(pesanSiana + "\n\n<i>(Bukti foto tersimpan di Google Drive. Error Lampiran: " + err.message + ")</i>", false);
  }

  return "Laporan Berhasil Disimpan & Dikirim!";
}

// 3. FUNGSI KIRIM SINYAL SOS (DARURAT TEKNISI)
function kirimSOSTelegram_(namaTeknisi, jenisDarurat, koordinat) { 
  var mapLink = koordinat ? "https://www.google.com/maps?q=" + koordinat : "(GPS Tidak Terdeteksi)"; 
  var txt = "🚨 <b>LAPORAN DARURAT (SOS)</b> 🚨\n\n👤 <b>Teknisi:</b> " + escapeHtml_(namaTeknisi) + "\n⚠️ <b>Kondisi:</b> " + escapeHtml_(jenisDarurat) + "\n📍 <b>Lokasi:</b> " + mapLink + "\n\n<i>Mohon ADMIN/Administrator segera merespons!</i>"; 
  if(typeof sendTelegramMessage_ === 'function') sendTelegramMessage_(txt, false); 
  return "Sinyal SOS berhasil ditembakkan!"; 
}

// 4. FUNGSI TARIK DATA TIKET UNTUK POP-UP FORM LAPORAN
function getWorkOrderById_(woId) {
  try {
    var cleanWoId = String(woId).trim();
    var isProyek = cleanWoId.indexOf("PRJ") > -1;
    var namaSheet = isProyek ? "WO_Proyek" : "WorkOrders";
    var sheet = SpreadsheetApp.openByUrl(DB_URL).getSheetByName(namaSheet);
    
    if (!sheet) return null;
    var data = sheet.getDataRange().getValues();
    
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]).trim() === cleanWoId) {
        if (isProyek) {
          return { Nama_Pelanggan: data[i][2] || "-", Wilayah: data[i][3] || "-", Alamat: data[i][4] || "-", No_ODP: data[i][5] || "-", Jenis_Masalah: data[i][6] || "-", Nama_Teknisi: data[i][7] || "-" };
        } else {
          var hd = data[0];
          return { Nama_Pelanggan: data[i][hd.indexOf("Nama_Pelanggan")] || "-", Jenis_Masalah: data[i][hd.indexOf("Jenis_Masalah")] || "-", No_ODP: data[i][hd.indexOf("No_ODP")] || "-", Nama_Teknisi: data[i][hd.indexOf("Nama_Teknisi")] || "-" };
        }
      }
    }
    return null; 
  } catch (e) { throw new Error(e.message); }
}

// 5. FUNGSI TARIK REKAM MEDIS (RIWAYAT PEKERJAAN TEKNISI)
function getRiwayatPekerjaanTeknisi_(namaTeknisi) {
  try {
    var ss = SpreadsheetApp.openByUrl(DB_URL);
    var riwayatGabungan = [];

    var sheetWO = ss.getSheetByName("WorkOrders");
    if (sheetWO) {
      var dataWO = sheetWO.getDataRange().getValues();
      var hd = dataWO[0];
      for (var i = dataWO.length - 1; i >= 1; i--) {
        var status = dataWO[i][hd.indexOf("Status_Pengerjaan")]; 
        var teknisiArr = (dataWO[i][hd.indexOf("Nama_Teknisi")] || "").split(', '); 
        
        if (status === 'Selesai' && teknisiArr.includes(namaTeknisi)) {
          var dateVal = dataWO[i][hd.indexOf("Waktu_Selesai")];
          var dateStr = (dateVal instanceof Date) ? Utilities.formatDate(dateVal, "GMT+7", "dd/MM/yyyy HH:mm") : String(dateVal);
          
          riwayatGabungan.push({
            waktuAsli: (dateVal instanceof Date) ? dateVal.getTime() : 0,
            woId: dataWO[i][0], tanggal: dateStr,
            pelanggan: dataWO[i][hd.indexOf("Nama_Pelanggan")], alamat: dataWO[i][hd.indexOf("Alamat")],
            koordinatAwal: dataWO[i][hd.indexOf("Koordinat_Awal")], odp: dataWO[i][hd.indexOf("No_ODP")],
            paket: dataWO[i][hd.indexOf("Paket_Layanan")], masalah: dataWO[i][hd.indexOf("Jenis_Masalah")],
            teknisi: dataWO[i][hd.indexOf("Nama_Teknisi")], sn: dataWO[i][hd.indexOf("SN_MAC_Perangkat")],
            port: dataWO[i][hd.indexOf("Port_ODP")], redaman: dataWO[i][hd.indexOf("Nilai_Redaman_Sinyal")],
            material: dataWO[i][hd.indexOf("Material_Digunakan")], kendala: dataWO[i][hd.indexOf("Catatan_Laporan")],
            lokasiAktual: dataWO[i][hd.indexOf("Lokasi_Aktual_GPS")], foto1: dataWO[i][hd.indexOf("Bukti_Foto_Pekerjaan")],
            foto2: dataWO[i][hd.indexOf("Foto_OPM")], foto3: dataWO[i][hd.indexOf("Foto_ODP")]
          });
        }
      }
    }

    var sheetPRJ = ss.getSheetByName("WO_Proyek"); 
    if (sheetPRJ) {
      var dataPRJ = sheetPRJ.getDataRange().getValues();
      for (var j = dataPRJ.length - 1; j >= 1; j--) {
        var statusPrj = dataPRJ[j][10]; 
        var teknisiArrPrj = (dataPRJ[j][7] || "").split(', '); 
        
        if (statusPrj === 'Selesai' && teknisiArrPrj.includes(namaTeknisi)) {
          var dateValPrj = dataPRJ[j][11]; 
          var dateStrPrj = (dateValPrj instanceof Date) ? Utilities.formatDate(dateValPrj, "GMT+7", "dd/MM/yyyy HH:mm") : String(dateValPrj);
          var fotoGabungan = dataPRJ[j][9] || ""; var listFoto = fotoGabungan.split(" \n");
          
          riwayatGabungan.push({
            waktuAsli: (dateValPrj instanceof Date) ? dateValPrj.getTime() : 0,
            woId: dataPRJ[j][0], tanggal: dateStrPrj, pelanggan: dataPRJ[j][2], wilayah: dataPRJ[j][3],
            alamat: dataPRJ[j][4], koordinatAwal: dataPRJ[j][15], odp: dataPRJ[j][5], paket: "",
            masalah: dataPRJ[j][6], teknisi: dataPRJ[j][7], kendala: dataPRJ[j][8], material: dataPRJ[j][12],
            lokasiAktual: dataPRJ[j][13], foto1: listFoto[0] || "", foto2: listFoto[1] || "", foto3: listFoto[2] || ""
          });
        }
      }
    }

    riwayatGabungan.sort(function(a, b) { return b.waktuAsli - a.waktuAsli; });
    return riwayatGabungan.slice(0, 20); 

  } catch(e) { throw new Error(e.message); }
}