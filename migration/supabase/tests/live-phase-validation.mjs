import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {randomBytes,webcrypto} from 'node:crypto';import {encodePassword} from '../functions/_shared/credentials.mjs';
const dir=new URL('../exports/phase-validation-20261122/',import.meta.url),roles=['Administrator','Super Admin','Admin','Teknisi'],endpoint='https://ynfqolxzidbjvrujkbda.supabase.co/functions/v1/gdap-compatible';
if(process.argv[2]==='prepare'){
 await fs.mkdir(dir);const password=randomBytes(24).toString('hex'),hash=await encodePassword(password,webcrypto);await fs.writeFile(new URL('identity.json',dir),JSON.stringify({password}));let sql='begin;';
 for(let i=0;i<4;i++){const id='dededede-dede-4ded-8ded-dedededede0'+i;sql+=`insert into gdap_private.accounts(subject,username,display_name,role_name) values('${id}','migration-role-${i}','Phase Role Fixture ${i}','${roles[i]}');insert into gdap_private.credentials(subject,password_hash) values('${id}','${hash}');select gdap_private.refresh_account_permissions('${id}');`;}
 await fs.writeFile(new URL('seed.sql',dir),sql+"commit;select 'Role fixtures ready' as result;");console.log('Private role fixtures prepared');process.exit(0);
}
const {password}=JSON.parse(await fs.readFile(new URL('identity.json',dir),'utf8'));let checks=0;const check=(v,label)=>{assert.ok(v,label);checks++;};
async function call(body,token){const start=performance.now(),r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(45000)}),text=await r.text();return {status:r.status,ms:Math.round(performance.now()-start),bytes:Buffer.byteLength(text),...JSON.parse(text)};}
const report={roles:[],load:[],operationalWrites:0,sourceGasModified:false,representativeDataset:false};
for(let i=0;i<roles.length;i++){
 const role=roles[i],native=await call({action:'login',username:'migration-role-'+i,password});check(native.ok,role+' APK login');let web;
 try{
  const ticket=await call({action:'web_ticket',token:native.token});check(ticket.ok,role+' ticket');web=await call({method:'masukWebDariAndroid',args:[ticket.ticket]});check(web.ok,role+' web login');const token=web.data.token;
  const session=await call({method:'getSesiAkses',args:[]},token);check(session.ok&&session.data.role===role,role+' identity');const owner=role==='Administrator',schedule=owner||role==='Super Admin';const routes=[['getIPAM',true],['getVLAN',true],['getRiwayatPekerjaanTeknisi',true],['getWorkOrderPage',role!=='Teknisi',[{tab:'Selesai',pageSize:10,metadata:false}]],['getDaftarPelanggan',role!=='Teknisi'],['getUsersListFull',owner],['getPengaturanSistem',owner],['getMaintenanceStatus',owner],['getBackupRuns',owner],['getPusatJadwal',schedule],['getPendingLembur',schedule],['getDashboardData',role!=='Teknisi']];const outcomes=[];
  for(const [method,allowed,args=[]] of routes){const result=await call({method,args},token);check(allowed?result.ok:result.status===403,role+' '+method+' expected '+allowed+', got '+result.status);outcomes.push({method,allowed,status:result.status});}
  const invalidAccount=await call({method:'createNewUser',args:['migration-invalid-'+i,'','Invalid fixture','Teknisi',false]},token);check(invalidAccount.status===(owner?400:403),role+' invalid account/permission guard');
  const invalidOvertime=await call({method:'prosesValidasiLembur',args:[{rowIdx:-1,aksi:'ACC',version:'invalid'}]},token);check(invalidOvertime.status===(schedule?400:403),role+' invalid overtime/permission guard');
  if(!owner){const denied=await call({method:'getBackupPhotoBatch',args:[['00000000-0000-4000-8000-000000000001']]},token);check(denied.status===403,role+' photo export denied');}
  if(owner){
   const query={tab:'Selesai',pageSize:10,metadata:false};let total;
   for(const concurrency of [4,8,16]){
    const batch=await Promise.all(Array.from({length:concurrency},(_,index)=>call({method:'getWorkOrderPage',args:[{...query,page:index%3+1}]},token)));check(batch.every(r=>r.ok&&r.data.performance.sqlPaging===true),concurrency+' concurrent reads succeed');if(total===undefined)total=batch[0].data.total;check(batch.every(r=>r.data.total===total),concurrency+' counts stable');const times=batch.map(r=>r.ms).sort((a,b)=>a-b),stat={concurrency,requests:batch.length,errors:batch.filter(r=>!r.ok).length,p50Ms:times[Math.floor(times.length*.5)],p95Ms:times[Math.min(times.length-1,Math.ceil(times.length*.95)-1)],maxMs:times.at(-1),maxServerMs:Math.max(...batch.map(r=>r.data.performance.serverMs)),maxResponseBytes:Math.max(...batch.map(r=>r.bytes)),totalFiltered:total};report.load.push(stat);console.log(JSON.stringify({load:stat}));if(stat.p95Ms>8000){report.stoppedAtLatencyThreshold=true;break;}
   }
  }
  report.roles.push({role,readRoutes:outcomes,invalidAccount:invalidAccount.status,invalidOvertime:invalidOvertime.status});
 }finally{if(web?.data?.token)await call({method:'logoutSesiWeb',args:[]},web.data.token);await call({action:'logout',token:native.token});}
 console.log(JSON.stringify({roleChecked:role}));
}
report.passed=true;report.checks=checks;report.requiresCleanup=true;await fs.writeFile(new URL('results.json',dir),JSON.stringify(report,null,2));console.log(JSON.stringify({passed:true,checks,roles:roles.length,loadLevels:report.load.map(x=>x.concurrency)}));
