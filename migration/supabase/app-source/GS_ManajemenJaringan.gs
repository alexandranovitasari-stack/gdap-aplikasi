/** GDAP IPv4 IPAM & VLAN. Public endpoints require the GDAP session token.
 * Updates replace the whole record; use the version returned by get/add/update.
 * Helpers end in '_' and cannot be called directly by google.script.run.
 */
var MJ_SCHEMA_ = {
  IPAM: ['ID', 'Blok IP', 'IP Address', 'Status', 'Pelanggan', 'Router/OLT Tujuan'],
  VLAN: ['ID VLAN', 'Nama Layanan', 'Lokasi OLT', 'Keterangan']
};
function getIPAM(token) { return mjRead_('IPAM', token); }
function addIPAM(data, token) { return mjWrite_('IPAM', 'add', data, token); }
function updateIPAM(data, token) { return mjWrite_('IPAM', 'update', data, token); }
function deleteIPAM(data, token) { return mjWrite_('IPAM', 'delete', data, token); }
function getVLAN(token) { return mjRead_('VLAN', token); }
function addVLAN(data, token) { return mjWrite_('VLAN', 'add', data, token); }
function updateVLAN(data, token) { return mjWrite_('VLAN', 'update', data, token); }
function deleteVLAN(data, token) { return mjWrite_('VLAN', 'delete', data, token); }

