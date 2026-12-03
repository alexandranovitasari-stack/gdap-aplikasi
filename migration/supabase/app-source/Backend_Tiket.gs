var DB_URL = "https://docs.google.com/spreadsheets/d/1eCW4xhJM03mdaVPC0EstxmwBr7pfNiya438xU360tqo/edit";

// =========================================================================
// MODUL BACKEND: PEMBUATAN & MANAJEMEN TIKET RITEL
// =========================================================================

// 1. FUNGSI PENARIK DATA TEKNISI UNTUK DROPDOWN
// =========================================================================
// 1. FUNGSI PENARIK DATA TEKNISI UNTUK DROPDOWN (VERSI SENSOR OTOMATIS)
// =========================================================================
function getUsersListForDropdown_() {
  try {
    var ss = SpreadsheetApp.openByUrl(DB_URL);
    // Mencari tab database pengguna
    var sheet = ss.getSheetByName("Pengguna") || ss.getSheetByName("Users") || ss.getSheetByName("Data_Akun");
    if (!sheet) return [];
    
    var data = sheet.getDataRange().getValues();
    if (data.length < 2) return []; // Jika hanya ada judul/header
    
    // SENSOR OTOMATIS: Mencari posisi kolom
    var headers = data[0];
    var idxNama = -1;
    var idxRole = -1;
    
    for (var h = 0; h < headers.length; h++) {
      var hText = String(headers[h]).toLowerCase();
      if (hText.includes("nama") || hText.includes("lengkap")) idxNama = h;
      if (hText.includes("role") || hText.includes("hak") || hText.includes("akses")) idxRole = h;
    }
    
    // Jika sensor gagal, gunakan cadangan (Kolom C & D)
    if (idxNama === -1) idxNama = 2; 
    if (idxRole === -1) idxRole = 3; 
    
    var users = [];
    
    // Menyedot data teknisi
    for (var i = 1; i < data.length; i++) {
      var nama = data[i][idxNama] ? String(data[i][idxNama]).trim() : "";
      var role = data[i][idxRole] ? String(data[i][idxRole]).trim() : "";
      
      // Ambil jika namanya ada, dan Role-nya BUKAN Administrator
      if (nama !== "" && normalisasiRole_(role) !== "Administrator" && normalisasiRole_(role) !== "Sales Utama") {
        users.push({ nama: nama, role: role });
      }
    }
    
    return users;
  } catch (e) {
    console.error("Error getUsersListForDropdown_: " + e.message);
    return [];
  }
}

// 2. FUNGSI PEMBUAT TIKET BARU (CREATE)
function createTicket_(formData) {
  if (!formData) return "Diabaikan: Data form kosong.";

  var ws = SpreadsheetApp.openByUrl(DB_URL).getSheetByName("WorkOrders");
  var dateStr = Utilities.formatDate(new Date(), "GMT+7", "dd/MM/yyyy HH:mm");
  
  // Ambil Awalan ID Tiket dari Pengaturan Sistem
  var setting = typeof getPengaturanSistem_ === 'function' ? getPengaturanSistem_() : {};
  var prefixRitel = setting['prefix_ritel'] || "WO-";
  
  // Cetak ID Tiket Ritel Dinamis
  var woID = prefixRitel + new Date().getTime().toString().slice(-6);

  var urlKTP = formData.fotoKTP ? saveFileToDrive_(formData.fotoKTP, woID + "_KTP_Admin.jpg") : "";
  var urlRumah = formData.fotoRumah ? saveFileToDrive_(formData.fotoRumah, woID + "_Rumah_Admin.jpg") : "";
  var assignInfo = formData.assignTo && formData.assignTo.trim() !== "" ? formData.assignTo : "Bebas";
  var kuotaTeknisi = formData.kuota ? formData.kuota : 1;

  ws.appendRow([woID, dateStr, formData.pelanggan, formData.wa, formData.alamat, formData.koordinat, formData.odp, formData.paket,
  formData.masalah, formData.jadwal, formData.keterangan, "Baru", formData.assignTo, "", "", "", "", "", "",
  urlKTP, urlRumah, kuotaTeknisi]);

  var linkGpsRitel = formData.koordinat ? "<a href='https://www.google.com/maps/search/?api=1&query=" + formData.koordinat + "'>Buka Google Maps</a>" : "-";

  var pesan = "<b>WORK ORDER BARU [" + woID + "]</b> \n\n" +
              "👤 <b>Pelanggan:</b> " + escapeHtml_(formData.pelanggan) + "\n" +
              "📞 <b>WhatsApp:</b> " + (formData.wa ? escapeHtml_(formData.wa) : "-") + "\n" +
              "📍 <b>Alamat:</b> " + escapeHtml_(formData.alamat) + "\n" +
              "🗺 <b>Koordinat:</b> " + linkGpsRitel + "\n" +
              "🔌 <b>ODP / Port:</b> " + (formData.odp ? escapeHtml_(formData.odp) : "-") + "\n" +
              "📦 <b>Paket:</b> " + (formData.paket ? escapeHtml_(formData.paket) : "-") + "\n" +
              "🛠 <b>Masalah:</b> " + escapeHtml_(formData.masalah) + "\n" +
              "📅 <b>Jadwal:</b> " + (formData.jadwal ? escapeHtml_(formData.jadwal) : "-") + "\n" +
              "👨‍🔧 <b>Tim:</b> " + escapeHtml_(assignInfo) + " (Maks: " + kuotaTeknisi + " Org)\n\n" +
              "📝 <b>Catatan:</b>\n" + escapeHtml_(formData.keterangan);

  if(typeof sendTelegramMessage_ === 'function') sendTelegramMessage_(pesan, false);
  return "Tiket " + woID + " berhasil dibuat!";
}

