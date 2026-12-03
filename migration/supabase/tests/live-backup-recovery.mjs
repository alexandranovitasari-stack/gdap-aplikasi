import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import os from 'node:os';
import {recoverBackup,isolatedRestoreSql} from '../scripts/backup-recovery.mjs';
const origin='https://ynfqolxzidbjvrujkbda.supabase.co',endpoint=origin+'/functions/v1/gdap-compatible';
const password=process.env.GDAP_FIXTURE_PASSWORD;if(!password)throw Error('Seed isolated backup fixture first');
let token,checks=0;const check=(value,message)=>{assert.ok(value,message);checks++;};
async function call(method,args=[],auth=token){const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',...(auth?{Authorization:'Bearer '+auth}:{})},body:JSON.stringify({method,args}),signal:AbortSignal.timeout(45000)});return {status:response.status,body:await response.json()};}
try{
 for(const method of ['getBackupRuns','getBackupRecoveryKey','backupDatabaseSpreadsheet'])check((await call(method,[],null)).status===401,'Anonymous '+method+' rejected');
 const login=await call('prosesLogin',['migration-backup-ui-fixture',password],null);check(login.body.ok,'Synthetic Administrator login');token=login.body.data.token;
 const status=await call('getMaintenanceStatus');check(status.body.ok&&status.body.data.jobs.length===2&&status.body.data.jobs.every(job=>!job.secured),'Schedules remain disabled');
 const listing=await call('getBackupRuns');const backup=listing.body.data.find(item=>item.state==='verified');check(backup?.id,'Verified real backup exists');
 const link=await call('getBackupDownload',[backup.id]);check(link.body.ok,'Fresh authorized download');const url=new URL(link.body.data.url);check(url.origin===origin&&url.pathname.startsWith('/storage/v1/object/sign/gdap-backups/'),'Signed URL remains in project');
 const response=await fetch(url,{signal:AbortSignal.timeout(30000)});check(response.ok,'Encrypted package downloaded');const bytes=new Uint8Array(await response.arrayBuffer());
 check(createHash('sha256').update(bytes).digest('hex')===link.body.data.sha256,'Stored ciphertext checksum');
 const objectPath=url.pathname.slice('/storage/v1/object/sign/gdap-backups/'.length);
 check(!(await fetch(origin+'/storage/v1/object/public/gdap-backups/'+objectPath)).ok,'Anonymous public object unavailable');
 const key=await call('getBackupRecoveryKey');check(key.body.ok&&key.body.data.format==='gdap-backup-recovery-key','Authorized recovery key');
 const payload=await recoverBackup(bytes,key.body.data);
 check(payload.tables.credentials.length===17&&payload.tables.accounts.filter(item=>item.active).length===17,'Backup predates temporary user');
 check(payload.tables.network_rows.filter(row=>row.kind==='nodes').length===268&&payload.tables.network_rows.filter(row=>row.kind==='kabel').length===137,'Original network preserved');
 check(payload.tables.files.length===850&&payload.coverage.photoBinary===false,'Photo manifest coverage is explicit');
 const directory=path.resolve('migration/supabase/exports/recovery-20261121');await fs.mkdir(directory,{recursive:false});
 await fs.writeFile(path.join(directory,'GDAP-verified.gdapbak'),bytes,{flag:'wx',mode:0o600});
 const keyDirectory=path.join(os.homedir(),'.codex','private','gdap-backup-recovery','ynfqolxzidbjvrujkbda');await fs.mkdir(keyDirectory,{recursive:true});
 await fs.writeFile(path.join(keyDirectory,'recovery-key.json'),JSON.stringify(key.body.data),{flag:'wx',mode:0o600});
 await fs.writeFile(path.join(directory,'verify-isolated-restore.sql'),isolatedRestoreSql(payload),{flag:'wx',mode:0o600});
 await fs.writeFile(path.join(directory,'manifest.json'),JSON.stringify({backupId:backup.id,bytes:bytes.length,sha256:link.body.data.sha256,counts:backup.counts,coverage:payload.coverage},null,2),{flag:'wx',mode:0o600});
 console.log(JSON.stringify({passed:checks,backupId:backup.id,bytes:bytes.length,recoveryFilesPrivate:true,restoredLiveDatabase:false}));
}finally{if(token)await call('logoutSesiWeb',[]).catch(()=>{});}
