import {opaqueToken,sha256,verifyLegacyPassword,validPassword,encodePassword,testCredentialSecurity} from './credentials.mjs';
import {verifyLiveKit} from './livekit-verifier.mjs';
import {voiceJoinToken,cleanupVoice} from './voice-media.mjs';
import {cleanupWalkieFloor} from './walkie-provider.mjs';
import {containsInternalReference,createFileStore} from './files.mjs';
import {createBackupStore} from './backups.mjs';
import {canonicalRequest,woCreateMethods,validRequestId} from './wo-idempotency.mjs';
const hex64=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
const appUrl='https://gdap-dev-web.hendrik-nurdiansah5.workers.dev';
const operations=new Set(['getSesiAkses','logoutSesiWeb','getIPAM','getVLAN','addIPAM','updateIPAM','deleteIPAM','addVLAN','updateVLAN','deleteVLAN']);
const gisOperations=new Set(['getInfrastrukturGIS','getAreaGIS','simpanDataNode','updateDataNode','hapusDataNode','simpanDataKabel','hapusDataKabel','potongJalurKabel','simpanMatriksCoreNode','pratinjauMatriksVisualGIS','simpanMatriksVisualGIS','pratinjauPindahPonGIS','pindahPonGIS','pratinjauManuverGIS','simpanManuverGIS','pratinjauPenggantianSegmenGIS','gantiSegmenGIS']);
const operationalReads=new Set(['getSesiAkses','getDashboardData','getRekapHarian','getWorkOrders','getWorkOrderPage','getWorkOrderDetail','getRiwayatPelanggan','getWorkOrderById','getRiwayatPekerjaanTeknisi','getUsersListForDropdown','getUsersListFull','getIdentitasPerusahaan','getAturanAbsensi','cekStatusAbsenHariIni','getPendingLembur','getJadwalKehadiranKaryawan','getPusatJadwal','getJadwalMingguanKaryawan','getAturanOperasional','getPengaturanSistem','getSalesPSB','getDaftarPelanggan']);
const operationalWrites=new Set(['createTicket','updateTicket','deleteTicket','deleteTicketProyek','claimTicket','closeTicket','eksekusiLemparBursa','simpanWOProyek','updateTicketProyek','updateLaporanProyek','simpanDataAbsen','prosesValidasiLembur','simpanAturanOperasional','simpanPengaturanSistem','simpanTimJadwal','simpanJadwalMassal','simpanJadwalMingguanKaryawan']);
function safeKeys(value){if(!value||typeof value!=='object')return true;if(Array.isArray(value))return value.every(safeKeys);return Object.keys(value).every(key=>!['__proto__','constructor','prototype'].includes(key)&&safeKeys(value[key]));}
export function createCompatibleHandler({supabaseUrl,serverKey,origins=[],fetchImpl=fetch,cryptoImpl=crypto}){
 async function rpc(name,args){
  const res=await fetchImpl(supabaseUrl+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:serverKey,Authorization:'Bearer '+serverKey,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(15000)});
  const body=await res.json();if(!res.ok){const error=new Error('Server request failed');error.dbCode=body.code;throw error;}return body;
 }
 async function login(username,password,channel,issuedToken){
  if(typeof username!=='string'||!username.trim()||username.length>128)throw Object.assign(new Error('Login gagal.'),{code:'LOGIN_FAILED'});
  try{validPassword(password);}catch{throw Object.assign(new Error('Login gagal.'),{code:'LOGIN_FAILED'});}
  const begin=await rpc('gdap_login_begin',{username_input:username,channel_input:channel});
  if(begin.limited)throw Object.assign(new Error('Terlalu banyak percobaan. Tunggu sebelum mencoba lagi.'),{code:'RATE_LIMIT'});
  const valid=await verifyLegacyPassword(password,begin.passwordHash,cryptoImpl);
  const token=issuedToken||opaqueToken(cryptoImpl),result=await rpc('gdap_login_finish',{attempt_input:begin.attempt,verified_input:valid,token_hash_input:await sha256(token,cryptoImpl)});
  if(!result.ok)throw Object.assign(new Error(result.requiresQr?'Akun ini wajib login web melalui QR dari APK yang sudah login.':'Username atau password salah.'),{code:'LOGIN_FAILED'});
  return {...result,token};
 }
 const fileStore=createFileStore({supabaseUrl,serverKey,fetchImpl,cryptoImpl,rpc});
 const backupStore=createBackupStore({supabaseUrl,serverKey,fetchImpl,cryptoImpl,rpc});
 async function closeOverdue(tokenHash,clockHash){
  const auth={token_hash_input:tokenHash||null,clock_hash_input:clockHash||null},context=await rpc('gdap_attendance_maintenance_context',auth);
  if(context.skipped)return {skipped:true,closed:0};
  try{
   const {createOperationalWrites}=await import('./domain/operational-writes.mjs');const plan=createOperationalWrites(context).closeOverdue();
   const expected=Object.fromEntries(Object.entries(context.tables).filter(([,value])=>value&&value.revision).map(([key,value])=>[key,value.revision]));
   return await rpc('gdap_attendance_maintenance_commit',{...auth,id_input:context.runId,expected_revisions:expected,changes_input:plan.changes,effects_input:plan.effects,result_input:plan.result});
  }catch(error){try{await rpc('gdap_attendance_maintenance_commit',{...auth,id_input:context.runId,expected_revisions:{},changes_input:{},effects_input:[],result_input:0,error_input:'PLANNING_OR_COMMIT_FAILED'});}catch{}throw error;}
 }
 return async request=>{
  const origin=request.headers.get('Origin'),allowed=origin&&origins.includes(origin);
  const headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin',...(allowed?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS'}:{})};
  let android=false,method,voiceTokenRequest=false;
  const respond=(status,body)=>new Response(JSON.stringify(body),{status,headers});
  const fail=(status,code,message)=>respond(status,android?{ok:false,code,message}:{ok:false,error:{code,message}});
  if(origin&&!allowed)return fail(403,'ORIGIN_DENIED','Asal aplikasi tidak diizinkan.');
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(request.method!=='POST')return fail(405,'METHOD_NOT_ALLOWED','Gunakan POST.');
  if(!supabaseUrl||!serverKey)return fail(503,'NOT_CONFIGURED','Backend belum siap.');
  try{
   const text=await request.text();if(text.length>20000000)return fail(413,'TOO_LARGE','Permintaan terlalu besar.');
   let payload;try{payload=JSON.parse(text);}catch{return fail(400,'INVALID_JSON','Permintaan tidak valid.');}
   if(!payload||typeof payload!=='object'||Array.isArray(payload)||!safeKeys(payload)||containsInternalReference(payload))return fail(400,'INVALID_REQUEST','Permintaan tidak valid.');
   android=typeof payload.action==='string';
   if(android&&text.length>400000)return fail(413,'TOO_LARGE','Permintaan terlalu besar.');
   if(android&&payload.action!=='start_shift'&&text.length>8192)return fail(413,'TOO_LARGE','Permintaan terlalu besar.');
   method=payload.method;let args=payload.args||[];
   if(!android&&(!Array.isArray(args)||args.length>15))return fail(400,'INVALID_REQUEST','Permintaan tidak valid.');
   if(method==='panggilDenganAkses'){if(args.length!==3||!Array.isArray(args[2]))return fail(400,'INVALID_REQUEST','Permintaan tidak valid.');method=args[1];args=args[2];}
   if(!android&&method==='maintenanceTick'){
    if(args.length!==2||!['backup','attendance'].includes(args[0])||!hex64(args[1]))return fail(401,'INVALID_CLOCK','Pemicu tidak terdaftar.');
    const clockHash=await sha256(args[1],cryptoImpl);
    const result=args[0]==='backup'?await backupStore.create(null,clockHash):await closeOverdue(null,clockHash);
    if(args[0]==='backup')result.uploadCleanup=await fileStore.cleanup(null,clockHash);
    return respond(200,{ok:true,data:result});
   }
   if(!android&&['getFormSalesPublik','kirimFormSalesPublik'].includes(method)){
    const submit=method==='kirimFormSalesPublik';
    if(!hex64(args[0])||args.length!==(submit?2:1))return fail(400,'INVALID_LINK','Link pendaftaran tidak berlaku. Hubungi sales.');
    const linkHash=await sha256(args[0],cryptoImpl),context=await rpc('gdap_public_form_context',{token_hash_input:linkHash,submit_input:submit});
    if(!submit){
     const {createOperationalReads}=await import('./domain/operational-reads.mjs');
     try{return respond(200,{ok:true,data:createOperationalReads(context).publicSalesForm(args[0])});}
     catch{return fail(400,'INVALID_LINK','Link pendaftaran tidak aktif atau tidak berlaku. Hubungi sales.');}
    }
    const {createOperationalWrites}=await import('./domain/operational-writes.mjs');let plan;
    try{
     try{plan=createOperationalWrites(context).publicRegistration(args[0],args[1]);}
     catch(error){if(error.code!=='UPLOAD_REQUIRED')throw error;context.files=await fileStore.uploadPublic(args[1],linkHash);plan=createOperationalWrites(context).publicRegistration(args[0],args[1]);}
    }catch(error){return fail(error.code==='CONFLICT'?409:400,error.code==='CONFLICT'?'CONFLICT':'VALIDATION',String(error.message||'Pendaftaran belum dapat diproses.').slice(0,700));}
    if(plan.changes.Data_PSB)await rpc('gdap_public_form_commit',{token_hash_input:linkHash,link_revision:context.linkRevision,sales_revision:context.tables.Data_Sales_PSB.revision,psb_revision:context.tables.Data_PSB.revision,entry_input:plan.changes.Data_PSB});
    return respond(200,{ok:true,data:plan.result});
   }
   if(method==='prosesLogin'||android&&payload.action==='login'){
    const result=await login(android?payload.username:args[0],android?payload.password:args[1],android?'android':'web');
    return respond(200,android?result:{ok:true,data:result});
   }
   if(method==='loginWebAndroid'){
    if(args.length!==3||!hex64(args[2]))return fail(400,'INVALID_TICKET','Buka halaman masuk dari APK.');
    const code=opaqueToken(cryptoImpl),token=await sha256('gdap-android-claim-v1|'+code+'|'+args[2],cryptoImpl);
    const session=await login(args[0],args[1],'android',token);
    await rpc('gdap_handoff_create',{token_hash_input:await sha256(token,cryptoImpl),code_hash_input:await sha256(code,cryptoImpl),kind_input:'android_claim',challenge_input:args[2]});
    return respond(200,{ok:true,data:{nama:session.nama,role:session.role,code}});
   }
   if(android&&payload.action==='web_claim'){
    if(!hex64(payload.code)||!hex64(payload.verifier))return fail(400,'INVALID_TICKET','Buka halaman masuk dari APK.');
    const proof=await sha256(payload.verifier,cryptoImpl),token=await sha256('gdap-android-claim-v1|'+payload.code+'|'+proof,cryptoImpl);
    const session=await rpc('gdap_handoff_redeem',{code_hash_input:await sha256(payload.code,cryptoImpl),kind_input:'android_claim',proof_hash_input:proof,result_hash_input:await sha256(token,cryptoImpl)});
    return respond(200,{...session,token});
   }
   if(method==='masukWebDariAndroid'){
    if(args.length!==1||!hex64(args[0]))return fail(400,'INVALID_TICKET','Buka kembali dari APK.');
    const token=opaqueToken(cryptoImpl),session=await rpc('gdap_handoff_redeem',{code_hash_input:await sha256(args[0],cryptoImpl),kind_input:'web_ticket',result_hash_input:await sha256(token,cryptoImpl)});
    return respond(200,{ok:true,data:{...session,token}});
   }
   if(method==='buatQrLoginWeb'){
    if(args.length!==2||!hex64(args[0])||typeof args[1]!=='string')return fail(400,'INVALID_REQUEST','Browser belum siap.');
    const id=opaqueToken(cryptoImpl),matchCode=String(parseInt((await sha256(id,cryptoImpl)).slice(0,8),16)%1000000).padStart(6,'0');
    const created=await rpc('gdap_qr_create',{id_hash_input:await sha256(id,cryptoImpl),challenge_input:args[0],device_input:args[1].slice(0,100),match_input:matchCode});
    if(created.limited)return fail(429,'RATE_LIMIT','Terlalu banyak permintaan QR.');
    return respond(200,{ok:true,data:{id,payload:'gdap-login:v1:'+id,matchCode,expiresAt:created.expiresAt}});
   }
   if(method==='cekQrLoginWeb'||method==='batalQrLoginWeb'){
    if(args.length!==2||!args.every(hex64))return fail(400,'INVALID_REQUEST','QR tidak valid.');
    const token=await sha256('gdap-qr-session-v1|'+args[0]+'|'+args[1],cryptoImpl);
    const result=await rpc('gdap_qr_browser',{id_hash_input:await sha256(args[0],cryptoImpl),proof_hash_input:await sha256(args[1],cryptoImpl),result_hash_input:await sha256(token,cryptoImpl),operation_input:method==='batalQrLoginWeb'?'cancel':'status'});
    if(result&&result.session)result.session.token=token;
    return respond(200,{ok:true,data:result});
   }
   const headerToken=(request.headers.get('Authorization')||'').replace(/^Bearer /,'');
   const token=android?payload.token:headerToken;
   if(!hex64(token))return fail(401,'SESSION_EXPIRED','Sesi berakhir. Silakan login kembali.');
   const tokenHash=await sha256(token,cryptoImpl);
   if(android&&payload.action==='register_voice_push'){
    if(typeof payload.installation!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(payload.installation)||typeof payload.enabled!=='boolean')return fail(400,'VALIDATION','Perangkat telepon tidak valid.');
    return respond(200,{ok:true,...await rpc('gdap_voice_device',{token_hash_input:tokenHash,installation_input:payload.installation,enabled_input:payload.enabled})});
   }
   if(android&&payload.action==='voice_presence'){
    const online=payload.online===undefined?true:payload.online;if(typeof online!=='boolean')return fail(400,'VALIDATION','Status telepon tidak valid.');
    return respond(200,{ok:true,data:await rpc('gdap_voice_presence',{token_hash_input:tokenHash,online_input:online})});
   }
   if(android&&['voice_inspect','voice_accept','voice_decline','voice_attach','voice_heartbeat','voice_end'].includes(payload.action)){
    if(typeof payload.callId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(payload.callId))return fail(400,'VALIDATION','Panggilan tidak valid.');
    if(payload.action==='voice_attach')return respond(200,{ok:true,data:await rpc('gdap_voice_native_attach',{token_hash_input:tokenHash,id_input:payload.callId})});
    const operation={voice_inspect:'detail',voice_accept:'accept',voice_decline:'decline',voice_heartbeat:'heartbeat',voice_end:'end'}[payload.action];
    const result=await rpc('gdap_voice_call',{token_hash_input:tokenHash,operation_input:operation,input:{id:payload.callId}});
    if(operation==='end')try{await cleanupVoice(rpc,payload.callId,{cryptoImpl,fetchImpl});}catch{}
    return respond(200,{ok:true,data:result});
   }
   if(!android&&method==='getVoiceCallToken'||android&&payload.action==='voice_token'){
    voiceTokenRequest=true;
    const input=android?{id:payload.callId}:args[0];
    if(!android&&args.length!==1||!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==1||typeof input.id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(input.id))return fail(400,'VALIDATION','Panggilan tidak valid.');
    // Authenticate ownership before touching provider jobs. The token RPC also
    // checks the fence atomically, so failed cleanup cannot permit audio overlap.
    const paused=await rpc('gdap_voice_walkie_prepare',{token_hash_input:tokenHash,id_input:input.id});
    if(paused.pending)await cleanupWalkieFloor(rpc,{cryptoImpl,fetchImpl});
    const context=await rpc('gdap_voice_token_context',{token_hash_input:tokenHash,id_input:input.id});
    const credentials=await voiceJoinToken(context,{cryptoImpl});
    const check=await rpc('gdap_voice_call',{token_hash_input:tokenHash,operation_input:'detail',input});
    if(check.state!=='accepted'||!check.canControl)return fail(409,'VOICE_ENDED','Panggilan sudah berakhir atau digunakan di perangkat lain.');
    return respond(200,{ok:true,data:credentials});
   }
   if(!android&&['getVoiceCallContext','pollVoiceCalls','getVoiceCallHistory','startVoiceCall','acceptVoiceCall','declineVoiceCall','endVoiceCall','heartbeatVoiceCall','getVoiceCall'].includes(method)){
    const voiceMethods={getVoiceCallContext:'context',pollVoiceCalls:'poll',getVoiceCallHistory:'history',startVoiceCall:'start',acceptVoiceCall:'accept',declineVoiceCall:'decline',endVoiceCall:'end',heartbeatVoiceCall:'heartbeat',getVoiceCall:'detail'};
    const operation=voiceMethods[method],empty=['context','poll'].includes(operation),input=empty?{}:args[0];
    const keys=operation==='start'?['target','requestId']:operation==='history'?['before']:['id'];
    const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
    if(args.length!==(empty?0:1)||!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!keys.includes(k))||!empty&&(operation==='history'?input.before!==undefined&&!uuid(input.before):keys.some(k=>!uuid(input[k]))))return fail(400,'VALIDATION','Permintaan panggilan tidak valid.');
    const result=await rpc('gdap_voice_call',{token_hash_input:tokenHash,operation_input:operation,input});
    if(operation==='end')try{await cleanupVoice(rpc,input.id,{cryptoImpl,fetchImpl});}catch{/* Persisted cleanup remains retryable by the private clock. */}
    return respond(200,{ok:true,data:result});
   }
   if(!android&&method==='verifyVoiceSettings'){
    if(args.length!==0)return fail(400,'VALIDATION','Permintaan pemeriksaan telepon tidak valid.');
    const context=await rpc('gdap_voice_verify_begin',{token_hash_input:tokenHash});
    const outcome=await verifyLiveKit(context.credentials,{fetchImpl,cryptoImpl});
    return respond(200,{ok:true,data:await rpc('gdap_voice_verify_finish',{token_hash_input:tokenHash,revision_input:context.revision,attempt_input:context.attempt,outcome_input:outcome})});
   }
   if(!android&&['getVoiceSettings','saveVoiceSettings'].includes(method)){
    const saving=method==='saveVoiceSettings',input=saving?args[0]:null;
    if(args.length!==(saving?1:0)||saving&&(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['serverUrl','apiKey','apiSecret','revision'].includes(k))))return fail(400,'VALIDATION','Konfigurasi telepon tidak valid.');
    return respond(200,{ok:true,data:await rpc('gdap_voice_configuration',{token_hash_input:tokenHash,input})});
   }
   if(!android&&['getCommandContext','getCommandAnnouncements','publishCommandAnnouncement','getCommandAnnouncement','confirmCommandAnnouncement','editCommandAnnouncement','withdrawCommandAnnouncement','deleteCommandAnnouncement'].includes(method)){
    const commands={getCommandContext:'context',getCommandAnnouncements:'list',publishCommandAnnouncement:'publish',getCommandAnnouncement:'detail',confirmCommandAnnouncement:'confirm',editCommandAnnouncement:'edit',withdrawCommandAnnouncement:'withdraw',deleteCommandAnnouncement:'delete'};
    const input=method==='getCommandContext'?{}:args[0];
    if(args.length!==(method==='getCommandContext'?0:1)||!input||typeof input!=='object'||Array.isArray(input))return fail(400,'VALIDATION','Permintaan pengumuman tidak valid.');
    const op=commands[method];
    const validAnnouncementId=typeof input.id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.id);
    if(['edit','withdraw','delete'].includes(op)&&(!validAnnouncementId||!Number.isSafeInteger(input.revision)||input.revision<1||op==='delete'&&input.confirmation!=='HAPUS'))return fail(400,'VALIDATION','Permintaan pengumuman tidak valid.');
    return respond(200,{ok:true,data:await rpc('gdap_command',{token_hash_input:tokenHash,operation_input:commands[method],input})});
   }
   if(method==='registerWorkPush'||android&&payload.action==='register_push'){
    const input=android?payload:args[0];
    if((!android&&args.length!==1)||!input||typeof input!=='object'||!['android','web'].includes(input.platform)||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.installation))||typeof input.deviceToken!=='string'||input.deviceToken.length<20||input.deviceToken.length>4096||/\s/.test(input.deviceToken)||android&&input.platform!=='android'||!android&&input.platform!=='web')return fail(400,'VALIDATION','Perangkat notifikasi tidak valid.');
    const result=await rpc('gdap_push_register',{token_hash_input:tokenHash,installation_input:input.installation,platform_input:input.platform,device_token_input:input.deviceToken});
    return respond(200,android?{ok:true,...result}:{ok:true,data:result});
   }
   if(method==='unregisterWorkPush'||android&&payload.action==='unregister_push'){
    const installation=android?payload.installation:args[0];
    if((!android&&args.length!==1)||typeof installation!=='string'||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(installation)))return fail(400,'VALIDATION','Perangkat notifikasi tidak valid.');
    const result=await rpc('gdap_push_unregister',{token_hash_input:tokenHash,installation_input:installation});return respond(200,android?{ok:true,...result}:{ok:true,data:result});
   }
   if(!android&&method==='getMarketTickets'){
    if(args.length>1||args[0]!=null&&(typeof args[0]!=='string'||!args[0].trim()||args[0].length>150))return fail(400,'VALIDATION','Halaman bursa tidak valid.');
    return respond(200,{ok:true,data:await rpc('gdap_market_tickets',{token_hash_input:tokenHash,after_input:args[0]||null})});
   }
   if(!android&&['claimMarketTicket','claimTicket'].includes(method)){
    if(args.length<1||args.length>2||typeof args[0]!=='string'||!args[0].trim()||args[0].length>150||method==='claimMarketTicket'&&!validRequestId(args[1]))return fail(400,'VALIDATION','Permintaan pengambilan tiket tidak valid.');
    const result=await rpc('gdap_market_claim',{token_hash_input:tokenHash,id_input:args[0],request_id_input:method==='claimMarketTicket'?args[1]:null});
    return respond(200,{ok:true,data:method==='claimTicket'?result.message:result});
   }
   if(!android&&method==='getWorkInbox'){
    const options=args[0]||{};
    if(args.length>1||typeof options!=='object'||Array.isArray(options)||Object.keys(options).some(k=>!['before','unreadOnly'].includes(k))||options.before!=null&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(options.before)||options.unreadOnly!=null&&typeof options.unreadOnly!=='boolean')return fail(400,'VALIDATION','Filter notifikasi tidak valid.');
    return respond(200,{ok:true,data:await rpc('gdap_work_inbox',{token_hash_input:tokenHash,before_input:options.before||null,unread_only_input:options.unreadOnly===true})});
   }
   if(!android&&method==='markWorkInboxRead'){
    if(args.length!==1||args[0]!=='all'&&(typeof args[0]!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(args[0])))return fail(400,'VALIDATION','Notifikasi tidak valid.');
    return respond(200,{ok:true,data:await rpc('gdap_work_inbox_read',{token_hash_input:tokenHash,event_id_input:args[0]==='all'?null:args[0]})});
   }
   if(!android&&method==='cleanupUnusedUploads')return respond(200,{ok:true,data:await fileStore.cleanup(tokenHash,null)});
   if(!android&&method==='backupDatabaseSpreadsheet')return respond(200,{ok:true,data:await backupStore.create(tokenHash)});
   if(!android&&method==='getBackupRuns')return respond(200,{ok:true,data:await rpc('gdap_backup_list',{token_hash_input:tokenHash})});
   if(!android&&method==='getMaintenanceStatus')return respond(200,{ok:true,data:await rpc('gdap_maintenance_status',{token_hash_input:tokenHash})});
   if(!android&&['previewMaintenanceSecurity','pasangJadwalBackupOtomatisHarian'].includes(method))return respond(200,{ok:true,data:await rpc('gdap_maintenance_preview',{token_hash_input:tokenHash})});
   if(!android&&method==='applyMaintenanceSecurity')return respond(200,{ok:true,data:await rpc('gdap_maintenance_apply',{token_hash_input:tokenHash,plan_input:args[0]?.plan,confirm_input:args[0]?.confirm})});
   if(!android&&method==='robotSapuBersihAbsensi')return respond(200,{ok:true,data:await closeOverdue(tokenHash,null)});
   if(!android&&method==='getBackupDownload'){
    if(typeof args[0]!=='string'||! /^[0-9a-f-]{36}$/.test(args[0]))return fail(400,'VALIDATION','ID backup tidak valid.');
    return respond(200,{ok:true,data:await backupStore.download(tokenHash,args[0])});
   }
   if(!android&&method==='getBackupPhotoBatch'){
    const ids=args[0];if(args.length!==1||!Array.isArray(ids)||ids.length<1||ids.length>40||ids.some(id=>typeof id!=='string'||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)))return fail(400,'VALIDATION','Batch foto backup tidak valid.');
    return respond(200,{ok:true,data:await backupStore.photoBatch(tokenHash,ids)});
   }
   if(!android&&method==='getBackupRecoveryKey')return respond(200,{ok:true,data:await rpc('gdap_backup_recovery_key',{token_hash_input:tokenHash})});
   if(!android&&['kirimPengumumanAdministrator','sendTelegramMessage','kirimSOSTelegram'].includes(method))return fail(410,'CHANNEL_DISABLED','Notifikasi Telegram sudah dinonaktifkan.');
   if(!android&&method==='kelolaLinkSalesPSB'){
    const input=args[0];if(!input||typeof input.id!=='string'||input.id.length>80)return fail(400,'VALIDATION','Sales tidak valid.');
    const context=await rpc('gdap_sales_link_context',{token_hash_input:tokenHash,sales_id_input:input.id});context.appUrl=appUrl;
    const {createOperationalWrites}=await import('./domain/operational-writes.mjs');let plan;
    try{plan=createOperationalWrites(context).execute(method,[input]);}catch(error){return fail(400,'VALIDATION',String(error.message).slice(0,700));}
    const link=plan.properties['PSB_LINK_'+input.id];
    if(link)await rpc('gdap_sales_link_commit',{token_hash_input:tokenHash,sales_id_input:input.id,expected_revision:context.linkRevision,sales_revision:context.tables.Data_Sales_PSB.revision,link_input:JSON.parse(link)});
    return respond(200,{ok:true,data:plan.result});
   }
   if(!android&&['getCredentialSecurityStatus','testCredentialSecurity'].includes(method)){
    const testing=method==='testCredentialSecurity';
    const status=await rpc('gdap_credential_security',{token_hash_input:tokenHash,operation_input:testing?'test':'status'});
    return respond(200,{ok:true,data:testing?await testCredentialSecurity(cryptoImpl):status});
   }
   if(!android&&['getHakAksesRole','simpanHakAksesRole'].includes(method)){
    const result=await rpc('gdap_role_policy',{token_hash_input:tokenHash,operation_input:method==='getHakAksesRole'?'read':'write',data_input:method==='simpanHakAksesRole'?args[1]:{}});
    return respond(200,{ok:true,data:result});
   }
   if(!android&&method==='getUsersListFull')return respond(200,{ok:true,data:await rpc('gdap_account_list',{token_hash_input:tokenHash})});
   if(!android&&['createNewUser','updateUserApp','deleteUserApp'].includes(method)){
    if(typeof args[0]!=='string')return fail(400,'VALIDATION','Username tidak valid.');
    const username=args[0].trim().toLowerCase(),context=await rpc('gdap_account_context',{token_hash_input:tokenHash,method_input:method,username_input:username});
    if(method!=='createNewUser'&&(typeof args[method==='deleteUserApp'?1:5]!=='string'||args[method==='deleteUserApp'?1:5]!==context.targetRevision))return fail(409,'CONFLICT','Akun berubah atau versi formulir belum tersedia. Buka ulang daftar akun.');
    try{if(method==='createNewUser'||method==='updateUserApp'&&args[1]!=null&&args[1]!=='')context.passwordHash=await encodePassword(args[1],cryptoImpl);}catch{return fail(400,'VALIDATION','Password tidak valid.');}
    const {createOperationalWrites}=await import('./domain/operational-writes.mjs');let plan;
    try{plan=createOperationalWrites(context).execute(method,args);}catch(error){return fail(400,'VALIDATION',String(error.message||'Data akun tidak valid.').slice(0,700));}
    const row=plan.changes.Users?.rows.find(item=>String(item[0]).trim().toLowerCase()===username);
    await rpc('gdap_account_commit',{token_hash_input:tokenHash,method_input:method,username_input:username,expected_revision:context.targetRevision,account_input:row?{nama:row[2],role:row[3],salesUtama:row[4]==='Ya'}:{},password_hash_input:context.passwordHash||null,sales_input:plan.changes.Data_Sales_PSB||null,sales_revision:context.tables.Data_Sales_PSB.revision});
    return respond(200,{ok:true,data:plan.result});
   }
   if(android&&payload.action==='web_ticket'){
    const ticket=opaqueToken(cryptoImpl);
    await rpc('gdap_handoff_create',{token_hash_input:tokenHash,code_hash_input:await sha256(ticket,cryptoImpl),kind_input:'web_ticket'});
    return respond(200,{ok:true,ticket});
   }
   if(android&&['qr_preview','qr_approve'].includes(payload.action)){
    if(typeof payload.qr!=='string'||!/^gdap-login:v1:[0-9a-f]{64}$/.test(payload.qr))return fail(400,'INVALID_QR','Gunakan QR Login Web dari GDAP.');
    const result=await rpc('gdap_qr_android',{token_hash_input:tokenHash,id_hash_input:await sha256(payload.qr.slice(14),cryptoImpl),operation_input:payload.action==='qr_preview'?'preview':'approve',match_input:payload.matchCode||null});
    return respond(200,result);
   }
   if(android&&payload.action==='logout'){
    const result=await rpc('gdap_android_logout',{token_hash_input:tokenHash});return respond(200,result);
   }
   if(android&&['work_status','location'].includes(payload.action)){
    const context=await rpc('gdap_operational_context',{token_hash_input:tokenHash,method_input:'getAturanAbsensi'});
    const {createOperationalReads}=await import('./domain/operational-reads.mjs');
    const work=createOperationalReads(context).workStatus();
    const result=await rpc('gdap_android_position',{token_hash_input:tokenHash,operation_input:payload.action==='location'?'location':'status',expected_revision:context.tables.Absensi.revision,work_input:work,location_input:payload.action==='location'?{lat:payload.lat,lon:payload.lon,accuracy:payload.accuracy,capturedAt:payload.capturedAt}:{}});
    return respond(200,result);
   }
   if(!android&&method==='getRadarPositions'){
    return respond(200,{ok:true,data:await rpc('gdap_radar_read',{token_hash_input:tokenHash})});
   }
   if(android&&payload.action==='start_shift'){
    const context=await rpc('gdap_operational_write_context',{token_hash_input:tokenHash,method_input:'simpanDataAbsen'});
    const {createOperationalReads}=await import('./domain/operational-reads.mjs');
    await rpc('gdap_android_position',{token_hash_input:tokenHash,operation_input:'status',expected_revision:context.tables.Absensi.revision,work_input:createOperationalReads(context).workStatus()});
    const {createOperationalWrites}=await import('./domain/operational-writes.mjs');let plan;
    try{
     try{plan=createOperationalWrites(context).startShift(payload);}
     catch(error){if(error.code!=='UPLOAD_REQUIRED')throw error;context.files=await fileStore.upload(payload,tokenHash,'simpanDataAbsen');plan=createOperationalWrites(context).startShift(payload);}
    }catch(error){return fail(400,error.code||'VALIDATION',String(error.message||'Absensi belum dapat disimpan.').slice(0,700));}
    if(Object.keys(plan.changes).length){
     const expected=Object.fromEntries(Object.entries(context.tables).filter(([,value])=>value&&value.revision).map(([key,value])=>[key,value.revision]));
     await rpc('gdap_operational_commit',{token_hash_input:tokenHash,method_input:'simpanDataAbsen',expected_revisions:expected,changes_input:plan.changes,notifications_input:plan.notifications,effects_input:plan.effects});
    }
    return respond(200,plan.result);
   }
   if(!android&&['getAreaGIS','tambahAreaGIS','updateAreaGIS'].includes(method)){
    let context=await rpc('gdap_area_context',{token_hash_input:tokenHash,method_input:method});
    const {createGisDomain}=await import('./domain/gis.mjs');let selected;
    if(method!=='getAreaGIS'){
     let row;try{row=createGisDomain(context).planArea(method,args[0],context.actor);}catch(error){return fail(400,'VALIDATION',String(error.message).slice(0,700));}
     const saved=await rpc('gdap_area_commit',{token_hash_input:tokenHash,method_input:method,expected_revision:context.areaRevision,row_input:row});selected=saved.selected;
     context=await rpc('gdap_area_context',{token_hash_input:tokenHash,method_input:'getAreaGIS'});
    }
    const result=createGisDomain(context).execute('getAreaGIS').result;
    return respond(200,{ok:true,data:selected?{...result,selected}:result});
   }
   if(!android&&(gisOperations.has(method)||['pratinjauCatatJaringan','simpanCatatJaringan','statusCatatJaringan','getRiwayatPenggantianGIS'].includes(method))){
    const guided=['pratinjauCatatJaringan','simpanCatatJaringan','statusCatatJaringan','getRiwayatPenggantianGIS'].includes(method);
    if(['pratinjauCatatJaringan','simpanCatatJaringan'].includes(method)&&args[0]?.sourcePort)await rpc('gdap_gis_context',{token_hash_input:tokenHash,method_input:'updateDataNode'});
    const context=await rpc(guided?'gdap_gis_operation_context':'gdap_gis_context',{token_hash_input:tokenHash,method_input:method,...(guided?{request_input:typeof args[0]?.requestId==='string'?args[0].requestId.toLowerCase():null}:{})});
    const {createGisDomain}=await import('./domain/gis.mjs');
    let plan;try{plan=createGisDomain(context).execute(method,args[0],context.actor);}catch(error){return fail(400,'VALIDATION',String(error.message||'Perubahan jaringan tidak valid.').slice(0,700));}
    if(plan.mutation)await rpc('gdap_gis_commit',{token_hash_input:tokenHash,method_input:method,expected_revision:context.revision,snapshot_input:plan.mutation,sequences_input:plan.sequences,archive_input:plan.archive,area_expected:context.areaRevision});
    return respond(200,{ok:true,data:plan.result});
   }
   if(!android&&method==='getWorkOrderTimeline'){
    const id=args[0];if(args.length!==1||typeof id!=='string'||!id.trim()||id.length>150)return fail(400,'VALIDATION','ID WO tidak valid.');
    return respond(200,{ok:true,data:await rpc('gdap_work_order_timeline',{token_hash_input:tokenHash,id_input:id})});
   }
   if(!android&&method==='resumeWorkOrder'){
    const [id,requestId]=args;
    if(args.length!==2||typeof id!=='string'||!id.trim()||id.length>150||typeof requestId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId))return fail(400,'VALIDATION','Permintaan WO tidak valid.');
    const result=await rpc('gdap_work_order_resume',{token_hash_input:tokenHash,id_input:id,request_id_input:requestId});
    return respond(200,{ok:true,data:result});
   }
   if(!android&&method==='startWorkOrder'){
    const id=args[0];if(args.length!==1||typeof id!=='string'||!id.trim()||id.length>150)return fail(400,'VALIDATION','ID WO tidak valid.');
    const result=await rpc('gdap_work_order_start',{token_hash_input:tokenHash,id_input:id});
    return respond(200,{ok:true,data:result});
   }
   if(!android&&['getWorkOrderPage','getWorkOrderDetail'].includes(method)){
    let input;
    try{if(method==='getWorkOrderPage'){const {normalizeWorkOrderQuery}=await import('./work-order-query.mjs');input=normalizeWorkOrderQuery(args[0]);}else{input=args[0];if(typeof input!=='string'||!input.trim()||input.length>150)throw Error('ID WO tidak valid.');}}
    catch(error){return fail(400,'VALIDATION',String(error.message).slice(0,300));}
    const result=await rpc(method==='getWorkOrderPage'?'gdap_work_order_page':'gdap_work_order_detail',{token_hash_input:tokenHash,...(method==='getWorkOrderPage'?{query_input:input}:{id_input:input})});
    return respond(200,{ok:true,data:await fileStore.hydrate(result,tokenHash)});
   }
   if(!android&&(operationalReads.has(method)||['getOpticalWorkspace','getAppUrl','getScriptAppUrl','getJadwalAbsensiSaya','getFotoPSB','getFotoRumahPSBWO','getAkunSalesPSB','getGoogleEarthDraft'].includes(method))){
    const context=await rpc('gdap_operational_context',{token_hash_input:tokenHash,method_input:method});
    context.appUrl=appUrl;
    const {createOperationalReads}=await import('./domain/operational-reads.mjs');
    let result;try{result=createOperationalReads(context).execute(method,args);}catch(error){return fail(400,'VALIDATION',String(error.message||'Permintaan tidak valid.').slice(0,700));}
    return respond(200,{ok:true,data:await fileStore.hydrate(result,tokenHash)});
   }
   if(!android&&(operationalWrites.has(method)||['saveOpticalRecord','archiveOpticalRecord','simpanSalesPSB','tautkanAkunSalesPSB','simpanPendaftaranPSB','validasiPendaftaranPSB','aktivasiPendaftaranPSB','saveGoogleEarthDraft'].includes(method))){
    const commitMethod=method==='saveOpticalRecord'&&!args[0]?.id?'saveOpticalRecordNew':method==='simpanPendaftaranPSB'&&!args[0]?.id?'simpanPendaftaranPSBNew':method;
    let woRequest=null;
    if(woCreateMethods.has(method)){
     if(!validRequestId(payload.requestId))return fail(400,'REQUEST_ID_REQUIRED','ID permintaan belum tersedia. Muat ulang aplikasi sebelum mengirim laporan atau WO.');
     woRequest={request_id_input:payload.requestId,fingerprint_input:await sha256(canonicalRequest(args),cryptoImpl)};
     const receipt=await rpc(method==='closeTicket'?'gdap_retail_request_begin':'gdap_wo_request_lookup',{token_hash_input:tokenHash,method_input:method,...woRequest});
     if(receipt.found)return respond(200,{ok:true,data:receipt.result});
    }
    const context=await rpc('gdap_operational_write_context',{token_hash_input:tokenHash,method_input:commitMethod});
    context.appUrl=appUrl;
    const {createOperationalWrites}=await import('./domain/operational-writes.mjs');
    let plan;try{
     try{plan=createOperationalWrites(context).execute(method,args);}
     catch(error){if(error.code!=='UPLOAD_REQUIRED')throw error;context.files=await fileStore.upload(args,tokenHash,commitMethod, false, method==='closeTicket'?woRequest:null);plan=createOperationalWrites(context).execute(method,args);}
    }catch(error){return fail(error.code==='CONFLICT'?409:400,error.code==='CONFLICT'?'CONFLICT':error.code==='UPLOAD_REQUIRED'?'UPLOAD_REQUIRED':'VALIDATION',String(error.message||'Perubahan tidak valid.').slice(0,700));}
    let result=plan.result;
    if(Object.keys(plan.changes).length||plan.notifications.length||plan.effects.length){
     const expected=Object.fromEntries(Object.entries(context.tables).filter(([,value])=>value&&value.revision).map(([key,value])=>[key,value.revision]));
     if(woRequest){const receipt=await rpc('gdap_wo_request_commit',{token_hash_input:tokenHash,method_input:method,...woRequest,expected_revisions:expected,changes_input:plan.changes,notifications_input:plan.notifications,effects_input:plan.effects,result_input:result});return respond(200,{ok:true,data:receipt.result});}
     const committed=await rpc('gdap_operational_commit',{token_hash_input:tokenHash,method_input:commitMethod,expected_revisions:expected,changes_input:plan.changes,notifications_input:plan.notifications,effects_input:plan.effects});

    }
    return respond(200,{ok:true,data:result});
   }
   if(android||!operations.has(method))return fail(501,'NOT_PORTED','Fungsi ini masih dalam proses migrasi.');
   const result=await rpc('gdap_session_rpc',{token_hash_input:tokenHash,method_input:method,data_input:args[0]&&typeof args[0]==='object'?args[0]:{}});
   return respond(200,{ok:true,data:result});
  }catch(error){
   if(error.dbCode==='55000')return fail(503,'VOICE_NOT_READY','Telepon internal masih disiapkan.');
   if(error.dbCode==='22023'&&['getVoiceCallContext','pollVoiceCalls','getVoiceCallHistory','startVoiceCall','acceptVoiceCall','declineVoiceCall','endVoiceCall','heartbeatVoiceCall','getVoiceCall'].includes(method))return fail(400,'VALIDATION','Panggilan atau penerima tidak valid. Muat ulang daftar panggilan.');
   if(error.code==='RATE_LIMIT')return fail(429,error.code,error.message);
   if(error.code==='LOGIN_FAILED')return fail(401,error.code,error.message);
   if(error.dbCode==='28000')return fail(401,'SESSION_EXPIRED','Sesi atau QR berakhir. Silakan login kembali.');
    if(error.dbCode==='42501')return fail(403,'FORBIDDEN','Akses ditolak.');
    if(error.dbCode==='22023'&&['getMarketTickets','claimMarketTicket','claimTicket'].includes(method))return fail(400,'MARKET_UNAVAILABLE','Tiket sudah diambil, kuota penuh, ditutup, atau permintaan tidak valid. Muat ulang bursa.');
   if(error.dbCode==='53300')return fail(429,'RATE_LIMIT',method==='kirimFormSalesPublik'?'Batas pengiriman tercapai. Hubungi sales atau coba lagi nanti.':'Tunggu satu menit sebelum mengulang pemeriksaan.');
   if(error.dbCode==='PT409'&&voiceTokenRequest)return fail(409,'AUDIO_BUSY','Menunggu audio Walkie berhenti. Coba kembali sebentar lagi.');
   if(error.dbCode==='40001'||error.dbCode==='PT409')return fail(409,'CONFLICT',method==='getWorkOrderPage'?'Data WO berubah saat menyiapkan ekspor. Silakan ulangi.':'Data berubah. Muat ulang sebelum menyimpan.');
   if(error.dbCode==='22023'&&woCreateMethods.has(method))return fail(409,'REQUEST_CONFLICT','ID permintaan sudah dipakai untuk isi berbeda. Muat ulang data sebelum melanjutkan.');
   if(error.dbCode==='22023'&&['getWorkOrderPage','getWorkOrderDetail','getWorkOrderTimeline','startWorkOrder','resumeWorkOrder','getWorkInbox','markWorkInboxRead'].includes(method))return fail(400,'VALIDATION','WO atau halaman tidak valid. Muat ulang dan periksa data.');
   if(error.dbCode==='22023'&&['getCommandContext','getCommandAnnouncements','publishCommandAnnouncement','getCommandAnnouncement','confirmCommandAnnouncement','editCommandAnnouncement','withdrawCommandAnnouncement','deleteCommandAnnouncement'].includes(method))return fail(400,'VALIDATION','Pengumuman atau penerima tidak valid. Periksa isian lalu muat ulang bila diperlukan.');
   if(error.dbCode==='22023'&&['getVoiceSettings','saveVoiceSettings','verifyVoiceSettings'].includes(method))return fail(400,'VALIDATION','Periksa alamat project, API key, dan API secret LiveKit.');
   if(error.dbCode==='23505')return fail(409,'DUPLICATE','Data sudah digunakan.');
   if(['23514','22P02','22003','P0001'].includes(error.dbCode))return fail(400,'VALIDATION','Isian tidak valid atau data tidak tersedia.');
   return fail(502,'SERVER_UNAVAILABLE','Server belum dapat memproses permintaan. Periksa hasil sebelum mengulang penyimpanan.');
  }
 };
}

