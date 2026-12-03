// Android GPS API. Keep all helpers private (trailing underscore).
// No Firebase permission changes are made by this module.
var ANDROID_GPS_DATABASE_ = 'https://work-order-dan-absensi-isp-default-rtdb.asia-southeast1.firebasedatabase.app';
var ANDROID_GPS_SESSION_MS_ = 12 * 60 * 60 * 1000;
var ANDROID_START_REQUIRES_PHOTO_ = true;

function doPost(e) {
  var reply,metric=androidApiMetric_();
  try {
    if(!e||!e.postData||typeof e.postData.contents!=='string'||e.postData.contents.length>400000)androidGpsFail_('BAD_REQUEST','Permintaan tidak valid.');
    var body;
    try{body=JSON.parse(e.postData.contents);}catch(invalid){androidGpsFail_('BAD_REQUEST','Format permintaan tidak valid.');}
    if(!body||typeof body!=='object'||Array.isArray(body))androidGpsFail_('BAD_REQUEST','Permintaan tidak valid.');
    metric.action=androidApiAction_(body.action);
    if(metric.action==='unknown')androidGpsFail_('BAD_REQUEST','Operasi tidak dikenal.');
    if(body.action!=='start_shift'&&e.postData.contents.length>8192)androidGpsFail_('BAD_REQUEST','Permintaan terlalu besar.');
    if(body.action==='login')reply=androidGpsLogin_(body);
    else if(body.action==='qr_preview'){metric.lockMeasured=true;reply=androidQrPreview_(body,androidApiContext_(metric));}
    else if(body.action==='work_status'){metric.lockMeasured=true;reply=androidGpsWorkStatusRead_(body,metric);}
    else reply=androidApiLock_(function(){
      var context=androidApiContext_(metric);
      if(body.action==='location')return androidGpsLocation_(body,context);
      if(body.action==='logout')return androidGpsLogout_(body);
      if(body.action==='web_ticket')return androidGpsWebTicket_(body,context);
      if(body.action==='web_claim')return androidGpsWebClaim_(body,context);
      if(body.action==='start_shift')return androidGpsStartShift_(body,context);
      if(body.action==='qr_approve')return androidQrApprove_(body,context);
    },metric);
  }catch(error){
    reply={ok:false,code:error.androidCode||'SERVER_ERROR',message:error.androidCode?error.message:'Server belum dapat memproses permintaan.'};
  }
  androidApiLog_(metric,reply);
  return ContentService.createTextOutput(JSON.stringify(reply)).setMimeType(ContentService.MimeType.JSON);
}

function androidGpsFail_(code, message) {
  var error = new Error(message); error.androidCode = code; throw error;
}

function androidGpsHash_(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)
    .map(function(value) { return ('0' + ((value + 256) % 256).toString(16)).slice(-2); }).join('');
}

function androidGpsLogin_(body) {
 if(!body||typeof body.username!=='string'||typeof body.password!=='string'||body.username.length>128||body.password.length>256)androidGpsFail_('LOGIN_FAILED','Username atau password salah.');
 var username=body.username.trim().toLowerCase(),prepared;
 try{prepared=credentialBeginLogin_(username,body.password,'android');}
 catch(error){if(error.credentialBusy)androidGpsFail_('BUSY',error.message);if(error.credentialRateLimited)androidGpsFail_('RATE_LIMIT',error.message);androidGpsFail_('LOGIN_FAILED','Username atau password salah.');}
 try{return credentialLoginLock_(function(){
 var user=credentialFinishLogin_(prepared);
  var props = PropertiesService.getScriptProperties(); var now = Date.now();
  // Remove expired sessions only when logging in; credentials are never persisted here.
  var properties = props.getProperties();
  Object.keys(properties).forEach(function(key) {
    if (key.indexOf('AGPS_SESSION_') !== 0) return;
    try { if (JSON.parse(properties[key]).expiresAt <= now) props.deleteProperty(key); }
    catch (invalid) { props.deleteProperty(key); }
  });
  var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  var hash = androidGpsHash_(token); var userHash = androidGpsHash_(username);
  var session = {username: username, nama: String(user.nama), role: String(user.role), expiresAt: now + ANDROID_GPS_SESSION_MS_, userHash: userHash, credential: user._authRef, credentialScheme: user._authRef.indexOf('stored-v1:')===0?'stored-v1':'legacy-v1', credentialEpoch: user._authEpoch, lastSent: 0};
  props.setProperty('AGPS_SESSION_' + hash, JSON.stringify(session));
  // One active Android session per account prevents duplicate phones writing over each other.
  props.setProperty('AGPS_OWNER_' + userHash, hash);
  return {ok: true, token: token, nama: session.nama, role: session.role, expiresAt: session.expiresAt};

 });}catch(error){if(error.credentialBusy)androidGpsFail_('BUSY',error.message);throw error;}
}

