import test from 'node:test';import assert from 'node:assert/strict';import {webcrypto} from 'node:crypto';
import {encryptBackup,decryptBackup,createBackupStore} from '../functions/_shared/backups.mjs';import {sha256} from '../functions/_shared/credentials.mjs';
const id='11111111-1111-4111-8111-111111111111',keyId='22222222-2222-4222-8222-222222222222',key='ab'.repeat(32);
const payload={format:'gdap-application-backup',version:1,coverage:{sessions:false,photoBinary:false},tables:{accounts:[{name:'Synthetic fixture'}],network_rows:[{data:{coordinates:[112.7,-7.5]}}]}};
test('photo backup authorizes before signing and never returns server credentials',async()=>{
 const events=[];const store=createBackupStore({supabaseUrl:'https://project.example',serverKey:'PRIVATE',rpc:async(name,input)=>{events.push(name);assert.equal(input.token_hash_input,'admin');return [{id:'fixture',path:'owner/photo.jpg',bytes:100,hash:'abc'}];},fetchImpl:async(url,options)=>{events.push('sign');assert.equal(options.headers.Authorization,'Bearer PRIVATE');return Response.json({signedURL:'/object/sign/gdap-private/owner/photo.jpg?token=fixture'});}});
 const rows=await store.photoBatch('admin',['fixture']);assert.deepEqual(events,['gdap_backup_photo_paths','sign']);assert.equal(rows[0].bytes,100);assert.equal(JSON.stringify(rows).includes('PRIVATE'),false);
 const denied=createBackupStore({rpc:async()=>{throw Error('Denied');},fetchImpl:()=>{throw Error('Must not sign');}});await assert.rejects(()=>denied.photoBatch('reader',['fixture']),/Denied/);
});
async function snapshot(){const payloadText=JSON.stringify(payload);return {id,keyId,key,payloadText,sha256:await sha256(payloadText,webcrypto),path:'2026-11-21/'+id+'.gdapbak',counts:{accounts:1,network_rows:1}};}
test('encrypted backups round-trip exact typed data with fresh nonces and no plaintext',async()=>{
 const source=await snapshot(),a=await encryptBackup(source,webcrypto),b=await encryptBackup(source,webcrypto);
 assert.notDeepEqual(a,b);assert.equal(new TextDecoder().decode(a).includes('Synthetic fixture'),false);
 assert.deepEqual(await decryptBackup(a,{keyId,key},webcrypto),payload);
});
test('tampered ciphertext, identity, checksum and wrong key are rejected',async()=>{
 const source=await snapshot(),encoded=await encryptBackup(source,webcrypto),envelope=JSON.parse(new TextDecoder().decode(encoded));
 for(const field of ['id','sha256','ciphertext']){const changed={...envelope,[field]:field==='ciphertext'?Buffer.alloc(40).toString('base64'):'tampered'};await assert.rejects(()=>decryptBackup(new TextEncoder().encode(JSON.stringify(changed)),{keyId,key},webcrypto));}
 await assert.rejects(()=>decryptBackup(encoded,{keyId,key:'cd'.repeat(32)},webcrypto));
 await assert.rejects(()=>encryptBackup({...source,sha256:'0'.repeat(64)},webcrypto),/Snapshot/);
});
test('backup is marked verified only after download and decryption verification',async()=>{
 const source=await snapshot(),calls=[];let saved;
 const store=createBackupStore({supabaseUrl:'https://project.example',serverKey:'SERVER-ONLY',cryptoImpl:webcrypto,rpc:async(name,input)=>{calls.push(name);if(name==='gdap_backup_start')return structuredClone(source);if(name==='gdap_backup_retention')return [];if(name==='gdap_backup_finish'){assert.equal(input.error_input,undefined);assert.match(input.ciphertext_sha_input,/^[a-f0-9]{64}$/);}return {ok:true};},fetchImpl:async(url,options)=>{assert.equal(options.headers.Authorization,'Bearer SERVER-ONLY');if(url.includes('/object/sign/'))return Response.json({signedURL:'/object/sign/gdap-backups/'+source.path+'?token=fixture'});if(options.method==='POST'){saved=options.body;calls.push('upload');return Response.json({ok:true});}calls.push('download');return new Response(saved);}});
 const result=await store.create('session-hash');assert.equal(result.sukses,true);assert.equal(result.key,undefined);assert.equal(result.payloadText,undefined);assert.deepEqual(calls,['gdap_backup_start','upload','download','gdap_backup_finish','gdap_backup_retention']);
});
test('clock idempotence skips upload and never mints a download URL',async()=>{
 const calls=[];const store=createBackupStore({supabaseUrl:'https://project.example',serverKey:'SERVER-ONLY',rpc:async(name,input)=>{calls.push(name);assert.equal(input.clock_hash_input,'clock-hash');assert.equal(input.token_hash_input,undefined);return {skipped:true};},fetchImpl:()=>{throw Error('No storage call expected');}});
 assert.deepEqual(await store.create(null,'clock-hash'),{sukses:true,skipped:true});assert.deepEqual(calls,['gdap_backup_clock_start']);
});
test('corrupt stored data produces a failed run instead of a successful backup',async()=>{
 const source=await snapshot(),calls=[];
 const store=createBackupStore({supabaseUrl:'https://project.example',serverKey:'SERVER-ONLY',cryptoImpl:webcrypto,rpc:async(name,input)=>{calls.push({name,input});return name==='gdap_backup_start'?structuredClone(source):{};},fetchImpl:async(url,options)=>options.method==='POST'?Response.json({ok:true}):new Response('corrupt')});
 await assert.rejects(()=>store.create('session-hash'),/berbeda/);assert.equal(calls.at(-1).input.error_input,'UPLOAD_OR_VERIFY_FAILED');assert.equal(calls.some(c=>c.input.ciphertext_sha_input),false);
});
