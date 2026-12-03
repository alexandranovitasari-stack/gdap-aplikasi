/** Mencadangkan semua sumber tersimpan dan manifest ke ZIP di My Drive. */
function exportSemuaKodeKeDrive_() {
  ScriptApp.requireScopes(ScriptApp.AuthMode.FULL, [
    'https://www.googleapis.com/auth/script.projects.readonly',
    'https://www.googleapis.com/auth/script.external_request',
    'https://www.googleapis.com/auth/drive'
  ]);
  const scriptId = ScriptApp.getScriptId();
  const response = UrlFetchApp.fetch(
    'https://script.googleapis.com/v1/projects/' + encodeURIComponent(scriptId) + '/content',
    {
      method: 'get',
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
      muteHttpExceptions: true
    }
  );
  if (response.getResponseCode() !== 200) {
    throw new Error('Backup gagal: HTTP ' + response.getResponseCode() + '\n' + response.getContentText());
  }
  const project = JSON.parse(response.getContentText());
  if (!Array.isArray(project.files) || !project.files.length) {
    throw new Error('API tidak mengembalikan file. Backup dibatalkan.');
  }
  const extensions = { SERVER_JS: '.gs', HTML: '.html', JSON: '.json' };
  const sources = {};
  const counts = { gs: 0, html: 0, json: 0 };
  const blobs = project.files.map(function(file) {
    const ext = extensions[file.type];
    if (!ext || typeof file.source !== 'string') {
      throw new Error('File tidak valid: ' + file.name + ' (' + file.type + ')');
    }
    const name = file.name + ext;
    if (Object.prototype.hasOwnProperty.call(sources, name)) {
      throw new Error('Nama file duplikat: ' + name);
    }
    sources[name] = file.source;
    counts[ext.substring(1)]++;
    return Utilities.newBlob(file.source, 'text/plain', name);
  });
  if (!Object.prototype.hasOwnProperty.call(sources, 'appsscript.json')) {
    throw new Error('Manifest appsscript.json tidak ditemukan.');
  }
  const time = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyyMMdd_HHmmss');
  const name = 'Backup_Sistem_WO_' + time + '.zip';
  const zip = Utilities.zip(blobs, name);
  function verifyBackup(blob) {
    const entries = Utilities.unzip(blob);
    if (entries.length !== project.files.length) throw new Error('Jumlah file ZIP tidak cocok.');
    const seen = {};
    entries.forEach(function(entry) {
      const entryName = entry.getName();
      if (seen[entryName] || !Object.prototype.hasOwnProperty.call(sources, entryName) ||
          entry.getDataAsString('UTF-8') !== sources[entryName]) {
        throw new Error('Verifikasi ZIP gagal: ' + entryName);
      }
      seen[entryName] = true;
    });
  }
  verifyBackup(zip);
  const saved = DriveApp.createFile(zip);
  verifyBackup(saved.getBlob());
  Logger.log('BACKUP TERVERIFIKASI: ' + project.files.length + ' file (' + counts.gs + ' .gs, ' + counts.html + ' .html, ' + counts.json + ' .json).');
  Logger.log('Nama: ' + saved.getName());
  Logger.log('Drive: ' + saved.getUrl());
  Logger.log('Semua isi file ZIP sama dengan sumber API. Cakupan: sumber tersimpan dan manifest; tidak termasuk data spreadsheet, properties, trigger, dan histori deployment.');
  return saved.getUrl();
}

/**
 * ============================================================================
 * FITUR BACKUP DATABASE SPREADSHEET OTOMATIS & MANUAL
 * ============================================================================
 */

function backupDatabaseSpreadsheet_() {
  try {
    var ss = maintenanceDatabase_(); // Explicit configured database, including GIS.
    if (!ss) {
      throw new Error("Spreadsheet Database tidak ditemukan!");
    }

    var idSs = ss.getId();
    var fileAsli = DriveApp.getFileById(idSs);

    var namaFolder = "BACKUP_DATABASE_GDAP";
    var folders = DriveApp.getFoldersByName(namaFolder);
    var folderBackup = folders.hasNext() ? folders.next() : DriveApp.createFolder(namaFolder);

    var waktuSekarang = Utilities.formatDate(new Date(), "Asia/Jakarta", "yyyy-MM-dd_HH-mm");
    var namaFileBackup = "DB_GDAP_Backup_" + waktuSekarang;

    var fileHasilCopy = fileAsli.makeCopy(namaFileBackup, folderBackup);

    // Simpan maksimal 14 file backup terakhir agar Drive tidak penuh
    bersihkanBackupLama_(folderBackup, 14);

    Logger.log("✅ Backup Database Berhasil! Nama File: " + namaFileBackup);
    Logger.log("🔗 Link File: " + fileHasilCopy.getUrl());

    return {
      sukses: true,
      namaFile: namaFileBackup,
      url: fileHasilCopy.getUrl()
    };
  } catch (err) {
    Logger.log("❌ Backup Database Gagal: " + err.message);
    return {
      sukses: false,
      pesan: err.message
    };
  }
}

function bersihkanBackupLama_(folder, batasMaksimalFile) {
  if(!Number.isInteger(batasMaksimalFile)||batasMaksimalFile<1)throw Error("Retensi backup tidak valid.");
  var files = folder.getFiles();
  var daftarFile = [];
  while (files.hasNext()) {
    var f = files.next();
    daftarFile.push({ file: f, tanggal: f.getDateCreated() });
  }

  daftarFile.sort(function(a, b) {
    return b.tanggal - a.tanggal;
  });

  if (daftarFile.length > batasMaksimalFile) {
    for (var i = batasMaksimalFile; i < daftarFile.length; i++) {
      daftarFile[i].file.setTrashed(true);
    }
  }
}

// Compatibility entry points require an application Administrator session.
// Scheduled work uses private handlers installed through a reviewed migration.
function exportSemuaKodeKeDrive(token) {maintenanceAdmin_(token);return exportSemuaKodeKeDrive_();}
function backupDatabaseSpreadsheet(token) {maintenanceAdmin_(token);return backupDatabaseSpreadsheet_();}
function pasangJadwalBackupOtomatisHarian(token) {return previewMaintenanceSecurity(token);}
