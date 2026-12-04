// GDAP GIS synchronization v2. All application writes pass through one locked operation.
var ID_SPREADSHEET_GIS = "1eCW4xhJM03mdaVPC0EstxmwBr7pfNiya438xU360tqo";
var ID_FOLDER_FOTO = "1cLCtprSAiqT-cbYHe-05DRYXWm6Lgsrz";
var GIS_SCHEMA = {
  nodes: ['GIS_Titik_Node','ID_Node','Nama_Lokasi','Jenis_Node','Koordinat_GPS','Topologi_Splitter','Redaman_In','Redaman_Out','Kapasitas_Port','Port_Terpakai','Merk_Perangkat','Pemilik_Tiang','Foto_Lokasi','Kode_QR','Status_Fisik','Tx_ONT_dBm','RX_Min_dBm','RX_Max_dBm','RX_OLT_Min_dBm','RX_OLT_Max_dBm','Alpha_Down_dB_km','Alpha_Up_dB_km','Spesifikasi_Perangkat','Manuver_JSON','UID_Aset','Kode_Area','Penempatan_Aset','Pendataan_JSON'],
  slots: ['GIS_Slot_Modul','ID_Node_Induk','Lokasi','Rak_Shelf','Nomor_Slot','Tipe_Board','Kapasitas_Port','PON','Redaman_SFP','Status_Slot','Tujuan_Wilayah'],
  kabel: ['GIS_Jalur_Kabel','ID_Kabel','Dari_Node','Ke_Node','Kapasitas_Core','Merk_Ciri_Kabel','Panjang_Kabel_M','Lokasi_Gulungan_Spare','Panjang_Spare_M','Core_Terpakai','Status_Jalur','Jalur_Koordinat','UID_Aset','Kode_Area','Nama_Kabel','Pendataan_JSON'],
  matriks: ['GIS_Matriks_Core','ID_Node','Arah_In','Core_In','Tipe_Sambungan','Arah_Out','Core_Out','Redaman_dBm','Status_Core','Keterangan','Jejak_Hulu_PON','Mode_Redaman','Redaman_Ukur_dBm','Redaman_Sebelum_Sinkron','Status_Sinkronisasi','Kondisi_Core','Loss_Upstream_dB','Tx_Sumber_dBm']
};
function gisText_(v) { return v === undefined || v === null ? '' : String(v).replace(/^'/,'').trim(); }
function gisKey_(v) { return gisText_(v).toUpperCase(); }
function gisSentral_(v) { return /OLT|DATA CENTER|POP/.test(gisKey_(v)); }
function gisInt_(v, name, min, max) {
  var n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(name + ' harus bilangan bulat ' + min + '–' + max + '.');
  return n;
}
function gisFind_(rows, key, value) { return rows.find(function(r) { return gisKey_(r[key]) === gisKey_(value); }); }
function gisLoad_(ss) {
  var st = { tables: {}, warnings: [] };
  Object.keys(GIS_SCHEMA).forEach(function(kind) {
    var schema = GIS_SCHEMA[kind], sh = ss.getSheetByName(schema[0]);
    if (!sh) throw new Error('Sheet wajib tidak ditemukan: ' + schema[0]);
    var range = sh.getDataRange();
    var raw = range.getValues(), formulas = range.getFormulas();
    var headers = raw[0].map(function(h) { return gisText_(h); });
    var used = {};
    headers.forEach(function(h) { if (h && used[h]) throw new Error('Header ganda: '+schema[0]+' / '+h); used[h] = true; });
    // Only new derived fields may be appended; existing source columns must already exist.
    schema.slice(1).forEach(function(h, i) {
      if (headers.indexOf(h) < 0) {
        if ((kind === 'matriks' && i >= 9) || (kind === 'nodes' && i >= 14) || (kind === 'kabel' && i >= 11)) headers.push(h);
        else throw new Error('Header hilang: '+schema[0]+' / '+h+'. Perbaiki struktur sebelum menyimpan.');
      }
    });
    var rows = [], prevSlot = null;
    for (var i = 1; i < raw.length; i++) {
      if (!raw[i].some(function(v) { return v !== ''; })) continue;
      var obj = { _values: {}, _formulas: {}, _sheetRow: i+1 };
      headers.forEach(function(h, j) { if (h) { obj[h] = raw[i][j] === undefined ? '' : raw[i][j]; obj._values[h] = obj[h]; obj._formulas[h] = formulas[i] && formulas[i][j] || ''; } });
      if (kind === 'slots') {
        if (!obj.ID_Node_Induk && prevSlot && obj.PON !== '') ['ID_Node_Induk','Lokasi','Rak_Shelf','Nomor_Slot','Tipe_Board','Kapasitas_Port'].forEach(function(h) { obj[h] = prevSlot[h]; });
        prevSlot = obj;
      }
      if (!gisText_(obj[schema[1]])) throw new Error(schema[0]+': baris '+(i+1)+' berisi data tanpa '+schema[1]);
      rows.push(obj);
    }
    st.tables[kind] = { sheet: sh, headers: headers, rows: rows, raw: raw, formulas: formulas, numberFormats: range.getNumberFormats() };
    st[kind] = rows;
  });
  return st;
}
function gisRevision_(st) {
  var data = Object.keys(GIS_SCHEMA).map(function(k) { return st.tables[k].raw; });
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify(data)));
}
// Matrix edits use a node-scoped source fingerprint. Derived optical values are
// excluded so another branch can be saved without invalidating this form.
function gisMatrixRevision_(st, id) {
  var key=gisKey_(id), n=gisFind_(st.nodes,'ID_Node',id);
  function pick(r, fields) { return fields.map(function(h) { return gisText_(r[h]); }); }
  var nodeFields=GIS_SCHEMA.nodes.slice(1).filter(function(h) { return ['Redaman_In','Redaman_Out','Port_Terpakai'].indexOf(h)<0; });
  var cableFields=GIS_SCHEMA.kabel.slice(1).filter(function(h) { return h!=='Core_Terpakai'; });
  var matrixFields=['ID_Node','Arah_In','Core_In','Tipe_Sambungan','Arah_Out','Core_Out','Status_Core','Keterangan','Mode_Redaman','Redaman_Ukur_dBm','Kondisi_Core','Loss_Upstream_dB'];
  var data=[n?pick(n,nodeFields):null,
    st.kabel.filter(function(k) { return gisKey_(k.Dari_Node)===key||gisKey_(k.Ke_Node)===key; }).map(function(k) { return pick(k,cableFields); }).sort(),
    st.matriks.filter(function(m) { return gisKey_(m.ID_Node)===key; }).map(function(m) {
      var source=Object.assign({},m);
      source.Mode_Redaman=gisKey_(m.Mode_Redaman)==='UKUR'?'Ukur':'Otomatis';
      source.Kondisi_Core=gisText_(m.Kondisi_Core)||(gisKey_(m.Status_Core)==='RUSAK'?'Rusak':'Baik');
      if (gisKey_(source.Status_Core)==='RUSAK') { source.Status_Core='Aktif'; source.Kondisi_Core='Rusak'; }
      var row=pick(source,matrixFields);
      // Root power is source input; other Redaman_dBm values are derived.
      row.push(gisRoot_(m)?gisDb_(gisText_(m.Tx_Sumber_dBm)||gisText_(m.Redaman_dBm)):'');
      return row;
    }).sort()];
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(data)));
}
function gisCheckRevision_(st, payload) {
  if (!payload || !payload.revision || payload.revision===gisRevision_(st)) return;
  if (payload.matrixRevision && payload.idNode) {
    if (payload.matrixRevision===gisMatrixRevision_(st,payload.idNode)) return;
    throw new Error('Matriks atau perangkat ini sudah berubah di tab lain. Isian Anda tetap terbuka. Tutup matriks, muat ulang peta, lalu periksa data terbaru sebelum menyimpan kembali.');
  }
  throw new Error('Data sudah berubah oleh penyimpanan lain. Muat ulang peta lalu ulangi perubahan.');
}
function gisPublic_(r) {
  var out = {};
  Object.keys(r).forEach(function(k) { if (k[0] !== '_') out[k] = r[k] instanceof Date ? r[k].toISOString() : r[k]; });
  return out;
}
function getInfrastrukturGIS_() {
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var st = gisLoad_(SpreadsheetApp.openById(ID_SPREADSHEET_GIS));
    var revision = gisRevision_(st);
    st.nodes.forEach(function(n) { n.Matriks_Revision=gisMatrixRevision_(st,n.ID_Node); });
    gisRecalculate_(st);
    var out = { revision:revision, version:'GIS-SYNC-3', optik:st.optik || [] };
    Object.keys(GIS_SCHEMA).forEach(function(k) { out[k] = st[k].map(gisPublic_); });
    return out;
  } finally { lock.releaseLock(); }
}
function gisCell_(r, h) {
  var v = r[h] === undefined ? '' : r[h];
  if(gisOpticalField_(h)&&v instanceof Date){
    if(h==='Redaman_Sebelum_Sinkron'&&!(r._formulas&&r._formulas[h]))return "'"+gisOpticalUnverified_(v);
    throw new Error('Nilai optik '+h+' pada '+gisText_(r.ID_Node||r.Lokasi)+' terbaca sebagai tanggal. Isi kembali nilai dBm yang terverifikasi.');
  }
  if (r._formulas && r._formulas[h] && r._values[h] === v) return r._formulas[h];
  if(gisOpticalField_(h)){var n=gisOpticalStoredNumber_(v);if(n!==null)return n;if(typeof v==='number'&&!Number.isFinite(v))throw new Error('Nilai optik '+h+' tidak valid.');var text=gisText_(v);if(/^\d{4}-\d{2}-\d{2}(?:T|$)|^\d{1,2}[\/.]\d{1,2}[\/.]\d{2,4}$/.test(text)&&h!=='Redaman_Sebelum_Sinkron')throw new Error('Nilai optik '+h+' terbaca sebagai teks tanggal; periksa nilai dBm.');return text?"'"+text:'';}
  if (typeof v === 'string' && /^[=+\-@]/.test(v)) return "'" + v;
  return v;
}
function gisWriteTable_(t, rows) {
  var values = [t.headers].concat(rows.map(function(r) { return t.headers.map(function(h) { return h ? gisCell_(r,h) : ''; }); }));
  var height = Math.max(values.length,t.raw.length), width = t.headers.length;
  if (height > t.sheet.getMaxRows()) t.sheet.insertRowsAfter(t.sheet.getMaxRows(),height-t.sheet.getMaxRows());
  if (width > t.sheet.getMaxColumns()) t.sheet.insertColumnsAfter(t.sheet.getMaxColumns(),width-t.sheet.getMaxColumns());
  while (values.length < height) values.push(Array(width).fill(''));
  if(height>1)t.headers.forEach(function(h,i){if(gisOpticalField_(h))t.sheet.getRange(2,i+1,height-1,1).setNumberFormat(gisOpticalFormat_(h));});
  t.sheet.getRange(1,1,height,width).setValues(values);
}
function gisCommit_(st) {
  gisSortForCommit_(st);
  var done = [];
  try {
    if (st.replacementArchive) gisAppendReplacementArchive_(st);
    Object.keys(GIS_SCHEMA).forEach(function(k) { done.push(k); gisWriteTable_(st.tables[k],st[k]); });
    SpreadsheetApp.flush();
  } catch (e) {
    var failures = [];
    done.reverse().forEach(function(k) {
      try {
        var t = st.tables[k], width = t.headers.length, height = Math.max(t.raw.length,st[k].length+1);
        var original = t.raw.map(function(row,i) { return Array.from({length:width},function(_,j) { return t.formulas[i] && t.formulas[i][j] || (row[j] === undefined ? '' : (typeof row[j] === 'string' && row[j]!=='' && (gisOpticalField_(t.headers[j]) || /^[=+\-@]/.test(row[j])) ? "'"+row[j] : row[j])); }); });
        while (original.length < height) original.push(Array(width).fill(''));
        if(t.numberFormats){var restore=Array.from({length:height},function(_,i){return Array.from({length:width},function(_,j){return t.numberFormats[i]&&t.numberFormats[i][j]||'General';});});t.sheet.getRange(1,1,height,width).setNumberFormats(restore);}
        t.sheet.getRange(1,1,height,width).setValues(original);
      } catch (rollbackError) { failures.push(k); }
    });
    if (st._replacementArchiveRange) { try { st._replacementArchiveRange.clearContent(); } catch (archiveRollbackError) { failures.push('arsip penggantian'); } }
    throw new Error('Penyimpanan gagal: '+e.message+(failures.length ? '. Pemulihan perlu diperiksa: '+failures.join(', ') : '. Perubahan dipulihkan.'));
  }
}
function gisTransaction_(action, payload, mutate, backup) {
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var ss = SpreadsheetApp.openById(ID_SPREADSHEET_GIS), st = gisLoad_(ss);
    gisCheckRevision_(st,action.indexOf('Simpan matriks ')===0 ? payload : payload && {revision:payload.revision});
    if (backup) {
      var stamp = Utilities.formatDate(new Date(),'Asia/Jakarta','yyyyMMdd_HHmmss')+'_'+Utilities.getUuid().slice(0,8);
      Object.keys(GIS_SCHEMA).forEach(function(k) { st.tables[k].sheet.copyTo(ss).setName('BKP_'+stamp+'_'+k); });
    }
    mutate(st);
    gisValidateInventory_(st);
    gisRecalculate_(st);
    gisCommit_(st);
    return action+' berhasil.'+(st.assetCreatedID?' Kode aset: '+st.assetCreatedID+'.':'')+' Data node, PON, matriks, dan core kabel disinkronkan.'+(st.warnings.length ? '\nPeriksa '+st.warnings.length+' catatan pada kolom Status_Sinkronisasi: '+st.warnings.slice(0,3).join('; ') : '');
  } finally { lock.releaseLock(); }
}
function tesIzinDrive_() { Logger.log(DriveApp.getFolderById(ID_FOLDER_FOTO).getName()); }
function uploadFotoKeDriveGIS_(base64Data, fileName, mimeType) {
  var folder = DriveApp.getFolderById(ID_FOLDER_FOTO);
  var file = folder.createFile(Utilities.newBlob(Utilities.base64Decode(base64Data),mimeType || 'image/jpeg',fileName || 'Foto_GIS.jpg'));
  // Inherit folder access; do not make documentation public automatically.
  return file.getUrl();
}
function amankanTeksSpreadsheet_(v) { return gisText_(v); }
function gisGps_(v) {
  var parts = gisText_(v).split(',');
  if (parts.length!==2 || parts.some(function(p){return !p.trim();})) throw new Error('Koordinat GPS wajib diisi lengkap.');
  var a = parts.map(Number);
  if (a.length !== 2 || !a.every(Number.isFinite) || Math.abs(a[0])>90 || Math.abs(a[1])>180) throw new Error('Koordinat GPS harus latitude, longitude yang valid.');
  return a.join(', ');
}
function gisSaveOpticalProfile_(node, profile) {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) throw new Error('Profil optik tidak valid.');
  ['Tx_ONT_dBm','RX_Min_dBm','RX_Max_dBm','RX_OLT_Min_dBm','RX_OLT_Max_dBm','Alpha_Down_dB_km','Alpha_Up_dB_km'].forEach(function(key) {
    if (profile[key] === undefined) return;
    var raw = gisText_(profile[key]), v = raw ? gisDb_(raw) : null;
    if (raw && (v === null || v < -100 || v > 100)) throw new Error(key + ': isi angka dBm / dB yang valid.');
    if (/^Alpha_/.test(key) && raw && (v < 0 || v > 10)) throw new Error(key + ': redaman serat harus 0 sampai 10 dB/km.');
    node[key] = raw;
  });
  var min = gisOpticalNumber_(node,'RX_Min_dBm',-27), max = gisOpticalNumber_(node,'RX_Max_dBm',-8);
  if (min >= max) throw new Error('RX ONT minimum harus lebih kecil daripada maksimum.');
  var lo = gisOpticalNumber_(node,'RX_OLT_Min_dBm',null), hi = gisOpticalNumber_(node,'RX_OLT_Max_dBm',null);
  if ((lo === null) !== (hi === null) || (lo !== null && lo >= hi)) throw new Error('Isi kedua batas RX OLT; minimum harus lebih kecil daripada maksimum.');
}
function gisNodeData_(st, data, create) {
  data=gisAssetPrepareNode_(st,data,create);
  var id = gisText_(data.id); if (!id) throw new Error('ID perangkat wajib diisi.');
  var n = gisFind_(st.nodes,'ID_Node',id);
  if (create && n) throw new Error('ID perangkat sudah terdaftar: '+id);
  if (!create && !n) throw new Error('ID perangkat tidak ditemukan: '+id);
  if (!n) { n = { ID_Node:id, Port_Terpakai:0, Pemilik_Tiang:'', Kode_QR:'' }; st.nodes.push(n); }
  if(create)n.UID_Aset=Utilities.getUuid();
  if(data.kodeArea!==undefined&&gisText_(data.kodeArea))n.Kode_Area=data.kodeArea;
  if (!gisText_(data.jenis)) throw new Error('Jenis perangkat wajib diisi.');
  gisValidateDeviceSpec_(st,n,data,create);
  gisUpdateTopology_(st,n,gisText_(data.splitter));
  n.Nama_Lokasi = gisText_(data.namaLokasi) || id; n.Jenis_Node = data.jenis; n.Koordinat_GPS = !create && (gisPlacementRead_(n).parent || data.penempatan && data.penempatan.parent) ? n.Koordinat_GPS : gisGps_(data.gps);
  gisPlacementApply_(st,n,data);
  n.Kapasitas_Port = gisInt_(data.kapasitas || 0,'Kapasitas port',0,65536);
  // Kapasitas fisik tetap independen dari rasio splitter.
  n.Topologi_Splitter = gisText_(data.splitter); n.Status_Fisik = gisText_(data.status) || 'Normal';
  if (data.merk !== undefined && (data.deviceSpec !== undefined || gisSentral_(data.jenis) || gisText_(data.merk))) n.Merk_Perangkat = gisText_(data.merk);
  if (data.pemilik !== undefined) n.Pemilik_Tiang = gisText_(data.pemilik);
  if (data.profilOptik !== undefined) gisSaveOpticalProfile_(n,data.profilOptik);
  if (data.fileB64 && data.fileName) n.Foto_Lokasi = uploadFotoKeDriveGIS_(data.fileB64,data.fileName,data.mimeType);
  else if (data.urlFotoLama !== undefined) n.Foto_Lokasi = data.urlFotoLama;
  if (gisSentral_(n.Jenis_Node) && Array.isArray(data.slotData)) {
    var existing = st.slots.filter(function(s) { return gisKey_(s.Lokasi) === gisKey_(id); });
    var map = {}, seen = {}, rebuilt = [];
    existing.forEach(function(s) { map[s.Rak_Shelf+'#'+s.Nomor_Slot+'#'+s.PON] = s; });
    data.slotData.forEach(function(s) {
      var r = gisInt_(s.rak,'Rak',1,1000), sl = gisInt_(s.slot,'Slot',1,1000), cap = gisInt_(s.kapasitas,'PON per slot',1,256);
      if (seen[r+'#'+sl]) throw new Error('Rak/slot ganda: '+r+'/'+sl); seen[r+'#'+sl] = true;
      for (var p=1;p<=cap;p++) { var old = map[r+'#'+sl+'#'+p] || {}; rebuilt.push(Object.assign({},old,{ID_Node_Induk:id+'-R'+r+'-S'+sl,Lokasi:id,Rak_Shelf:r,Nomor_Slot:sl,Tipe_Board:gisText_(s.tipe)||'GPON',Kapasitas_Port:cap,PON:p})); }
    });
    st.matriks.filter(function(m) { return gisKey_(m.ID_Node)===gisKey_(id) && gisRoot_(m); }).forEach(function(m) {
      var rs=gisRoot_(m), slot=rebuilt.find(function(s) { return String(s.Rak_Shelf)===rs[1] && String(s.Nomor_Slot)===rs[2] && String(s.PON)===String(m.Core_In); });
      if (!slot) throw new Error('PON masih digunakan matriks: R'+rs[1]+'/S'+rs[2]+' PON '+m.Core_In+'. Lepaskan koneksi di matriks sebelum menghapus slot/port.');
      m.Arah_In='OLT Rak '+slot.Rak_Shelf+'/Slot '+slot.Nomor_Slot+' ('+slot.Tipe_Board+')';
    });
    st.slots=st.slots.filter(function(s) { return gisKey_(s.Lokasi)!==gisKey_(id); }).concat(rebuilt);
  }
}
function simpanDataNode_(data) { return gisTransaction_('Tambah perangkat',data,function(st) { gisNodeData_(st,data,true); }); }
function updateDataNode_(data) {
  return gisTransaction_('Edit perangkat',data,function(st) {
    if(data.penempatanOnly===true){
      if(!data.revision)throw Error('Muat ulang inventaris terlebih dahulu.');
      var placed=gisFind_(st.nodes,'ID_Node',data.id);if(!placed)throw Error('Aset tidak ditemukan.');gisPlacementApply_(st,placed,data);
    } else if (data.geserPosisi === true) {
      var moving=gisFind_(st.nodes,'ID_Node',data.id);if(moving&&gisPlacementRead_(moving).parent)throw Error('Perangkat internal mengikuti lokasi POP. Ubah penempatan melalui inventaris.');
      if (!data.revision || !gisText_(data.gps).split(',').every(function(v){return v.trim();})) throw new Error('Muat ulang peta dan isi koordinat yang valid.');
      gisGeserNode_(st,data.id,data.gps);
    } else {
      var lama=gisFind_(st.nodes,'ID_Node',data.id), gpsLama=lama&&lama.Koordinat_GPS;
      gisNodeData_(st,data,false);
      if (gisText_(gpsLama)!==gisText_(lama.Koordinat_GPS)) gisGeserNode_(st,data.id,lama.Koordinat_GPS);
    }
  });
}
function gisDetachDeletedCables_(st, ids, deletedNode) {
  var keys = ids.map(gisKey_), nodeKey = gisKey_(deletedNode);
  st.matriks = st.matriks.filter(function(m) {
    return !(nodeKey && gisKey_(m.ID_Node) === nodeKey) && keys.indexOf(gisKey_(m.Arah_In)) < 0;
  });
  st.matriks.forEach(function(m) {
    if (keys.indexOf(gisKey_(m.Arah_Out)) < 0) return;
    // Preserve upstream PON/measurement configuration; only release its output.
    m.Arah_Out = ''; m.Core_Out = '1'; m.Status_Core = 'Idle';
    gisRestoreVacantPlcPort_(m,gisFind_(st.nodes,'ID_Node',m.ID_Node));
  });
  st.kabel = st.kabel.filter(function(k) { return keys.indexOf(gisKey_(k.ID_Kabel)) < 0; });
}
function hapusDataNode_(input) {
  var payload = input && typeof input === 'object' ? input : null;
  var id = gisText_(payload ? payload.id : input);
  if (!id) throw new Error('ID perangkat wajib diisi.');
  if (payload && (!payload.revision || payload.lepasKoneksi !== true)) throw new Error('Muat ulang peta dan konfirmasi penghapusan beserta koneksinya.');
  return gisTransaction_('Hapus perangkat',payload,function(st) {
    if (!gisFind_(st.nodes,'ID_Node',id)) throw new Error('Perangkat tidak ditemukan.');
    var attached = st.kabel.filter(function(k) { return gisKey_(k.Dari_Node) === gisKey_(id) || gisKey_(k.Ke_Node) === gisKey_(id); });
    var ownRows = st.matriks.filter(function(m) { return gisKey_(m.ID_Node) === gisKey_(id); });
    if (!payload && (attached.length || ownRows.length)) throw new Error('Muat ulang aplikasi untuk menghapus perangkat sekaligus melepaskan kabel dan matriksnya.');
    gisDetachDeletedCables_(st,attached.map(function(k) { return k.ID_Kabel; }),id);
    st.nodes = st.nodes.filter(function(n) { return gisKey_(n.ID_Node) !== gisKey_(id); });
    st.slots = st.slots.filter(function(s) { return gisKey_(s.Lokasi) !== gisKey_(id); });
  },true);
}
function simpanDataKabel_(data) {
  return gisTransaction_('Simpan kabel',data,function(st) {
    data=gisAssetPrepareCable_(st,data);
    var id=gisText_(data.idKabel); if (!id) throw new Error('ID kabel wajib diisi.');
    if (!gisFind_(st.nodes,'ID_Node',data.dariNode) || !gisFind_(st.nodes,'ID_Node',data.keNode)) throw new Error('Kedua endpoint kabel harus terdaftar.');
    if (gisKey_(data.dariNode)===gisKey_(data.keNode)) throw new Error('Endpoint kabel tidak boleh sama.');
    var k=gisFind_(st.kabel,'ID_Kabel',id); if (!k) { k={ID_Kabel:id,UID_Aset:Utilities.getUuid()}; st.kabel.push(k); }
    if(data.kodeArea!==undefined)k.Kode_Area=data.kodeArea;
    if(data.namaKabel!==undefined)k.Nama_Kabel=gisText_(data.namaKabel).slice(0,160);
    var cap=gisInt_(data.kapasitas,'Kapasitas core',1,1728), len=Number(data.panjang || 0);
    if (!Number.isFinite(len) || len<0) throw new Error('Panjang kabel tidak valid.');
    st.matriks.forEach(function(m) { if (gisKey_(m.Arah_In)===gisKey_(id) && Number(m.Core_In)>cap || gisKey_(m.Arah_Out)===gisKey_(id) && Number(m.Core_Out)>cap) throw new Error('Kapasitas lebih kecil daripada core yang masih dipakai matriks.'); });
    var route; try { route=JSON.parse(data.koordinat || '[]'); } catch(e) { throw new Error('Format lintasan kabel tidak valid.'); }
    if (!Array.isArray(route) || !route.every(function(p) { return Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=90&&Math.abs(p[1])<=180; })) throw new Error('Koordinat lintasan kabel tidak valid.');
    Object.assign(k,{Dari_Node:data.dariNode,Ke_Node:data.keNode,Kapasitas_Core:cap,Merk_Ciri_Kabel:gisText_(data.merk),Panjang_Kabel_M:len,Status_Jalur:data.status || 'Normal',Jalur_Koordinat:JSON.stringify(route)});
  });
}
function hapusDataKabel_(input) {
  var payload = input && typeof input === 'object' ? input : null;
  var id = gisText_(payload ? payload.id : input);
  if (!id) throw new Error('ID kabel wajib diisi.');
  if (payload && (!payload.revision || payload.lepasKoneksi !== true)) throw new Error('Muat ulang peta dan konfirmasi penghapusan beserta koneksinya.');
  return gisTransaction_('Hapus kabel',payload,function(st) {
    if (!gisFind_(st.kabel,'ID_Kabel',id)) throw new Error('Kabel tidak ditemukan.');
    if (!payload && st.matriks.some(function(m) { return gisKey_(m.Arah_In) === gisKey_(id) || gisKey_(m.Arah_Out) === gisKey_(id); })) throw new Error('Muat ulang aplikasi untuk menghapus kabel sekaligus melepaskan sambungan matriksnya.');
    gisDetachDeletedCables_(st,[id],'');
  },true);
}
function potongJalurKabel_(data) {
  return gisTransaction_('Sisipkan perangkat dan pecah kabel',data,function(st) {
    var old=gisFind_(st.kabel,'ID_Kabel',data.kabelLamaId), nid=gisText_(data.jcId), kid=gisText_(data.kabelBaruId);
    if (!old) throw new Error('Kabel asal tidak ditemukan.');
    if (!nid || !kid || gisFind_(st.nodes,'ID_Node',nid) || gisFind_(st.kabel,'ID_Kabel',kid)) throw new Error('ID node dan segmen baru wajib unik.');
    var target=old.Ke_Node, oldLen=Number(old.Panjang_Kabel_M)||0;
    if (gisKey_(target)!==gisKey_(data.keNodeAsli)) throw new Error('Endpoint kabel telah berubah. Muat ulang peta.');
    var l1=Number(data.jarak1),l2=Number(data.jarak2);
    if (![l1,l2].every(function(v) { return Number.isFinite(v)&&v>=0; }) || Math.abs(l1+l2-oldLen)>Math.max(5,oldLen*0.05)) throw new Error('Panjang kedua segmen tidak sesuai lintasan lama. Ulangi pemotongan.');
    [data.jalur1,data.jalur2].forEach(function(s) { var a=JSON.parse(s); if (!Array.isArray(a)||a.length<2||!a.every(function(p) { return Array.isArray(p)&&p.length===2&&p.every(Number.isFinite); })) throw new Error('Lintasan segmen tidak valid.'); });
    st.nodes.push({ID_Node:nid,Nama_Lokasi:'Cut: '+old.ID_Kabel,Jenis_Node:data.jenisNode,Koordinat_GPS:gisGps_(data.jcGps),Kapasitas_Port:0,Port_Terpakai:0,Status_Fisik:'Normal'});
    st.kabel.push(Object.assign({},old,{ID_Kabel:kid,Dari_Node:nid,Ke_Node:target,Panjang_Kabel_M:l2,Jalur_Koordinat:data.jalur2}));
    old.Ke_Node=nid; old.Panjang_Kabel_M=l1; old.Jalur_Koordinat=data.jalur1;
    gisMoveSplitReferences_(st,old,kid,target,nid);
  });
}
function perbaikiSinkronisasiGIS_() {
  var result=gisTransaction_('Perbaikan data GIS',null,function(st) { gisRepairLegacy_(st); },true);
  Logger.log(result); return result;
}
function pratinjauSinkronisasiGIS_() {
  var st=gisLoad_(SpreadsheetApp.openById(ID_SPREADSHEET_GIS)); gisRepairLegacy_(st); gisRecalculate_(st);
  var report={version:'GIS-SYNC-2',nodes:st.nodes.length,kabel:st.kabel.length,matriks:st.matriks.length,warnings:st.warnings,contoh:st.matriks.filter(function(m) { return gisKey_(m.ID_Node)==='ODC 1'||gisKey_(m.ID_Node)==='ODP TLC 1'; }).slice(0,4).map(gisPublic_)};
  Logger.log(JSON.stringify(report)); return report;
}

