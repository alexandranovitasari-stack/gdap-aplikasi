// =========================================================================
// MODUL BACKEND: MANAJEMEN WO PROYEK (BUAT, EDIT, & LAPORAN)
// =========================================================================

// 1. FUNGSI PEMBUATAN TIKET PROYEK BARU
function simpanWOProyek_(formData) {
  if (!formData || !formData.judul) return "Diabaikan: Data form proyek kosong.";

  var sheet = SpreadsheetApp.openByUrl(DB_URL).getSheetByName("WO_Proyek");
  var timestamp = new Date();
  
  // Ambil Awalan ID Proyek dari Pengaturan Sistem (opsional jika sudah ada)
  var setting = typeof getPengaturanSistem_ === 'function' ? getPengaturanSistem_() : {};
  var prefixProyek = setting['prefix_proyek'] || "PRJ-";
  
  var idProyek = prefixProyek + Utilities.formatDate(timestamp, "GMT+7", "yyMMdd-HHmmss");
  var tglBuat = Utilities.formatDate(timestamp, "GMT+7", "dd/MM/yyyy HH:mm:ss");

  var barisBaru = [
    idProyek,                           // [0] ID WO
    tglBuat,                            // [1] Tanggal Dibuat
    formData.judul || "-",              // [2] Nama Pelanggan / Judul
    formData.wilayah || "-",            // [3] Wilayah
    formData.lokasi || "-",             // [4] Alamat / Lokasi Kerja
    formData.area || "-",               // [5] No ODP / Area Terdampak
    formData.jenis || "-",              // [6] Jenis Masalah / Pekerjaan
    formData.tim || "-",                // [7] Nama Teknisi / Tim
    formData.catatan || "-",            // [8] Keterangan Admin
    "",                                 // [9] Bukti Foto
    "Baru",                             // [10] Status
    "",                                 // [11] Waktu Selesai
    "",                                 // [12] Material Digunakan
    "",                                 // [13] Lokasi Aktual GPS
    formData.wa || "",                  // [14] No WA
    formData.koordinat || ""            // [15] Koordinat Awal
  ];
  sheet.appendRow(barisBaru);

  var linkGpsProyek = formData.koordinat ? "<a href='https://www.google.com/maps/search/?api=1&query=" + formData.koordinat + "'>Buka Google Maps</a>" : "-";

  var pesanTelegram = "<b>📅 WORK ORDER PROYEK BARU [" + idProyek + "]</b> 🔨\n\n" +
                      "📋 <b>Pekerjaan:</b> " + escapeHtml_(formData.judul) + "\n" +
                      "🏢 <b>Wilayah:</b> " + escapeHtml_(formData.wilayah) + "\n" +
                      "📍 <b>Lokasi:</b> " + escapeHtml_(formData.lokasi) + "\n" +
                      "🗺 <b>Area Terdampak:</b> " + (formData.area ? escapeHtml_(formData.area) : "-") + "\n" +
                      "📌 <b>Koordinat:</b> " + linkGpsProyek + "\n" +
                      "📞 <b>WhatsApp:</b> " + (formData.wa ? escapeHtml_(formData.wa) : "-") + "\n" +
                      "🏷 <b>Jenis:</b> " + escapeHtml_(formData.jenis) + "\n" +
                      "👨‍‍🔧 <b>Tim Ditugaskan:</b> " + escapeHtml_(formData.tim) + "\n" +
                      "📝 <b>Catatan/Instruksi:</b>\n" + (formData.catatan ? escapeHtml_(formData.catatan) : "-");

  try { if (typeof sendTelegramMessage_ === 'function') sendTelegramMessage_(pesanTelegram, false); } catch(e) {}
  return "Sukses";
}