function androidGpsSession_(token,context) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/i.test(token)) androidGpsFail_('SESSION_EXPIRED', 'Sesi berakhir. Silakan login kembali.');
  var hash = androidGpsHash_(token); var props = PropertiesService.getScriptProperties();
  return androidGpsSessionHash_(hash,context);
}

function androidGpsSessionHash_(hash,context) {
  var props = PropertiesService.getScriptProperties();
  var raw = props.getProperty('AGPS_SESSION_' + hash); var session;
  try { session = raw && JSON.parse(raw); } catch (invalid) {}
  if (!session || session.expiresAt <= Date.now() || props.getProperty('AGPS_OWNER_' + session.userHash) !== hash) androidGpsFail_('SESSION_EXPIRED', 'Sesi berakhir. Silakan login kembali.');
  // Recheck role/account on the server so deletion or role changes take effect immediately.
  var rows = androidApiUsers_(context); var found = null;
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim().toLowerCase() === session.username) { found = {nama: String(rows[i][2]), role: normalisasiRole_(rows[i][3]), credentialValue: String(rows[i][1])}; break; }
  }
  if (!found || !credentialSessionMatches_(session,found.credentialValue,false) || found.nama !== session.nama || found.role !== normalisasiRole_(session.role)) {
    props.deleteProperty('AGPS_SESSION_' + hash); androidGpsFail_('SESSION_EXPIRED', 'Akun berubah. Silakan login kembali.');
  }
  session.role = normalisasiRole_(session.role);
  return {hash: hash, value: session};
}

// A short-lived, single-use handoff, never the Android session token or password.
function androidGpsWebTicket_(body,context) {
  var record = androidGpsSession_(body.token,context);
  var ticket = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('AGPS_WEB_' + androidGpsHash_(ticket), JSON.stringify({hash: record.hash, expiresAt: Date.now() + 60000}), 60);
  return {ok: true, ticket: ticket};
}

// Browser-first Android login. A proof held only by the requesting APK is required
// to redeem the short-lived code, even if another app intercepts the callback.
function loginWebAndroid(username,password,challenge) {
 if(typeof challenge!=='string'||!/^[a-f0-9]{64}$/.test(challenge))androidGpsFail_('BAD_REQUEST','Buka halaman masuk dari APK.');
 var session=androidGpsLogin_({username:username,password:password});
 try{return credentialLoginLock_(function(){
  var code=Utilities.getUuid().replace(/-/g,'')+Utilities.getUuid().replace(/-/g,'');
  CacheService.getScriptCache().put('AGPS_CLAIM_'+androidGpsHash_(code),JSON.stringify({challenge:challenge,session:session,expiresAt:Date.now()+300000}),300);
  return {nama:session.nama,role:session.role,code:code};
 });}catch(error){if(error.credentialBusy)androidGpsFail_('BUSY',error.message);throw error;}
}