// Google Earth import drafts v1. No inferred network topology is committed.
function geDraftRead_(ss) {
  var sh=ss.getSheetByName('GIS_Impor_GoogleEarth'),rows=sh?sh.getDataRange().getValues():[];
  if(sh && (rows[0][0]!=='Import_Key'||rows[0][1]!=='Feature_JSON'))throw new Error('Struktur sheet impor tidak sesuai.');
  var json=rows.slice(1).filter(function(r){return r[0];}).map(function(r){return String(r[1]);});
  return {type:'FeatureCollection',features:json.map(function(s){return JSON.parse(s);}),revision:Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(json)))};
}
function getGoogleEarthDraft_(){
  var lock=LockService.getScriptLock();lock.waitLock(30000);
  try{return geDraftRead_(SpreadsheetApp.openById(ID_SPREADSHEET_GIS));}finally{lock.releaseLock();}
}
function geValidateFeature_(f){
  if(!f||f.type!=='Feature'||!f.properties||!f.geometry)throw new Error('Fitur impor tidak lengkap.');
  var p=f.properties;
  if(typeof p.source_project_id!=='string'||!/^[A-Za-z0-9_-]{1,150}$/.test(p.source_project_id)||typeof p.source_feature_id!=='string'||!/^[A-Za-z0-9_-]{1,150}$/.test(p.source_feature_id)||p.import_key!==p.source_project_id+':'+p.source_feature_id||f.id!==p.import_key)throw new Error('Identitas sumber tidak valid.');
  if(typeof p.original_name!=='string'||typeof p.display_name!=='string'||p.display_name.length>250||typeof p.asset_code_proposed!=='string'||!/^GE-[A-F0-9]{16}$/.test(p.asset_code_proposed))throw new Error('Nama atau kode impor tidak valid.');
  if(p.asset_type!==null&&typeof p.asset_type!=='string')throw new Error('Jenis aset tidak valid.');
  if(!Array.isArray(p.folder_path)||!Array.isArray(p.photos)||p.photos.length>100)throw new Error('Folder atau foto tidak valid.');
  p.photos.forEach(function(photo){if(typeof photo.source_url!=='string'||!/^https:\/\/earth\.usercontent\.google\.com\//.test(photo.source_url))throw new Error('Foto harus berasal dari server Google Earth.');});
  function position(c){if(!Array.isArray(c)||(c.length!==2&&c.length!==3)||!c.every(function(n){return typeof n==='number'&&Number.isFinite(n);})||Math.abs(c[0])>180||Math.abs(c[1])>90)throw new Error('Koordinat impor tidak valid.');}
  function geom(g){
    if(!g)throw new Error('Geometri kosong.');
    if(g.type==='Point')position(g.coordinates);
    else if(g.type==='LineString'){if(!Array.isArray(g.coordinates)||g.coordinates.length<2)throw new Error('Jalur tidak valid.');g.coordinates.forEach(position);}
    else if(g.type==='Polygon'){if(!Array.isArray(g.coordinates)||!g.coordinates.length)throw new Error('Poligon tidak valid.');g.coordinates.forEach(function(r){if(!Array.isArray(r)||r.length<4||JSON.stringify(r[0])!==JSON.stringify(r[r.length-1]))throw new Error('Poligon belum tertutup.');r.forEach(position);});}
    else throw new Error('Geometri belum didukung: '+g.type);
  }
  geom(f.geometry);
  if(JSON.stringify(f).length>45000)throw new Error('Satu fitur melebihi kapasitas penyimpanan.');
  return f;
}
function saveGoogleEarthDraft_(payload){
  if(!payload||!Array.isArray(payload.features)||!payload.features.length||payload.features.length>2000||JSON.stringify(payload).length>8000000)throw new Error('Jumlah atau ukuran data impor tidak valid.');
  var incoming=payload.features.map(geValidateFeature_),seen={};
  incoming.forEach(function(f){var k=f.properties.import_key;if(seen[k])throw new Error('ID sumber ganda dalam berkas.');seen[k]=true;});
  var lock=LockService.getScriptLock();lock.waitLock(30000);
  try{
    var ss=SpreadsheetApp.openById(ID_SPREADSHEET_GIS),old=geDraftRead_(ss);
    if(payload.revision!==old.revision)throw new Error('Data tinjauan sudah berubah. Muat ulang sebelum menyimpan.');
    var map={};old.features.forEach(function(f){map[f.properties.import_key]=f;});
    incoming.forEach(function(f){var prior=map[f.properties.import_key];if(prior){
      // Source coordinates, photos and IDs remain immutable after initial import.
      prior.properties.display_name=f.properties.display_name;
      prior.properties.asset_type=f.properties.asset_type;
      prior.properties.review_notes=String(f.properties.review_notes||'').slice(0,4000);
    }else map[f.properties.import_key]=f;});
    var all=Object.keys(map).map(function(k){return geValidateFeature_(map[k]);});
    if(all.length>2000)throw new Error('Batas tinjauan 2000 fitur.');
    var sh=ss.getSheetByName('GIS_Impor_GoogleEarth');if(!sh)sh=ss.insertSheet('GIS_Impor_GoogleEarth');
    var values=[['Import_Key','Feature_JSON']].concat(all.map(function(f){return [f.properties.import_key,JSON.stringify(f)];}));
    if(values.length>sh.getMaxRows())sh.insertRowsAfter(sh.getMaxRows(),values.length-sh.getMaxRows());
    sh.getRange(1,1,values.length,2).setValues(values);SpreadsheetApp.flush();
    return geDraftRead_(ss);
  }finally{lock.releaseLock();}
}

// Koreksi posisi: hitung ulang lintasan dalam transaksi GIS yang sama.
function gisGeserNode_(st, id, gps) {
  var node = gisFind_(st.nodes,'ID_Node',id);
  if (!node) throw new Error('Perangkat tidak ditemukan.');
  var next = gisGps_(gps), key = gisKey_(id);
  st.kabel.forEach(function(k) {
    if (gisKey_(k.Dari_Node)!==key && gisKey_(k.Ke_Node)!==key) return;
    var a=gisFind_(st.nodes,'ID_Node',k.Dari_Node), b=gisFind_(st.nodes,'ID_Node',k.Ke_Node);
    if (!a || !b) throw new Error('Endpoint kabel tidak ditemukan: '+k.ID_Kabel);
    var start=gisGps_(gisKey_(a.ID_Node)===key?next:a.Koordinat_GPS).split(',').map(Number);
    var end=gisGps_(gisKey_(b.ID_Node)===key?next:b.Koordinat_GPS).split(',').map(Number);
    var route=[];
    if (gisText_(k.Jalur_Koordinat)) {
      try { route=JSON.parse(k.Jalur_Koordinat); } catch(e) { throw new Error('Perbaiki lintasan kabel '+k.ID_Kabel+' sebelum menggeser titik.'); }
      if (!Array.isArray(route) || !route.every(function(p){return Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=90&&Math.abs(p[1])<=180;})) throw new Error('Lintasan kabel tidak valid: '+k.ID_Kabel);
    }
    if (route.length<2) route=[start,end];
    route[0]=start; route[route.length-1]=end;
    var total=0, rad=Math.PI/180;
    for (var i=1;i<route.length;i++) {
      var p=route[i-1],q=route[i], dlat=(q[0]-p[0])*rad,dlon=(q[1]-p[1])*rad;
      var h=Math.sin(dlat/2)*Math.sin(dlat/2)+Math.cos(p[0]*rad)*Math.cos(q[0]*rad)*Math.sin(dlon/2)*Math.sin(dlon/2);
      total+=6371000*2*Math.atan2(Math.sqrt(Math.max(0,Math.min(1,h))),Math.sqrt(Math.max(0,1-h)));
    }
    k.Jalur_Koordinat=JSON.stringify(route); k.Panjang_Kabel_M=Math.round(total);
  });
  node.Koordinat_GPS=next;
}

// Shared, explicit device specification definitions. No assumed manufacturer ratings.
var GIS_DEVICE_SPEC_VERSION = 1;
var GIS_DEVICE_SPECS = (function () {
  function text(key,label,help) { return {key:key,label:label,type:'text',maxLength:240,help:help||''}; }
  function num(key,label,max,integer,required) { return {key:key,label:label,type:'number',min:required?(integer?1:0.001):0,max:max,integer:!!integer,required:!!required}; }
  function select(key,label,options) { return {key:key,label:label,type:'select',options:options}; }
  function device(label,fields,help) { return {label:label,fields:fields,help:help||''}; }
  var brand=[text('merek','Merek / produsen'),text('model','Model / tipe')];
  var active=brand.concat([text('serial','Nomor seri')]);
  var management=[{key:'alamatManajemen',label:'Alamat manajemen (IPv4 / hostname)',type:'host',maxLength:253,help:'Opsional. Isi alamat saja, tanpa URL, port, username atau password.'},text('versiFirmware','Versi firmware / RouterOS','Isi sesuai perangkat, contoh 6.49.17 atau 7.20. Tidak dibaca otomatis.')];
  var connector=select('konektor','Jenis konektor / adaptor',['SC/APC','SC/UPC','LC/APC','LC/UPC','FC/UPC','ST','Campuran']);
  var tech=select('teknologi','Teknologi PON',['GPON','EPON','XG-PON','XGS-PON','Combo PON','Lainnya']);
  var ports=num('kapasitas','Kapasitas port terminasi fisik',65536,true,true);
  var uplink=[num('uplink','Jumlah port uplink',256,true),text('kecepatanUplink','Kecepatan / media uplink','Contoh: 2 × 10G SFP+; isi sesuai perangkat.')];
  return {
    'ODP':device('ODP',active.concat([num('kapasitas','Kapasitas port pelanggan fisik',4096,true,true),connector,text('splitter','Konfigurasi splitter terpasang','Opsional, contoh PLC 1:8. Sambungan setiap port diatur melalui Matriks Core.'),text('pemasangan','Tipe box / pemasangan')]),'Jumlah port fisik dan keluaran splitter adalah dua data berbeda.'),
    'ODC':device('ODC',active.concat([ports,connector,num('tray','Jumlah tray',2048,true),text('splitter','Konfigurasi splitter terpasang','Opsional. Jika ada beberapa splitter, atur rinciannya melalui Matriks Core.'),text('pemasangan','Tipe kabinet / pemasangan')]),'Kapasitas terminasi diisi sesuai kabinet; bukan jumlah pelanggan aktif.'),
    'OTB':device('OTB',brand.concat([ports,connector,num('rackU','Ukuran rack (U)',100,true),num('tray','Jumlah tray',2048,true)]),'Panel terminasi fiber; kapasitas dihitung dalam port/adaptor, bukan rasio splitter.'),
    'CLOSURE / SPLICING':device('Joint Closure / Splicing',brand.concat([num('kapasitas','Kapasitas sambungan fiber (core)',65536,true,true),num('tray','Jumlah splice tray',2048,true),num('corePerTray','Kapasitas core per tray',2048,true),num('entry','Jumlah lubang masuk kabel',256,true),select('bentuk','Bentuk closure',['Dome','Inline','Lainnya']),text('rating','Rating perlindungan (IP)')]),'Kapasitas sambungan, tray, dan lubang kabel dicatat terpisah. Koneksi aktual ada di Matriks Core.'),
    'TIANG':device('Tiang / Tower',[select('material','Material',['Beton','Baja','Besi','Kayu','Komposit','Lainnya']),num('tinggiM','Tinggi (meter)',500,false),text('pemilik','Pemilik tiang'),text('beban','Kelas / batas beban sesuai spesifikasi'),text('kodeFisik','Nomor aset / tanda fisik')],'Aset penopang tidak memiliki port optik atau splitter.'),
    'SLACK':device('Slack / Gulungan Kabel',[{key:'idKabel',label:'Kabel terkait',type:'cable'},num('panjangM','Panjang cadangan (meter)',100000,false,true),text('penyangga','Jenis penyangga / penyimpanan'),text('posisi','Posisi gulungan')],'Panjang cadangan dicatat terpisah dari jarak lintasan. Tidak ditambahkan otomatis ke panjang kabel.'),
    'HANDHOLE':device('Handhole / Manhole',[select('material','Material',['Beton','Bata','HDPE','Komposit','Lainnya']),num('panjangCm','Panjang bagian dalam (cm)',10000,false),num('lebarCm','Lebar bagian dalam (cm)',10000,false),num('dalamCm','Kedalaman (cm)',10000,false),num('duct','Jumlah duct / lubang kabel',512,true),text('kelasTutup','Kelas beban tutup')],'Ukuran dan kelas beban diisi berdasarkan kondisi dan spesifikasi konstruksi.'),
    'ONT':device('ONT',active.concat([tech,connector,num('lan','Jumlah port LAN',256,true),text('kecepatanLan','Kecepatan port LAN'),num('pots','Jumlah port telepon (POTS)',64,true),select('wifi','Wi-Fi',['Tidak ada','Wi-Fi 4','Wi-Fi 5','Wi-Fi 6','Wi-Fi 6E','Wi-Fi 7','Lainnya']),text('kelasOptik','Kelas optik'),text('daya','Catu daya')]),'Port LAN berbeda dari port optik PON. Satu ONT dicatat sebagai satu titik layanan.'),
    'CPE':device('CPE Pelanggan Bisnis',active.concat([select('akses','Jenis akses',['Fiber / PON','Ethernet','Radio / wireless','Seluler','Lainnya']),text('antarmukaWan','Antarmuka / teknologi WAN'),num('lan','Jumlah port LAN',256,true),text('kecepatanLan','Kecepatan port LAN'),text('radio','Band / frekuensi radio (jika ada)'),text('antena','Antena / gain (jika ada)'),text('daya','Catu daya / PoE')]),'CPE dapat memakai fiber, Ethernet, atau radio. Isi bagian radio hanya bila digunakan.'),
    'ROUTER':device('Router / MikroTik',active.concat([select('keluargaOs','Keluarga sistem operasi',['RouterOS 6','RouterOS 7','Lainnya'])],management,[num('kapasitas','Jumlah port jaringan fisik',65536,true,true),text('ethernet','Port Ethernet dan kecepatannya'),text('sfp','Port SFP/SFP+ dan kecepatannya'),text('throughput','Kapasitas forwarding sesuai datasheet')],uplink,[text('daya','Catu daya')]),'Jumlah port bukan kapasitas core fiber. Kecepatan dan throughput mengikuti model perangkat.'),
    'SWITCH':device('Switch',active.concat([num('kapasitas','Jumlah port jaringan fisik',65536,true,true),text('ethernet','Port Ethernet dan kecepatannya'),text('sfp','Port SFP/SFP+ dan kecepatannya'),num('poePorts','Jumlah port PoE',65536,true),num('poeBudgetW','Total anggaran PoE (watt)',100000,false)],uplink,[text('daya','Catu daya')]),'Port akses, uplink, dan anggaran PoE dicatat terpisah.'),
    'AP':device('Access Point',active.concat([select('wifi','Standar Wi-Fi',['Wi-Fi 4','Wi-Fi 5','Wi-Fi 6','Wi-Fi 6E','Wi-Fi 7','Lainnya']),text('band','Band frekuensi'),text('mimo','Konfigurasi MIMO'),num('lan','Jumlah port Ethernet',256,true),text('kecepatanLan','Kecepatan port Ethernet'),text('daya','Catu daya / PoE'),select('penempatan','Penempatan',['Indoor','Outdoor'])]),'AP dicatat berdasarkan radio dan Ethernet, tanpa kolom splitter.'),
    'HTB':device('HTB / Media Converter',active.concat([select('serat','Tipe fiber',['Single-mode','Multi-mode']),select('mode','Mode transmisi',['BiDi / single fiber','Dual fiber']),connector,text('panjangGelombang','TX / RX wavelength (nm)'),num('jangkauanKm','Jangkauan nominal (km)',1000,false),text('kecepatan','Kecepatan media converter'),text('pasangan','ID / model pasangan'),text('daya','Catu daya')]),'Jangkauan nominal dan wavelength dicatat dari datasheet, bukan dari jarak GPS.'),
    'OLT':device('OLT',active.concat(management,[tech,text('kelasOptik','Kelas modul optik / SFP')],uplink,[text('daya','Catu daya')]),'Jumlah PON berasal dari konfigurasi rak, slot, dan board di bawah. Batas optik mengikuti modul yang digunakan.'),
    'DATA CENTER / POP':device('Data Center / POP',[text('pemilik','Pemilik / pengelola lokasi'),text('kodeSite','Kode site'),num('jumlahRak','Jumlah rak fisik',10000,true),text('daya','Sumber daya / UPS'),text('grounding','Grounding / proteksi'),text('pendingin','Pendingin / ventilasi'),text('merek','Merek & tipe OLT gabungan (data lama / opsional)')],'Lokasi POP bukan sebuah mesin OLT. Konfigurasi OLT gabungan lama tetap dapat dikelola di bagian kompatibilitas.')
  };
})();

function gisInventoryHostValid_(value){
  var host=String(value||'');if(!host||host.length>253)return false;
  if(/^\d+(?:\.\d+){3}$/.test(host))return host.split('.').every(function(p){return /^(0|[1-9]\d{0,2})$/.test(p)&&Number(p)<=255;});
  if(/^[\d.]+$/.test(host))return false;
  return host.split('.').every(function(label){return label.length>0&&label.length<=63&&/^[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?$/.test(label);});
}

// Device specifications are validated inside the existing locked GIS transaction.
function gisValidateDeviceSpec_(st,node,data,create){
  if(data.deviceSpec===undefined)return;
  var raw=data.deviceSpec,kind=gisText_(data.jenis),schema=GIS_DEVICE_SPECS[kind];
  if(!raw||Array.isArray(raw)||typeof raw!=='object'||raw.version!==GIS_DEVICE_SPEC_VERSION||raw.jenis!==kind||!schema||!raw.fields||Array.isArray(raw.fields)||typeof raw.fields!=='object')throw new Error('Format spesifikasi perangkat tidak valid. Muat ulang aplikasi.');
  if(JSON.stringify(raw).length>16000)throw new Error('Spesifikasi perangkat terlalu panjang.');
  var sameKind=gisKey_(node.Jenis_Node)===gisKey_(kind),nodeKey=gisKey_(node.ID_Node);
  var rows=st.matriks.filter(function(m){return gisKey_(m.ID_Node)===nodeKey;});
  var slots=st.slots.filter(function(s){return gisKey_(s.Lokasi)===nodeKey;});
  if(!create&&!sameKind&&(rows.length||slots.length))throw new Error('Jenis perangkat tidak dapat diganti selama masih memiliki matriks atau slot PON. Pindahkan koneksinya terlebih dahulu.');
  var fields={},allowed={catatan:true};
  schema.fields.forEach(function(f){
    allowed[f.key]=true;
    var value=raw.fields[f.key];
    if(value!==undefined&&typeof value!=='string'&&typeof value!=='number')throw new Error(f.label+': format nilai tidak valid.');
    value=gisText_(value);
    if(!value){if(f.required)throw new Error(f.label+' wajib diisi.');fields[f.key]='';return;}
    if(f.type==='number'){
      var n=Number(value);if(!Number.isFinite(n)||n<f.min||n>f.max||(f.integer&&!Number.isInteger(n)))throw new Error(f.label+': isi '+(f.integer?'bilangan bulat':'angka')+' antara '+f.min+' dan '+f.max+'.');fields[f.key]=n;
    }else{
      if(value.length>(f.maxLength||240))throw new Error(f.label+' terlalu panjang.');
      if(f.type==='host'&&!gisInventoryHostValid_(value))throw new Error(f.label+': gunakan IPv4 atau hostname tanpa URL, port, atau kredensial.');
      if(f.type==='select'&&f.options.indexOf(value)<0)throw new Error(f.label+': pilihan tidak valid.');
      if(f.type==='cable'&&!gisFind_(st.kabel,'ID_Kabel',value))throw new Error('Kabel terkait tidak ditemukan. Muat ulang peta.');
      fields[f.key]=value;
    }
  });
  Object.keys(raw.fields).forEach(function(key){if(!allowed[key])throw new Error('Kolom spesifikasi tidak sesuai jenis perangkat: '+key);});
  if(raw.fields.catatan!==undefined&&typeof raw.fields.catatan!=='string')throw new Error('Catatan spesifikasi harus berupa teks.');
  fields.catatan=gisText_(raw.fields.catatan);if(fields.catatan.length>2000)throw new Error('Catatan spesifikasi maksimal 2000 karakter.');
  if(kind==='ROUTER'&&/^RouterOS [67]$/.test(fields.keluargaOs||'')&&fields.versiFirmware&&!new RegExp('^'+fields.keluargaOs.slice(-1)+'(?:\\.|$)').test(fields.versiFirmware))throw new Error('Versi RouterOS tidak sesuai keluarga sistem operasi yang dipilih.');
  if(fields.poePorts!==undefined&&fields.poePorts!==''&&Number(fields.poePorts)>Number(fields.kapasitas))throw new Error('Jumlah port PoE melebihi jumlah port fisik.');
  if(kind==='CLOSURE / SPLICING'&&Number(fields.tray)>0&&Number(fields.corePerTray)>0&&Number(fields.kapasitas)>Number(fields.tray)*Number(fields.corePerTray))throw new Error('Kapasitas sambungan melebihi kapasitas tray yang diisi.');
  if(fields.kapasitas!==undefined){
    if(!create&&sameKind&&Number(fields.kapasitas)<Number(node.Port_Terpakai||0))throw new Error('Kapasitas fisik lebih kecil daripada port/core yang masih terpakai.');
    data.kapasitas=fields.kapasitas;
  }
  if(fields.merek!==undefined)data.merk=fields.merek;
  if(fields.pemilik!==undefined)data.pemilik=fields.pemilik;
  if(fields.splitter!==undefined)data.splitter=fields.splitter;
  var oldTopology=gisText_(node.Topologi_Splitter);
  if(oldTopology&&oldTopology!=='-'&&!gisText_(data.splitter)&&rows.length)throw new Error('Splitter / OTB masih dipakai matriks. Lepaskan atau ubah sambungannya melalui Matriks Core sebelum mengosongkan konfigurasi.');
  if(gisSentral_(kind)&&!create&&slots.length&&!Array.isArray(data.slotData))throw new Error('Pertahankan konfigurasi OLT gabungan yang sudah tersimpan.');
  if(kind==='OLT'&&(!Array.isArray(data.slotData)||!data.slotData.length))throw new Error('OLT memerlukan konfigurasi slot / port PON.');
  if(Array.isArray(data.slotData))data.slotData.forEach(function(s){if(!gisText_(s.tipe))throw new Error('Tipe board / model OLT wajib diisi.');});
  var validStatus=['Normal','Penuh','Kritis','Rusak','Nonaktif'];
  if(validStatus.indexOf(data.status)<0&&data.status!==node.Status_Fisik)throw new Error('Kondisi perangkat tidak valid.');
  var saved={version:GIS_DEVICE_SPEC_VERSION,jenis:kind,fields:fields};
  // Keep the previous specification when an unconnected asset changes type.
  if(!sameKind&&gisText_(node.Spesifikasi_Perangkat))saved.sebelumnya=gisText_(node.Spesifikasi_Perangkat);
  else if(sameKind&&gisText_(node.Spesifikasi_Perangkat)){try{var old=JSON.parse(node.Spesifikasi_Perangkat);if(old.sebelumnya)saved.sebelumnya=old.sebelumnya;}catch(e){saved.sebelumnya=gisText_(node.Spesifikasi_Perangkat);}}
  if(JSON.stringify(saved).length>32000)throw new Error('Riwayat spesifikasi terlalu panjang. Periksa data perangkat.');
  node.Spesifikasi_Perangkat=JSON.stringify(saved);
}

// Segment replacement v1: one cable, or two cables across a passive transit node.
var GIS_REPLACEMENT_ARCHIVE = 'GIS_Riwayat_Penggantian';
var GIS_REPLACEMENT_HEADERS = ['ID_Operasi','Waktu','Petugas','Mode','Alasan','Node_Dilepas','Kabel_Lama','Kabel_Baru','Bagian','Total_Bagian','Data_Arsip_JSON'];
function gisReplacementClean_(row) {
  var result={}; Object.keys(row).forEach(function(k){if(k[0]!=='_')result[k]=row[k];}); return result;
}
function gisReplacementPlan_(st,payload) {
  if(payload&&payload.mode==='perantara'){var mvNode=gisFind_(st.nodes,'ID_Node',payload.idNode);if(mvNode&&gisMvRead_(mvNode).some(function(e){return e.status!=='Diarsipkan';}))throw Error('Buka dan arsipkan pasangan manuver sebelum melepas perangkat perantara.');}
  if(!payload||['kabel','perantara'].indexOf(payload.mode)<0)throw new Error('Pilih mode penggantian.');
  var key=gisKey_,reason=gisText_(payload.alasan)||'Penggantian segmen jaringan: '+gisText_(payload.mode);
  ['nodes','kabel'].forEach(function(kind){var seen={};st[kind].forEach(function(r){var id=key(r[kind==='nodes'?'ID_Node':'ID_Kabel']);if(!id||seen[id])throw new Error('Identitas aset kosong atau ganda. Perbaiki inventaris terlebih dahulu.');seen[id]=true;});});

  var replacement=gisFind_(st.kabel,'ID_Kabel',payload.kabelBaru);
  if(!replacement)throw new Error('Gambar dan simpan kabel pengganti terlebih dahulu.');
  if(gisCableFault_(replacement))throw new Error('Kabel pengganti masih berstatus gangguan.');
  var length=Number(replacement.Panjang_Kabel_M);
  if(!Number.isFinite(length)||length<=0)throw new Error('Panjang kabel pengganti harus lebih dari nol.');
  var capacity=gisInt_(replacement.Kapasitas_Core,'Kapasitas kabel baru',1,1728);
  if(st.matriks.some(function(m){return key(m.Arah_In)===key(replacement.ID_Kabel)||key(m.Arah_Out)===key(replacement.ID_Kabel);}))throw new Error('Kabel pengganti sudah memiliki matriks. Gunakan kabel baru yang belum dialokasikan.');
  var old=[],node=null,a,b,middleRows=[],map={},reverse={};
  if(payload.mode==='kabel'){
    var cable=gisFind_(st.kabel,'ID_Kabel',payload.kabelLama);
    if(!cable)throw new Error('Kabel lama tidak ditemukan.');
    old=[cable];a=cable.Dari_Node;b=cable.Ke_Node;
    var cap=gisInt_(cable.Kapasitas_Core,'Kapasitas kabel lama',1,1728);
    for(var c=1;c<=cap;c++){map[c]=c;reverse[c]=c;}
  }else{
    node=gisFind_(st.nodes,'ID_Node',payload.idNode);
    if(!node)throw new Error('Perangkat perantara tidak ditemukan.');
    if(!/^(CLOSURE \/ SPLICING|ODP|ODC|OTB|TIANG|SLACK|HANDHOLE)$/.test(key(node.Jenis_Node)))throw new Error('Perangkat aktif atau sumber PON tidak dapat dilepas melalui penggantian segmen.');
    var attached=st.kabel.filter(function(k){return key(k.Dari_Node)===key(node.ID_Node)||key(k.Ke_Node)===key(node.ID_Node);});
    var ins=attached.filter(function(k){return key(k.Ke_Node)===key(node.ID_Node);}),outs=attached.filter(function(k){return key(k.Dari_Node)===key(node.ID_Node);});
    if(attached.length!==2||ins.length!==1||outs.length!==1)throw new Error('Perantara harus memiliki tepat satu kabel masuk dan satu kabel keluar. Percabangan harus dimigrasikan terlebih dahulu.');
    if(st.slots.some(function(s){return key(s.Lokasi)===key(node.ID_Node);}))throw new Error('Perantara masih memiliki slot/PON aktif.');
    if(/PLC|FBT|SPLITTER/i.test(gisText_(node.Topologi_Splitter)))throw new Error('Perantara masih memiliki splitter. Migrasikan splitter dan port pelanggan terlebih dahulu.');
    old=[ins[0],outs[0]];a=old[0].Dari_Node;b=old[1].Ke_Node;
    middleRows=st.matriks.filter(function(m){return key(m.ID_Node)===key(node.ID_Node);});
    if(!middleRows.length)throw new Error('Matriks perantara belum dipetakan. Lengkapi sambungan core sebelum melepas perangkat.');
    middleRows.forEach(function(m){
      if(gisRoot_(m)||key(m.Arah_In)!==key(old[0].ID_Kabel)||key(m.Arah_Out)!==key(old[1].ID_Kabel)||!/^(DIRECT SPLICING|LOOPING|OTB|PATCHCORD)/.test(key(gisType_(m)))||/PLC|FBT|SPLITTER|ONT|DROPCORE/.test(key(gisType_(m))))throw new Error('Perantara memiliki splitter, terminasi pelanggan, atau sambungan selain lintasan lurus. Migrasikan koneksinya terlebih dahulu.');
      var ci=gisInt_(m.Core_In,'Core masuk perantara',1,Number(old[0].Kapasitas_Core)),co=gisInt_(m.Core_Out,'Core keluar perantara',1,Number(old[1].Kapasitas_Core));
      if(map[ci]!==undefined||reverse[co]!==undefined)throw new Error('Sambungan core perantara ganda atau bercabang.');
      map[ci]=co;reverse[co]=ci;
    });
  }
  if(key(a)===key(b)||!gisFind_(st.nodes,'ID_Node',a)||!gisFind_(st.nodes,'ID_Node',b))throw new Error('Endpoint penggantian tidak valid.');
  if(key(replacement.Dari_Node)!==key(a)||key(replacement.Ke_Node)!==key(b))throw new Error('Kabel baru harus berarah '+a+' → '+b+'.');
  if(old.some(function(k){return key(k.ID_Kabel)===key(replacement.ID_Kabel);}))throw new Error('Kabel lama dan kabel pengganti harus berbeda.');
  if(old.some(function(k){return capacity<Number(k.Kapasitas_Core);}))throw new Error('Kapasitas kabel pengganti tidak boleh lebih kecil daripada kabel lama, termasuk core cadangan.');
  var oldKeys=old.map(function(k){return key(k.ID_Kabel);});
  st.nodes.forEach(function(n){
    if(node&&key(n.ID_Node)===key(node.ID_Node))return;
    if(!gisText_(n.Spesifikasi_Perangkat))return;
    var spec;try{spec=JSON.parse(n.Spesifikasi_Perangkat);}catch(e){return;}
    if(spec.fields&&oldKeys.indexOf(key(spec.fields.idKabel))>=0)throw new Error('Aset '+n.ID_Node+' masih merujuk kabel lama. Perbarui hubungan aset pendukung terlebih dahulu.');
  });
  var updates=[],drop=[],seed=[];
  st.matriks.forEach(function(m,i){
    if(node&&key(m.ID_Node)===key(node.ID_Node)){drop.push(i);return;}
    var inOld=oldKeys.indexOf(key(m.Arah_In))>=0,outOld=oldKeys.indexOf(key(m.Arah_Out))>=0;
    if(!inOld&&!outOld)return;
    var next=Object.assign({},m);
    if(outOld){
      if(key(m.ID_Node)!==key(a)||key(m.Arah_Out)!==key(old[0].ID_Kabel))throw new Error('Referensi kabel keluar tidak sesuai endpoint: '+m.ID_Node);
      var c=gisInt_(m.Core_Out,'Core keluar hulu',1,Number(old[0].Kapasitas_Core));
      if(map[c]===undefined)throw new Error('Core hulu '+c+' belum memiliki pemetaan di perantara.');
      next.Arah_Out=replacement.ID_Kabel;next.Core_Out=String(c);
    }
    if(inOld){
      if(key(m.ID_Node)!==key(b)||key(m.Arah_In)!==key(old[old.length-1].ID_Kabel))throw new Error('Referensi kabel masuk tidak sesuai endpoint: '+m.ID_Node);
      var c=gisInt_(m.Core_In,'Core masuk hilir',1,Number(old[old.length-1].Kapasitas_Core));
      if(reverse[c]===undefined)throw new Error('Core hilir '+c+' belum memiliki pemetaan di perantara.');
      next.Arah_In=replacement.ID_Kabel;next.Core_In=String(reverse[c]);seed.push(i);
    }
    updates.push({index:i,row:next});
  });
  // Downstream measurements depend on the replaced optical path. Archive, then invalidate only those rows.
  var future=st.matriks.map(function(m){return Object.assign({},m);});updates.forEach(function(u){future[u.index]=u.row;});
  var sourceCores={};future.forEach(function(m,i){if(drop.indexOf(i)>=0||key(m.Arah_Out)!==key(replacement.ID_Kabel))return;var c=gisText_(m.Core_Out);if(sourceCores[c])throw new Error('Core keluar hulu ganda: '+c);sourceCores[c]=true;});
  var affected={},queue=seed.slice(),measured=0;
  while(queue.length){
    var index=queue.shift();if(affected[index])continue;affected[index]=true;
    var row=future[index];if(gisKey_(row.Mode_Redaman)==='UKUR'||gisText_(row.Redaman_Ukur_dBm))measured++;
    var cable=gisFind_(st.kabel,'ID_Kabel',row.Arah_Out);
    if(cable)future.forEach(function(m,i){if(key(m.ID_Node)===key(cable.Ke_Node)&&key(m.Arah_In)===key(cable.ID_Kabel)&&gisText_(m.Core_In)===gisText_(row.Core_Out))queue.push(i);});
  }
  Object.keys(affected).forEach(function(i){var row=future[Number(i)];row.Mode_Redaman='Otomatis';row.Redaman_Ukur_dBm='';row.Redaman_dBm='';row.Redaman_Sebelum_Sinkron='';});
  var reachable={},pending=[b];
  while(pending.length){var id=pending.shift(),nk=key(id);if(reachable[nk])continue;reachable[nk]=true;st.kabel.forEach(function(k){if(key(k.Dari_Node)===nk)pending.push(k.Ke_Node);});}
  var subscribers=st.nodes.filter(function(n){return reachable[key(n.ID_Node)]&&/^(ONT|CPE)$/.test(key(n.Jenis_Node));});
  var summary={mode:payload.mode,dari:a,ke:b,nodeDilepas:node?node.ID_Node:'',jenisNode:node?node.Jenis_Node:'',kabelLama:old.map(function(k){return k.ID_Kabel;}),kabelBaru:replacement.ID_Kabel,kapasitasBaru:capacity,panjangBaru:length,alasan:reason,pemetaan:Object.keys(map).map(function(c){return {coreHulu:Number(c),coreHilir:map[c],coreBaru:Number(c)};}),barisDipindah:updates.length,barisDiarsip:drop.length,pengukuranDiarsip:measured,ontHilir:subscribers.length,contohOnt:subscribers.slice(0,20).map(function(n){return n.ID_Node;}),peringatan:['Nilai ukur jalur terdampak diarsipkan; lakukan pengukuran ulang setelah penggantian.','Jumlah ONT/CPE adalah cakupan hilir pada inventaris fisik, bukan pembacaan gangguan online.']};
  return {summary:summary,future:future.filter(function(_,i){return drop.indexOf(i)<0;}),old:old,node:node,affected:affected};
}
function gisReplacementToken_(revision,summary){return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify([revision,summary])));}
function pratinjauPenggantianSegmenGIS_(payload){
  if(!payload||!payload.revision)throw new Error('Muat ulang peta sebelum membuat pratinjau.');
  var lock=LockService.getScriptLock();lock.waitLock(30000);
  try{var st=gisLoad_(SpreadsheetApp.openById(ID_SPREADSHEET_GIS));gisCheckRevision_(st,payload);var plan=gisReplacementPlan_(st,payload),revision=gisRevision_(st);return {revision:revision,token:gisReplacementToken_(revision,plan.summary),ringkasan:plan.summary};}finally{lock.releaseLock();}
}
function gantiSegmenGIS_(payload,actor){
  if(!payload||!payload.revision||!payload.previewToken||payload.kabelDiuji!==true||payload.konfirmasi!==true)throw new Error('Buat pratinjau terbaru dan konfirmasi kesiapan kabel pengganti.');
  if(!gisText_(actor))throw new Error('Identitas petugas tidak tersedia.');
  var operationId=Utilities.getUuid(),summary;
  var message=gisTransaction_('Penggantian segmen GIS',payload,function(st){
    var plan=gisReplacementPlan_(st,payload);summary=plan.summary;
    if(payload.previewToken!==gisReplacementToken_(gisRevision_(st),summary))throw new Error('Pratinjau tidak sesuai. Periksa ulang rencana sebelum menyimpan.');
    var originalMatrices=st.matriks.map(gisReplacementClean_);
    st.replacementArchive={id:operationId,waktu:new Date().toISOString(),petugas:actor,summary:summary,data:{kabel:plan.old.map(gisReplacementClean_),node:plan.node?gisReplacementClean_(plan.node):null,matriksSebelum:originalMatrices,matriksSesudah:plan.future.map(gisReplacementClean_)}};
    st.matriks=plan.future;
    var keys=plan.old.map(function(k){return gisKey_(k.ID_Kabel);});
    st.kabel=st.kabel.filter(function(k){return keys.indexOf(gisKey_(k.ID_Kabel))<0;});
    if(plan.node)st.nodes=st.nodes.filter(function(n){return gisKey_(n.ID_Node)!==gisKey_(plan.node.ID_Node);});
  },true);
  return {idOperasi:operationId,message:message+'\nAset lama dan matriks tersimpan dalam Riwayat Penggantian.',ringkasan:summary};
}
function gisAppendReplacementArchive_(st){
  var archive=st.replacementArchive,ss=st.tables.nodes.sheet.getParent(),sh=ss.getSheetByName(GIS_REPLACEMENT_ARCHIVE);
  if(!sh){sh=ss.insertSheet(GIS_REPLACEMENT_ARCHIVE);sh.getRange(1,1,1,GIS_REPLACEMENT_HEADERS.length).setValues([GIS_REPLACEMENT_HEADERS]);}
  var headers=sh.getRange(1,1,1,GIS_REPLACEMENT_HEADERS.length).getValues()[0];
  if(JSON.stringify(headers)!==JSON.stringify(GIS_REPLACEMENT_HEADERS))throw new Error('Header Riwayat Penggantian tidak sesuai.');
  var json=JSON.stringify(archive.data),parts=[];for(var i=0;i<json.length;){var end=Math.min(i+40000,json.length);if(end<json.length&&json.charCodeAt(end-1)>=0xD800&&json.charCodeAt(end-1)<=0xDBFF)end--;parts.push(json.slice(i,end));i=end;}
  var s=archive.summary,rows=parts.map(function(part,i){return [archive.id,archive.waktu,archive.petugas,s.mode,s.alasan,s.nodeDilepas,JSON.stringify(s.kabelLama),s.kabelBaru,i+1,parts.length,part].map(function(v){return typeof v==='string'&&/^[=+\-@]/.test(v)?"'"+v:v;});});
  var start=sh.getLastRow()+1;if(start+rows.length-1>sh.getMaxRows())sh.insertRowsAfter(sh.getMaxRows(),start+rows.length-1-sh.getMaxRows());
  st._replacementArchiveRange=sh.getRange(start,1,rows.length,GIS_REPLACEMENT_HEADERS.length);
  st._replacementArchiveRange.setValues(rows);
}
function getRiwayatPenggantianGIS_(){
  var lock=LockService.getScriptLock();lock.waitLock(30000);
  try{var sh=SpreadsheetApp.openById(ID_SPREADSHEET_GIS).getSheetByName(GIS_REPLACEMENT_ARCHIVE);if(!sh||sh.getLastRow()<2)return [];return sh.getRange(2,1,sh.getLastRow()-1,10).getValues().filter(function(r){return Number(r[8])===1;}).slice(-30).reverse().map(function(r){return {id:r[0],waktu:r[1] instanceof Date?r[1].toISOString():String(r[1]),petugas:r[2],mode:r[3],alasan:r[4],node:r[5],kabelLama:r[6],kabelBaru:r[7]};});}finally{lock.releaseLock();}
}

// Move one ODP input group to another PON over a spare fiber; preserve downstream output mapping.
function gisPonTrace_(st,nodeId,input,core){
  var path=[],seen={},id=nodeId,ai=input,ci=String(core),root=null;
  for(var step=0;step<128;step++){
    var key=gisKey_(id)+'#'+gisKey_(ai)+'#'+ci;if(seen[key])throw new Error('Jalur hulu membentuk siklus.');seen[key]=true;
    var cable=gisFind_(st.kabel,'ID_Kabel',ai);
    if(!cable||gisKey_(cable.Ke_Node)!==gisKey_(id))throw new Error('Kabel masuk tidak sesuai endpoint: '+ai);
    path.unshift(cable);
    var drivers=st.matriks.filter(function(m){return gisKey_(m.ID_Node)===gisKey_(cable.Dari_Node)&&gisKey_(m.Arah_Out)===gisKey_(cable.ID_Kabel)&&Number(m.Core_Out)===Number(ci)&&gisAllocated_(m);});
    if(drivers.length!==1)throw new Error('Core hulu belum tersambung atau ambigu: '+cable.Dari_Node+' / '+cable.ID_Kabel+' core '+ci+'. Pulihkan pemetaan lama terlebih dahulu.');
    root=drivers[0];if(gisRoot_(root))return {path:path,root:root};
    id=root.ID_Node;ai=root.Arah_In;ci=gisText_(root.Core_In);
  }
  throw new Error('Jalur hulu terlalu panjang atau sumber OLT belum ditemukan.');
}
function gisPonTransferPlan_(st,payload){
  if(!payload)throw new Error('Isian pengalihan PON tidak tersedia.');
  var node=gisFind_(st.nodes,'ID_Node',payload.idNode),key=gisKey_;
  if(!node||key(node.Jenis_Node)!=='ODP')throw new Error('Pilih ODP peralihan.');
  var oldCore=gisInt_(payload.coreLama,'Core masuk lama',1,1728),groups=[];
  st.matriks.forEach(function(m,i){if(key(m.ID_Node)===key(node.ID_Node)&&key(m.Arah_In)===key(payload.arahIn)&&Number(m.Core_In)===oldCore)groups.push(i);});
  if(!groups.length||!groups.some(function(i){return gisAllocated_(st.matriks[i]);}))throw new Error('Pilih jalur ODP yang sudah dialokasikan.');
  var trace=gisPonTrace_(st,node.ID_Node,payload.arahIn,oldCore),path=trace.path,rootNode=gisFind_(st.nodes,'ID_Node',trace.root.ID_Node);
  var rack=gisInt_(payload.rak,'Rak OLT',1,10000),slot=gisInt_(payload.slot,'Slot OLT',1,10000),pon=gisInt_(payload.pon,'PON baru',1,1728),fiber=gisInt_(payload.coreBypass,'Core bypass',1,1728);
  var reason=gisText_(payload.alasan)||'Pindah sumber PON pada '+gisText_(payload.idNode);
  var selected=st.slots.find(function(s){return key(s.Lokasi)===key(rootNode.ID_Node)&&Number(s.Rak_Shelf)===rack&&Number(s.Nomor_Slot)===slot&&Number(s.PON)===pon;});
  if(!selected)throw new Error('PON tujuan belum terdaftar pada OLT sumber jalur ini.');
  if(/RUSAK|DISABLE|GAMAS|PUTUS/.test(key(selected.Status_Slot)))throw new Error('PON tujuan tercatat belum siap digunakan.');
  var oldRoot=gisRoot_(trace.root);if(Number(oldRoot[1])===rack&&Number(oldRoot[2])===slot&&Number(trace.root.Core_In)===pon)throw new Error('Pilih PON yang berbeda dari sumber lama.');
  path.forEach(function(k,i){
    if(fiber>Number(k.Kapasitas_Core)||!Number.isFinite(Number(k.Kapasitas_Core)))throw new Error('Core bypass melebihi kapasitas '+k.ID_Kabel+'.');
    if(gisCableFault_(k))throw new Error('Kabel bypass masih bermasalah: '+k.ID_Kabel+'.');
    [k.Dari_Node,k.Ke_Node].forEach(function(id){var n=gisFind_(st.nodes,'ID_Node',id);if(!n||gisDeviceFault_(n))throw new Error('Perangkat pada jalur bypass belum siap: '+id);});
    if(i>0){var middle=gisFind_(st.nodes,'ID_Node',k.Dari_Node);if(!/^(ODC|ODP|OTB|CLOSURE \/ SPLICING|TIANG|SLACK|HANDHOLE)$/.test(key(middle.Jenis_Node)))throw new Error('Jalur melewati perangkat aktif yang tidak dapat dibypass: '+middle.ID_Node);}
  });
  var roots=[];st.matriks.forEach(function(m,i){var rt=gisRoot_(m);if(key(m.ID_Node)===key(rootNode.ID_Node)&&rt&&Number(rt[1])===rack&&Number(rt[2])===slot&&Number(m.Core_In)===pon)roots.push(i);});
  if(roots.length>1)throw new Error('PON tujuan memiliki pemetaan ganda.');
  var rootIndex=roots.length?roots[0]:-1,future=st.matriks.map(function(m){return Object.assign({},m);}),allowed={},steps=[],newSource,bypassMeasurements=0;
  if(rootIndex>=0){
    newSource=future[rootIndex];
    if(!gisAllocated_(newSource)||key(newSource.Kondisi_Core)==='RUSAK'||key(newSource.Arah_Out)!==key(path[0].ID_Kabel)||Number(newSource.Core_Out)!==fiber)throw new Error('PON tujuan sudah dipetakan ke kabel/core lain atau belum aktif. Pilih PON lain atau pulihkan konfigurasi sumber.');
    newSource.Mode_Redaman=key(newSource.Mode_Redaman)==='UKUR'?'Ukur':'Otomatis';
    // Same legacy-source normalization used by gisRecalculate_: old source setpoints lived in Redaman_dBm.
    if(gisDb_(newSource.Tx_Sumber_dBm)===null&&gisDb_(newSource.Redaman_dBm)!==null)newSource.Tx_Sumber_dBm=gisText_(newSource.Redaman_dBm);
    var currentPower=newSource.Mode_Redaman==='Ukur'?newSource.Redaman_Ukur_dBm:newSource.Tx_Sumber_dBm;
    if(gisDb_(currentPower)===null)throw new Error('Daya PON tujuan belum valid. Isi daya sumber PON terlebih dahulu.');
    allowed[rootIndex]=true;
  }else{
    var otb=gisText_(payload.otb),port=gisInt_(payload.portOtb,'Port OTB',1,1728),tx=gisDb_(payload.tx),parts=gisText_(rootNode.Topologi_Splitter).split(',').map(function(s){return s.trim();});
    if(parts.indexOf(otb)<0||/PLC|FBT|LOOPING|DIRECT/i.test(otb))throw new Error('Pilih OTB yang terpasang pada OLT sumber.');
    var cap=otb.match(/\((\d+)\s*C\)/i),otbNode=st.nodes.find(function(n){return /OTB/.test(key(n.Jenis_Node))&&(gisText_(n.ID_Node)===otb||n.ID_Node+' ('+n.Nama_Lokasi+')'===otb);});
    var capacity=cap?Number(cap[1]):Number(otbNode&&otbNode.Kapasitas_Port);
    if(!Number.isFinite(capacity)||port>capacity)throw new Error('Port OTB di luar kapasitas yang tercatat.');
    if(st.matriks.some(function(m){return key(m.ID_Node)===key(rootNode.ID_Node)&&key(gisType_(m))===key(otb)&&Number(gisPort_(m))===port;}))throw new Error('Port OTB tujuan sudah dipakai.');
    if(tx===null)throw new Error('Isi daya keluar OTB PON baru dalam dBm.');
    newSource={ID_Node:rootNode.ID_Node,Arah_In:'OLT Rak '+rack+'/Slot '+slot+' ('+(gisText_(selected.Tipe_Board)||'GPON')+')',Core_In:String(pon),Tipe_Sambungan:otb+' | Port: '+port,Arah_Out:path[0].ID_Kabel,Core_Out:String(fiber),Tx_Sumber_dBm:String(tx),Redaman_dBm:String(tx),Status_Core:'Aktif',Kondisi_Core:'Baik',Mode_Redaman:'Otomatis',Keterangan:'Sumber pengalihan PON ke '+node.ID_Node};
    future.push(newSource);
  }
  // Reuse only an exact straight-through spare-fiber mapping; any other reference is a conflict.
  for(var i=1;i<path.length;i++){
    var incoming=path[i-1],outgoing=path[i],matches=[];
    st.matriks.forEach(function(m,index){if(key(m.ID_Node)===key(outgoing.Dari_Node)&&key(m.Arah_In)===key(incoming.ID_Kabel)&&Number(m.Core_In)===fiber&&key(m.Arah_Out)===key(outgoing.ID_Kabel)&&Number(m.Core_Out)===fiber&&/^(DIRECT SPLICING|LOOPING)/.test(key(gisType_(m)))&&!/FBT|PLC/.test(key(gisType_(m))))matches.push(index);});
    if(matches.length>1)throw new Error('Pemetaan bypass ganda pada '+outgoing.Dari_Node+'.');
    if(matches.length){var idx=matches[0],reuse=future[idx];if(key(reuse.Kondisi_Core)==='RUSAK'||key(reuse.Status_Core)==='RUSAK')throw new Error('Core bypass tercatat rusak pada '+reuse.ID_Node);allowed[idx]=true;reuse.Status_Core='Aktif';if(reuse.Mode_Redaman==='Ukur'||gisText_(reuse.Redaman_Ukur_dBm))bypassMeasurements++;reuse.Mode_Redaman='Otomatis';reuse.Redaman_Ukur_dBm='';reuse.Redaman_dBm='';reuse.Redaman_Sebelum_Sinkron='';}
    else future.push({ID_Node:outgoing.Dari_Node,Arah_In:incoming.ID_Kabel,Core_In:String(fiber),Tipe_Sambungan:'Direct Splicing (Lurus) | Port: '+fiber,Arah_Out:outgoing.ID_Kabel,Core_Out:String(fiber),Status_Core:'Aktif',Kondisi_Core:'Baik',Mode_Redaman:'Otomatis',Keterangan:'Bypass sumber PON ke '+node.ID_Node});
  }
  path.forEach(function(k){st.matriks.forEach(function(m,index){if((key(m.Arah_In)===key(k.ID_Kabel)&&Number(m.Core_In)===fiber||key(m.Arah_Out)===key(k.ID_Kabel)&&Number(m.Core_Out)===fiber)&&!allowed[index])throw new Error('Core '+fiber+' sudah dipakai / dicadangkan pada '+k.ID_Kabel+' di '+m.ID_Node+'. Pilih core cadangan lain.');});steps.push({kabel:k.ID_Kabel,dari:k.Dari_Node,ke:k.Ke_Node,core:fiber});});
  groups.forEach(function(index){future[index].Core_In=String(fiber);});
  var affected={},queue=groups.slice(),measurements=bypassMeasurements;
  while(queue.length){var index=queue.shift();if(affected[index])continue;affected[index]=true;var row=future[index];
    if(row.Mode_Redaman==='Ukur'||gisText_(row.Redaman_Ukur_dBm))measurements++;
    var k=gisFind_(st.kabel,'ID_Kabel',row.Arah_Out);
    if(k)future.forEach(function(next,j){if(key(next.ID_Node)===key(k.Ke_Node)&&key(next.Arah_In)===key(k.ID_Kabel)&&Number(next.Core_In)===Number(row.Core_Out))queue.push(j);});
    else if(/DROPCORE/.test(key(row.Arah_Out))&&gisAllocated_(row))future.forEach(function(next,j){
      var drop=gisFind_(st.kabel,'ID_Kabel',next.Arah_In),receiver=gisFind_(st.nodes,'ID_Node',next.ID_Node);
      if(!drop||!receiver||!/^(ONT|CPE)$/.test(key(receiver.Jenis_Node))||key(drop.Dari_Node)!==key(row.ID_Node)||key(drop.Ke_Node)!==key(next.ID_Node)||Number(next.Core_In)!==Number(row.Core_Out))return;
      var candidates=future.filter(function(m){return key(m.ID_Node)===key(row.ID_Node)&&/DROPCORE/.test(key(m.Arah_Out))&&Number(m.Core_Out)===Number(next.Core_In)&&gisAllocated_(m);});
      if(candidates.length>1)candidates=candidates.filter(function(m){return key(m.Keterangan).indexOf(key(receiver.ID_Node))>=0||key(receiver.Nama_Lokasi)&&key(m.Keterangan).indexOf(key(receiver.Nama_Lokasi))>=0;});
      if(candidates.length===1&&candidates[0]===row)queue.push(j);
    });
  }
  Object.keys(affected).forEach(function(i){var row=future[Number(i)];row.Mode_Redaman='Otomatis';row.Redaman_Ukur_dBm='';row.Redaman_dBm='';row.Redaman_Sebelum_Sinkron='';});
  var check=JSON.parse(JSON.stringify({nodes:st.nodes,kabel:st.kabel,slots:st.slots,matriks:future,warnings:[]}));gisRecalculate_(check);
  Object.keys(affected).forEach(function(index){var m=check.matriks[Number(index)];if(m.Status_Sinkronisasi!=='Terhubung')throw new Error('Hasil pengalihan belum tersambung: '+m.ID_Node+' — '+m.Status_Sinkronisasi);});
  var unchangedOutputs=groups.map(function(index){var m=st.matriks[index];return {tipe:gisType_(m),port:gisPort_(m),kabel:m.Arah_Out,core:m.Core_Out,status:m.Status_Core};});
  var targetAfter=check.matriks[groups[0]],downstream={};Object.keys(affected).forEach(function(i){downstream[future[Number(i)].ID_Node]=true;});
  var summary={mode:'pindah-pon',alasan:reason,nodeDilepas:'',kabelLama:path.map(function(k){return k.ID_Kabel;}),kabelBaru:'',node:node.ID_Node,sumberLama:trace.root.ID_Node+' / '+trace.root.Arah_In+' / PON '+trace.root.Core_In,sumberBaru:newSource.ID_Node+' / '+newSource.Arah_In+' / PON '+newSource.Core_In,coreMasukLama:oldCore,coreBypass:fiber,buatSumber:rootIndex<0,dayaSumber:newSource.Mode_Redaman==='Ukur'?newSource.Redaman_Ukur_dBm:newSource.Tx_Sumber_dBm,otb:gisType_(newSource),portOtb:gisPort_(newSource),jalur:steps,keluarTetap:unchangedOutputs,barisOdp:groups.length,nodeHilir:Object.keys(downstream),barisHilir:Object.keys(affected).length,pengukuranDiarsip:measurements,dayaMasukOdp:targetAfter._inputDb===undefined?gisText_(check.nodes.find(function(n){return n.ID_Node===node.ID_Node;}).Redaman_In):targetAfter._inputDb};
  return {summary:summary,future:future};
}
function gisPonTransferToken_(revision,plan){return gisReplacementToken_(revision,{summary:plan.summary,future:plan.future.map(gisReplacementClean_)});}
function pratinjauPindahPonGIS_(payload){
  if(!payload||!payload.revision)throw new Error('Muat ulang peta sebelum membuat pratinjau.');
  var lock=LockService.getScriptLock();lock.waitLock(30000);
  try{var st=gisLoad_(SpreadsheetApp.openById(ID_SPREADSHEET_GIS));gisCheckRevision_(st,payload);var plan=gisPonTransferPlan_(st,payload),revision=gisRevision_(st);return {revision:revision,token:gisPonTransferToken_(revision,plan),ringkasan:plan.summary};}finally{lock.releaseLock();}
}
function pindahPonGIS_(payload,actor){
  if(!payload||!payload.revision||!payload.previewToken||payload.konfirmasi!==true||payload.jalurDiuji!==true||!gisText_(actor))throw new Error('Buat pratinjau dan konfirmasi kesiapan jalur bypass terlebih dahulu.');
  var id=Utilities.getUuid(),summary;
  var message=gisTransaction_('Pindah sumber PON',payload,function(st){var plan=gisPonTransferPlan_(st,payload);summary=plan.summary;
    if(payload.previewToken!==gisPonTransferToken_(gisRevision_(st),plan))throw new Error('Pratinjau berubah. Periksa ulang sebelum menerapkan.');
    st.replacementArchive={id:id,waktu:new Date().toISOString(),petugas:actor,summary:summary,data:{jenis:'pindah-pon',ringkasan:summary,matriksSebelum:st.matriks.map(gisReplacementClean_),matriksSesudah:plan.future.map(gisReplacementClean_)}};
    st.matriks=plan.future;
  },true);
  return {idOperasi:id,message:message,ringkasan:summary};
}

// Store optical decimals as typed numbers, never locale-parsed numeric strings.
function gisOpticalField_(h){return /^(Redaman_(In|Out|SFP|dBm|Ukur_dBm|Sebelum_Sinkron)|Tx_(Sumber|ONT)_dBm|RX_(Min|Max|OLT_Min|OLT_Max)_dBm|Alpha_(Down|Up)_dB_km|Loss_Upstream_dB)$/.test(h);}
function gisOpticalStoredNumber_(v){if(v instanceof Date)return null;if(typeof v==='number')return Number.isFinite(v)?v:null;var s=gisText_(v).replace(/,/g,'.').replace(/\s*dBm\s*$/i,'');return /^[+-]?\d+(\.\d+)?$/.test(s)&&Number.isFinite(Number(s))?Number(s):null;}
function gisOpticalUnverified_(date){return 'PERLU VERIFIKASI: nilai lama terbaca tanggal '+Utilities.formatDate(date,'Asia/Jakarta','yyyy-MM-dd')+'; bukan nilai dBm';}
function gisOpticalFormat_(h){return /^(Alpha_|Loss_)/.test(h)?'0.0########':'+0.0########;-0.0########;0.0########';}
function gisOpticalRepairKey_(headers,row){return ['ID_Node','Arah_In','Core_In','Tipe_Sambungan','Arah_Out','Core_Out'].map(function(h){var i=headers.indexOf(h);return i<0?'':gisKey_(row[i]);}).join('\u001f');}
function gisOpticalRepairPlan_(ss,st){
  var t=st.tables.matriks,h=t.headers.indexOf('Redaman_Sebelum_Sinkron'),bad=[];
  t.raw.slice(1).forEach(function(row,i){if(row[h] instanceof Date){if(t.formulas[i+1]&&t.formulas[i+1][h])throw new Error('M'+(i+2)+' berisi rumus tanggal. Periksa rumus sebelum memulihkan.');bad.push({row:i+2,key:gisOpticalRepairKey_(t.headers,row),date:row[h],candidates:{},sources:{}});}});
  if(bad.length)ss.getSheets().filter(function(sh){return /^BKP_.*_matriks$/.test(sh.getName());}).forEach(function(sh){var raw=sh.getDataRange().getValues(),headers=raw[0].map(gisText_),j=headers.indexOf('Redaman_Sebelum_Sinkron');if(j<0)return;raw.slice(1).forEach(function(row){var key=gisOpticalRepairKey_(headers,row),n=gisOpticalStoredNumber_(row[j]);if(n===null)return;bad.filter(function(b){return b.key===key;}).forEach(function(b){b.candidates[String(n)]=n;b.sources[String(n)]=sh.getName();});});});
  return bad.map(function(b){var keys=Object.keys(b.candidates);return {row:b.row,key:b.key,original:Utilities.formatDate(b.date,'Asia/Jakarta','yyyy-MM-dd'),value:keys.length===1?b.candidates[keys[0]]:gisOpticalUnverified_(b.date),recovered:keys.length===1,source:keys.length===1?b.sources[keys[0]]:'Tidak ada nilai historis yang tunggal; tanggal asli dipertahankan sebagai catatan teks.'};});
}
function auditPenyimpananOptikGIS_(){var lock=LockService.getScriptLock();lock.waitLock(30000);try{var ss=SpreadsheetApp.openById(ID_SPREADSHEET_GIS),st=gisLoad_(ss),plan=gisOpticalRepairPlan_(ss,st);Logger.log(JSON.stringify({selTanggal:plan.length,rencana:plan}));return plan;}finally{lock.releaseLock();}}
function perbaikiPenyimpananOptikGIS_(){
  var lock=LockService.getScriptLock();lock.waitLock(30000);try{
    var ss=SpreadsheetApp.openById(ID_SPREADSHEET_GIS),st=gisLoad_(ss),plan=gisOpticalRepairPlan_(ss,st);
    // Validate everything before changing any format or value.
    Object.keys(GIS_SCHEMA).forEach(function(k){st[k].forEach(function(r){st.tables[k].headers.forEach(function(h){if(h)gisCell_(r,h);});});});
    var stamp=Utilities.formatDate(new Date(),'Asia/Jakarta','yyyyMMdd_HHmmss')+'_'+Utilities.getUuid().slice(0,8);Object.keys(GIS_SCHEMA).forEach(function(k){st.tables[k].sheet.copyTo(ss).setName('BKP_'+stamp+'_'+k);});
    plan.forEach(function(p){var obj=st.matriks.find(function(r){return gisOpticalRepairKey_(st.tables.matriks.headers,st.tables.matriks.headers.map(function(h){return r[h];}))===p.key&&r.Redaman_Sebelum_Sinkron instanceof Date;});if(!obj)throw new Error('Baris pemulihan tidak ditemukan.');obj.Redaman_Sebelum_Sinkron=p.value;});
    // No topology recalculation or source/PON changes in this storage migration.
    gisCommit_(st);var report={status:'Selesai',cadangan:'BKP_'+stamp,selTanggal:plan.length,dipulihkan:plan.filter(function(p){return p.recovered;}).length,perluVerifikasi:plan.filter(function(p){return !p.recovered;}).length,rencana:plan};Logger.log(JSON.stringify(report));return report;
  }finally{lock.releaseLock();}
}

// Stable physical-table order. Connectivity is always identified by IDs, not rows.
function gisOrderNatural_(a,b){
 a=gisKey_(a);b=gisKey_(b);var aa=a.match(/\d+|\D+/g)||[],bb=b.match(/\d+|\D+/g)||[];
 for(var i=0;i<Math.min(aa.length,bb.length);i++){var x=aa[i],y=bb[i];if(x===y)continue;if(/^\d+$/.test(x)&&/^\d+$/.test(y)){var nx=x.replace(/^0+(?=\d)/,''),ny=y.replace(/^0+(?=\d)/,'');if(nx.length!==ny.length)return nx.length-ny.length;if(nx!==ny)return nx<ny?-1:1;}else return x<y?-1:1;}
 if(aa.length!==bb.length)return aa.length-bb.length;return a===b?0:a<b?-1:1;
}
function gisOrderPlan_(st){
 var nodes=(st.nodes||[]).slice(),byId=Object.create(null),adj=Object.create(null),depth=Object.create(null),queue=[];
 nodes.forEach(function(n){var id=gisKey_(n.ID_Node);byId[id]=n;adj[id]=[];});
 (st.kabel||[]).forEach(function(k){var a=gisKey_(k.Dari_Node),b=gisKey_(k.Ke_Node);if(byId[a]&&byId[b])adj[a].push(b);});
 nodes.filter(function(n){return gisSentral_(n.Jenis_Node);}).sort(function(a,b){return gisOrderNatural_(a.ID_Node,b.ID_Node);}).forEach(function(n){var id=gisKey_(n.ID_Node);depth[id]=0;queue.push(id);});
 for(var q=0;q<queue.length;q++){var id=queue[q];adj[id].slice().sort(gisOrderNatural_).forEach(function(next){if(depth[next]===undefined){depth[next]=depth[id]+1;queue.push(next);}});}
 function terminal(id){return /^(ONT|CPE)(\b|\s|\/)/.test(gisKey_(byId[gisKey_(id)]&&byId[gisKey_(id)].Jenis_Node))?1:0;}
 nodes.sort(function(a,b){var ka=gisKey_(a.ID_Node),kb=gisKey_(b.ID_Node);return terminal(ka)-terminal(kb)||(depth[ka]===undefined?1e9:depth[ka])-(depth[kb]===undefined?1e9:depth[kb])||gisOrderNatural_(ka,kb);});
 var rank=Object.create(null);nodes.forEach(function(n,i){rank[gisKey_(n.ID_Node)]=i;});
 function nr(id){var k=gisKey_(id);return rank[k]===undefined?1e9:rank[k];}
 function nodeCompare(a,b){return nr(a)-nr(b)||gisOrderNatural_(a,b);}
 function num(v){return /^\d+$/.test(gisText_(v))?Number(v):1e9;}
 function coreCompare(a,b){return num(a)-num(b)||gisOrderNatural_(a,b);}
 function component(m){return /PLC/i.test(m.Tipe_Sambungan||'')?1:0;}
 function stable(rows,cmp){return (rows||[]).map(function(r,i){return {r:r,i:i};}).sort(function(a,b){return cmp(a.r,b.r)||a.i-b.i;}).map(function(e){return e.r;});}
 var sorted={
  nodes:nodes,
  slots:stable(st.slots,function(a,b){return nodeCompare(a.Lokasi,b.Lokasi)||coreCompare(a.Rak_Shelf,b.Rak_Shelf)||coreCompare(a.Nomor_Slot,b.Nomor_Slot)||coreCompare(a.PON,b.PON)||gisOrderNatural_(a.ID_Node_Induk,b.ID_Node_Induk);}),
  kabel:stable(st.kabel,function(a,b){return terminal(a.Ke_Node)-terminal(b.Ke_Node)||nodeCompare(a.Dari_Node,b.Dari_Node)||nodeCompare(a.Ke_Node,b.Ke_Node)||gisOrderNatural_(a.ID_Kabel,b.ID_Kabel);}),
  matriks:stable(st.matriks,function(a,b){var ar=gisRoot_(a),br=gisRoot_(b),ak=gisFind_(st.kabel||[],'ID_Kabel',a.Arah_In),bk=gisFind_(st.kabel||[],'ID_Kabel',b.Arah_In);return nodeCompare(a.ID_Node,b.ID_Node)||(ar?0:1)-(br?0:1)||(ar&&br?(coreCompare(ar[1],br[1])||coreCompare(ar[2],br[2])):0)||nodeCompare(ak&&ak.Dari_Node,bk&&bk.Dari_Node)||gisOrderNatural_(a.Arah_In,b.Arah_In)||coreCompare(a.Core_In,b.Core_In)||component(a)-component(b)||gisOrderNatural_(gisType_(a),gisType_(b))||coreCompare(gisPort_(a),gisPort_(b))||gisOrderNatural_(a.Arah_Out,b.Arah_Out)||coreCompare(a.Core_Out,b.Core_Out);})
 };
 var moved={},permuted={};Object.keys(GIS_SCHEMA).forEach(function(k){var rows=sorted[k]||[];moved[k]=rows.filter(function(r,i){return r._sheetRow!==i+2;}).length;permuted[k]=rows.some(function(r,i){return r!==(st[k]||[])[i];});});
 return {rows:sorted,moved:moved,permuted:permuted,nodeOrder:nodes.map(function(n){return n.ID_Node;})};
}
function gisSortForCommit_(st){
 var plan=gisOrderPlan_(st),moves=Object.keys(GIS_SCHEMA).some(function(k){return plan.moved[k]>0;}),formulas=[];
 if(moves)Object.keys(GIS_SCHEMA).forEach(function(k){var t=st.tables&&st.tables[k];(t&&t.formulas||[]).forEach(function(row,i){row.forEach(function(f,j){if(f)formulas.push((t.sheet&&t.sheet.getName?t.sheet.getName():k)+' baris '+(i+1)+' kolom '+(j+1));});});});
 if(moves&&!formulas.length){var table=st.tables&&st.tables[Object.keys(GIS_SCHEMA)[0]],sheet=table&&table.sheet;if(sheet&&sheet.getParent){var names=Object.keys(GIS_SCHEMA).map(function(k){return GIS_SCHEMA[k][0];});sheet.getParent().getSheets().forEach(function(sh){var name=sh.getName();if(names.indexOf(name)>=0||/^BKP_/.test(name))return;sh.getDataRange().getFormulas().forEach(function(row,i){row.forEach(function(f,j){if(f&&names.some(function(n){return String(f).toUpperCase().indexOf(n.toUpperCase())>=0;}))formulas.push(name+' baris '+(i+1)+' kolom '+(j+1));});});});}}
 // Never relocate a formula as literal A1 text; that could silently change its meaning.
 if(formulas.length)throw Error('Pengurutan dihentikan sebelum menulis: ada formula pada tabel GIS ('+formulas.slice(0,3).join('; ')+'). Formula berbasis posisi baris perlu disesuaikan sebelum baris dipindahkan.');
 Object.keys(GIS_SCHEMA).forEach(function(k){st[k]=plan.rows[k];});return plan;
}

// Normal-open cross-connects are stored separately from optical matrix rows.
function gisMvRead_(n){var s=gisText_(n.Manuver_JSON);if(!s)return [];var a;try{a=JSON.parse(s);}catch(e){throw Error('Data manuver rusak: '+n.ID_Node);}if(!Array.isArray(a)||a.length>128)throw Error('Data manuver tidak valid.');return a;}
function gisMvPort_(n,k,c){return JSON.stringify([gisKey_(n),gisKey_(k),Number(c)]);}
function gisMvEntries_(s){var a=[];s.nodes.forEach(function(n){gisMvRead_(n).forEach(function(e){if(e.status!=='Diarsipkan')a.push({node:n,entry:e});});});return a;}
function gisMvEnds_(s,n,e){if(!/^(Terbuka|Tersambung)$/.test(e.status)||!gisText_(e.id))throw Error('Status / ID manuver tidak valid.');if(/ONT|CPE|ROUTER|SWITCH|ACCESS POINT|DATA CENTER|POP|OLT/.test(gisKey_(n.Jenis_Node)))throw Error('Gunakan ODC, OTB, ODP atau closure sebagai titik manuver.');var a=['A','B'].map(function(side){var k=gisFind_(s.kabel,'ID_Kabel',e['kabel'+side]);if(!k||[gisKey_(k.Dari_Node),gisKey_(k.Ke_Node)].indexOf(gisKey_(n.ID_Node))<0)throw Error('Kabel sisi '+side+' tidak bertemu di '+n.ID_Node+'. Arsipkan manuver sebelum menghapus kabel / mengganti endpoint.');var c=gisInt_(e['core'+side],'Core '+side,1,Number(k.Kapasitas_Core));return {cable:k,core:c,port:gisMvPort_(n.ID_Node,k.ID_Kabel,c)};});if(gisKey_(a[0].cable.ID_Kabel)===gisKey_(a[1].cable.ID_Kabel))throw Error('Pilih dua kabel berbeda.');return a;}
function gisMvGraph_(s){
 var adj=Object.create(null),parent=Object.create(null),roots=[],fiber={},occupied={},entries=gisMvEntries_(s),closed=[];
 function ensure(p){if(!adj[p]){adj[p]=[];parent[p]=p;}}
 function find(p){ensure(p);if(parent[p]!==p)parent[p]=find(parent[p]);return parent[p];}
 function edge(a,b,m,reverse){ensure(a);ensure(b);adj[a].push(Object.assign({to:b},m));if(reverse)adj[b].push(Object.assign({to:a},m));var x=find(a),y=find(b);if(x!==y)parent[x]=y;}
 function port(n,id,c){var k=gisFind_(s.kabel,'ID_Kabel',id);if(!k||[gisKey_(k.Dari_Node),gisKey_(k.Ke_Node)].indexOf(gisKey_(n))<0||!Number.isInteger(Number(c))||Number(c)<1||Number(c)>Number(k.Kapasitas_Core))return null;var p=gisMvPort_(n,k.ID_Kabel,c),f=gisKey_(k.ID_Kabel)+'#'+Number(c);if(!fiber[f]){fiber[f]=true;edge(gisMvPort_(k.Dari_Node,k.ID_Kabel,c),gisMvPort_(k.Ke_Node,k.ID_Kabel,c),{length:Number(k.Panjang_Kabel_M)||0,loss:0,up:0,blocked:gisCableFault_(k),label:k.ID_Kabel+' C'+c},true);}return p;}
 s.matriks.forEach(function(m){var a=port(m.ID_Node,m.Arah_In,m.Core_In),b=port(m.ID_Node,m.Arah_Out,m.Core_Out);if(a)occupied[a]=true;if(b)occupied[b]=true;if(!gisAllocated_(m))return;var rt=gisRoot_(m);if(rt&&b){roots.push({port:b,row:m,key:JSON.stringify([gisKey_(m.ID_Node),rt[1],rt[2],Number(m.Core_In)])});return;}if(a&&b){var n=gisFind_(s.nodes,'ID_Node',m.ID_Node),loss=hitungLossTitikGIS_(gisType_(m),0,n.Jenis_Node),up=gisText_(m.Loss_Upstream_dB)?gisDb_(m.Loss_Upstream_dB):loss;if(!Number.isFinite(loss)||loss<0||up===null||up<0)throw Error('Loss komponen tidak valid: '+m.ID_Node);edge(a,b,{length:0,loss:loss,up:up,blocked:gisDeviceFault_(n)||gisKey_(m.Kondisi_Core)==='RUSAK',label:m.ID_Node+' / '+gisType_(m),row:m},!/FBT|PLC|SPLITTER/i.test(gisType_(m)));}});
 var ids={},pairs={};entries.forEach(function(r){var ends=gisMvEnds_(s,r.node,r.entry),id=gisKey_(r.node.ID_Node)+'#'+r.entry.id,signature=ends.map(function(x){return x.port;}).sort().join('|');if(ids[id]||pairs[signature])throw Error('ID / pasangan core manuver ganda.');ids[id]=true;pairs[signature]=true;ends.forEach(function(x){port(r.node.ID_Node,x.cable.ID_Kabel,x.core);});if(r.entry.status==='Tersambung')closed.push({node:r.node,entry:r.entry,ends:ends});});
 var used={};closed.forEach(function(r){r.ends.forEach(function(x){if(occupied[x.port]||used[x.port])throw Error('Core masih memiliki sambungan di '+r.node.ID_Node+': '+x.cable.ID_Kabel+' C'+x.core+'. Lepas sambungan lama terlebih dahulu.');used[x.port]=true;});if(find(r.ends[0].port)===find(r.ends[1].port))throw Error('Sambungan manuver membentuk loop optik. Pertahankan titik terbuka.');edge(r.ends[0].port,r.ends[1].port,{length:0,loss:.2,up:.2,blocked:gisDeviceFault_(r.node),label:'MANUVER '+r.node.ID_Node+' ['+r.entry.id+']'},true);});
 var components={};roots.forEach(function(r){var k=find(r.port),set=components[k]||(components[k]={});set[r.key]=true;});closed.forEach(function(r){if(Object.keys(components[find(r.ends[0].port)]||{}).length>1)throw Error('Dua sumber PON akan tergabung. Putuskan pemetaan sumber lama dan verifikasi patching lapangan sebelum menyambungkan manuver.');});var active={};closed.forEach(function(r){active[find(r.ends[0].port)]=true;});return {adj:adj,roots:roots,closed:closed,find:find,used:used,entries:entries,active:active};
}
function gisMvResolve_(s,g,node,cable,core,exclude){
 if(!g||!g.closed.length||!g.active[g.find(gisMvPort_(node,cable,core))])return null;
 if(!g.signals){g.signals=Object.create(null);g.roots.forEach(function(source){var m=source.row,n=gisFind_(s.nodes,'ID_Node',m.ID_Node),rt=gisRoot_(m),slot=s.slots.find(function(x){return gisKey_(x.Lokasi)===gisKey_(m.ID_Node)&&String(x.Rak_Shelf)===rt[1]&&String(x.Nomor_Slot)===rt[2]&&Number(x.PON)===Number(m.Core_In);}),tx=gisDb_(m.Mode_Redaman==='Ukur'?m.Redaman_Ukur_dBm:(gisText_(m.Tx_Sumber_dBm)||m.Redaman_dBm)),ad=gisOpticalNumber_(n,'Alpha_Down_dB_km',.35),au=gisOpticalNumber_(n,'Alpha_Up_dB_km',.35),lu=gisText_(m.Loss_Upstream_dB)?gisDb_(m.Loss_Upstream_dB):.4;if(!slot||tx===null||ad===null||au===null||ad<0||au<0||lu===null||lu<0||gisDeviceFault_(n)||gisKey_(m.Kondisi_Core)==='RUSAK')return;var root={node:n.ID_Node,pon:ringkasLabelPon_(m.Arah_In,m.Core_In),tx:tx+.4,alphaDown:ad,alphaUp:au},seen={},q=[{port:source.port,value:tx,input:tx+.4,root:root,lossDown:.4,lossUp:lu,pathRows:[],trace:'ROOT: '+n.ID_Node+' ['+root.pon+']'}];while(q.length){var v=q.shift();if(seen[v.port])continue;seen[v.port]=true;if(g.signals[v.port]&&g.signals[v.port].rootKey!==source.key){g.signals[v.port]={error:'Sumber PON ambigu'};continue;}g.signals[v.port]=Object.assign({rootKey:source.key},v);(g.adj[v.port]||[]).forEach(function(e){if(e.blocked||seen[e.to])return;var d=e.loss+e.length*ad/1000,u=e.up+e.length*au/1000,next={port:e.to,value:v.value-d,input:v.value-d,root:root,lossDown:v.lossDown+d,lossUp:v.lossUp+u,pathRows:v.pathRows.concat(e.row?[e.row._index]:[]),trace:v.trace+' ➔ '+e.label};if(e.row&&e.row.Mode_Redaman==='Ukur'){var measured=gisDb_(e.row.Redaman_Ukur_dBm);if(measured===null)return;next.value=measured;}q.push(next);});}});}
 var r=g.signals[gisMvPort_(node,cable,core)];return r&&!r.error&&(exclude===undefined||r.pathRows.indexOf(exclude)<0)?r:null;
}
function gisMvPlan_(s,p){
 if(!p||!p.idNode||!['buat','sambung','buka','arsip'].includes(p.action))throw Error('Tindakan manuver tidak valid.');var sim=gisVeCloneState_(s),n=gisFind_(sim.nodes,'ID_Node',p.idNode);if(!n)throw Error('Titik manuver tidak ditemukan.');var list=gisMvRead_(n),e;
 if(p.action==='buat'){if(list.length>=128||list.filter(function(x){return x.status!=='Diarsipkan';}).length>=64)throw Error('Kapasitas pasangan manuver penuh.');e={id:gisText_(p.id),kabelA:gisText_(p.kabelA),coreA:String(gisInt_(p.coreA,'Core A',1,1728)),kabelB:gisText_(p.kabelB),coreB:String(gisInt_(p.coreB,'Core B',1,1728)),status:'Terbuka'};if(!/^[a-zA-Z0-9_-]{8,80}$/.test(e.id)||list.some(function(x){return x.id===e.id;}))throw Error('ID rencana tidak valid / sudah digunakan.');list.push(e);}
 else{e=list.find(function(x){return x.id===p.id;});if(!e||e.status==='Diarsipkan')throw Error('Rencana manuver tidak tersedia.');if(p.action==='arsip'){if(e.status!=='Terbuka')throw Error('Buka sambungan sebelum mengarsipkan.');}else if(e.status!==(p.action==='sambung'?'Terbuka':'Tersambung'))throw Error('Status sambungan telah berubah.');e.status=p.action==='sambung'?'Tersambung':p.action==='buka'?'Terbuka':'Diarsipkan';}
 if(e.status!=='Diarsipkan')gisMvEnds_(sim,n,e);if(p.action==='buat'&&s.matriks.some(function(m){return gisKey_(m.ID_Node)===gisKey_(n.ID_Node)&&gisAllocated_(m)&&((gisKey_(m.Arah_In)===gisKey_(e.kabelA)&&Number(m.Core_In)===Number(e.coreA)&&gisKey_(m.Arah_Out)===gisKey_(e.kabelB)&&Number(m.Core_Out)===Number(e.coreB))||(gisKey_(m.Arah_In)===gisKey_(e.kabelB)&&Number(m.Core_In)===Number(e.coreB)&&gisKey_(m.Arah_Out)===gisKey_(e.kabelA)&&Number(m.Core_Out)===Number(e.coreA)));}))throw Error('Pasangan core ini sudah tersambung pada matriks. Pilih pasangan cadangan yang masih terbuka.');var before=gisMvGraph_(s),isolated=null;if(p.isolateSource){if(p.action!=='sambung'||typeof p.isolateSource!=='string'||p.isolateSource.length>2000)throw Error('Sumber yang dilepas tidak valid.');var key;try{key=JSON.parse(p.isolateSource);}catch(err){throw Error('Identitas sumber tidak valid.');}if(!Array.isArray(key)||key.length!==3)throw Error('Identitas sumber tidak valid.');var root=s.matriks.find(function(m){return gisKey_(m.ID_Node)===gisKey_(key[0])&&gisKey_(m.Arah_In)===gisKey_(key[1])&&Number(m.Core_In)===Number(key[2])&&gisRoot_(m)&&gisAllocated_(m);});if(!root)throw Error('Sumber yang akan dilepas sudah berubah.');var sourcePort=gisMvPort_(root.ID_Node,root.Arah_Out,root.Core_Out),ends=gisMvEnds_(sim,n,e);if(!ends.some(function(x){return before.find(x.port)===before.find(sourcePort);}))throw Error('Sumber yang dipilih tidak terhubung ke pasangan manuver ini.');var target=sim.matriks.find(function(m){return gisKey_(m.ID_Node)===gisKey_(root.ID_Node)&&gisKey_(m.Arah_In)===gisKey_(root.Arah_In)&&Number(m.Core_In)===Number(root.Core_In);});target.Status_Core='Idle';isolated={node:root.ID_Node,modul:root.Arah_In,pon:String(root.Core_In),kabel:root.Arah_Out,core:String(root.Core_Out)};e.sumberDilepas=isolated;}n.Manuver_JSON=JSON.stringify(list);if(n.Manuver_JSON.length>40000)throw Error('Arsip manuver penuh.');var after=gisMvGraph_(sim),affected=[],measured=0;
 if(p.action==='sambung')gisMvEnds_(sim,n,e).forEach(function(x){if(gisCableFault_(x.cable)||gisDeviceFault_(n))throw Error('Perangkat / kabel bermasalah. Verifikasi kondisi sebelum menyambung.');});
 if(p.action==='sambung'||p.action==='buka'){var ends=gisMvEnds_(sim,n,Object.assign({},e,{status:'Terbuka'})),ports=ends.map(function(x){return x.port;}),touch=function(g,port){return ports.some(function(p){return g.find(p)===g.find(port);});};sim.matriks.forEach(function(m){if(gisRoot_(m))return;var a=gisMvPort_(m.ID_Node,m.Arah_In,m.Core_In),b=gisMvPort_(m.ID_Node,m.Arah_Out,m.Core_Out);if(touch(before,a)||touch(before,b)||touch(after,a)||touch(after,b)){if(affected.indexOf(m.ID_Node)<0)affected.push(m.ID_Node);if(m.Mode_Redaman==='Ukur'){measured++;m.Redaman_Sebelum_Sinkron=gisText_(m.Redaman_Ukur_dBm);m.Mode_Redaman='Otomatis';m.Redaman_Ukur_dBm='';}}});}
 gisRecalculate_(sim);if(isolated){var failed=sim.matriks.filter(function(m){if(!gisAllocated_(m)||gisRoot_(m)||m.Status_Sinkronisasi==='Terhubung')return false;var a=gisMvPort_(m.ID_Node,m.Arah_In,m.Core_In),b=gisMvPort_(m.ID_Node,m.Arah_Out,m.Core_Out);return touch(before,a)||touch(before,b)||touch(after,a)||touch(after,b);});if(failed.length)throw Error('Pengalihan dihentikan: '+failed.length+' sambungan aktif tidak mendapat jalur pengganti, termasuk '+failed.slice(0,3).map(function(m){return m.ID_Node+' C'+m.Core_In;}).join(', ')+'. Sesuaikan patching / arah splitter sebelum melepas sumber lama.');}var summary={mode:'manuver-'+p.action,alasan:'Manuver '+p.idNode+' / '+p.action,nodeDilepas:'',kabelLama:[e.kabelA,e.kabelB],kabelBaru:'',node:p.idNode,id:e.id,status:e.status,sumberDilepas:isolated,sisi:['A','B'].map(function(x){return {kabel:e['kabel'+x],core:e['core'+x]};}),hilir:affected.sort(),pengukuranDilepas:measured,warnings:sim.warnings||[],bukanPerintahPerangkat:true};return {future:sim,summary:summary};
}
function gisMvToken_(revision,p,plan){return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(gisVeStableValue_([revision,p.action,p.idNode,p.id,p.kabelA,p.coreA,p.kabelB,p.coreB,p.isolateSource,plan.summary,plan.future.nodes.map(gisReplacementClean_),plan.future.matriks.map(gisReplacementClean_)]))));}
function pratinjauManuverGIS_(p){if(!p||!p.revision)throw Error('Muat ulang jaringan sebelum pratinjau.');var lock=LockService.getScriptLock();lock.waitLock(30000);try{var s=gisLoad_(SpreadsheetApp.openById(ID_SPREADSHEET_GIS));gisCheckRevision_(s,{revision:p.revision});var plan=gisMvPlan_(s,p);return {token:gisMvToken_(gisRevision_(s),p,plan),ringkasan:plan.summary};}finally{lock.releaseLock();}}
function simpanManuverGIS_(p,actor){if(!gisText_(actor)||!p||!p.revision||!p.previewToken||p.konfirmasi!==true)throw Error('Sesi petugas dan pratinjau terkonfirmasi diperlukan.');if((p.action==='sambung'||p.action==='buka')&&p.lapanganDiverifikasi!==true)throw Error('Konfirmasi patching lapangan diperlukan.');var op='MAN-'+Utilities.getUuid(),summary;var message=gisTransaction_('Titik manuver '+gisText_(p.idNode),p,function(s){var plan=gisMvPlan_(s,p);if(gisMvToken_(gisRevision_(s),p,plan)!==p.previewToken)throw Error('Pratinjau manuver berubah. Periksa ulang.');summary=plan.summary;var target=gisFind_(plan.future.nodes,'ID_Node',p.idNode),list=gisMvRead_(target),e=list.find(function(e){return e.id===p.id;});e.diperbaruiOleh=actor;e.diperbaruiPada=new Date().toISOString();target.Manuver_JSON=JSON.stringify(list);s.replacementArchive={id:op,waktu:new Date().toISOString(),petugas:actor,summary:summary,data:{jenis:'titik-manuver',ringkasan:summary,nodeSebelum:gisPublic_(gisFind_(s.nodes,'ID_Node',p.idNode)),nodeSesudah:gisPublic_(target),matriksSebelum:s.matriks.map(gisReplacementClean_),matriksSesudah:plan.future.matriks.map(gisReplacementClean_)}};s.nodes=plan.future.nodes;s.matriks=plan.future.matriks;},true);return {idOperasi:op,message:message,ringkasan:summary};}

