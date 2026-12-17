import {Buffer} from 'node:buffer';
import {sha256} from './credentials.mjs';
const imageKeys=new Set(['fotoBase64','fotoKTP','fotoRumah','dataBase64','fotoLampiran']);
const refPattern=/gdap-file:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/g;
export function containsInternalReference(value){
 if(typeof value==='string')return value.includes('gdap-file:');
 if(value&&typeof value==='object')return Object.values(value).some(containsInternalReference);return false;
}
export function decodeImage(input,mimeHint){
 if(typeof input!=='string')throw Error('Foto harus berupa gambar.');
 const match=/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(input);
 const base64=match?match[2]:input;
 if(!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)||base64.length>6990510)throw Error('Format foto tidak valid atau melebihi 5 MB.');
 const bytes=Buffer.from(base64,'base64');if(bytes.length<64||bytes.length>5242880||bytes.toString('base64')!==base64)throw Error('Isi foto tidak valid.');
 let mime='';if(bytes[0]===255&&bytes[1]===216&&bytes.at(-2)===255&&bytes.at(-1)===217)mime='image/jpeg';
 else if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))mime='image/png';
 else if(bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP')mime='image/webp';
 if(!mime||match&&match[1]!==mime||mimeHint&&mimeHint!==mime)throw Error('Jenis foto tidak sesuai dengan isinya.');
 return {bytes,base64,mime};
}
export function collectImages(args){
 const inputs=[];
 function visit(value,key,parent){
  if(imageKeys.has(key)&&value){inputs.push({value,mimeHint:key==='dataBase64'?parent?.mimeType:undefined});return;}
  if(key==='fotoArray'&&Array.isArray(value)){for(const image of value)if(image)inputs.push({value:image});return;}
  if(value&&typeof value==='object')for(const [child,item] of Object.entries(value))visit(item,child,value);
 }
 visit(args,'');if(inputs.length>12)throw Error('Maksimal 12 foto per permintaan.');
 const images=inputs.map(input=>decodeImage(input.value,input.mimeHint));
 if(images.reduce((sum,image)=>sum+image.bytes.length,0)>12582912)throw Error('Total foto maksimal 12 MB per permintaan.');
 return images;
}
export function createFileStore({supabaseUrl,serverKey,fetchImpl=fetch,cryptoImpl=crypto,rpc}){
 const headers={apikey:serverKey,Authorization:'Bearer '+serverKey};
 async function storage(path,body,contentType='application/json'){
  const result=await fetchImpl(supabaseUrl+'/storage/v1/'+path,{method:'POST',headers:{...headers,'Content-Type':contentType},body:contentType==='application/json'?JSON.stringify(body):body,signal:AbortSignal.timeout(20000)});
  if(!result.ok)throw Error('Berkas belum dapat diproses oleh Storage.');return result.json();
 }
 async function upload(args,tokenHash,method,publicForm=false,requestScope=null){
  const files={};for(const image of collectImages(args)){
   const key=await sha256(image.base64,cryptoImpl);if(files[key])continue;
   const id=cryptoImpl.randomUUID(),scoped=method==='closeTicket'&&requestScope;
   const reserved=await rpc(scoped?'gdap_retail_file_reserve':publicForm?'gdap_public_file_reserve':'gdap_file_reserve',{token_hash_input:tokenHash,...(publicForm?{}:{method_input:method}),...(scoped?requestScope:{id_input:id}),hash_input:key,mime_input:image.mime,bytes_input:image.bytes.length});
   if(!scoped||!reserved.ready){
    if(scoped){
     // The server binds this path to the account, request ID and content hash.
     // Concurrent uploads of that exact content share one immutable object.
     const response=await fetchImpl(supabaseUrl+'/storage/v1/object/gdap-private/'+reserved.path,{method:'POST',headers:{...headers,'Content-Type':image.mime},body:image.bytes,signal:AbortSignal.timeout(20000)});
     if(!response.ok){const error=await response.json().catch(()=>({}));if(![400,409].includes(response.status)||!['ResourceAlreadyExists','KeyAlreadyExists','Duplicate','already_exists'].includes(error.code||error.error))throw Error('Berkas belum dapat diproses oleh Storage.');}
    }else await storage('object/gdap-private/'+reserved.path,image.bytes,image.mime);
    await rpc(publicForm?'gdap_public_file_finalize':'gdap_file_finalize',{token_hash_input:tokenHash,id_input:scoped?reserved.id:id});
   }
   files[key]={reference:reserved.reference,mime:image.mime};
  }return files;
 }
 return Object.freeze({upload,uploadPublic:(input,tokenHash)=>upload({fotoKTP:input.fotoKTP,fotoRumah:input.fotoRumah},tokenHash,'',true),async cleanup(tokenHash,clockHash){
  const auth={token_hash_input:tokenHash||null,clock_hash_input:clockHash||null};
  const items=await rpc('gdap_upload_cleanup_claim',auth);let removed=0,failed=0;
  for(let start=0;start<items.length;start+=4)await Promise.all(items.slice(start,start+4).map(async item=>{
   try{
    const response=await fetchImpl(supabaseUrl+'/storage/v1/object/gdap-private',{method:'DELETE',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({prefixes:[item.path]}),signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw Error('Storage cleanup failed');
    await rpc('gdap_upload_cleanup_finish',{...auth,id_input:item.id,claim_input:item.claim});removed++;
   }catch{failed++;}
  }));
  return {removed,pending:failed,notice:'Hanya unggahan tidak terpakai berumur lebih dari 24 jam yang diproses. Foto dalam data, riwayat dan arsip migrasi dipertahankan.'};
 },async hydrate(result,tokenHash){
  const json=JSON.stringify(result);if(!json||!json.includes('gdap-file:'))return result;
  const ids=[...new Set([...json.matchAll(refPattern)].map(match=>match[1]))];if(!ids.length)return result;
  const paths=await rpc('gdap_file_lookup',{token_hash_input:tokenHash,ids_input:ids});const urls={};
  // Bound parallel signing to avoid a burst of hundreds of Storage requests.
  for(let i=0;i<ids.length;i+=8)await Promise.all(ids.slice(i,i+8).map(async id=>{
   if(!paths[id])return;const signed=await storage('object/sign/gdap-private/'+paths[id],{expiresIn:900});
   const path=signed.signedURL||signed.signedUrl;
   if(typeof path!=='string'||!path.startsWith('/object/sign/gdap-private/'))throw Error('Tautan berkas tidak valid.');
   urls[id]=supabaseUrl+'/storage/v1'+path;
  }));
  function replace(value){if(typeof value==='string')return value.replace(refPattern,(match,id)=>urls[id]||'');if(Array.isArray(value))return value.map(replace);if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,replace(item)]));return value;}
  return replace(result);
 }});
}