// 2. FUNGSI EDIT TIKET PROYEK (UPDATE DARI ADMIN)
function updateTicketProyek_(formData) {
  if (!formData || !formData.woId) return "Diabaikan: Data form proyek kosong.";

  var sheet = SpreadsheetApp.openByUrl(DB_URL).getSheetByName("WO_Proyek");
  var data = sheet.getDataRange().getValues();
  var headers = data[0];
  var rowIndex = -1;

  for (var i = 1; i < data.length; i++) {
    if (data[i][0] == formData.woId) { rowIndex = i + 1; break; }
  }

  if (rowIndex === -1) throw new Error("Tiket Proyek tidak ditemukan.");

  var setCol = function(colName, value) {
    var idx = headers.indexOf(colName);
    if (idx > -1 && value !== undefined) sheet.getRange(rowIndex, idx + 1).setValue(value);
  };

  setCol("Nama_Pelanggan", formData.judul);
  setCol("Wilayah", formData.wilayah);
  setCol("Alamat", formData.lokasi);
  setCol("No_ODP", formData.area);
  setCol("Jenis_Masalah", formData.jenis);
  setCol("Nama_Teknisi", formData.assignTo);
  setCol("Keterangan_Admin", formData.catatan);
  setCol("Catatan_Tugas", formData.catatan);
  setCol("No_WhatsApp", formData.wa || "");
  setCol("Koordinat_Awal", formData.koordinat || "");

  return "Perubahan tiket proyek " + formData.woId + " berhasil disimpan!";
}

