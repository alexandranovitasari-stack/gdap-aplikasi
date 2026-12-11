import {walkiePublisherToken,cleanupWalkieFloor} from '../_shared/walkie-provider.mjs';
const HOST='gdap-team-dev-enwiygsx.livekit.cloud', enc=new TextEncoder();
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const validRoomPassword=value=>typeof value==='string'&&value.length>0&&!/[\u0000-\u001f\u007f]/.test(value);
const base64=bytes=>btoa(String.fromCharCode(...bytes)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
const json64=obj=>base64(enc.encode(JSON.stringify(obj)));
async function hash(token,cryptoImpl){return Array.from(new Uint8Array(await cryptoImpl.subtle.digest('SHA-256',enc.encode(token))),v=>v.toString(16).padStart(2,'0')).join('');}
async function sign(c,claims,cryptoImpl){
 if(c?.serverUrl!=='wss://'+HOST||typeof c.apiKey!=='string'||!/^API[A-Za-z0-9_-]{5,197}$/.test(c.apiKey)||typeof c.apiSecret!=='string'||c.apiSecret.length<20||c.apiSecret.length>512)throw Error('VOICE_CONFIG');
 const input=json64({alg:'HS256',typ:'JWT'})+'.'+json64({iss:c.apiKey,...claims});
 const key=await cryptoImpl.subtle.importKey('raw',enc.encode(c.apiSecret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return input+'.'+base64(new Uint8Array(await cryptoImpl.subtle.sign('HMAC',key,enc.encode(input))));
}
export async function roomToken(context,{cryptoImpl=crypto,now=Date.now}={}){
 const issued=context?.issuedAt,seconds=Math.floor(now()/1000);
 if(!uuid(context?.room)||!uuid(context?.identity)||!Number.isSafeInteger(issued)||issued>seconds+5||issued<seconds-30)throw Error('VOICE_CONTEXT');
 const canPublish=context.canPublish===true;
 const token=await sign(context.credentials,{sub:context.identity,iat:issued,nbf:issued-5,exp:issued+60,video:{
  room:context.room,roomJoin:true,canPublish,canPublishSources:canPublish?(context.canPublishCamera===false?['microphone']:['microphone','camera']):[],canPublishData:false,canSubscribe:true,canUpdateOwnMetadata:false
 }},cryptoImpl);
 return {serverUrl:'wss://'+HOST,token,identity:context.identity,canPublish,canPublishCamera:canPublish&&context.canPublishCamera!==false,speakerSeat:Number.isInteger(context.speakerSeat)?context.speakerSeat:null,expiresAt:(issued+60)*1000};
}
async function cleanup(rpc,{cryptoImpl,fetchImpl,now}){
 const batch=await rpc('gdap_voice_room_cleanup_claim',{});let completed=0;
 await Promise.all((batch.jobs||[]).map(async job=>{
  let ok=false;
  try{
   if(!uuid(job.room)||!uuid(job.identity)||!uuid(job.lease))throw Error('CONTEXT');
   const seconds=Math.floor(now()/1000);
   const token=await sign(batch.credentials,{iat:seconds,nbf:seconds-5,exp:seconds+30,video:{room:job.room,roomAdmin:true}},cryptoImpl);
   const response=await fetchImpl('https://'+HOST+'/twirp/livekit.RoomService/RemoveParticipant',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({room:job.room,identity:job.identity,revoke_token_ts:seconds+1}),redirect:'error',signal:AbortSignal.timeout(8000)});
   ok=response.ok;if(!ok&&response.status===404){try{ok=(await response.json()).code==='not_found';}catch{}}
  }catch{}
  try{await rpc('gdap_voice_room_cleanup_finish',{id_input:job.id,lease_input:job.lease,success_input:ok});if(ok)completed++;}catch{}
 }));
 return {completed};
}
const errorMessage={
 '28000':[401,'Sesi berakhir. Silakan login kembali.'],
 '42501':[403,'Ruang ini tidak tersedia atau Anda tidak memiliki izin.'],
 '22023':[400,'Periksa nama ruang, kapasitas, dan peserta.'],
 '22P02':[400,'Permintaan tidak valid.'],
 '55000':[503,'Layanan audio belum siap. Hubungi administrator.'],
 'PT409':[409,null],
 '40001':[409,'Permintaan sudah digunakan. Muat ulang lalu coba kembali.'],
 '53300':[429,'Tunggu beberapa saat sebelum mengulangi.']
};
const allowed={
 list:[],create:['title','speakerSeats','requestId','layout','password'],join:['roomId','requestId','password'],authorizeJoin:['roomId','requestId','password'],pulse:['roomId','requestId'],leave:['roomId','requestId'],close:['roomId'],
 requestSeat:['roomId','requestId'],cancelSeat:['roomId','requestId'],reseat:['roomId','requestId'],
 approveSeat:['roomId','subject','seat'],rejectSeat:['roomId','subject'],demote:['roomId','subject'],setSeats:['roomId','speakerSeats'],
 claimSeat:['roomId','requestId','seat'],dropSeat:['roomId','requestId'],
 messages:['roomId','requestId','before'],sendMessage:['roomId','requestId','clientId','body'],
 kick:['roomId','subject'],unblock:['roomId','subject'],lockSeat:['roomId','seat','locked'],transferOwner:['roomId','subject','requestId'],deleteMessage:['roomId','messageId'],
 walkieList:[],walkieCreate:['title','requestId'],walkieJoin:['roomId','requestId','protocol'],walkiePulse:['roomId','requestId','talking'],
 walkieTalk:['roomId','requestId','enabled','burstId'],walkieLeave:['roomId','requestId'],walkieClose:['roomId']
};
const optional={create:['layout','password'],join:['password'],walkieJoin:['protocol']};
allowed.walkiePulse=['roomId','requestId','talking','burstId'];
export function createRoomHandler({supabaseUrl,serverKey,origins,fetchImpl=fetch,cryptoImpl=crypto,now=Date.now,rpcImpl,walkieEnabled=false,logger=console}){
 async function rpc(method,args){
  if(rpcImpl)return rpcImpl(method,args);
  const response=await fetchImpl(supabaseUrl+'/rest/v1/rpc/'+method,{method:'POST',headers:{apikey:serverKey,Authorization:'Bearer '+serverKey,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(10000),redirect:'error'});
  const body=response.status===204?null:await response.json();if(!response.ok)throw Object.assign(Error('Database request failed'),{dbCode:body.code,dbMessage:body.message});return body;
 }
 return async function(req){
  const origin=req.headers.get('origin'),headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin','Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'POST,OPTIONS'};
  const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers});
  const fail=(status,message)=>reply(status,{ok:false,error:{message}});
  if(origin&&!origins.includes(origin))return fail(403,'Asal aplikasi tidak diizinkan.');
  if(origin)headers['Access-Control-Allow-Origin']=origin;
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(req.method!=='POST')return fail(405,'Metode tidak tersedia.');
  const token=req.headers.get('Authorization')?.replace(/^Bearer /,'');
  if(!token||token.length<20||token.length>512)return fail(401,'Silakan login kembali.');
  try{
   const body=await req.text();if(body.length>16000)return fail(413,'Permintaan terlalu besar.');
   const payload=JSON.parse(body),op=payload?.operation,tokenHash=await hash(token,cryptoImpl);
   if(op==='cleanup'){
    if(origin||!await rpc('gdap_voice_room_clock_auth',{token_input:tokenHash}))return fail(403,'Akses server diperlukan.');
    const result=await cleanup(rpc,{cryptoImpl,fetchImpl,now});
    // Disabling new grants must not stop revocation of an existing publisher.
    try{result.walkie=await cleanupWalkieFloor(rpc,{cryptoImpl,fetchImpl,now});}catch{result.walkie={pending:true};}
    return reply(200,{ok:true,data:result});
   }
   // Protocol 3 issues microphone-only room tokens at join; v2 burst grants remain for older floor sessions.
   const drainWalkie=op==='walkieLeave'||op==='walkieClose'||op==='walkieTalk'&&payload.input?.enabled===false;
   if(typeof op==='string'&&op.startsWith('walkie')&&!walkieEnabled&&op!=='walkieList'&&!drainWalkie)return fail(503,'Walkie belum diaktifkan untuk pengujian. Anda tetap dapat melihat kanal atau mengakhiri sesi.');
   if(!Object.hasOwn(allowed,op))return fail(400,'Permintaan tidak valid.');
   const input=payload.input??{};
   if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!allowed[op].includes(k))||allowed[op].some(k=>!optional[op]?.includes(k)&&!Object.hasOwn(input,k)))return fail(400,'Isian tidak lengkap.');
   if(['create','walkieCreate'].includes(op)&&(!uuid(input.requestId)||typeof input.title!=='string'||input.title.trim().length<1||input.title.length>80))return fail(400,'Periksa nama ruang.');
   if(op==='create'&&input.password!==undefined&&!validRoomPassword(input.password))return fail(400,'Sandi ruang harus diisi tanpa karakter kontrol.');
   if(op==='join'&&input.password!==undefined&&!validRoomPassword(input.password))return fail(400,'Sandi ruang harus diisi tanpa karakter kontrol.');
   if(op==='authorizeJoin'&&!validRoomPassword(input.password))return fail(400,'Sandi ruang harus diisi tanpa karakter kontrol.');
   if(['create','setSeats'].includes(op)&&(!Number.isInteger(input.speakerSeats)||input.speakerSeats<1||input.speakerSeats>20))return fail(400,'Jumlah kursi harus 1 sampai 20.');
   if(op==='create'&&input.layout!==undefined&&!['grid','spotlight'].includes(input.layout))return fail(400,'Tata letak ruang tidak valid.');
   if(['join','authorizeJoin'].includes(op)&&!uuid(input.requestId))return fail(400,'Sesi ruang tidak valid.');
   if(op==='walkieJoin'&&input.protocol!==undefined&&input.protocol!==3)return fail(400,'Versi Walkie Talkie tidak valid.');
   if(['requestSeat','cancelSeat','reseat','claimSeat','dropSeat'].includes(op)&&!uuid(input.requestId))return fail(400,'Sesi ruang tidak valid.');
   if(op==='claimSeat'&&(!Number.isInteger(input.seat)||input.seat<1||input.seat>20))return fail(400,'Kursi tidak valid.');
   if(['messages','sendMessage'].includes(op)&&!uuid(input.requestId))return fail(400,'Sesi ruang tidak valid.');
   if(op==='messages'&&(typeof input.before!=='string'||!/^\d{1,19}$/.test(input.before)||BigInt(input.before)>9223372036854775807n))return fail(400,'Halaman pesan tidak valid.');
   if(op==='sendMessage'&&(!uuid(input.clientId)||typeof input.body!=='string'||!input.body.trim()||input.body.length>2000))return fail(400,'Pesan harus berisi 1 sampai 2000 karakter.');
   if(['kick','unblock','transferOwner'].includes(op)&&!uuid(input.subject))return fail(400,'Peserta tidak valid.');
   if(op==='transferOwner'&&!uuid(input.requestId))return fail(400,'Permintaan pemilik tidak valid.');
   if(op==='lockSeat'&&(!Number.isInteger(input.seat)||input.seat<1||input.seat>20||typeof input.locked!=='boolean'))return fail(400,'Penguncian kursi tidak valid.');
   if(op==='deleteMessage'&&(typeof input.messageId!=='string'||!/^\d{1,19}$/.test(input.messageId)||BigInt(input.messageId)<1n||BigInt(input.messageId)>9223372036854775807n))return fail(400,'Pesan tidak valid.');
   if(['approveSeat','rejectSeat','demote'].includes(op)&&!uuid(input.subject))return fail(400,'Peserta tidak valid.');
   if(op==='approveSeat'&&(!Number.isInteger(input.seat)||input.seat<1||input.seat>20))return fail(400,'Kursi tidak valid.');
   if(op==='walkiePulse'&&typeof input.talking!=='boolean'||op==='walkieTalk'&&typeof input.enabled!=='boolean')return fail(400,'Status mikrofon tidak valid.');
   if(['walkieJoin','walkiePulse','walkieTalk','walkieLeave'].includes(op)&&!uuid(input.requestId))return fail(400,'Sesi kanal tidak valid.');
   if(op==='walkieTalk'&&!uuid(input.burstId)||op==='walkiePulse'&&input.burstId!==''&&!uuid(input.burstId))return fail(400,'Giliran bicara tidak valid.');
   if(!['create','list','walkieCreate','walkieList'].includes(op)&&!uuid(input.roomId))return fail(400,'Ruang tidak valid.');
   const walkie=op.startsWith('walkie'),rpcOperation=walkie?op.slice(6).toLowerCase():op;
   const rpcInput=op==='create'?{...input,layout:input.layout??'spotlight'}:op==='walkieJoin'?{roomId:input.roomId,requestId:input.requestId}:input;
   let result=await rpc(['messages','sendMessage'].includes(op)?'gdap_voice_room_chat':walkie?'gdap_walkie_room_rpc':'gdap_voice_room_rpc',{token_hash_input:tokenHash,operation_input:rpcOperation,input:rpcInput});
   if(result?.passwordRequired===true)return fail(403,'Sandi diperlukan untuk bergabung ke ruang ini.');
   if(result?.passwordRejected===true)return fail(403,'Sandi ruang salah atau percobaan sementara dibatasi.');
   // Legacy protocol 2 talk requests atomically check the server floor.
   // An empty channel needs one round trip, without listing every channel or
   // draining unrelated rooms before returning its short-lived grant.
   if(op==='walkieTalk'&&input.enabled&&!result.granted&&result.releasing===true){
    await cleanupWalkieFloor(rpc,{cryptoImpl,fetchImpl,now});
    // Cleanup is not itself permission: recheck the floor and call state under
    // the database lock. Failed acknowledgement leaves the floor fenced.
    result=await rpc('gdap_walkie_room_rpc',{token_hash_input:tokenHash,operation_input:'talk',input});
   }
   if(op==='walkieList')result={...result,protocol:result.protocol===3?3:2,ready:walkieEnabled&&result.ready===true,availability:!walkieEnabled?'disabled':result.ready===true?'ready':'unavailable',message:!walkieEnabled?'Walkie belum diaktifkan untuk pengujian. Kanal dapat dilihat; buat dan gabung kanal tersedia setelah layanan siap.':result.ready===true?'Pilih atau buat kanal, lalu tahan tombol untuk langsung bicara.':'Layanan Walkie belum siap. Coba periksa lagi nanti.'};
   if(op==='join'||op==='walkieJoin'){
    const openMicV3=walkie&&input.protocol===3;
    if(openMicV3&&(result.canPublish!==true||result.protocol!==3))throw Error('WALKIE_PROTOCOL');
    if(walkie&&!openMicV3)result={...result,canPublish:false,canPublishCamera:false};
    result={...await roomToken(result,{cryptoImpl,now}),...(walkie?{protocol:openMicV3?3:2,canTalk:true,canPublishCamera:false}:{})};
    await rpc(walkie?'gdap_walkie_room_rpc':'gdap_voice_room_rpc',{token_hash_input:tokenHash,operation_input:'confirm',input:rpcInput});
   }
   if(op==='walkieTalk'&&result.granted){
    try{result={granted:true,burstId:input.burstId,floorExpiresAt:result.floorExpiresAt,publisher:await walkiePublisherToken(result.publisher,{cryptoImpl,now})};}
    catch(error){try{await rpc('gdap_walkie_room_rpc',{token_hash_input:tokenHash,operation_input:'talk',input:{...input,enabled:false}});await cleanupWalkieFloor(rpc,{cryptoImpl,fetchImpl,now});}catch{}throw error;}
   }
   if(walkie&&['walkieTalk','walkiePulse','walkieLeave','walkieClose'].includes(op)&&!(op==='walkieTalk'&&input.enabled))try{await cleanupWalkieFloor(rpc,{cryptoImpl,fetchImpl,now});}catch{/* floor remains fenced for retry */}
   if(['leave','close','walkieLeave','walkieClose','reseat','demote','claimSeat','dropSeat','kick'].includes(op)){try{await cleanup(rpc,{cryptoImpl,fetchImpl,now});}catch{/* periodic worker retries */}}
   return reply(200,{ok:true,data:result});
  }catch(e){
   if(e instanceof SyntaxError)return fail(400,'Permintaan tidak valid.');
   const mapped=errorMessage[e?.dbCode];
   // Only known, non-sensitive conflict messages are forwarded.
   if(mapped)return fail(mapped[0],mapped[1]||(/^(Kursi dikunci pengelola|Turunkan peserta sebelum mengunci|Peserta tujuan belum terhubung|Muat ulang halaman|Turun dari kursi|Anda sudah menjadi pendengar|Layanan audio sedang sibuk|Sesi ruang sudah berakhir|Anda masih terhubung(?: atau sedang keluar dari ruang lain\. Coba lagi setelah beberapa saat\.)?|Akhiri panggilan pribadi|Ruang penuh|Batas ruang aktif|Kursi sudah digunakan|Kursi tinggi masih digunakan|Permintaan sudah berakhir)/.test(e?.dbMessage||'')?e.dbMessage:'Audio sedang digunakan. Coba lagi.'));
   const safeCode=value=>typeof value==='string'&&/^[A-Z0-9_]{2,32}$/.test(value)?value:null;
   logger.error('Voice Room request failed',{
    errorName:['Error','TypeError','RangeError','ReferenceError','DOMException'].includes(e?.name)?e.name:'Error',
    code:safeCode(e?.dbCode)||safeCode(e?.code)||safeCode(e?.message)
   });
   return fail(503,'Voice Room belum dapat diproses. Coba kembali.');
  }
 };
}

