/** Installing this module does not enable migration. Only a confirmed production plan does. */
var CREDENTIAL_PRODUCTION_URL_='https://script.google.com/macros/s/AKfycbyFsmI_2pw5BHGvb3pml1EK1sx8_UI-De7Ig-CGEYDi3ALtWC4ORCwsjIzFJk4hvV0DFg/exec';
var CREDENTIAL_ACTIVATION_PLAN_='CREDENTIAL_ACTIVATION_PLAN_';
function credentialActivationSnapshot_() {
  var sheet=SpreadsheetApp.openByUrl(DB_URL).getSheetByName('Users');
  if(!sheet)throw Error('Database akun tidak tersedia.');
  var rows=sheet.getDataRange().getValues(),seen=Object.create(null),duplicates=0,invalidRoles=0;
  var counts={legacy:0,pbkdf2:0,invalid:0,empty:0};
  rows.slice(1).forEach(function(row){
    var name=String(row[0]||'').trim().toLowerCase();if(!name)return;
    if(seen[name])duplicates++;seen[name]=true;counts[credentialType_(row[1])]++;
    if(['Administrator','Super Admin','Admin','Teknisi','Sales Utama'].indexOf(normalisasiRole_(row[3]))<0)invalidRoles++;
  });
  // The fingerprint stays on the server; never return credential material to the browser.
  return {fingerprint:androidGpsHash_(JSON.stringify(rows)),counts:counts,duplicates:duplicates,invalidRoles:invalidRoles,total:Object.keys(seen).length};
}
function credentialActivationBackup_() {
  var raw=PropertiesService.getScriptProperties().getProperty('MAINTENANCE_LAST_database'),last;
  try{last=JSON.parse(raw||'null');}catch(e){last=null;}
  var finished=last&&Date.parse(last.finished),age=Date.now()-finished;
  return {ok:!!last&&last.ok===true&&Number.isFinite(finished)&&age>=0&&age<86400000,finished:Number.isFinite(finished)?new Date(finished).toISOString():null};
}
function credentialActivationCheck_(snapshot,backup) {
  if(!snapshot.total||snapshot.duplicates||snapshot.invalidRoles||snapshot.counts.invalid||snapshot.counts.empty)throw Error('Data akun perlu diperiksa: akun kosong, duplikat, role, atau format password tidak valid.');
  if(!backup.ok)throw Error('Aktivasi memerlukan backup database yang berhasil dalam 24 jam terakhir.');
}
function previewCredentialActivation(token) {
  var user=maintenanceAdmin_(token),config=credentialConfig_();
  if(config.mode==='active')throw Error('Migrasi sudah aktif. Periksa format akun untuk melihat progresnya.');
  var snapshot=credentialActivationSnapshot_(),backup=credentialActivationBackup_();
  credentialActivationCheck_(snapshot,backup);
  // Uses the existing synthetic vector and its per-admin rate limit. No account is converted.
  var proof=testCredentialSecurity(token);
  if(!proof||proof.ok!==true)throw Error('Uji keamanan akun belum berhasil.');
  var id=Utilities.getUuid(),expires=Date.now()+600000;
  var plan={release:CREDENTIAL_RELEASE_,username:user.username,session:androidGpsHash_(token),fingerprint:snapshot.fingerprint,epoch:config.epoch,expires:expires};
  CacheService.getScriptCache().put(CREDENTIAL_ACTIVATION_PLAN_+id,JSON.stringify(plan),600);
  return {plan:id,expiresAt:new Date(expires).toISOString(),counts:snapshot.counts,backupFinished:backup.finished,production:ScriptApp.getService().getUrl()===CREDENTIAL_PRODUCTION_URL_,notice:'Aktivasi meminta seluruh pengguna login ulang. Password tetap sama; format penyimpanan akun lama dikonversi hanya setelah login berhasil. Pratinjau ini tidak mengubah akun atau sesi.'};
}
function applyCredentialActivation(data,token) {
  // Revalidate authorization inside the same short lock used by login finalization.
  return credentialLoginLock_(function(){
    var user=maintenanceAdmin_(token),config=credentialConfig_();
    if(config.mode==='active')return {active:true,alreadyActive:true,logoutRequired:false};
    if(ScriptApp.getService().getUrl()!==CREDENTIAL_PRODUCTION_URL_)throw Error('Aktivasi hanya dapat dilakukan dari aplikasi produksi utama.');
    if(!data||data.confirm!=='AKTIFKAN MIGRASI'||typeof data.plan!=='string'||!/^[0-9a-f-]{36}$/i.test(data.plan))throw Error('Konfirmasi aktivasi tidak valid.');
    var cache=CacheService.getScriptCache(),key=CREDENTIAL_ACTIVATION_PLAN_+data.plan,raw=cache.get(key),plan;
    try{plan=JSON.parse(raw||'null');}catch(e){plan=null;}
    if(!plan||plan.release!==CREDENTIAL_RELEASE_||plan.username!==user.username||plan.session!==androidGpsHash_(token)||plan.epoch!==config.epoch||!Number.isFinite(plan.expires)||plan.expires<=Date.now())throw Error('Pratinjau sudah kedaluwarsa atau berasal dari sesi lain. Buat pratinjau baru.');
    var snapshot=credentialActivationSnapshot_();credentialActivationCheck_(snapshot,credentialActivationBackup_());
    if(plan.fingerprint!==snapshot.fingerprint)throw Error('Data akun berubah sejak pratinjau. Buat pratinjau baru.');
    var properties=PropertiesService.getScriptProperties(),next={release:CREDENTIAL_RELEASE_,mode:'active',epoch:Utilities.getUuid(),activatedAt:new Date().toISOString(),activatedBy:user.username};
    properties.setProperty(CREDENTIAL_CONFIG_KEY_,JSON.stringify(next));
    // Commit the epoch first: stale sessions are rejected even if cleanup partially fails.
    var removed=0,cleanupFailed=0;
    try{Object.keys(properties.getProperties()).filter(function(k){return /^AGPS_(SESSION_|OWNER_)/.test(k);}).forEach(function(k){try{properties.deleteProperty(k);removed++;}catch(e){cleanupFailed++;}});}catch(e){cleanupFailed++;}
    try{cache.remove(key);cache.remove('WEB_'+androidGpsHash_(token));}catch(e){cleanupFailed++;}
    return {active:true,logoutRequired:true,activatedAt:next.activatedAt,removedAndroidRecords:removed,cleanupFailed:cleanupFailed,notice:'Migrasi bertahap aktif. Silakan login ulang menggunakan password yang sama. Akun dikonversi setelah login berhasil.'};
  });
}
