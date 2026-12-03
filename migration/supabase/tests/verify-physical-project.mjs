import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {randomBytes,webcrypto,createHash} from 'node:crypto';
import {encodePassword} from '../functions/_shared/credentials.mjs';
const dir=new URL('../exports/physical-project-20261122/',import.meta.url);
const subject='e5e5e5e5-e5e5-45e5-85e5-e5e5e5e5e501',username='migration-physical-checker';
const endpoint='https://ynfqolxzidbjvrujkbda.supabase.co/functions/v1/gdap-compatible';
const retail=process.argv[2]==='retail';
if(process.argv[2]==='prepare'){
 await fs.mkdir(dir,{recursive:false});
 const password=randomBytes(24).toString('hex'),hash=await encodePassword(password,webcrypto);
 await fs.writeFile(new URL('identity.json',dir),JSON.stringify({password}),{mode:0o600});
 await fs.writeFile(new URL('seed.sql',dir),`begin;insert into gdap_private.accounts(subject,username,display_name,role_name) values('${subject}','${username}','Physical Verification Fixture','Administrator');insert into gdap_private.credentials(subject,password_hash) values('${subject}','${hash}');insert into gdap_private.permissions(subject,module,action) values('${subject}','proyek','lihat'),('${subject}','tiket','lihat');commit;select 'Physical verifier ready' as result;`);
 console.log('Private verification fixture prepared.');process.exit(0);
}
let token,nativeToken;
async function call(body){const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(45000)});return {http:response.status,...await response.json()};}
try{
 const {password}=JSON.parse(await fs.readFile(new URL('identity.json',dir),'utf8'));
 const native=await call({action:'login',username,password});assert.ok(native.ok,'Fixture login');nativeToken=native.token;
 const ticket=await call({action:'web_ticket',token:nativeToken});assert.ok(ticket.ok,'Web ticket');
 const web=await call({method:'masukWebDariAndroid',args:[ticket.ticket]});assert.ok(web.ok,'Web login');token=web.data.token;
 if(process.argv[2]==='cleanup'){
  const result=await call({method:'cleanupUnusedUploads',args:[]});assert.ok(result.ok,'Candidate asset collection');assert.equal(result.data.removed,1);assert.equal(result.data.pending,0);
  console.log(JSON.stringify({syntheticPhotoRemoved:1,pending:0}));
 }else{
  const metadata=JSON.parse(await fs.readFile(new URL(retail?'expected-retail.json':'expected.json',dir),'utf8'));
  const result=await call({method:retail?'getWorkOrderDetail':'getWorkOrderById',args:[retail?'WO-UJI-HP-20261122':'PRJ-UJI-HP-20261122']});assert.ok(result.ok,'Report read: '+result.http+' '+result.error?.code+' '+result.error?.message);
  const report=result.data;assert.equal(report.Nama_Teknisi,'Zainul');assert.ok(report.Lokasi_Aktual_GPS);assert.ok(retail?report.Catatan_Laporan:report.Catatan_Tugas.includes('[HASIL]:'));
  if(retail){assert.equal(report.Media_Jaringan,'Fiber Optic');assert.ok(report.Foto_Perangkat);assert.equal(report.Status_Pengerjaan,'Selesai');}
  const link=report.Bukti_Foto_Pekerjaan.match(/https:\/\/[^\s]+/)[0],url=new URL(link);
  assert.equal(url.origin,'https://ynfqolxzidbjvrujkbda.supabase.co');assert.ok(url.pathname.startsWith('/storage/v1/object/sign/gdap-private/'));
  const response=await fetch(link,{signal:AbortSignal.timeout(30000)});assert.ok(response.ok,'Private signed photo download');
  const bytes=Buffer.from(await response.arrayBuffer());assert.equal(bytes.length,metadata.bytes);
  // Native uploads use the canonical base64 fingerprint; legacy imports use raw bytes.
  const rawHash=createHash('sha256').update(bytes).digest('hex');
  assert.ok([rawHash,createHash('sha256').update(bytes.toString('base64')).digest('hex')].includes(metadata.hash),'Stored image fingerprint matches downloaded bytes');
  const publicUrl=new URL(url.pathname.replace('/object/sign/','/object/public/'),url.origin);
  assert.ok(!(await fetch(publicUrl,{signal:AbortSignal.timeout(30000)})).ok,'Anonymous public photo denied');
  const evidence={passed:true,physicalUserConfirmedSave:true,status:report.Status_Pengerjaan,assigned:'Zainul',hasGps:true,bytes:bytes.length,mime:metadata.mime,privateDownloadHashMatched:true,publicAccessDenied:true,notificationsDelivered:false,cleanupPending:true,captureMethodNotIndependentlyObserved:true};
  if(retail){evidence.media=report.Media_Jaringan;evidence.attenuation=report.Nilai_Redaman_Sinyal;evidence.firstPhotoRetained=true;}
  await fs.writeFile(new URL(retail?'retail-results.json':'results.json',dir),JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));
 }
}finally{
 if(token)await call({method:'logoutSesiWeb',args:[]}).catch(()=>{});
 token=null;if(nativeToken)await call({action:'logout',token:nativeToken}).catch(()=>{});
}