// 3. FUNGSI LAPORAN PROYEK TEKNISI (MODE ALBUM MULTI-FOTO BLOB API)
function updateLaporanProyek_(formData) {
  if (!formData || !formData.idProyek) return "Diabaikan: Data laporan proyek kosong.";

  // Bersihkan data base64 foto yang cacat
  if (formData.kumpulanFoto && formData.kumpulanFoto.length > 0) {
    var fotoValid = [];
    for (var x = 0; x < formData.kumpulanFoto.length; x++) {
      if (formData.kumpulanFoto[x] && formData.kumpulanFoto[x].dataBase64 && formData.kumpulanFoto[x].dataBase64.length > 100) {
        fotoValid.push(formData.kumpulanFoto[x]);
      }
    }
    formData.kumpulanFoto = fotoValid;
  }

  var sheet = SpreadsheetApp.openByUrl(DB_URL).getSheetByName("WO_Proyek");
  var data = sheet.getDataRange().getValues();
  var headers = data[0]; 
  var idDicari = formData.idProyek;
  var barisTarget = -1;

  for (var i = 1; i < data.length; i++) {
    if (data[i][0] == idDicari) { barisTarget = i + 1; break; }
  }

  if (barisTarget === -1) throw new Error("ID Proyek tidak ditemukan di Database. Pastikan ID benar.");

  // 1. Simpan Kumpulan Foto ke Google Drive sebagai Arsip Utama
  var linkFotoGabungan = "";
  if (formData.kumpulanFoto && formData.kumpulanFoto.length > 0) {
    var folderName = "Foto_WO_Proyek";
    var folders = DriveApp.getFoldersByName(folderName);
    var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(folderName);

    var urls = [];
    for (var j = 0; j < formData.kumpulanFoto.length; j++) {
      var foto = formData.kumpulanFoto[j];
      var blob = Utilities.newBlob(Utilities.base64Decode(foto.dataBase64), foto.mimeType || MimeType.JPEG, idDicari + "_Hasil_" + foto.namaFile);
      var file = folder.createFile(blob);
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      urls.push(file.getUrl());
    }
    linkFotoGabungan = urls.join(" \n"); 
  }

  var waktuSelesai = Utilities.formatDate(new Date(), "GMT+7", "dd/MM/yyyy HH:mm:ss");

  // 2. Fungsi Suntik Sensor Otomatis
  var setCol = function(colName, value) {
    var idx = headers.indexOf(colName);
    if (idx > -1 && value !== undefined && value !== "") sheet.getRange(barisTarget, idx + 1).setValue(value);
  };

  // Ambil catatan lama agar tidak terhapus
  var catatanLama = "";
  var idxCatatan = headers.indexOf("Keterangan_Admin");
  if (idxCatatan > -1 && data[barisTarget-1][idxCatatan]) {
      catatanLama = data[barisTarget-1][idxCatatan] + "\n";
  } else {
      var idxCat2 = headers.indexOf("Catatan_Tugas");
      if (idxCat2 > -1 && data[barisTarget-1][idxCat2]) catatanLama = data[barisTarget-1][idxCat2] + "\n";
  }

  // SUNTIK DATA DENGAN AMAN KE KOLOM YANG TEPAT
  setCol("Nama_Pelanggan", formData.judul);          
  setCol("Wilayah", formData.wilayah);
  setCol("Alamat", formData.lokasi);                 
  setCol("No_ODP", formData.area);                   
  setCol("Jenis_Masalah", formData.jenis);           
  setCol("Nama_Teknisi", formData.namaTeknisi);      
  setCol("Keterangan_Admin", catatanLama + "[HASIL]: " + formData.catatan); 
  setCol("Catatan_Tugas", catatanLama + "[HASIL]: " + formData.catatan); 
  setCol("Status_Pengerjaan", formData.statusAkhir);
  setCol("Waktu_Selesai", waktuSelesai);
  setCol("Material_Digunakan", formData.material);
  setCol("Lokasi_Aktual_GPS", formData.lokasiAktual);

  if (linkFotoGabungan !== "") setCol("Bukti_Foto_Pekerjaan", linkFotoGabungan);

  // Potong catatan jika sangat panjang agar Telegram tidak error (Max Caption 1024 Char)
  var catatanAman = (formData.catatan && formData.catatan.length > 500) ? formData.catatan.substring(0, 500) + " (dipotong...)" : (formData.catatan || "-");

  // 3. Merangkai Pesan Telegram (Sistem Laporan)
  var pesanNotif = "✅ <b>LAPORAN PROYEK SELESAI</b>\n\n" +
                   "🆔 <b>ID Proyek:</b> " + formData.idProyek + "\n" +
                   "🏗️ <b>Pekerjaan:</b> " + escapeHtml_(formData.judul) + "\n" +
                   "🏙️ <b>Wilayah:</b> " + escapeHtml_(formData.wilayah) + "\n" +
                   "🏢 <b>Lokasi:</b> " + escapeHtml_(formData.lokasi) + "\n" +
                   "🗺️ <b>Area:</b> " + escapeHtml_(formData.area) + "\n" +
                   "⚙️ <b>Jenis:</b> " + escapeHtml_(formData.jenis) + "\n" +
                   "👷 <b>Tim Pelaksana:</b> " + escapeHtml_(formData.namaTeknisi) + "\n" +
                   "📊 <b>Status:</b> " + formData.statusAkhir + "\n" +
                   "⏳ <b>Waktu Selesai:</b> " + waktuSelesai + "\n" +
                   "🛠️ <b>Material:</b> " + escapeHtml_(formData.material || "-") + "\n" +
                   "📝 <b>Catatan:</b>\n" + escapeHtml_(catatanAman) + "\n\n";

  if (formData.lokasiAktual) {
      pesanNotif += "📍 <b>Lokasi GPS:</b> <a href='https://www.google.com/maps/search/?api=1&query=" + formData.lokasiAktual + "'>Buka Google Maps</a>";
  }

  // MESIN ALBUM MULTI-FOTO TELEGRAM (Max 10 Foto)
  try {
    if (formData.kumpulanFoto && formData.kumpulanFoto.length > 0) {
      var setting = getPengaturanSistem_();
      var token = setting['token_telegram'];
      var chatId = setting['chatid_noc']; // Mengarah tegas ke Grup Administrator

      if (token && chatId) {
        var mediaGroup = [];
        var payload = { "chat_id": String(chatId).trim() };
        
        // Batasi maksimal 10 foto karena API Telegram menolak jika lebih dari 10
        var fotoMaksimal = formData.kumpulanFoto.slice(0, 10); 

        for (var k = 0; k < fotoMaksimal.length; k++) {
          var fotoData = fotoMaksimal[k].dataBase64;
          var blobFoto = Utilities.newBlob(Utilities.base64Decode(fotoData), fotoMaksimal[k].mimeType || MimeType.JPEG, "proyek_" + k + ".jpg");

          payload["media" + k] = blobFoto;

          // Hanya letakkan caption teks di foto urutan pertama
          if (k === 0) {
            mediaGroup.push({ type: "photo", media: "attach://media" + k, caption: pesanNotif, parse_mode: "HTML" });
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
        
        // Eksekusi pengiriman Album ke Telegram
        var response = UrlFetchApp.fetch("https://api.telegram.org/bot" + token + "/sendMediaGroup", options);
        var resJson = JSON.parse(response.getContentText());

        if (!resJson.ok) {
            sendTelegramMessage_(pesanNotif + "\n\n<i>(Foto gagal dilampirkan ke Telegram: " + resJson.description + ")</i>", false);
        }
      } else {
        sendTelegramMessage_(pesanNotif, false);
      }
    } else {
      sendTelegramMessage_(pesanNotif, false); // Kirim teks jika tidak ada foto
    }
  } catch (err) {
    sendTelegramMessage_(pesanNotif + "\n\n<i>(Bukti foto tersimpan di Google Drive. Error Lampiran: " + err.message + ")</i>", false);
  }

  return "Sukses";
}