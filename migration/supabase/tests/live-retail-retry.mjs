import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {randomBytes,randomUUID,webcrypto} from 'node:crypto';import {encodePassword} from '../functions/_shared/credentials.mjs';
const dir=new URL('../exports/retail-retry-20261122/',import.meta.url),subject='f0f0f0f0-f0f0-40f0-80f0-f0f0f0f0f001',username='migration-retail-retry',endpoint='https://ynfqolxzidbjvrujkbda.supabase.co/functions/v1/gdap-compatible',woId='WO-RETRY-REPORT-20261122';
if(process.argv[2]==='prepare'){
 await fs.mkdir(dir,{recursive:false});const password=randomBytes(24).toString('hex'),hash=await encodePassword(password,webcrypto);
 await fs.writeFile(new URL('identity.json',dir),JSON.stringify({password}),{mode:0o600});
 await fs.writeFile(new URL('seed.sql',dir),`begin;
 insert into gdap_private.configuration(key,value) values('retail_retry_checkpoint_20261122',jsonb_build_object('saved',gdap_private.business_read('WorkOrders'),'filesBefore',(select coalesce(jsonb_agg(id),'[]'::jsonb) from gdap_private.files),'createdAt',now()));
 insert into gdap_private.accounts(subject,username,display_name,role_name) values('${subject}','${username}','Retail Retry Fixture','Administrator');insert into gdap_private.credentials(subject,password_hash) values('${subject}','${hash}');select gdap_private.refresh_account_permissions('${subject}');
 do $$ declare headers jsonb; row_data jsonb:='[]'; name text; fields jsonb:=jsonb_build_object('ID_WO','${woId}','Nama_Pelanggan','Retail retry synthetic','Nama_Teknisi','Retail Retry Fixture','Status_Pengerjaan','Proses','Alamat','Synthetic test only','No_WhatsApp','0000000000','Jenis_Masalah','Pengujian','Kuota_Teknisi',1); begin select t.headers into headers from gdap_private.business_tables t where t.name='WorkOrders';for name in select jsonb_array_elements_text(headers) loop row_data:=row_data||jsonb_build_array(coalesce(fields->name,'""'::jsonb));end loop;insert into gdap_private.business_rows(table_name,ordinal,data) values('WorkOrders',(select coalesce(max(ordinal),0)+1 from gdap_private.business_rows where table_name='WorkOrders'),row_data);update gdap_private.business_tables set revision=gen_random_uuid() where business_tables.name='WorkOrders';end $$;
 commit;select 'Retail retry fixture ready' as result;`);
 console.log('Private retail retry fixture prepared.');process.exit(0);
}
const {password}=JSON.parse(await fs.readFile(new URL('identity.json',dir),'utf8'));let token,nativeToken,checks=0;const check=(v,label)=>{assert.ok(v,label);checks++;};
async function call(body){const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(60000)});return {http:r.status,...await r.json()};}
try{
 const native=await call({action:'login',username,password});check(native.ok,'Fixture login');nativeToken=native.token;
 const ticket=await call({action:'web_ticket',token:nativeToken}),web=await call({method:'masukWebDariAndroid',args:[ticket.ticket]});check(web.ok,'Fixture web session');token=web.data.token;
 if(process.argv[2]==='cleanup'){const r=await call({method:'cleanupUnusedUploads',args:[]});check(r.ok&&r.data.removed===2&&r.data.pending===0,'Exactly two disposable request photos collected');console.log(JSON.stringify({removed:2,pending:0}));}
 else{
  const image=await fs.readFile(new URL('fixtures/camera-fixture.jpg',import.meta.url)),input={woId,namaTeknisi:'FORGED TEAM',statusAkhir:'Selesai',snMac:'FIXTURE',odpAktual:'SYNTHETIC',portOdp:'1',media:'Fiber Optic',sinyal:'-20',material:'',catatan:'Lost response fixture',lokasiAktual:'-7.5,112.7',fotoArray:['data:image/jpeg;base64,'+image.toString('base64')]};
  check((await call({method:'closeTicket',args:[input]})).http===400,'Missing request ID rejected');
  const invalidId=randomUUID();check((await call({method:'closeTicket',args:[{...input,statusAkhir:'Invalid'}],requestId:invalidId})).http===400,'Invalid report rejected');
  check((await call({method:'closeTicket',args:[input],requestId:invalidId})).http===409,'Pending ID cannot be rebound to changed content');
  const requestId=randomUUID(),body={method:'closeTicket',args:[input],requestId};
  // Intentionally discard the successful result, as if the connection broke
  // after the server committed. Subsequent calls must recover that receipt.
  const first=await call(body);check(first.ok,'Initial report saved');
  const replay=await call(body);check(replay.ok&&replay.data===first.data,'Lost response retry returns original result');
  check((await call({...body,args:[{...input,catatan:'Changed body'}]})).http===409,'Changed body rejected after commit');
  const parallelId=randomUUID(),parallel={method:'closeTicket',args:[{...input,catatan:'Concurrent request fixture'}],requestId:parallelId};
  const pair=await Promise.all([call(parallel),call(parallel)]);check(pair.every(r=>r.ok),'Concurrent identical requests succeed');check(pair[0].data===pair[1].data,'Concurrent results agree');
  check((await call(parallel)).data===pair[0].data,'Later concurrent retry retains original result');
  const detail=await call({method:'getWorkOrderDetail',args:[woId]});check(detail.ok&&detail.data.Status_Pengerjaan==='Selesai'&&detail.data.Nama_Teknisi==='Retail Retry Fixture','Stored status and authoritative team');
  check(!!detail.data.Foto_Perangkat&&detail.data.Media_Jaringan==='Fiber Optic','Canonical evidence/media persisted');
  const url=detail.data.Bukti_Foto_Pekerjaan.match(/https:\/\/[^\s]+/)[0],photo=await fetch(url);check(photo.ok&&Buffer.from(await photo.arrayBuffer()).equals(image),'Retry photo bytes match original upload');
  const results={passed:true,checks,requestId,parallelId,invalidId,lostResponseSimulated:true,parallelStatuses:pair.map(r=>r.http),privatePhotoDownloaded:true,notificationsDelivered:false,cleanupRequired:true};await fs.writeFile(new URL('results.json',dir),JSON.stringify(results,null,2));console.log(JSON.stringify(results));
 }
}finally{if(token)await call({method:'logoutSesiWeb',args:[]}).catch(()=>{});token=null;if(nativeToken)await call({action:'logout',token:nativeToken}).catch(()=>{});}
