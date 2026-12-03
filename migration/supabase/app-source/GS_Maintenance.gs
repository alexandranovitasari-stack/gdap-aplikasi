/** Maintenance is deliberately outside editable role grants: Administrator only. */
var MAINTENANCE_VERSION_ = '2026-11-19-v1';
var MAINTENANCE_JOBS_ = [
  {key:'database',legacy:'backupDatabaseSpreadsheet',handler:'maintenanceDatabaseClock_',hour:23,label:'Backup database',window:'23.00–24.00 WIB'},
  {key:'attendance',legacy:'robotSapuBersihAbsensi',handler:'maintenanceAttendanceClock_',hour:5,label:'Penutupan sesi absensi tertinggal',window:'05.00–06.00 WIB'}
];
function maintenanceAdmin_(token) {
  // Reject forged clock-event objects and missing tokens before any side effect.
  if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))throw Error('Pemeliharaan memerlukan sesi Administrator yang valid.');
  var user=sesiWeb_(token);
  if(!user||user.role!=='Administrator')throw Error('Pemeliharaan hanya untuk Administrator.');
  return user;
}
function maintenanceDatabase_() {
  if(typeof DB_URL!=='string'||!/^https:\/\/docs\.google\.com\/spreadsheets\/d\/[A-Za-z0-9_-]+/.test(DB_URL))throw Error('Database utama belum dikonfigurasi dengan benar.');
  return SpreadsheetApp.openByUrl(DB_URL);
}
function maintenanceTriggerRows_() {
  return ScriptApp.getProjectTriggers().map(function(t){return {id:String(t.getUniqueId()),handler:t.getHandlerFunction(),clock:t.getEventType()===ScriptApp.EventType.CLOCK,trigger:t};});
}
function maintenanceFingerprint_(rows) {
  return JSON.stringify(rows.map(function(r){return [r.id,r.handler,r.clock];}).sort(function(a,b){return a[0].localeCompare(b[0]);}));
}
function maintenanceRegistry_(key) {
  var raw=PropertiesService.getScriptProperties().getProperty('MAINTENANCE_JOB_'+key);
  if(!raw)return null;
  try{return JSON.parse(raw);}catch(e){throw Error('Registrasi jadwal rusak. Hubungi pengelola project.');}
}
function maintenanceStatus_(rows) {
  var jobs=MAINTENANCE_JOBS_.map(function(job){var registry=maintenanceRegistry_(job.key),legacy=rows.filter(function(r){return r.handler===job.legacy;}),active=rows.filter(function(r){return r.handler===job.handler;});
    return {key:job.key,label:job.label,window:job.window,legacyCount:legacy.length,privateCount:active.length,secured:!!(registry&&active.length===1&&active[0].clock&&active[0].id===registry.id&&!legacy.length),lastRun:maintenanceLastRun_(job.key)};
  });
  return {version:MAINTENANCE_VERSION_,jobs:jobs,obsoleteCount:rows.filter(function(r){return r.handler==='jalankanBackupOtomatisHarianGIS';}).length,timezone:'Asia/Jakarta',notice:'Daftar hanya mencakup pemicu milik akun Google yang menjalankan aplikasi. Pemicu milik akun lain perlu diperiksa oleh pemiliknya.'};
}
function maintenanceLastRun_(key) {
  var raw=PropertiesService.getScriptProperties().getProperty('MAINTENANCE_LAST_'+key);
  if(!raw)return null;try{return JSON.parse(raw);}catch(e){return null;}
}
function getMaintenanceStatus(token) {
  maintenanceAdmin_(token);
  return maintenanceStatus_(maintenanceTriggerRows_());
}
function maintenancePlan_(rows,user,token) {
  // The hours below were inventoried in the GAS trigger UI before this migration.
  // GAS exposes no API to recover an existing clock trigger's full schedule.
  var actions=[];
  MAINTENANCE_JOBS_.forEach(function(job){
    var old=rows.filter(function(r){return r.handler===job.legacy;}),active=rows.filter(function(r){return r.handler===job.handler;}),reg=maintenanceRegistry_(job.key);
    if(old.length>1||active.length>1||old.some(function(r){return !r.clock;})||active.some(function(r){return !r.clock;}))throw Error('Jadwal '+job.label+' tidak sesuai inventaris; periksa pemicu di editor.');
    if(active.length&&(!reg||reg.id!==active[0].id))throw Error('Pemicu privat belum terdaftar; periksa sebelum migrasi.');
    if(old.length)actions.push({key:job.key,label:job.label,window:job.window,create:!active.length,remove:old.map(function(r){return r.id;})});
  });
  var obsolete=rows.filter(function(r){return r.handler==='jalankanBackupOtomatisHarianGIS';});
  if(obsolete.some(function(r){return !r.clock;}))throw Error('Pemicu GIS usang bukan pemicu waktu; periksa editor.');
  if(obsolete.length&&typeof jalankanBackupOtomatisHarianGIS!=='undefined')throw Error('Fungsi backup GIS tersedia kembali. Rencana lama tidak dapat diterapkan.');
  var db=maintenanceDatabase_();
  if(typeof ID_SPREADSHEET_GIS==='undefined'||db.getId()!==ID_SPREADSHEET_GIS)throw Error('Backup utama belum dipastikan mencakup database GIS. Migrasi dibatalkan.');
  Object.keys(GIS_SCHEMA).forEach(function(kind){if(!db.getSheetByName(GIS_SCHEMA[kind][0]))throw Error('Tabel GIS wajib belum lengkap.');});
  var backup=MAINTENANCE_JOBS_[0],hasBackup=rows.some(function(r){return r.clock&&(r.handler===backup.legacy||r.handler===backup.handler);});
  if(obsolete.length&&!hasBackup)throw Error('Tidak ada jadwal backup database pengganti; pemicu GIS tidak dipensiunkan.');
  return {owner:user.username,session:androidGpsHash_(token),created:Date.now(),version:MAINTENANCE_VERSION_,fingerprint:maintenanceFingerprint_(rows),actions:actions,obsolete:obsolete.map(function(r){return r.id;})};
}
function previewMaintenanceSecurity(token) {
  var user=maintenanceAdmin_(token),plan=maintenancePlan_(maintenanceTriggerRows_(),user,token),id=Utilities.getUuid();
  CacheService.getScriptCache().put('MAINTENANCE_PLAN_'+id,JSON.stringify(plan),600);
  return {plan:id,expiresAt:plan.created+600000,actions:plan.actions.map(function(a){return {label:a.label,window:a.window};}),retireObsolete:plan.obsolete.length,notice:'Dua jadwal dipindahkan ke handler privat pada rentang jam yang sama. Menit eksekusi dipilih ulang oleh Google. Trigger GIS tanpa fungsi dipensiunkan; backup database utuh mencakup GIS. Data dan berkas backup tidak dihapus.'};
}
function applyMaintenanceSecurity(data,token) {
  var user=maintenanceAdmin_(token);
  if(!data||typeof data.plan!=='string'||!/^[0-9a-f-]{36}$/i.test(data.plan)||data.confirm!=='AMANKAN JADWAL')throw Error('Pratinjau pengamanan jadwal diperlukan.');
  var lock=LockService.getScriptLock();if(!lock.tryLock(20000))throw Error('Pemeliharaan sedang digunakan. Coba lagi.');
  try{
    var cache=CacheService.getScriptCache(),cacheKey='MAINTENANCE_PLAN_'+data.plan,raw=cache.get(cacheKey),plan=raw&&JSON.parse(raw);
    if(!plan||plan.owner!==user.username||plan.session!==androidGpsHash_(token)||plan.version!==MAINTENANCE_VERSION_||Date.now()-plan.created>600000)throw Error('Pratinjau kedaluwarsa atau sesi berbeda. Buat pratinjau baru.');
    var rows=maintenanceTriggerRows_();
    if(plan.fingerprint!==maintenanceFingerprint_(rows))throw Error('Daftar pemicu berubah. Buat pratinjau baru.');
    // Validate the database and all registrations again before changing any trigger.
    var current=maintenancePlan_(rows,user,token);
    if(JSON.stringify(current.actions)!==JSON.stringify(plan.actions)||JSON.stringify(current.obsolete)!==JSON.stringify(plan.obsolete))throw Error('Rencana pemeliharaan berubah.');
    cache.remove(cacheKey); // Single-use; a partial failure requires a fresh inventory.
    plan.actions.forEach(function(action){
      var job=MAINTENANCE_JOBS_.find(function(j){return j.key===action.key;});
      if(action.create){
        var trigger=ScriptApp.newTrigger(job.handler).timeBased().everyDays(1).atHour(job.hour).inTimezone('Asia/Jakarta').create();
        try{PropertiesService.getScriptProperties().setProperty('MAINTENANCE_JOB_'+job.key,JSON.stringify({id:String(trigger.getUniqueId()),handler:job.handler,hour:job.hour,timezone:'Asia/Jakarta',version:MAINTENANCE_VERSION_}));}
        catch(registrationError){ScriptApp.deleteTrigger(trigger);throw registrationError;}
      }
      // A registered replacement always exists before its old entry is removed.
      action.remove.forEach(function(id){ScriptApp.deleteTrigger(rows.find(function(r){return r.id===id;}).trigger);});
    });
    plan.obsolete.forEach(function(id){ScriptApp.deleteTrigger(rows.find(function(r){return r.id===id;}).trigger);});
    return maintenanceStatus_(maintenanceTriggerRows_());
  }finally{lock.releaseLock();}
}
function maintenanceClock_(key,event,run) {
  var job=MAINTENANCE_JOBS_.find(function(j){return j.key===key;}),reg=maintenanceRegistry_(key);
  if(!event||!reg||String(event.triggerUid)!==reg.id||!maintenanceTriggerRows_().some(function(r){return r.id===reg.id&&r.handler===job.handler&&r.clock;}))throw Error('Pemicu pemeliharaan tidak terdaftar.');
  var props=PropertiesService.getScriptProperties(),started=new Date().toISOString();
  try{
    var result=run();if(result&&result.sukses===false)throw Error('Backup database gagal. Periksa log eksekusi.');
    props.setProperty('MAINTENANCE_LAST_'+key,JSON.stringify({started:started,finished:new Date().toISOString(),ok:true}));return result;
  }catch(e){props.setProperty('MAINTENANCE_LAST_'+key,JSON.stringify({started:started,finished:new Date().toISOString(),ok:false}));throw e;}
}
// Private clock handlers cannot be called by google.script.run.
function maintenanceDatabaseClock_(event) {return maintenanceClock_('database',event,backupDatabaseSpreadsheet_);}
function maintenanceAttendanceClock_(event) {return maintenanceClock_('attendance',event,function(){return tutupSesiAbsensiTertinggal_(new Date());});}
