import test from 'node:test';import assert from 'node:assert/strict';import {webcrypto} from 'node:crypto';
import {decodeImage,collectImages,containsInternalReference,createFileStore} from '../functions/_shared/files.mjs';
const bytes=Buffer.alloc(80);bytes[0]=255;bytes[1]=216;bytes[78]=255;bytes[79]=217;const base64=bytes.toString('base64'),photo='data:image/jpeg;base64,'+base64;
const id='11111111-1111-4111-8111-111111111111';
test('photo decoding validates actual format and canonical base64',()=>{
 assert.equal(decodeImage(photo).mime,'image/jpeg');assert.throws(()=>decodeImage(photo.replace('jpeg','png')),/Jenis foto/);assert.throws(()=>decodeImage('not a photo'),/Format foto/);assert.throws(()=>decodeImage('data:image/jpeg;base64,AAAA'),/Isi foto/);
});
test('upload collection is bounded and client-created internal references are rejected',()=>{
 assert.equal(collectImages([{fotoArray:[photo],fotoBase64:photo}]).length,2);assert.throws(()=>collectImages({fotoArray:Array(13).fill(photo)}),/12 foto/);
 assert.equal(containsInternalReference(JSON.parse('{"name":"gdap-file\\u003a'+id+'"}')),true);assert.equal(containsInternalReference({photo}),false);
});
test('private file upload finalizes only after Storage success and deduplicates within a request',async()=>{
 const calls=[];const store=createFileStore({supabaseUrl:'https://project.example',serverKey:'SERVER-ONLY',cryptoImpl:webcrypto,rpc:async(name,input)=>{calls.push(name);return name==='gdap_file_reserve'?{path:'owner/'+id+'.jpg',reference:'gdap-file:'+id}:{ok:true};},fetchImpl:async(url,options)=>{calls.push('storage');assert.equal(options.headers.Authorization,'Bearer SERVER-ONLY');assert.equal(options.headers['Content-Type'],'image/jpeg');return Response.json({Key:'fixture'});}});
 const files=await store.upload({fotoKTP:photo,fotoRumah:photo},'hash','createTicket');assert.equal(Object.keys(files).length,1);assert.deepEqual(calls,['gdap_file_reserve','storage','gdap_file_finalize']);
});
test('failed uploads never mark a file ready',async()=>{
 const calls=[];const store=createFileStore({supabaseUrl:'https://project.example',serverKey:'SERVER-ONLY',cryptoImpl:webcrypto,rpc:async name=>{calls.push(name);return {path:'fixture.jpg'};},fetchImpl:async()=>Response.json({error:'offline'},{status:503})});
 await assert.rejects(()=>store.upload({fotoKTP:photo},'hash','createTicket'),/Storage/);assert.deepEqual(calls,['gdap_file_reserve']);
});

