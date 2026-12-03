import {Buffer} from 'node:buffer';
import {sha256,hex,constantEqual} from './credentials.mjs';
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const bytesHex=value=>Uint8Array.from(value.match(/../g),v=>parseInt(v,16));
async function digestBytes(value,cryptoImpl){return hex(new Uint8Array(await cryptoImpl.subtle.digest('SHA-256',value)));}
export async function encryptBackup({id,keyId,key,payloadText,sha256:expected},cryptoImpl=crypto){
 if(!/^[a-f0-9]{64}$/.test(key)||await sha256(payloadText,cryptoImpl)!==expected)throw Error('Snapshot backup tidak cocok.');
 const rawKey=bytesHex(key),plain=encoder.encode(payloadText),iv=cryptoImpl.getRandomValues(new Uint8Array(12));
 try{
  const aes=await cryptoImpl.subtle.importKey('raw',rawKey,{name:'AES-GCM'},false,['encrypt']);
  const aad=encoder.encode('GDAP-BACKUP|1|'+id+'|'+expected);
  const ciphertext=await cryptoImpl.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},aes,plain);
  return encoder.encode(JSON.stringify({format:'gdap-encrypted-backup',version:1,id,keyId,algorithm:'AES-256-GCM',sha256:expected,iv:Buffer.from(iv).toString('base64'),ciphertext:Buffer.from(ciphertext).toString('base64')}));
 }finally{rawKey.fill(0);plain.fill(0);}
}
export async function decryptBackup(packageBytes,recovery,cryptoImpl=crypto){
 const envelope=JSON.parse(decoder.decode(packageBytes));
 if(envelope.format!=='gdap-encrypted-backup'||envelope.version!==1||envelope.algorithm!=='AES-256-GCM'||envelope.keyId!==recovery.keyId||!/^[a-f0-9]{64}$/.test(recovery.key))throw Error('Format atau kunci backup tidak sesuai.');
 const rawKey=bytesHex(recovery.key),iv=Buffer.from(envelope.iv,'base64');let plain;
 try{
  if(iv.length!==12)throw Error('IV backup tidak valid.');
  const aes=await cryptoImpl.subtle.importKey('raw',rawKey,{name:'AES-GCM'},false,['decrypt']);
  plain=new Uint8Array(await cryptoImpl.subtle.decrypt({name:'AES-GCM',iv,additionalData:encoder.encode('GDAP-BACKUP|1|'+envelope.id+'|'+envelope.sha256)},aes,Buffer.from(envelope.ciphertext,'base64')));
  if(await digestBytes(plain,cryptoImpl)!==envelope.sha256)throw Error('Checksum backup tidak cocok.');
  const payload=JSON.parse(decoder.decode(plain));
  if(payload.format!=='gdap-application-backup'||payload.version!==1||!payload.tables||payload.coverage?.sessions!==false)throw Error('Isi backup tidak dikenali.');
  return payload;
 }finally{rawKey.fill(0);if(plain)plain.fill(0);}
}
export function createBackupStore({supabaseUrl,serverKey,rpc,fetchImpl=fetch,cryptoImpl=crypto}){
 const headers={apikey:serverKey,Authorization:'Bearer '+serverKey};
 async function request(path,options){const response=await fetchImpl(supabaseUrl+'/storage/v1/'+path,{...options,headers:{...headers,...options.headers},signal:AbortSignal.timeout(25000)});if(!response.ok)throw Error('Storage backup belum tersedia.');return response;}
 async function signed(path){const r=await request('object/sign/gdap-backups/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({expiresIn:60})});const body=await r.json(),url=body.signedURL||body.signedUrl;if(typeof url!=='string'||!url.startsWith('/object/sign/gdap-backups/'))throw Error('Tautan backup tidak valid.');return supabaseUrl+'/storage/v1'+url;}
 return Object.freeze({async photoBatch(tokenHash,ids){
  const rows=await rpc('gdap_backup_photo_paths',{token_hash_input:tokenHash,ids_input:ids});
  const output=[];
  for(let i=0;i<rows.length;i+=4)output.push(...await Promise.all(rows.slice(i,i+4).map(async row=>{
   const response=await request('object/sign/gdap-private/'+row.path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({expiresIn:300})});
   const data=await response.json(),signed=data.signedURL||data.signedUrl;
   if(typeof signed!=='string'||!signed.startsWith('/object/sign/gdap-private/'))throw Error('Tautan foto backup tidak valid.');
   return {...row,url:supabaseUrl+'/storage/v1'+signed};
  })));
  return output;
 },async create(tokenHash,clockHash){
  const auth=clockHash?{clock_hash_input:clockHash}:{token_hash_input:tokenHash};
  const finishMethod=clockHash?'gdap_backup_clock_finish':'gdap_backup_finish';
  const snapshot=await rpc(clockHash?'gdap_backup_clock_start':'gdap_backup_start',auth);
  if(snapshot.skipped)return {sukses:true,skipped:true};
  try{
   const packageBytes=await encryptBackup(snapshot,cryptoImpl);
   await request('object/gdap-backups/'+snapshot.path,{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:packageBytes});
   const response=await request('object/authenticated/gdap-backups/'+snapshot.path,{method:'GET'}),downloaded=new Uint8Array(await response.arrayBuffer());
   if(!constantEqual(packageBytes,downloaded))throw Error('Objek backup berbeda setelah diunduh.');
   const recovered=await decryptBackup(downloaded,{keyId:snapshot.keyId,key:snapshot.key},cryptoImpl);
   if(JSON.stringify(recovered)!==JSON.stringify(JSON.parse(snapshot.payloadText)))throw Error('Verifikasi pemulihan backup gagal.');
   const cipherHash=await digestBytes(downloaded,cryptoImpl);
   await rpc(finishMethod,{...auth,id_input:snapshot.id,ciphertext_sha_input:cipherHash,bytes_input:downloaded.length});
   let retentionPending=false;
   try{
    const retentionAuth={token_hash_input:tokenHash||null,clock_hash_input:clockHash||null};
    const stale=await rpc('gdap_backup_retention',retentionAuth);
    if(stale.length){await request('object/gdap-backups',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({prefixes:stale.map(item=>item.path)})});await rpc('gdap_backup_retention',{...retentionAuth,ids_input:stale.map(item=>item.id)});}
   }catch{retentionPending=true;}
   return {sukses:true,id:snapshot.id,namaFile:'GDAP-'+snapshot.id+'.gdapbak',...(clockHash?{}:{url:await signed(snapshot.path)}),counts:snapshot.counts,coverage:recovered.coverage,retentionPending,notice:'Backup data dan manifest foto terverifikasi. Berkas foto asli dan sumber server tidak berada dalam paket ini.'+(retentionPending?' Pembersihan retensi belum berhasil; akan dicoba pada backup berikutnya.':' Retensi menyimpan 14 paket terverifikasi terbaru.')};
  }catch(error){try{await rpc(finishMethod,{...auth,id_input:snapshot.id,error_input:'UPLOAD_OR_VERIFY_FAILED'});}catch{}throw error;
  }finally{snapshot.key='';snapshot.payloadText='';}
 },async download(tokenHash,id){const row=await rpc('gdap_backup_object',{token_hash_input:tokenHash,id_input:id});return {url:await signed(row.path),sha256:row.sha256};}});
}