function androidGpsWebClaim_(body,context) {
  if (typeof body.code !== 'string' || !/^[a-f0-9]{64}$/.test(body.code) || typeof body.verifier !== 'string' || !/^[a-f0-9]{64}$/.test(body.verifier)) androidGpsFail_('INVALID_TICKET', 'Tautan masuk tidak berlaku. Buka halaman masuk dari APK.');
  var cache = CacheService.getScriptCache(); var key = 'AGPS_CLAIM_' + androidGpsHash_(body.code);
  var raw = cache.get(key); var claim;
  try { claim = raw && JSON.parse(raw); } catch (invalid) {}
  if (!claim || claim.expiresAt <= Date.now() || claim.challenge !== androidGpsHash_(body.verifier)) androidGpsFail_('INVALID_TICKET', 'Tautan masuk sudah kedaluwarsa atau bukan untuk APK ini.');
  cache.remove(key);
  androidGpsSession_(claim.session.token,context);
  return claim.session;
}

function masukWebDariAndroid(ticket) {
  if (typeof ticket !== 'string' || !/^[a-f0-9]{64}$/i.test(ticket)) androidGpsFail_('INVALID_TICKET', 'Tautan masuk tidak berlaku. Buka kembali dari APK.');
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) androidGpsFail_('BUSY', 'Server sedang sibuk. Buka kembali dari APK.');
  try {
    var cache = CacheService.getScriptCache(); var key = 'AGPS_WEB_' + androidGpsHash_(ticket);
    var raw = cache.get(key); cache.remove(key);
    var handoff;
    try { handoff = raw && JSON.parse(raw); } catch (invalid) {}
    if (!handoff || handoff.expiresAt <= Date.now()) androidGpsFail_('INVALID_TICKET', 'Tautan masuk sudah digunakan atau kedaluwarsa. Buka kembali dari APK.');
    var session = androidGpsSessionHash_(handoff.hash).value;
    return {nama: session.nama, role: session.role, username: session.username, token: buatSesiWeb_(session.username, undefined, handoff.hash)};
  } finally { lock.releaseLock(); }
}

function androidGpsLocation_(body,context) {
  var record = androidGpsSession_(body.token,context); var session = record.value;
  if (session.role.trim().toUpperCase() === 'ADMINISTRATOR') androidGpsFail_('ROLE_EXCLUDED', 'Role Administrator tidak mengirim GPS.');
  var work = statusKerjaRadar_(session.nama,context);
  if (!work.working) {
    androidGpsClearWork_(record);
    androidGpsFail_('NOT_WORKING', 'GPS berhenti karena sesi absensi tidak aktif.');
  }
  var now = Date.now();
  if (typeof body.lat !== 'number' || typeof body.lon !== 'number' || !Number.isFinite(body.lat) || !Number.isFinite(body.lon)
      || Math.abs(body.lat) > 90 || Math.abs(body.lon) > 180 || typeof body.capturedAt !== 'number' || !Number.isFinite(body.capturedAt)
      || body.capturedAt < now - 120000 || body.capturedAt < work.startedAt || body.capturedAt > now + 60000) androidGpsFail_('INVALID_LOCATION', 'Lokasi tidak valid atau sudah kedaluwarsa. Periksa GPS dan jam HP.');
  if (session.lastSent && now - session.lastSent < 10000) return {ok: true, throttled: true};
  var accuracy = typeof body.accuracy === 'number' && Number.isFinite(body.accuracy) && body.accuracy >= 0 ? body.accuracy : null;
  androidGpsWrite_('android_' + session.userHash, {
    nama: session.nama, role: session.role, lat: body.lat, lon: body.lon, akurasi: accuracy,
    waktu: Math.min(now, body.capturedAt), diterima: now, status_sensor: 'AKTIF', sumber: 'ANDROID', kerja_aktif: true, sesi_kerja: work.shiftKey
  });
  session.lastSent = now;
  PropertiesService.getScriptProperties().setProperty('AGPS_SESSION_' + record.hash, JSON.stringify(session));
  return {ok: true, receivedAt: now};
}