// 3. FUNGSI EDIT TIKET (UPDATE)
function updateTicket_(formData) {
  if (!formData || !formData.woId) return "Diabaikan: Data form kosong.";

  var sheet = SpreadsheetApp.openByUrl(DB_URL).getSheetByName("WorkOrders");
  var data = sheet.getDataRange().getValues();
  var headers = data[0];
  var rowIndex = -1;
 
  for (var i = 1; i < data.length; i++) {
    if (data[i][0] == formData.woId) { rowIndex = i + 1; break; }
  }

  if (rowIndex === -1) throw new Error("Gagal menyimpan! Tiket " + formData.woId + " tidak ditemukan di database.");

  var colPelanggan = headers.indexOf("Nama_Pelanggan") + 1;
  var colWA = headers.indexOf("No_WhatsApp") + 1;
  var colAlamat = headers.indexOf("Alamat") + 1;
  var colKoordinat = headers.indexOf("Koordinat_Awal") + 1;
  var colODP = headers.indexOf("No_ODP") + 1;
  var colPaket = headers.indexOf("Paket_Layanan") + 1;
  var colMasalah = headers.indexOf("Jenis_Masalah") + 1;
  var colJadwal = headers.indexOf("Jadwal_Kunjungan") + 1;
  var colKeterangan = headers.indexOf("Keterangan_Admin") + 1;
  var colTeknisi = headers.indexOf("Nama_Teknisi") + 1;

  if (colPelanggan > 0) sheet.getRange(rowIndex, colPelanggan).setValue(formData.pelanggan);
  if (colWA > 0) sheet.getRange(rowIndex, colWA).setValue("" + formData.wa);
  if (colAlamat > 0) sheet.getRange(rowIndex, colAlamat).setValue(formData.alamat);
  if (colKoordinat > 0) sheet.getRange(rowIndex, colKoordinat).setValue(formData.koordinat);
  if (colODP > 0) sheet.getRange(rowIndex, colODP).setValue(formData.odp);
  if (colPaket > 0) sheet.getRange(rowIndex, colPaket).setValue(formData.paket);
  if (colMasalah > 0) sheet.getRange(rowIndex, colMasalah).setValue(formData.masalah);
  if (colJadwal > 0) sheet.getRange(rowIndex, colJadwal).setValue(formData.jadwal);
  if (colKeterangan > 0) sheet.getRange(rowIndex, colKeterangan).setValue(formData.keterangan);
  if (colTeknisi > 0) sheet.getRange(rowIndex, colTeknisi).setValue(formData.assignTo);

  return "Perubahan tiket " + formData.woId + " berhasil disimpan!";
}

// 4. FUNGSI HAPUS TIKET (DELETE)
function deleteTicket_(woId) {
  if (!woId) return "Diabaikan: ID tiket kosong.";

  var ss = SpreadsheetApp.openByUrl(DB_URL);
  var namaSheet = (woId.indexOf("PRJ") > -1) ? "WO_Proyek" : "WorkOrders";
  var ws = ss.getSheetByName(namaSheet);
  
  if (!ws) throw new Error("Sheet database " + namaSheet + " tidak ditemukan.");
  
  var data = ws.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (data[i][0] == woId) {
      ws.deleteRow(i + 1);
      return "Dihapus!";
    }
  }
  throw new Error("Tidak ditemukan.");
}