function gisMvHasDriverV1(st,future,node,row){if(!gisMvEntries_(st).some(function(e){return e.entry.status==='Tersambung';}))return false;var view=Object.assign({},st,{matriks:future.filter(function(m){return m!==row;})});var graph=gisMvGraph_(view);return !!gisMvResolve_(view,graph,node,row.Arah_In,row.Core_In);}

// Area catalog is independent of optical topology. Reads never create sheets.
var GIS_AREA_HEADERS=['Kode_Area','Nama_Area','Status','Diperbarui_Pada','Diperbarui_Oleh'];
function gisAreaCode_(v){var code=gisKey_(v);if(!/^[A-Z][A-Z0-9]{2,5}$/.test(code))throw Error('Kode area harus 3–6 huruf/angka, diawali huruf.');return code;}
function gisAreaNameKey_(v){return gisText_(v).normalize('NFKC').replace(/\s+/g,' ').toUpperCase();}
function gisAreaTable_(ss){var sh=ss.getSheetByName('GIS_Area');if(!sh)return {sheet:null,rows:[],raw:[]};var raw=sh.getDataRange().getValues();if(raw.length===0||raw[0].join('|')!==GIS_AREA_HEADERS.join('|'))throw Error('Header GIS_Area tidak sesuai. Periksa sebelum menyimpan.');var codes={},names={},rows=[];raw.slice(1).forEach(function(r,i){if(!r.some(function(v){return v!=='';}))return;var a={kode:gisAreaCode_(r[0]),nama:gisText_(r[1]),status:gisText_(r[2]),diperbaruiPada:gisText_(r[3]),diperbaruiOleh:gisText_(r[4]),_row:i+2};if(!a.nama||!['Aktif','Nonaktif'].includes(a.status))throw Error('Data area tidak valid pada baris '+(i+2));var name=gisAreaNameKey_(a.nama);if(codes[a.kode]||names[name])throw Error('Data area ganda; periksa GIS_Area.');codes[a.kode]=true;names[name]=true;rows.push(a);});return {sheet:sh,rows:rows,raw:raw};}
function gisAreaRevision_(table){return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(table.raw)));}
function gisAreaPublic_(t){return {revision:gisAreaRevision_(t),areas:t.rows.map(function(a){return {kode:a.kode,nama:a.nama,status:a.status};})};}
function getAreaGIS_(){var lock=LockService.getScriptLock();lock.waitLock(30000);try{return gisAreaPublic_(gisAreaTable_(SpreadsheetApp.openById(ID_SPREADSHEET_GIS)));}finally{lock.releaseLock();}}
function gisAreaPlan_(table,p,edit){if(!p||typeof p!=='object')throw Error('Data area tidak valid.');var code=gisAreaCode_(p.kode),name=gisText_(p.nama).replace(/\s+/g,' ');if(name.length<2||name.length>80)throw Error('Nama area harus 2–80 karakter.');var existing=table.rows.find(function(a){return a.kode===code;});if(edit){if(!existing)throw Error('Area tidak ditemukan.');if(p.revision!==gisAreaRevision_(table))throw Error('Daftar area berubah. Muat ulang sebelum menyimpan.');}else if(existing)throw Error('Kode area sudah digunakan, termasuk area nonaktif.');if(table.rows.some(function(a){return a.kode!==code&&gisAreaNameKey_(a.nama)===gisAreaNameKey_(name);}))throw Error('Nama area sudah terdaftar. Gunakan area tersebut.');var status=edit?p.status:'Aktif';if(!['Aktif','Nonaktif'].includes(status))throw Error('Status area tidak valid.');return {kode:code,nama:name,status:status,row:existing?existing._row:table.raw.length+1};}
function gisAreaLiteral_(v){return /^[=+\-@]/.test(String(v))?"'"+v:v;}
function gisAreaWrite_(p,actor,edit){if(!gisText_(actor))throw Error('Sesi petugas diperlukan.');var lock=LockService.getScriptLock();lock.waitLock(30000);try{var ss=SpreadsheetApp.openById(ID_SPREADSHEET_GIS),table=gisAreaTable_(ss),a=gisAreaPlan_(table,p,edit),sh=table.sheet;if(!sh){sh=ss.insertSheet('GIS_Area');sh.getRange(1,1,1,GIS_AREA_HEADERS.length).setValues([GIS_AREA_HEADERS]);a.row=2;}var row=[a.kode,gisAreaLiteral_(a.nama),a.status,new Date().toISOString(),gisAreaLiteral_(actor)],range=sh.getRange(a.row,1,1,row.length),previous=range.getValues();try{range.setValues([row]);SpreadsheetApp.flush();}catch(e){try{range.setValues(previous);SpreadsheetApp.flush();}catch(rollback){throw Error('Simpan area gagal dan pemulihan perlu diperiksa: '+rollback.message);}throw e;}return Object.assign(gisAreaPublic_(gisAreaTable_(ss)),{selected:a.kode});}finally{lock.releaseLock();}}
function tambahAreaGIS_(p,actor){return gisAreaWrite_(p,actor,false);}
function updateAreaGIS_(p,actor){return gisAreaWrite_(p,actor,true);}
function gisAssetPrefix_(kind){var m={'DATA CENTER / POP':'POP','OLT':'OLT','OTB':'OTB','ODC':'ODC','ODP':'ODP','CLOSURE / SPLICING':'JC','ONT':'ONT','CPE':'CPE','ROUTER':'RTR','SWITCH':'SW','AP':'AP','HTB':'HTB','TIANG':'PL','SLACK':'SLK','HANDHOLE':'HH','FO':'FO'};var prefix=m[gisKey_(kind)]||GIS_POP_TYPES[gisKey_(kind)];if(!prefix)throw Error('Jenis aset belum memiliki kode.');return prefix;}
function gisAssetArea_(code,old){code=gisAreaCode_(code);var areas=gisAreaTable_(SpreadsheetApp.openById(ID_SPREADSHEET_GIS)).rows,a=areas.find(function(a){return a.kode===code;});if(!a||a.status!=='Aktif'&&code!==old)throw Error('Pilih area aktif yang terdaftar.');return code;}
// Called only from the existing script-locked GIS transaction. A failed write may leave a gap; IDs never recycle.
function gisAssetAllocate_(st,prefix,area){var props=PropertiesService.getScriptProperties(),key='GIS_ASSET_SEQ_'+prefix+'_'+area,base=prefix+'-'+area+'-',high=Number(props.getProperty(key)||0);if(!Number.isSafeInteger(high)||high<0)throw Error('Penghitung aset tidak valid.');(st.nodes||[]).concat(st.kabel||[]).forEach(function(r){var id=gisKey_(r.ID_Node||r.ID_Kabel);if(id.indexOf(base)===0){var tail=id.slice(base.length);if(/^\d+$/.test(tail))high=Math.max(high,Number(tail));}});if(high>=999999999)throw Error('Nomor aset melebihi batas.');var next=high+1;props.setProperty(key,String(next));return base+String(next).padStart(3,'0');}
function gisAssetPrepareNode_(st,data,create){var next=Object.assign({},data);if(create&&data.autoKode===true){var area=gisAssetArea_(data.kodeArea),prefix=gisAssetPrefix_(data.jenis);next.id=gisAssetAllocate_(st,prefix,area);next.kodeArea=area;st.assetCreatedID=next.id;}else if(data.kodeArea!==undefined&&gisText_(data.kodeArea)){var old=gisFind_(st.nodes,'ID_Node',data.id);next.kodeArea=gisAssetArea_(data.kodeArea,old&&old.Kode_Area);}return next;}
function gisAssetPrepareCable_(st,data){var next=Object.assign({},data);if(data.autoKode===true){var area=gisAssetArea_(data.kodeArea);next.idKabel=gisAssetAllocate_(st,'FO',area);next.kodeArea=area;st.assetCreatedID=next.idKabel;}else if(data.kodeArea!==undefined&&gisText_(data.kodeArea)){var old=gisFind_(st.kabel,'ID_Kabel',data.idKabel);next.kodeArea=gisAssetArea_(data.kodeArea,old&&old.Kode_Area);}return next;}


