  // =================================================================
// FILE: Code.gs / Config.gs (JANTUNG UTAMA & ROUTER APLIKASI)
// =================================================================

// 1. FUNGSI WAJIB UNTUK MENAMPILKAN WEB (ROUTER UTAMA)
function doGet(e) {
  // Tangkap parameter 'page' dari URL
  var page = e && e.parameter ? e.parameter.page : ''; 
  var html;

  // MESIN PENGATUR JALUR (ROUTER)
  if (page === 'daftar_psb') {
    html = HtmlService.createTemplateFromFile('View_PSB_Publik');
  } else if (page === 'lapor_proyek') {
    // Jika rutenya lapor_proyek, bukakan pintu ke file LaporProyek
    html = HtmlService.createTemplateFromFile('View_LaporProyek');
  } else {
    // Default: masuk ke aplikasi utama (SPA)
    html = HtmlService.createTemplateFromFile('Index');
  }

  // Definisikan URL utama agar bisa dibaca oleh semua file HTML
  html.appUrl = ScriptApp.getService().getUrl(); 

  // Render halaman dengan pengaturan viewport standar
  return html.evaluate()
    .setTitle(page === 'lapor_proyek' ? 'Lapor Proyek - GDAP' : 'PT GLOBAL DATA AKSES PERSADA')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
} // <--- INI ADALAH PENUTUP FUNGSI doGet(e) YANG BENAR

// =========================================================================
// FUNGSI TUKANG JAHIT FILE HTML (WAJIB UNTUK SISTEM MODULAR)
// =========================================================================
function include_(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

// =================================================================
// 3. FUNGSI KEAMANAN & LOGIN (PINTU GERBANG SISTEM)
// =================================================================
// Credential verification is private; Android login must not depend on web-login policy.
function verifikasiAkun_(username,password) {
  var prepared=credentialPrepareLogin_(username,password);
  return credentialLoginLock_(function(){return credentialFinishLogin_(prepared);});
}
function prosesLogin(username,password) {
 var prepared=credentialBeginLogin_(username,password,'web');
 return credentialLoginLock_(function(){var user=credentialFinishLogin_(prepared);user.token=buatSesiWeb_(user.username,undefined,undefined,user._authRef,user._authEpoch);delete user._authRef;delete user._authEpoch;return user;});
}

// =================================================================
// 4. FUNGSI PENGECEK STATUS ABSEN (UNTUK TIMER DI HP TEKNISI)
// =================================================================
function legacyCekStatusAbsenHariIni_(nama) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName("Absensi");
  if (!sheet) return { status: 'BELUM' }; // Jika sheet belum ada, anggap belum absen
  
  var data = sheet.getDataRange().getValues();
  var today = Utilities.formatDate(new Date(), "Asia/Jakarta", "dd/MM/yyyy");
  
  var statusTerakhir = 'BELUM';
  var jamMasuk = "";

  // Cari dari data PALING BAWAH ke atas (agar dapat data absensi terbaru hari ini)
  for (var i = data.length - 1; i >= 1; i--) {
    if (!data[i][0]) continue;
    
    var wktSplit = data[i][0].toString().split(" "); // Pecah tanggal & jam
    var tglAbsen = wktSplit[0];
    var jamAbsen = wktSplit[1];
    var namaDb = data[i][1].toString();
    var tipeDb = data[i][2].toString(); // Cek apakah "MASUK" atau "PULANG"
    
    if (namaDb === nama && tglAbsen === today) {
       if (tipeDb === 'MASUK') {
         statusTerakhir = 'MASUK';
         jamMasuk = jamAbsen;
       } else if (tipeDb === 'PULANG') {
         statusTerakhir = 'PULANG';
       }
       break; // Data hari ini sudah ketemu, hentikan pencarian
    }
  }
  
  return { status: statusTerakhir, jamMasuk: jamMasuk };
}

// =================================================================
// 5. FUNGSI PENARIK DATA DASHBOARD (STATISTIK CEPAT)
// =================================================================
function legacyGetDashboardData_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  
  // PERHATIAN: Ganti "Database_WO" dengan nama sheet tiket/WO Bapak yang asli
  var sheet = ss.getSheetByName("Database_WO"); 
  if (!sheet) return { orderBelumDiambil: 0, orderProses: 0, orderSelesaiHariIni: 0, error: true };
  
  var data = sheet.getDataRange().getValues();
  var baru = 0;
  var proses = 0;
  var selesai = 0;
  var today = Utilities.formatDate(new Date(), "Asia/Jakarta", "dd/MM/yyyy");

  for (var i = 1; i < data.length; i++) {
    // Sesuaikan index ini dengan letak kolom di Google Sheet Bapak:
    // array index = Nomor Kolom - 1 (Misal status ada di Kolom P / 16, maka indexnya 15)
    var status = data[i][15] ? data[i][15].toString() : ""; 
    var tgl = data[i][0] ? data[i][0].toString().split(" ")[0] : ""; 
    
    if (status === "Baru" || status === "Pending") baru++;
    else if (status === "Proses" || status === "Darurat") proses++;
    else if (status === "Selesai" && tgl === today) selesai++;
  }
  
  return {
    orderBelumDiambil: baru,
    orderProses: proses,
    orderSelesaiHariIni: selesai,
    error: false
  };
}

// =========================================================================
// FUNGSI GLOBAL UNTUK MENYIMPAN FOTO KE GOOGLE DRIVE (ABSENSI & WO)
// =========================================================================
function saveFileToDrive_(base64Data, filename) {
  try {
    // 1. Tentukan/Buat Folder Khusus di Google Drive
    var namaFolder = "Foto_Aplikasi_NOC"; 
    var folders = DriveApp.getFoldersByName(namaFolder);
    var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(namaFolder);

    // 2. Bersihkan kode Base64 jika ada header-nya
    var cleanData = base64Data;
    if (base64Data.indexOf(",") > -1) {
      cleanData = base64Data.split(",")[1];
    }
    
    // 3. Konversi teks Base64 menjadi file gambar (JPG)
    var blob = Utilities.newBlob(Utilities.base64Decode(cleanData), "image/jpeg", filename);
    
    // 4. Simpan ke dalam Folder Drive
    var file = folder.createFile(blob);
    
    // 5. Buka izin akses file agar bisa dikirim ke Telegram atau dilihat Admin
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    
    // Kembalikan Link URL foto tersebut ke sistem
    return file.getUrl();
    
  } catch (e) {
    throw new Error("Gagal menyimpan foto ke Drive: " + e.message);
  }
}
// =========================================================================
// FUNGSI PENGAMBIL URL APLIKASI (UNTUK RELOAD AMAN)
// =========================================================================
function getAppUrl_() {
  return ScriptApp.getService().getUrl();
}