/** Credential compatibility release. No migration is enabled by installing this file. */
var CREDENTIAL_RELEASE_ = 'gdap-credentials-20261119-v1';
var CREDENTIAL_ROUNDS_ = 600000;
var CREDENTIAL_CONFIG_KEY_ = 'GDAP_CREDENTIAL_STORAGE_V1';
function credentialConfig_() {
  var raw=PropertiesService.getScriptProperties().getProperty(CREDENTIAL_CONFIG_KEY_);
  if(!raw)return {mode:'compat',epoch:'legacy'};
  var config;try{config=JSON.parse(raw);}catch(e){throw Error('Konfigurasi keamanan akun tidak valid.');}
  if(!config||config.release!==CREDENTIAL_RELEASE_||['compat','active'].indexOf(config.mode)<0||typeof config.epoch!=='string'||(config.mode==='active'&&!/^[0-9a-f-]{36}$/i.test(config.epoch)))throw Error('Konfigurasi keamanan akun tidak valid.');
  return config;
}
function credentialPassword_(password) {
  if(typeof password!=='string'||!password.length||password.length>256)throw Error('Password wajib berupa teks 1–256 karakter.');
  try{encodeURIComponent(password);}catch(e){throw Error('Karakter password tidak valid.');}
  return password; // Do not trim, normalize Unicode, or truncate the password.
}
function credentialEqual_(a,b) {
  if(typeof a!=='string'||typeof b!=='string')return false;
  var diff=a.length^b.length,length=Math.max(a.length,b.length);
  for(var i=0;i<length;i++)diff|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);
  return diff===0;
}
function credentialParse_(stored) {
  if(typeof stored!=='string')stored=String(stored===null||stored===undefined?'':stored);
  var m=/^\$gdap\$pbkdf2-sha256\$1\$600000\$([0-9a-f]{64})\$([0-9a-f]{64})$/.exec(stored);
  return m?{salt:m[1],hash:m[2]}:null;
}
function credentialType_(stored) {
  stored=String(stored===undefined||stored===null?'':stored);
  if(!stored)return 'empty';if(credentialParse_(stored))return 'pbkdf2';
  return stored.indexOf('$gdap$')===0?'invalid':'legacy';
}
function credentialHex_(bytes) {return Array.prototype.map.call(bytes,function(b){return ('0'+(b&255).toString(16)).slice(-2);}).join('');}
function credentialBytes_(hex) {return Uint8Array.from(hex.match(/../g).map(function(v){return parseInt(v,16);}));}
function credentialDerive_(password,salt) {
  credentialPassword_(password);
  if(typeof salt!=='string'||!/^[0-9a-f]{64}$/.test(salt))throw Error('Salt password tidak valid.');
  var bytes=Uint8Array.from(Utilities.newBlob(password,'text/plain').getBytes().map(function(v){return v&255;})),derived;
  try{derived=GDAPPasswordCrypto_.pbkdf2Sha256(bytes,credentialBytes_(salt),CREDENTIAL_ROUNDS_);return credentialHex_(derived);}
  finally{bytes.fill(0);if(derived)derived.fill(0);}
}
function credentialEncode_(password) {
  // Salt is public uniqueness material, not a password, token, or encryption key.
  var salt=(Utilities.getUuid()+Utilities.getUuid()).replace(/-/g,'').toLowerCase();
  if(!/^[0-9a-f]{64}$/.test(salt))throw Error('Salt password tidak tersedia.');
  return '$gdap$pbkdf2-sha256$1$600000$'+salt+'$'+credentialDerive_(password,salt);
}
function credentialVerify_(password,stored) {
  try{credentialPassword_(password);}catch(e){return false;}
  stored=String(stored===undefined||stored===null?'':stored);
  var parsed=credentialParse_(stored);
  if(parsed)return credentialEqual_(credentialDerive_(password,parsed.salt),parsed.hash);
  if(credentialType_(stored)!=='legacy')return false;
  return credentialEqual_(password,stored);
}
function credentialWrite_(password,previous) {
  credentialPassword_(password);
  var config=credentialConfig_();
  // Preserve a hashed account even while another deployment is in compatibility mode.
  if(config.mode==='active'||String(previous||'').indexOf('$gdap$')===0)return credentialEncode_(password);
  if(password.indexOf('$gdap$')===0)throw Error('Awalan password tersebut dicadangkan untuk format keamanan.');
  return password; // Compatibility only: production readers must be upgraded first.
}
function credentialRef_(stored) {return 'stored-v1:'+androidGpsHash_(String(stored));}
function credentialSessionRef_(stored) {
  // During staging, old deployments must still understand newly issued sessions.
  if(credentialConfig_().mode==='compat'&&credentialType_(stored)==='legacy')return androidGpsHash_(String(stored));
  return credentialRef_(stored);
}
function credentialSessionMatches_(session,stored,allowParent) {
  var config=credentialConfig_(),type=credentialType_(stored);
  if(type==='empty'||type==='invalid')return false;
  if(config.mode==='active'&&session.credentialEpoch!==config.epoch)return false;
  if(session.credentialScheme==='stored-v1')return credentialEqual_(session.credential,credentialRef_(stored));
  // Existing sessions remain compatible before activation. Active mode expires them.
  if(config.mode==='active'||type!=='legacy')return false;
  if(session.credential===null&&allowParent&&session.androidHash)return true;
  return typeof session.credential==='string'&&credentialEqual_(session.credential,androidGpsHash_(String(stored)));
}
function credentialAccountRef_(username) {
  var sheet=SpreadsheetApp.openByUrl(DB_URL).getSheetByName('Users');if(!sheet)throw Error('Database akun tidak tersedia.');
  var rows=sheet.getDataRange().getValues(),found=rows.slice(1).filter(function(row){return String(row[0]).trim().toLowerCase()===username;});
  if(found.length!==1||['invalid','empty'].indexOf(credentialType_(found[0][1]))>=0)throw Error('Akun berubah. Silakan login kembali.');
  return credentialSessionRef_(found[0][1]);
}
function credentialLoginLock_(run) {
  var lock=LockService.getScriptLock();
  if(!lock.tryLock(5000)){var error=new Error('Server sibuk. Silakan coba kembali.');error.credentialBusy=true;throw error;}
  try{return run();}finally{lock.releaseLock();}
}
function credentialBeginLogin_(username,password,channel) {
  if(typeof username!=='string'||username.length>128||!username.trim())throw Error('Username atau Password salah!');
  credentialPassword_(password);username=username.trim().toLowerCase();
  credentialLoginLock_(function(){
    var cache=CacheService.getScriptCache(),key=(channel==='web'?'WEB_LOGIN_':'android_login_')+androidGpsHash_(username),attempts=Number(cache.get(key)||0);
    if(attempts>=8){var error=new Error('Terlalu banyak percobaan. Tunggu satu menit.');error.credentialRateLimited=true;throw error;}
    // Reserve every attempt before expensive work. Concurrent requests cannot reset each other's failures.
    cache.put(key,String(attempts+1),60);
  });
  return credentialPrepareLogin_(username,password,channel);
}
function credentialPrepareLogin_(username,password,channel) {
  if(typeof username!=='string'||username.length>128)throw Error('Username atau Password salah!');
  username=username.trim().toLowerCase();credentialPassword_(password);
  var sheet=SpreadsheetApp.openByUrl(DB_URL).getSheetByName('Users');if(!sheet)throw Error('Database akun tidak tersedia.');
  var rows=sheet.getDataRange().getValues(),matches=[];
  for(var i=1;i<rows.length;i++)if(String(rows[i][0]).trim().toLowerCase()===username)matches.push(i);
  if(matches.length!==1)throw Error('Username atau Password salah!');
  var index=matches[0],role=normalisasiRole_(rows[index][3]);
  if(['Administrator','Super Admin','Admin','Teknisi','Sales Utama'].indexOf(role)<0||!credentialVerify_(password,rows[index][1]))throw Error('Username atau Password salah!');
  if(channel==='web'&&role!=='Administrator')throw Error('Akun ini wajib login web melalui QR dari APK yang sudah login.');
  var cfg=credentialConfig_(),stored=String(rows[index][1]);
  // PBKDF2 verification and optional derivation run with no script lock held.
  var encoded=cfg.mode==='active'&&credentialType_(stored)==='legacy'?credentialEncode_(password):null;
  return {sheet:sheet,rowIndex:index+1,username:username,nama:String(rows[index][2]),role:role,stored:stored,encoded:encoded,mode:cfg.mode,epoch:cfg.epoch};
}
function credentialFinishLogin_(prepared) {
  var cfg=credentialConfig_();
  if(cfg.mode!==prepared.mode||cfg.epoch!==prepared.epoch)throw Error('Konfigurasi akun berubah. Silakan login kembali.');
  var rows=prepared.sheet.getDataRange().getValues(),found=[];
  for(var i=1;i<rows.length;i++)if(String(rows[i][0]).trim().toLowerCase()===prepared.username)found.push(i);
  if(found.length!==1||found[0]+1!==prepared.rowIndex)throw Error('Akun berubah saat login. Silakan coba kembali.');
  var row=rows[found[0]];
  if(String(row[1])!==prepared.stored||String(row[2])!==prepared.nama||normalisasiRole_(row[3])!==prepared.role)throw Error('Akun berubah saat login. Silakan coba kembali.');
  var stored=prepared.stored;
  if(prepared.encoded){prepared.sheet.getRange(prepared.rowIndex,2).setValue(prepared.encoded);SpreadsheetApp.flush();stored=prepared.encoded;}
  return {nama:prepared.nama,role:prepared.role,username:prepared.username,_authRef:credentialSessionRef_(stored),_authEpoch:cfg.epoch};
}
function getCredentialSecurityStatus(token) {
  maintenanceAdmin_(token);
  var config=credentialConfig_(),sheet=SpreadsheetApp.openByUrl(DB_URL).getSheetByName('Users');if(!sheet)throw Error('Database akun tidak tersedia.');
  var counts={legacy:0,pbkdf2:0,invalid:0,empty:0};sheet.getDataRange().getValues().slice(1).forEach(function(row){if(String(row[0]||'').trim())counts[credentialType_(row[1])]++;});
  return {release:CREDENTIAL_RELEASE_,mode:config.mode,counts:counts,algorithm:'PBKDF2-HMAC-SHA256',iterations:CREDENTIAL_ROUNDS_,activationAvailable:false,notice:config.mode==='compat'?'Mode kompatibilitas: data akun belum dimigrasi. Semua endpoint produksi dan APK harus memakai pembaca format baru sebelum aktivasi.':'Migrasi bertahap aktif saat login berhasil. Password pengguna tetap sama; sesi sebelum aktivasi harus login ulang.'};
}
function testCredentialSecurity(token) {
  var user=maintenanceAdmin_(token),cache=CacheService.getScriptCache(),key='CREDENTIAL_SELF_TEST_'+androidGpsHash_(user.username);
  if(cache.get(key))throw Error('Tunggu satu menit sebelum mengulang uji keamanan akun.');cache.put(key,'1',60);
  // Synthetic data only. No Users cell, credential configuration, or session is changed.
  var password='GDAP synthetic verification 2026',salt='000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f',start=Date.now();
  var derived=credentialDerive_(password,salt),duration=Date.now()-start;
  if(derived!=='b43308392a5d04c599522a060f5e4399024e1dac822e3925d2e424f8d722ba52')throw Error('Uji derivasi password gagal. Migrasi tetap tidak boleh diaktifkan.');
  var record='$gdap$pbkdf2-sha256$1$600000$'+salt+'$'+derived;
  if(!credentialVerify_(password,record)||credentialVerify_('x','$gdap$invalid')||credentialSessionMatches_({credentialScheme:'stored-v1',credential:credentialRef_(record),credentialEpoch:credentialConfig_().epoch},record+'x',false))throw Error('Uji verifikasi password gagal.');
  return {ok:true,iterations:CREDENTIAL_ROUNDS_,deriveMs:duration,totalMs:Date.now()-start,notice:'Vektor PBKDF2 cocok, verifikasi berhasil dan format rusak ditolak. Pengujian memakai data sintetis; tidak mengubah password, sesi, atau data akun.'};
}