// Physical containment is independent of optical connectivity.
var GIS_POP_TYPES={RUANG:'RM',RAK:'RCK',SERVER:'SRV',STORAGE:'STG',UPS:'UPS',BATERAI:'BAT',PDU:'PDU',PENDINGIN:'AC'};
(function(){Object.keys(GIS_POP_TYPES).forEach(function(kind){var fields=[{key:'merek',label:'Merek / produsen',type:'text',maxLength:240},{key:'model',label:'Model / tipe',type:'text',maxLength:240},{key:'serial',label:'Nomor seri',type:'text',maxLength:240}];if(kind==='RAK')fields.push({key:'rackUnits',label:'Kapasitas rak (U)',type:'number',min:1,max:100,integer:true,required:true});GIS_DEVICE_SPECS[kind]={label:kind,fields:fields,help:'Aset internal POP. Ruangan dan rak adalah tempat penempatan, bukan sambungan optik.'};});})();
Object.keys(GIS_DEVICE_SPECS).forEach(function(k){if(!GIS_DEVICE_SPECS[k].fields.some(function(f){return f.key==='serial';}))GIS_DEVICE_SPECS[k].fields.push({key:'serial',label:'Nomor seri (jika tersedia)',type:'text',maxLength:240});});
function gisPlacementRead_(n){var p;try{p=JSON.parse(n.Penempatan_Aset||'{}');}catch(e){throw Error('Penempatan aset tidak valid: '+n.ID_Node);}if(!p||typeof p!=='object'||Array.isArray(p))throw Error('Penempatan aset tidak valid: '+n.ID_Node);return {parent:gisText_(p.parent),u:p.u===''||p.u===undefined?'':p.u,height:p.height===''||p.height===undefined?'':p.height};}
function gisPlacementRoot_(st,n){var seen={};while(n){var key=gisKey_(n.ID_Node);if(seen[key])throw Error('Penempatan melingkar: '+n.ID_Node);seen[key]=true;var p=gisPlacementRead_(n);if(!p.parent)return n;n=gisFind_(st.nodes,'ID_Node',p.parent);if(!n)throw Error('Induk penempatan tidak ditemukan.');}throw Error('Induk penempatan tidak ditemukan.');}
function gisPlacementApply_(st,n,data){if(data.penempatan===undefined)return;if(!data.revision)throw Error('Muat ulang inventaris sebelum mengubah penempatan.');if(!data.penempatan||typeof data.penempatan!=='object'||Array.isArray(data.penempatan))throw Error('Format penempatan tidak valid.');var p=data.penempatan;var parent=gisFind_(st.nodes,'ID_Node',p.parent);if(gisText_(p.parent)&&!parent)throw Error('Induk penempatan tidak ditemukan.');var clean={parent:parent?parent.ID_Node:'',u:gisText_(p.u),height:gisText_(p.height)};n.Penempatan_Aset=JSON.stringify(clean);}
function gisValidateInventory_(st){var occupied=Object.create(null),serials=Object.create(null);st.nodes.forEach(function(n){var p=gisPlacementRead_(n),kind=gisKey_(n.Jenis_Node),parent=p.parent&&gisFind_(st.nodes,'ID_Node',p.parent);if(p.parent&&!parent)throw Error('Tidak dapat menghapus induk yang masih berisi aset: '+n.ID_Node);if(parent){var pk=gisKey_(parent.Jenis_Node);if(gisKey_(n.ID_Node)===gisKey_(parent.ID_Node))throw Error('Aset tidak boleh menjadi induk dirinya sendiri.');if(kind==='DATA CENTER / POP')throw Error('POP tidak dapat ditempatkan di dalam aset lain.');if(kind==='RUANG'&&pk!=='DATA CENTER / POP')throw Error('Ruangan harus berada langsung di POP.');if(kind==='RAK'&&!/^(DATA CENTER \/ POP|RUANG)$/.test(pk))throw Error('Rak harus berada di POP atau ruangan.');if(kind!=='RUANG'&&kind!=='RAK'&&!/^(DATA CENTER \/ POP|RUANG|RAK)$/.test(pk))throw Error('Pilih POP, ruangan, atau rak sebagai lokasi induk.');var root=gisPlacementRoot_(st,n);if(gisKey_(root.Jenis_Node)!=='DATA CENTER / POP')throw Error('Penempatan harus berakhir di Data Center / POP.');if(p.u!==''||p.height!==''){if(pk!=='RAK')throw Error('Posisi U hanya berlaku di dalam rak.');var u=gisInt_(p.u,'Posisi U',1,100),h=gisInt_(p.height,'Tinggi U',1,100),spec;try{spec=JSON.parse(parent.Spesifikasi_Perangkat||'{}').fields||{};}catch(e){throw Error('Kapasitas rak tidak valid.');}var cap=gisInt_(spec.rackUnits,'Kapasitas rak',1,100);if(u+h-1>cap)throw Error('Posisi perangkat melebihi kapasitas rak.');for(var i=u;i<u+h;i++){var key=gisKey_(parent.ID_Node)+'#'+i;if(occupied[key])throw Error('Posisi U bertabrakan dengan '+occupied[key]+'.');occupied[key]=n.ID_Node;}}}else{if(kind==='RUANG'||kind==='RAK')throw Error('Ruangan dan rak wajib memiliki lokasi induk POP.');if(p.u!==''||p.height!=='')throw Error('Pilih rak sebelum mengisi posisi U.');}var spec={};try{spec=JSON.parse(n.Spesifikasi_Perangkat||'{}').fields||{};}catch(e){}var sn=gisKey_(spec.serial);if(sn){if(serials[sn])throw Error('Nomor seri sudah digunakan aset '+serials[sn]+'.');serials[sn]=n.ID_Node;}});}