function mjAuthorize_(token, action) {
  if (typeof sesiWeb_ !== 'function' || typeof bolehAkses_ !== 'function') throw new Error('Modul memerlukan autentikasi GDAP: sesiWeb_ dan bolehAkses_.');
  var user = sesiWeb_(token);
  if (!bolehAkses_(user, 'jaringan', action)) throw new Error('Akses jaringan / ' + action + ' tidak diizinkan.');
}
function mjDatabase_() {
  // Optional override is configured by the administrator, never supplied by the client.
  var id = PropertiesService.getScriptProperties().getProperty('OSS_NETWORK_SPREADSHEET_ID');
  if (id) return SpreadsheetApp.openById(id);
  if (typeof DB_URL !== 'undefined' && DB_URL) return SpreadsheetApp.openByUrl(DB_URL);
  if (typeof ID_SPREADSHEET_GIS !== 'undefined' && ID_SPREADSHEET_GIS) return SpreadsheetApp.openById(ID_SPREADSHEET_GIS);
  throw new Error('Database belum dikonfigurasi: gunakan DB_URL GDAP atau OSS_NETWORK_SPREADSHEET_ID.');
}
function mjLocked_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Database sedang digunakan. Coba lagi beberapa saat.');
  try { return fn(); } finally { lock.releaseLock(); }
}
function mjTable_(kind) {
  var sheet = mjDatabase_().getSheetByName(kind), headers = MJ_SCHEMA_[kind];
  if (!sheet) throw new Error('Buat tab ' + kind + ' dan isi baris 1: ' + headers.join(' | '));
  var width = Math.max(headers.length, sheet.getLastColumn());
  var raw = sheet.getRange(1, 1, Math.max(sheet.getLastRow(), 1), width).getValues();
  var first = raw[0].map(function(v) { return String(v).trim(); });
  headers.forEach(function(h, i) {
    if (first[i] !== h) throw new Error('Header ' + kind + ' kolom ' + (i + 1) + ' harus "' + h + '".');
  });
  if (raw.some(function(row) { return row.slice(headers.length).some(function(v) { return v !== ''; }); })) throw new Error('Tab ' + kind + ' memiliki kolom tambahan berisi data. Gunakan struktur khusus modul ini.');
  var rows = [], seen = Object.create(null), seenIP = Object.create(null);
  raw.slice(1).forEach(function(values, index) {
    values = values.slice(0, headers.length);
    if (values.every(function(v) { return v === ''; })) return;
    if (values.some(function(v) { return v instanceof Date; })) throw new Error(kind + ' baris ' + (index + 2) + ' mengandung tanggal; format sebagai Plain text dan perbaiki nilainya.');
    values = values.map(function(v) { return String(v).trim(); });
    var id = values[0];
    if (!id || seen[id]) throw new Error('ID kosong/ganda pada ' + kind + ' baris ' + (index + 2) + '.');
    if (kind === 'VLAN') {
      if (mjVlanId_(id) !== id) throw new Error('ID VLAN harus bilangan 1–4094 tanpa nol di depan, baris ' + (index + 2) + '.');
      mjValues_(kind, { namaLayanan: values[1], lokasiOLT: values[2], keterangan: values[3] }, id);
    } else {
      mjValues_(kind, { blokIP: values[1], ipAddress: values[2], status: values[3], pelanggan: values[4], tujuan: values[5] }, id);
      if (seenIP[values[2]]) throw new Error('IP Address ganda di IPAM baris ' + (index + 2) + '.');
      seenIP[values[2]] = true;
    }
    seen[id] = true;
    rows.push({ row: index + 2, values: values });
  });
  return { sheet: sheet, rows: rows, width: headers.length };
}
function mjVersion_(values) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify(values), Utilities.Charset.UTF_8);
  return bytes.map(function(b) { return ('0' + ((b + 256) % 256).toString(16)).slice(-2); }).join('');
}
function mjRecord_(kind, values) {
  if (kind === 'IPAM') return { id: values[0], blokIP: values[1], ipAddress: values[2], status: values[3], pelanggan: values[4], tujuan: values[5], version: mjVersion_(values) };
  return { vlanId: Number(values[0]), namaLayanan: values[1], lokasiOLT: values[2], keterangan: values[3], version: mjVersion_(values) };
}
function mjRead_(kind, token) {
  mjAuthorize_(token, 'lihat');
  return mjLocked_(function() {
    var records = mjTable_(kind).rows.map(function(r) { return mjRecord_(kind, r.values); });
    records.sort(kind === 'IPAM' ? function(a, b) { return mjIPv4_(a.ipAddress).number - mjIPv4_(b.ipAddress).number; } : function(a, b) { return a.vlanId - b.vlanId; });
    return records;
  });
}
function mjData_(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Data harus berupa objek.');
  return data;
}
function mjText_(value, label, max, required) {
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string' && typeof value !== 'number') throw new Error(label + ' harus teks.');
  var text = String(value).trim();
  if (required && !text) throw new Error(label + ' wajib diisi.');
  if (text.length > max) throw new Error(label + ' maksimal ' + max + ' karakter.');
  if (/^[=+@]/.test(text) || /^-[^\d]/.test(text) || /[\u0000-\u001f\u007f]/.test(text)) throw new Error(label + ' mengandung karakter awal/kontrol yang tidak diizinkan.');
  return text;
}
function mjIPv4_(value) {
  var text = mjText_(value, 'IP Address', 15, true), parts = text.split('.');
  if (parts.length !== 4 || parts.some(function(p) { return !/^(0|[1-9]\d{0,2})$/.test(p) || Number(p) > 255; })) throw new Error('IPv4 tidak valid: ' + text + '. Contoh: 192.168.10.2.');
  return { text: parts.map(Number).join('.'), number: parts.reduce(function(n, p) { return n * 256 + Number(p); }, 0) };
}
function mjCIDR_(value) {
  var text = mjText_(value, 'Blok IP', 18, true), parts = text.split('/');
  if (parts.length !== 2 || !/^(0|[1-9]\d?)$/.test(parts[1]) || Number(parts[1]) > 32) throw new Error('Blok IP harus IPv4/CIDR, contoh 192.168.10.0/24.');
  var ip = mjIPv4_(parts[0]), prefix = Number(parts[1]), size = Math.pow(2, 32 - prefix), network = Math.floor(ip.number / size) * size;
  if (ip.number !== network) throw new Error('Blok IP harus alamat network, bukan alamat host.');
  return { text: ip.text + '/' + prefix, network: network, last: network + size - 1, prefix: prefix };
}
function mjVlanId_(value) {
  var text = String(value === undefined || value === null ? '' : value).trim();
  if (!/^[1-9]\d{0,3}$/.test(text) || Number(text) > 4094) throw new Error('ID VLAN harus bilangan bulat 1–4094.');
  return String(Number(text));
}
function mjValues_(kind, data, id) {
  if (kind === 'VLAN') return [id, mjText_(data.namaLayanan, 'Nama Layanan', 100, true), mjText_(data.lokasiOLT, 'Lokasi OLT', 160, true), mjText_(data.keterangan, 'Keterangan', 1000, false)];
  var block = mjCIDR_(data.blokIP), ip = mjIPv4_(data.ipAddress), status = mjText_(data.status, 'Status', 20, true);
  if (ip.number < block.network || ip.number > block.last) throw new Error('IP Address berada di luar Blok IP.');
  if (block.prefix <= 30 && (ip.number === block.network || ip.number === block.last)) throw new Error('Alamat network/broadcast tidak dapat dialokasikan sebagai host.');
  if (status !== 'Terpakai' && status !== 'Kosong') throw new Error('Status harus Terpakai atau Kosong.');
  var customer = mjText_(data.pelanggan, 'Pelanggan', 160, false), target = mjText_(data.tujuan, 'Router/OLT Tujuan', 160, status === 'Terpakai');
  if (status === 'Kosong' && customer) throw new Error('Status Kosong harus tanpa pelanggan; kosongkan pelanggan saat melepas IP.');
  return [id, block.text, ip.text, status, customer, target];
}
function mjWrite_(kind, operation, data, token) {
  mjAuthorize_(token, { add: 'tambah', update: 'edit', delete: 'hapus' }[operation]);
  mjData_(data);
  return mjLocked_(function() {
    var table = mjTable_(kind), id = kind === 'VLAN' ? mjVlanId_(data.vlanId) : operation === 'add' ? 'IPAM-' + Utilities.getUuid() : mjText_(data.id, 'ID', 80, true);
    var old = table.rows.find(function(r) { return r.values[0] === id; });
    if (operation === 'add' && old) throw new Error('ID sudah digunakan: ' + id);
    if (operation !== 'add') {
      if (!old) throw new Error('Data tidak ditemukan: ' + id + '. Muat ulang daftar.');
      if (typeof data.version !== 'string' || data.version !== mjVersion_(old.values)) throw new Error('Data berubah atau versi tidak disertakan. Muat ulang sebelum menyimpan/menghapus.');
    }
    if (operation === 'delete') {
      table.sheet.deleteRow(old.row);
      SpreadsheetApp.flush();
      return { success: true, id: kind === 'VLAN' ? Number(id) : id };
    }
    var values = mjValues_(kind, data, id);
    if (kind === 'IPAM' && table.rows.some(function(r) { return r.values[0] !== id && mjIPv4_(r.values[2]).text === values[2]; })) throw new Error('IP Address sudah tercatat. Edit catatan IP tersebut, jangan membuat duplikat.');
    var row = old ? old.row : Math.max(table.sheet.getLastRow() + 1, 2);
    if (row > table.sheet.getMaxRows()) table.sheet.insertRowsAfter(table.sheet.getMaxRows(), row - table.sheet.getMaxRows());
    // Prevent automatic conversion to dates/scientific notation; never rewrite the entire sheet.
    table.sheet.getRange(row, 1, 1, table.width).setNumberFormat('@').setValues([values]);
    SpreadsheetApp.flush();
    return mjRecord_(kind, values);
  });
}