function statusKerjaRadar_(nama,context) {
  // Attendance already defines a working session for today in GMT+7.
  // Do not cache this result: checkout must invalidate the very next upload.
  var accounts = androidApiUsers_(context).slice(1).filter(function(row) { return String(row[2]).trim() === String(nama).trim(); });
  if (accounts.length !== 1) return {working:false,attendanceStatus:'IDENTITAS_TIDAK_UNIK',shiftKey:'',startedAt:0,leaseMs:0};
  var result = cekStatusAbsenHariIni_(nama);
  var day = Utilities.formatDate(new Date(), 'GMT+7', 'yyyy-MM-dd');
  var started = result && /^\d{1,2}:\d{2}:\d{2}$/.test(String(result.jamMasuk || '')) ? Date.parse(day + 'T' + String(result.jamMasuk).padStart(8, '0') + '+07:00') : NaN;
  var working = !!result && result.status === 'MASUK' && Number.isFinite(started) && started <= Date.now();
  return {working: working, attendanceStatus: result && result.status || 'BELUM', shiftKey: working ? day + ':' + result.jamMasuk : '', startedAt: working ? started : 0, leaseMs: working ? 45000 : 0};
}

function androidGpsClearWork_(record) {
  if (!record.value.lastSent) return;
  androidGpsWrite_('android_' + record.value.userHash, null);
  record.value.lastSent = 0;
  PropertiesService.getScriptProperties().setProperty('AGPS_SESSION_' + record.hash, JSON.stringify(record.value));
}

function androidGpsWorkStatus_(body,context) {
  var record = androidGpsSession_(body.token,context);
  var work = record.value.role.trim().toUpperCase() === 'ADMINISTRATOR' ? {working:false,attendanceStatus:'Administrator',shiftKey:'',startedAt:0,leaseMs:0} : statusKerjaRadar_(record.value.nama,context);
  if (!work.working) androidGpsClearWork_(record);
  work.startRequiresPhoto = ANDROID_START_REQUIRES_PHOTO_;
  work.ok = true; return work;
}

function androidGpsStartShift_(body,context) {
  var record = androidGpsSession_(body.token,context); var session = record.value;
  if (session.role.trim().toUpperCase() === 'ADMINISTRATOR') return {ok:true,started:false,excluded:true};
  var work = statusKerjaRadar_(session.nama,context);
  // Both this endpoint and manual attendance hold the same script lock.
  // An HTTP retry or another login must not append a second check-in.
  if (!bolehAkses_(session,'absensi','tambah')) androidGpsFail_('ACCESS_DENIED','Role tidak memiliki izin absensi.');
  if (work.working) return {ok:true,started:false,alreadyWorking:true};
  if (work.attendanceStatus === 'PULANG') androidGpsFail_('ATTENDANCE_CLOSED', 'Absen pulang hari ini sudah tercatat. Tidak membuat sesi kerja baru.');
  if (work.attendanceStatus !== 'BELUM') androidGpsFail_('ATTENDANCE_UNAVAILABLE', 'Status absensi belum dapat dipastikan. Periksa identitas akun.');
  var now = Date.now();
  if (typeof body.lat !== 'number' || typeof body.lon !== 'number' || !Number.isFinite(body.lat) || !Number.isFinite(body.lon)
      || Math.abs(body.lat)>90 || Math.abs(body.lon)>180 || typeof body.capturedAt !== 'number' || !Number.isFinite(body.capturedAt)
      || body.capturedAt < now-120000 || body.capturedAt > now+60000) androidGpsFail_('INVALID_LOCATION','Lokasi absensi belum valid. Ambil lokasi terbaru.');
  var photo = body.fotoBase64 || '';
  if (aturanUntukKaryawan_(session.username,new Date()).wajib_foto_masuk || photo) {
    if (typeof photo !== 'string' || photo.length > 300000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(photo)) androidGpsFail_('PHOTO_REQUIRED','Foto selfie absensi wajib diambil.');
    var bytes;
    try { bytes = Utilities.base64Decode(photo.split(',')[1]); } catch(invalid) { androidGpsFail_('PHOTO_REQUIRED','Foto tidak valid. Ambil ulang selfie.'); }
    if (!bytes || bytes.length<64 || (bytes[0]&255)!==255 || (bytes[1]&255)!==216 || (bytes[bytes.length-2]&255)!==255 || (bytes[bytes.length-1]&255)!==217) androidGpsFail_('PHOTO_REQUIRED','Foto harus berupa JPEG yang valid.');
  } else photo = '';
  simpanDataAbsenDenganKunci_({username:session.username,nama:session.nama,role:session.role,tipeAbsen:'Masuk',statusKehadiran:'Hadir',lokasi:body.lat+', '+body.lon,
    fotoBase64:photo,catatan:'Masuk & Mulai Kerja dari APK',idWO:'',isLembur:false});
  SpreadsheetApp.flush();
  return {ok:true,started:true,attendanceStatus:'MASUK'};
}