test('retail retry reuses a ready request-bound photo without uploading or finalizing again',async()=>{
 const calls=[],scope={request_id_input:id,fingerprint_input:'a'.repeat(64)};
 const store=createFileStore({supabaseUrl:'https://project.example',serverKey:'TEST',cryptoImpl:webcrypto,rpc:async(name,input)=>{calls.push(name);assert.equal(input.request_id_input,id);assert.equal(input.fingerprint_input,scope.fingerprint_input);assert.equal(input.id_input,undefined);return {id,path:'owner/test.jpg',reference:'gdap-file:'+id,ready:true};},fetchImpl:()=>{throw Error('must not upload ready photo');}});
 const result=await store.upload({fotoArray:[photo,photo]},'session-hash','closeTicket',false,scope);assert.equal(Object.keys(result).length,1);assert.deepEqual(calls,['gdap_retail_file_reserve']);
});
test('concurrent retail object collision finalizes only the server-reserved immutable file',async()=>{
 const calls=[],store=createFileStore({supabaseUrl:'https://project.example',serverKey:'TEST',cryptoImpl:webcrypto,rpc:async(name,input)=>{calls.push(name);if(name==='gdap_file_finalize')assert.equal(input.id_input,id);return {id,path:'owner/test.jpg',reference:'gdap-file:'+id,ready:false};},fetchImpl:async(_url,options)=>{assert.equal(options.headers['x-upsert'],undefined);return Response.json({error:'Duplicate',message:'The resource already exists'},{status:400});}});
 await store.upload({fotoArray:[photo]},'session-hash','closeTicket',false,{request_id_input:id,fingerprint_input:'a'.repeat(64)});assert.deepEqual(calls,['gdap_retail_file_reserve','gdap_file_finalize']);
});
test('unrelated Storage errors cannot finalize a retail evidence reservation',async()=>{
 for(const response of [()=>Response.json({error:'AccessDenied'},{status:400}),()=>Response.json({error:'Duplicate'},{status:503})]){
  const calls=[],store=createFileStore({supabaseUrl:'https://project.example',serverKey:'TEST',cryptoImpl:webcrypto,rpc:async name=>{calls.push(name);return {id,path:'owner/test.jpg',reference:'gdap-file:'+id,ready:false};},fetchImpl:async()=>response()});
  await assert.rejects(()=>store.upload({fotoArray:[photo]},'session-hash','closeTicket',false,{request_id_input:id,fingerprint_input:'a'.repeat(64)}),/Storage/);assert.deepEqual(calls,['gdap_retail_file_reserve']);
 }
});
test('public photos use link-bound RPCs and ignore unrelated upload fields',async()=>{
 const calls=[],linkHash='a'.repeat(64);
 const store=createFileStore({supabaseUrl:'https://project.example',serverKey:'SERVER-ONLY',cryptoImpl:webcrypto,
  rpc:async(name,input)=>{calls.push(name);assert.equal(input.token_hash_input,linkHash);assert.equal(input.method_input,undefined);return name==='gdap_public_file_reserve'?{path:'technical/'+id+'.jpg',reference:'gdap-file:'+id}:{ok:true};},
  fetchImpl:async()=>{calls.push('storage');return Response.json({Key:'fixture'});}});
 const files=await store.uploadPublic({fotoKTP:photo,fotoRumah:photo,fotoArray:Array(13).fill(photo)},linkHash);
 assert.equal(Object.keys(files).length,1);assert.deepEqual(calls,['gdap_public_file_reserve','storage','gdap_public_file_finalize']);
});
test('authorized read results receive temporary URLs without changing stored references',async()=>{
 const source={photo:'gdap-file:'+id,notes:'before gdap-file:'+id+' after'};
 const store=createFileStore({supabaseUrl:'https://project.example',serverKey:'SERVER-ONLY',rpc:async()=>({[id]:'owner/photo.jpg'}),fetchImpl:async()=>Response.json({signedURL:'/object/sign/gdap-private/owner/photo.jpg?token=test'})});
 const result=await store.hydrate(source,'hash');assert.equal(source.photo,'gdap-file:'+id);assert.match(result.photo,/storage\/v1\/object\/sign/);assert.equal(result.notes,'before '+result.photo+' after');
});
test('cleanup uses only server-claimed paths and finalizes after Storage deletion',async()=>{
 const calls=[];const store=createFileStore({supabaseUrl:'https://project.example',serverKey:'SERVER-ONLY',rpc:async(name,input)=>{calls.push(name);if(name==='gdap_upload_cleanup_claim')return [{id,path:'fixture/only.jpg',claim:id}];assert.equal(input.claim_input,id);return {ok:true};},fetchImpl:async(url,options)=>{assert.equal(options.method,'DELETE');assert.deepEqual(JSON.parse(options.body),{prefixes:['fixture/only.jpg']});calls.push('delete');return Response.json([]);}});
 assert.equal((await store.cleanup('hash')).removed,1);assert.deepEqual(calls,['gdap_upload_cleanup_claim','delete','gdap_upload_cleanup_finish']);
});
test('failed Storage deletion retains claimed metadata for a later retry',async()=>{
 const calls=[];const store=createFileStore({supabaseUrl:'https://project.example',serverKey:'SERVER-ONLY',rpc:async(name)=>{calls.push(name);return [{id,path:'fixture/only.jpg',claim:id}];},fetchImpl:async()=>{throw Error('connection lost');}});
 const result=await store.cleanup('hash');assert.equal(result.pending,1);assert.equal(result.removed,0);assert.deepEqual(calls,['gdap_upload_cleanup_claim']);
});
