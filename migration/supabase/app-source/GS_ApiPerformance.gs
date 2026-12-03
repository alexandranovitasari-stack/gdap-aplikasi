/** Per-execution data only. Never persist account rows or authorization decisions. */
var ANDROID_PERFORMANCE_RELEASE_='android-perf-20261120-v1';
function androidApiMetric_() {
  return {started:Date.now(),action:'unknown',lockWaitMs:0,lockHeldMs:0,lockMeasured:false,usersReads:null};
}
function androidApiAction_(action) {
  return ['login','location','logout','web_ticket','web_claim','work_status','start_shift','qr_preview','qr_approve'].indexOf(action)>=0?action:'unknown';
}
function androidApiLog_(metric,reply) {
  // Allowlisted labels and numeric durations only: no body, names, IPs, coordinates or tokens.
  try{
    var codes=['BAD_REQUEST','BUSY','SESSION_EXPIRED','LOGIN_FAILED','RATE_LIMIT','NOT_WORKING','INVALID_LOCATION','ROLE_EXCLUDED','RADAR_UNAVAILABLE','INVALID_TICKET','QR_EXPIRED','QR_USED','INVALID_QR','ACCESS_DENIED','ATTENDANCE_CLOSED','ATTENDANCE_UNAVAILABLE','PHOTO_REQUIRED'];
    console.log(JSON.stringify({event:'GDAP_ANDROID_PERF_V1',release:ANDROID_PERFORMANCE_RELEASE_,action:androidApiAction_(metric.action),elapsedMs:Math.max(0,Date.now()-metric.started),lockMeasured:metric.lockMeasured,lockWaitMs:metric.lockMeasured?metric.lockWaitMs:null,lockHeldMs:metric.lockMeasured?metric.lockHeldMs:null,contextUsersReads:metric.usersReads,ok:!!reply&&reply.ok===true,result:reply&&reply.ok===true?'OK':codes.indexOf(reply&&reply.code)>=0?reply.code:'SERVER_ERROR'}));
  }catch(ignored){/* Diagnostics must never change the API response. */}
}
function androidApiLock_(callback,metric) {
  var lock=LockService.getScriptLock(),start=Date.now(),acquired=lock.tryLock(5000);
  if(metric){metric.lockMeasured=true;metric.lockWaitMs+=Date.now()-start;}
  if(!acquired)androidGpsFail_('BUSY','Server sedang sibuk. Silakan coba kembali.');
  var held=Date.now();
  try{return callback();}finally{if(metric)metric.lockHeldMs+=Date.now()-held;lock.releaseLock();}
}
function androidApiContext_(metric) {
  if(metric&&metric.usersReads===null)metric.usersReads=0;
  return {users:null,metric:metric||null};
}
function androidApiUsers_(context) {
  if(context&&context.users!==null)return context.users;
  var sheet=SpreadsheetApp.openByUrl(DB_URL).getSheetByName('Users');
  if(!sheet)androidGpsFail_('SERVER_ERROR','Database akun tidak tersedia.');
  var rows=sheet.getDataRange().getValues();
  if(context){context.users=rows;if(context.metric)context.metric.usersReads++;}
  return rows;
}
function androidGpsWorkStatusRead_(body,metric) {
  var context=androidApiContext_(metric),record=androidGpsSession_(body.token,context);
  var work=record.value.role.trim().toUpperCase()==='ADMINISTRATOR'?{working:false,attendanceStatus:'Administrator',shiftKey:'',startedAt:0,leaseMs:0}:statusKerjaRadar_(record.value.nama,context);
  if(!work.working&&record.value.lastSent){
    // Discard the unlocked snapshot before cleanup. A shift/login may have changed while waiting.
    return androidApiLock_(function(){return androidGpsWorkStatus_(body,androidApiContext_(metric));},metric);
  }
  work.startRequiresPhoto=ANDROID_START_REQUIRES_PHOTO_;work.ok=true;return work;
}
function measureAndroidApiRead(token) {
  maintenanceAdmin_(token);
  var cache=CacheService.getScriptCache(),key='ANDROID_PERF_PROBE_'+androidGpsHash_(token);
  if(cache.get(key))throw Error('Tunggu satu menit sebelum mengulang pengukuran.');cache.put(key,'1',60);
  var metric=androidApiMetric_(),context=androidApiContext_(metric),start=Date.now();
  var first=androidApiUsers_(context),readMs=Date.now()-start;
  var reused=androidApiUsers_(context)===first;
  // Exercise HTTP dispatch with a deliberately invalid token. Never impersonate a real phone.
  var rejected=JSON.parse(doPost({postData:{contents:'{"action":"qr_preview","token":""}'}}).getContent());
  if(!rejected||rejected.ok!==false||rejected.code!=='SESSION_EXPIRED')throw Error('Pemeriksaan penolakan sesi API belum berhasil.');
  return {release:ANDROID_PERFORMANCE_RELEASE_,serverMs:Date.now()-metric.started,usersReadMs:readMs,usersReads:metric.usersReads,snapshotReused:reused,unauthenticatedRejected:true,notice:'Sampel baca server; permintaan API tanpa sesi ditolak. Tidak menulis GPS, absensi, atau data akun. Ini bukan hasil uji beban maupun p95 trafik karyawan.'};
}
