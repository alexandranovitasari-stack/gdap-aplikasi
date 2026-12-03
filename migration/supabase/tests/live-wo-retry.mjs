import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {randomBytes,randomUUID,webcrypto} from 'node:crypto';
import {encodePassword} from '../functions/_shared/credentials.mjs';
const directory=new URL('../exports/wo-retry-20261122/',import.meta.url),identity='cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcd01',username='migration-wo-retry-fixture';
if(process.argv[2]==='prepare'){
 await fs.mkdir(directory,{recursive:false});const password=randomBytes(24).toString('hex'),hash=await encodePassword(password,webcrypto);await fs.writeFile(new URL('identity.json',directory),JSON.stringify({password}),{mode:0o600});
 const sql=`begin;
 insert into gdap_private.configuration(key,value) values('migration_wo_retry_fixture',jsonb_build_object('WorkOrders',gdap_private.business_read('WorkOrders'),'WO_Proyek',gdap_private.business_read('WO_Proyek')));
 insert into gdap_private.accounts(subject,username,display_name,role_name) values('${identity}','${username}','WO Retry Fixture','Administrator');
 insert into gdap_private.credentials(subject,password_hash) values('${identity}','${hash}');
 insert into gdap_private.permissions(subject,module,action) select '${identity}',module,action from unnest(array['dashboard','tugas','tiket','proyek','absensi','lembur','jadwal','pengaturan','akun','pelanggan']) module cross join unnest(array['lihat','tambah','edit','hapus']) action;
 commit;select 'Synthetic WO retry fixture ready' as result;`;
 await fs.writeFile(new URL('seed.sql',directory),sql);console.log('Private synthetic fixture files prepared.');
}else{
 const {password}=JSON.parse(await fs.readFile(new URL('identity.json',directory),'utf8')),endpoint='https://ynfqolxzidbjvrujkbda.supabase.co/functions/v1/gdap-compatible';let token,checks=0;const check=(condition,label)=>{assert.ok(condition,label);checks++;};
 async function call(body){const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(60000)});return {status:r.status,...await r.json()};}
 try{
  const login=await call({method:'prosesLogin',args:[username,password]});check(login.ok,'Login');token=login.data.token;
  if(process.argv[2]==='handoff'){const native=await call({action:'login',username,password}),ticket=await call({action:'web_ticket',token:native.token});await fs.writeFile(new URL('browser.json',directory),JSON.stringify({url:'https://gdap-team-development.invalid/#gdap_android='+ticket.ticket}));console.log('Synthetic browser handoff stored privately.');}
  else{
   for(const method of ['createTicket','simpanWOProyek']){
    const input=method==='createTicket'?{pelanggan:'WO retry synthetic 20261122',wa:'081200000099',alamat:'Synthetic test only',paket:'Test',masalah:'Pengujian',keterangan:'Idempotency test; delete after verification',assignTo:'Bebas',kuota:1}:{judul:'WO retry synthetic 20261122',wilayah:'Uji',lokasi:'Synthetic test only',area:'Uji',jenis:'Pengujian',tim:'Bebas',catatan:'Idempotency test; delete after verification'};
    const body={method,args:[input],requestId:randomUUID()};check((await call({method,args:[input]})).status===400,'Missing request ID rejected');
    const [a,b]=await Promise.all([call(body),call(body)]);check(a.ok&&b.ok,'Concurrent identical requests succeed');check(a.data===b.data,'Concurrent responses agree');
    const repeated=await call(body);check(repeated.ok&&repeated.data===a.data,'Lost response retry returns original');
    const reordered=await call({...body,args:[Object.fromEntries(Object.entries(input).reverse())]});check(reordered.ok&&reordered.data===a.data,'Object ordering does not change fingerprint');
    const changed=await call({...body,args:[{...input,keterangan:'Changed content',catatan:'Changed content'}]});check(changed.status===409&&changed.error.code==='REQUEST_CONFLICT','Changed content rejected');
   }
   await fs.writeFile(new URL('results.json',directory),JSON.stringify({checks,passed:true,parallelRequests:true,syntheticOnly:true},null,2));console.log(JSON.stringify({checks,passed:true,parallelRequests:true,syntheticOnly:true}));
  }
 }finally{if(token)await call({method:'logoutSesiWeb',args:[]}).catch(()=>{});}
}