// Called only after an attendance update, with the same script lock held.
function akhiriRadarKerja_(nama) {
  try { akhiriRadarKerjaInternal_(nama); }
  catch (cleanup) { console.warn('Absensi tersimpan; pembersihan radar menunggu pemeriksaan ulang APK.'); }
}

function akhiriRadarKerjaInternal_(nama) {
  var rows = SpreadsheetApp.openByUrl(DB_URL).getSheetByName('Users').getDataRange().getValues();
  var props = PropertiesService.getScriptProperties();
  rows.slice(1).forEach(function(row) {
    if (String(row[2]).trim() !== String(nama).trim()) return;
    var userHash = androidGpsHash_(String(row[0]).trim().toLowerCase());
    try {
      androidGpsWrite_('android_' + userHash, null);
      var hash = props.getProperty('AGPS_OWNER_' + userHash); var raw = hash && props.getProperty('AGPS_SESSION_' + hash);
      if (raw) { var session = JSON.parse(raw); session.lastSent = 0; props.setProperty('AGPS_SESSION_' + hash, JSON.stringify(session)); }
    } catch (cleanup) { console.warn('Pembersihan marker akan dicoba ulang saat APK memeriksa status kerja.'); }
  });
}

function androidGpsLogout_(body) {
  // A repeated logout is harmless; invalid tokens cannot remove anyone else's marker.
  if (typeof body.token !== 'string' || !/^[a-f0-9]{64}$/i.test(body.token)) return {ok: true};
  var hash = androidGpsHash_(body.token); var props = PropertiesService.getScriptProperties();
  var raw = props.getProperty('AGPS_SESSION_' + hash); var session;
  try { session = raw && JSON.parse(raw); } catch (invalid) {}
  props.deleteProperty('AGPS_SESSION_' + hash);
  if (session && props.getProperty('AGPS_OWNER_' + session.userHash) === hash) {
    props.deleteProperty('AGPS_OWNER_' + session.userHash);
    try { androidGpsWrite_('android_' + session.userHash, null); }
    catch (offline) { return {ok: true, markerCleanupPending: true}; }
  }
  return {ok: true};
}

function androidGpsWrite_(key, value) {
  if (!/^android_[a-f0-9]{64}$/.test(key)) androidGpsFail_('SERVER_ERROR', 'Kunci lokasi tidak valid.');
  var secret = PropertiesService.getScriptProperties().getProperty('ANDROID_GPS_FIREBASE_AUTH');
  var url = ANDROID_GPS_DATABASE_ + '/tracking_teknisi/' + key + '.json';
  if (secret) url += '?auth=' + encodeURIComponent(secret);
  // Existing Firebase rules remain authoritative. Never retry by relaxing those rules.
  var response = UrlFetchApp.fetch(url, {method: 'put', contentType: 'application/json', payload: JSON.stringify(value), muteHttpExceptions: true});
  if (response.getResponseCode() < 200 || response.getResponseCode() >= 300) androidGpsFail_('RADAR_UNAVAILABLE', 'Server tidak dapat menulis lokasi ke Radar. Admin perlu memeriksa koneksi dan izin Firebase.');
}