// Optical Command records. Existing GDAP session and network ACL remain authoritative.
var OC_HEADERS_ = ['ID', 'Jenis', 'Data JSON', 'Diarsipkan', 'Diperbarui'];
function ocTable_() {
  var db=mjDatabase_(),sheet=db.getSheetByName('OSS_OpticalWorkspace');
  if(!sheet)return null;
  var values=sheet.getDataRange().getValues();
  if(OC_HEADERS_.some(function(h,i){return values[0][i]!==h;})||sheet.getLastColumn()>5)throw new Error('Struktur OSS_OpticalWorkspace tidak sesuai.');
  var seen={};var rows=values.slice(1).map(function(r,i){if(r.every(function(x){return x==='';}))return null;if(!r[0]||seen[r[0]])throw new Error('ID katalog kosong / ganda.');seen[r[0]]=true;var obj;try{obj=JSON.parse(String(r[2]));}catch(e){throw new Error('JSON katalog tidak valid pada baris '+(i+2));}return {row:i+2,id:String(r[0]),kind:String(r[1]),data:obj,archived:String(r[3])==='true',updated:String(r[4]),version:mjVersion_(r.map(String))};}).filter(Boolean);
  return {sheet:sheet,rows:rows};
}
function getOpticalWorkspace(token){mjAuthorize_(token,'lihat');return mjLocked_(function(){var t=ocTable_();return {records:t?t.rows.map(function(r){var copy=Object.assign({},r);delete copy.row;return copy;}):[],initialized:!!t};});}
function ocInteger_(v,name,min,max){var n=ocNumber_(v,name,min,max);if(!Number.isInteger(n))throw new Error(name+' harus bilangan bulat.');return n;}
function ocNumber_(v,name,min,max){if(v===''||v==null||!Number.isFinite(Number(v))||Number(v)<min||Number(v)>max)throw new Error(name+' harus '+min+' sampai '+max+'.');return Number(v);}
function ocRecord_(kind,input){mjData_(input);var text=function(v,n,max,required){return mjText_(v,n,max,required);};if(kind==='catalog')return {name:text(input.name,'Nama model',120,true),vendor:text(input.vendor,'Merek',80,false),category:['OLT','ODC','ODP','CLOSURE','KABEL','SPLITTER','ROUTER','SWITCH'].indexOf(input.category)>=0?input.category:(function(){throw new Error('Kategori tidak valid.');})(),capacity:ocInteger_(input.capacity,'Kapasitas',1,1728),splitter:text(input.splitter,'Splitter',40,false),loss:ocNumber_(input.loss,'Loss acuan dB',0,60),notes:text(input.notes,'Keterangan',500,false)};
 if(kind==='plan'){var homepass=ocNumber_(input.homepass,'Homepass hasil pendataan',0,10000000),subscribers=ocNumber_(input.subscribers,'Pelanggan tercatat',0,10000000);if(!Number.isInteger(homepass)||!Number.isInteger(subscribers)||subscribers>homepass)throw new Error('Homepass dan pelanggan harus bilangan bulat; pelanggan tidak boleh melebihi homepass.');return {area:text(input.area,'Kode area',20,true).toUpperCase(),homepass:homepass,subscribers:subscribers,period:text(input.period,'Periode',7,true),notes:text(input.notes,'Keterangan',500,false)};}
 if(kind==='threshold'){var low=ocNumber_(input.low,'Batas bawah dBm',-60,10),high=ocNumber_(input.high,'Batas atas dBm',-60,10);if(low>=high)throw new Error('Batas bawah harus lebih kecil dari batas atas.');return {name:text(input.name,'Nama profil optik',100,true),low:low,high:high,wavelength:ocNumber_(input.wavelength,'Panjang gelombang nm',850,1650),notes:text(input.notes,'Keterangan',500,false)};}
 throw new Error('Jenis catatan tidak didukung.');
}
function saveOpticalRecord(input,token){mjData_(input);mjAuthorize_(token,input.id?'edit':'tambah');var kind=String(input.kind||''),record=ocRecord_(kind,input.data);if(kind==='plan'&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(record.period))throw new Error('Periode harus YYYY-MM.');return mjLocked_(function(){var t=ocTable_(),old=t&&t.rows.find(function(r){return r.id===input.id;});if(input.id&&(!old||old.version!==input.version||old.kind!==kind))throw new Error('Data telah berubah. Muat ulang sebelum menyimpan.');if(kind==='plan'&&t&&t.rows.some(function(r){return r.id!==input.id&&!r.archived&&r.kind==='plan'&&r.data.area===record.area&&r.data.period===record.period;}))throw new Error('Area / periode sudah ada. Edit catatan tersebut.');if(!t){var sheet=mjDatabase_().insertSheet('OSS_OpticalWorkspace');sheet.getRange(1,1,1,5).setValues([OC_HEADERS_]);sheet.setFrozenRows(1);t={sheet:sheet,rows:[]};}var id=old?old.id:'OC-'+Utilities.getUuid(),values=[id,kind,JSON.stringify(record),'false',new Date().toISOString()];var row=old?old.row:t.sheet.getLastRow()+1;t.sheet.getRange(row,1,1,5).setNumberFormat('@').setValues([values]);SpreadsheetApp.flush();return {id:id,kind:kind,data:record,archived:false,updated:values[4],version:mjVersion_(values)};});}
function archiveOpticalRecord(input,token){mjData_(input);mjAuthorize_(token,'edit');return mjLocked_(function(){var t=ocTable_(),old=t&&t.rows.find(function(r){return r.id===input.id;});if(!old||old.version!==input.version)throw new Error('Data berubah; muat ulang dahulu.');var values=[old.id,old.kind,JSON.stringify(old.data),input.restore?'false':'true',new Date().toISOString()];t.sheet.getRange(old.row,1,1,5).setNumberFormat('@').setValues([values]);SpreadsheetApp.flush();return {success:true};});}