// Browser proof never appears in the QR. All state transitions hold the script lock.
var WEB_QR_TTL_ = 120000;
function webQrLock_(callback) {
  var lock=LockService.getScriptLock();
  if(!lock.tryLock(5000))throw new Error('Server sibuk. Silakan coba kembali.');
  try{return callback();}finally{lock.releaseLock();}
}
function webQrId_(id) {
  if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id))throw new Error('QR login tidak valid.');
  return 'WEB_QR_V1_'+androidGpsHash_(id);
}
function webQrRead_(id) {
  var key=webQrId_(id),raw=CacheService.getScriptCache().get(key),item;
  try{item=raw&&JSON.parse(raw);}catch(invalid){}
  if(!item||item.expiresAt<=Date.now())androidGpsFail_('QR_EXPIRED','QR kedaluwarsa. Buat QR baru di web.');
  return item;
}
function webQrSave_(id,item) {
  CacheService.getScriptCache().put(webQrId_(id),JSON.stringify(item),Math.max(1,Math.ceil((item.expiresAt-Date.now())/1000)));
}
function buatQrLoginWeb(challenge,device) {
  if(typeof challenge!=='string'||!/^[a-f0-9]{64}$/.test(challenge))throw new Error('Browser belum siap. Muat ulang halaman.');
  return webQrLock_(function(){
    var id=Utilities.getUuid().replace(/-/g,'')+Utilities.getUuid().replace(/-/g,'');
    var matchCode=String(parseInt(androidGpsHash_(id).slice(0,8),16)%1000000).padStart(6,'0');
    var item={challenge:challenge,device:String(device||'Browser web').replace(/[\x00-\x1f<>]/g,'').slice(0,100),
      matchCode:matchCode,expiresAt:Date.now()+WEB_QR_TTL_,state:'PENDING'};
    webQrSave_(id,item);
    return {id:id,payload:'gdap-login:v1:'+id,matchCode:matchCode,expiresAt:item.expiresAt};
  });
}
function webQrProof_(item,proof) {
  if(typeof proof!=='string'||!/^[a-f0-9]{64}$/.test(proof)||item.challenge!==androidGpsHash_(proof))throw new Error('Permintaan bukan milik browser ini.');
}
function cekQrLoginWeb(id,proof) {
  return webQrLock_(function(){
    var item=webQrRead_(id);webQrProof_(item,proof);
    if(item.state==='PENDING')return {state:'PENDING',expiresAt:item.expiresAt};
    var record=androidGpsSessionHash_(item.androidHash),user=record.value;
    // Retries after a lost network response return the same session, never a second session.
    if(!item.result){
      item.result={nama:user.nama,role:user.role,username:user.username,token:buatSesiWeb_(user.username,undefined,record.hash)};
      item.state='REDEEMED';webQrSave_(id,item);
    }else sesiWeb_(item.result.token);
    return {state:'APPROVED',session:item.result};
  });
}
function batalQrLoginWeb(id,proof) {
  return webQrLock_(function(){
    var item;
    try{item=webQrRead_(id);}catch(expired){return true;}
    webQrProof_(item,proof);CacheService.getScriptCache().remove(webQrId_(id));return true;
  });
}
function androidQrId_(body) {
  if(typeof body.qr!=='string'||!/^gdap-login:v1:[a-f0-9]{64}$/.test(body.qr))androidGpsFail_('INVALID_QR','Gunakan QR Login Web dari halaman GDAP.');
  return body.qr.slice('gdap-login:v1:'.length);
}
// Advisory preview only; approval rechecks session and QR state under the script lock.
function androidQrPreview_(body,context) {
  androidGpsSession_(body.token,context);
  var id=androidQrId_(body),item=webQrRead_(id);
  if(item.state!=='PENDING')androidGpsFail_('QR_USED','QR sudah disetujui. Buat QR baru bila diperlukan.');
  return {ok:true,device:item.device,matchCode:item.matchCode,expiresAt:item.expiresAt,application:'PT GLOBAL DATA AKSES PERSADA'};
}
function androidQrApprove_(body,context) {
  var record=androidGpsSession_(body.token,context),id=androidQrId_(body),item=webQrRead_(id);
  if(typeof body.matchCode!=='string'||item.matchCode!==body.matchCode)androidGpsFail_('INVALID_QR','Konfirmasi QR tidak sesuai. Scan ulang.');
  if(item.state!=='PENDING') {
    if(item.androidHash===record.hash)return {ok:true,approved:true};
    androidGpsFail_('QR_USED','QR sudah digunakan akun lain.');
  }
  item.androidHash=record.hash;item.state='APPROVED';webQrSave_(id,item);
  return {ok:true,approved:true};
}
