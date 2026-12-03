import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {webcrypto} from 'node:crypto';
import {canonicalRequest,validRequestId} from '../functions/_shared/wo-idempotency.mjs';
import {createCompatibleHandler} from '../functions/_shared/compatible-handler.mjs';
const source=await readFile(new URL('../web/gas-transport.js',import.meta.url),'utf8');
function setup(store=new Map(),handler=async()=>({ok:true,data:'saved'})){
 store.set('gdap_web_token',store.get('gdap_web_token')||'fixture-session');
 const calls=[],ctx={location:{href:'https://app.example/index.html'},GDAP_MIGRATION_CONFIG:{rpcUrl:'https://project.example/rpc'},crypto:webcrypto,TextEncoder,URL,AbortController,Promise,setTimeout,clearTimeout,console,navigator:{locks:{request:async(_,fn)=>fn()}},localStorage:{getItem:key=>store.get(key)||null,setItem:(key,value)=>store.set(key,value),removeItem:key=>store.delete(key)},fetch:async(_,options)=>{const body=JSON.parse(options.body);if(body.method==='getSesiAkses')return {ok:true,json:async()=>({ok:true,data:{username:'fixture-admin'}})};calls.push(body);const result=await handler(body);return {ok:result.ok,json:async()=>result};}};
 vm.runInNewContext(source,ctx);return {ctx,calls,store};
}
function call(ctx,method,...args){return new Promise((resolve,reject)=>ctx.google.script.run.withSuccessHandler(resolve).withFailureHandler(reject)[method](...args));}
const input={pelanggan:'Synthetic customer',alamat:'Private address',keterangan:'Confidential fixture'};
test('request fingerprint preserves array order and ignores object key order',()=>{
 assert.equal(canonicalRequest([{a:1,b:2}]),canonicalRequest([{b:2,a:1}]));assert.notEqual(canonicalRequest([1,2]),canonicalRequest([2,1]));assert.equal(validRequestId(webcrypto.randomUUID()),true);assert.equal(validRequestId('invalid'),false);
});
test('manual retry after uncertain failure reuses persistent ID across reload and clears only on success',async()=>{
 const a=setup(undefined,async()=>{throw Error('network disconnected after commit');});
 await assert.rejects(call(a.ctx,'createTicket',input));assert.equal(a.calls.length,1);
 const journal=[...a.store].filter(([key])=>key.startsWith('gdap_wo_request_'));assert.equal(journal.length,1);assert.equal(JSON.stringify(journal).includes('Private address'),false);
 const b=setup(a.store);assert.equal(await call(b.ctx,'createTicket',input),'saved');assert.equal(b.calls[0].requestId,a.calls[0].requestId);assert.equal([...b.store.keys()].some(key=>key.startsWith('gdap_wo_request_')),false);
 await call(b.ctx,'createTicket',input);assert.notEqual(b.calls[1].requestId,b.calls[0].requestId);
});
test('project gateway and regular WO use distinct journals; rejected responses keep retry IDs',async()=>{
 const a=setup(undefined,async()=>({ok:false,error:{code:'CONFLICT',message:'try again'}}));
 await assert.rejects(call(a.ctx,'panggilDenganAkses','fixture-session','simpanWOProyek',[input]));
 await assert.rejects(call(a.ctx,'createTicket',input));await assert.rejects(call(a.ctx,'panggilDenganAkses','fixture-session','simpanWOProyek',[input]));
 assert.notEqual(a.calls[0].requestId,a.calls[1].requestId);assert.equal(a.calls[0].requestId,a.calls[2].requestId);
});
test('blocked storage or missing cross-tab locks prevents WO submission',async()=>{
 for(const kind of ['storage','locks']){const a=setup();if(kind==='storage')a.ctx.localStorage.setItem=()=>{throw Error('quota');};else a.ctx.navigator.locks=null;await assert.rejects(call(a.ctx,'createTicket',input),e=>e.code==='REQUEST_STORAGE_UNAVAILABLE');assert.equal(a.calls.length,0);}
});
test('account change while preparing a WO prevents submission with old session',async()=>{
 const a=setup();a.ctx.navigator.locks.request=async(_,fn)=>{const result=fn();a.store.set('gdap_web_token','different-account');return result;};await assert.rejects(call(a.ctx,'createTicket',input),e=>e.code==='AUTH_REQUIRED');assert.equal(a.calls.length,0);
});

test('retail report retry across reload reuses its ID without storing photos or notes in the journal',async()=>{
 const report={woId:'WO-FIXTURE',fotoArray:['private-photo-base64'],catatan:'Private report note'};
 const a=setup(undefined,async()=>{throw Error('response lost after commit');});
 await assert.rejects(call(a.ctx,'panggilDenganAkses','fixture-session','closeTicket',[report]));
 assert.equal(validRequestId(a.calls[0].requestId),true);
 const journal=[...a.store].filter(([key])=>key.startsWith('gdap_wo_request_'));
 assert.equal(journal.length,1);assert.equal(JSON.stringify(journal).includes('private-photo'),false);assert.equal(JSON.stringify(journal).includes('Private report'),false);
 const b=setup(a.store);await call(b.ctx,'closeTicket',report);assert.equal(b.calls[0].requestId,a.calls[0].requestId);
 assert.equal([...b.store.keys()].some(key=>key.startsWith('gdap_wo_request_')),false);
});
test('changed retail report content receives a distinct request ID',async()=>{
 const a=setup(undefined,async()=>({ok:false,error:{code:'CONFLICT',message:'retry'}}));
 await assert.rejects(call(a.ctx,'closeTicket',{woId:'WO-FIXTURE',catatan:'First'}));
 await assert.rejects(call(a.ctx,'closeTicket',{woId:'WO-FIXTURE',catatan:'Changed'}));
 assert.notEqual(a.calls[0].requestId,a.calls[1].requestId);
});

test('retail receipt replay returns before context reads, image upload, or a second mutation',async()=>{
 const rpcCalls=[];const run=createCompatibleHandler({supabaseUrl:'https://project.example',serverKey:'TEST',origins:['https://staging.example'],cryptoImpl:webcrypto,fetchImpl:async(url,options)=>{rpcCalls.push(url.split('/').at(-1));assert.equal(JSON.parse(options.body).method_input,'closeTicket');return Response.json({found:true,result:'original saved result'});}});
 const result=await run(request({method:'closeTicket',args:[{woId:'WO-FIXTURE',fotoArray:['photo']}],requestId:webcrypto.randomUUID()}));
 assert.equal(result.status,200);assert.equal((await result.json()).data,'original saved result');assert.deepEqual(rpcCalls,['gdap_retail_request_begin']);
});

test('old retail clients without an ID fail explicitly before uploading evidence',async()=>{
 const run=createCompatibleHandler({supabaseUrl:'https://project.example',serverKey:'TEST',origins:['https://staging.example'],fetchImpl:()=>{throw Error('must not call server');}});
 const result=await run(request({method:'closeTicket',args:[{}]}));assert.equal(result.status,400);assert.equal((await result.json()).error.code,'REQUEST_ID_REQUIRED');
});
const request=body=>new Request('https://edge.example',{method:'POST',headers:{Origin:'https://staging.example',Authorization:'Bearer '+'a'.repeat(64)},body:JSON.stringify(body)});
test('Edge requires IDs before planning and returns original receipt before loading tables or uploads',async()=>{
 const calls=[],run=createCompatibleHandler({supabaseUrl:'https://project.example',serverKey:'TEST',origins:['https://staging.example'],cryptoImpl:webcrypto,fetchImpl:async(url,options)=>{calls.push({url,body:JSON.parse(options.body)});assert.ok(url.endsWith('gdap_wo_request_lookup'));return Response.json({found:true,result:'Original WO'});}});
 for(const method of ['createTicket','simpanWOProyek']){assert.equal((await run(request({method,args:[input]}))).status,400);const result=await run(request({method,args:[input],requestId:webcrypto.randomUUID()}));assert.equal(result.status,200);assert.equal((await result.json()).data,'Original WO');}
 assert.equal(calls.length,2);for(const c of calls){assert.match(c.body.fingerprint_input,/^[a-f0-9]{64}$/);assert.notEqual(c.body.token_hash_input,'a'.repeat(64));}
});
test('Edge maps changed-body receipt conflicts to a reviewable failure',async()=>{
 const run=createCompatibleHandler({supabaseUrl:'https://project.example',serverKey:'TEST',origins:['https://staging.example'],cryptoImpl:webcrypto,fetchImpl:async()=>Response.json({code:'22023'},{status:400})});const result=await run(request({method:'createTicket',args:[input],requestId:webcrypto.randomUUID()}));assert.equal(result.status,409);assert.equal((await result.json()).error.code,'REQUEST_CONFLICT');
});


test('project report response loss reuses its request ID without persisting report or photo content',async()=>{
 const report={idProyek:'PRJ-FIXTURE',reportVersion:'a'.repeat(64),catatan:'Private project note',material:'Cable (1)',kumpulanFoto:[{dataBase64:'private-project-photo'}]};
 const a=setup(undefined,async()=>{throw Error('response lost after commit');});await assert.rejects(call(a.ctx,'updateLaporanProyek',report));assert.equal(a.calls.length,1);
 const journal=[...a.store].filter(([key])=>key.startsWith('gdap_wo_request_'));assert.equal(journal.length,1);assert.equal(JSON.stringify(journal).includes('Private project note'),false);assert.equal(JSON.stringify(journal).includes('private-project-photo'),false);
 const b=setup(a.store);await call(b.ctx,'updateLaporanProyek',report);assert.equal(b.calls[0].requestId,a.calls[0].requestId);assert.equal([...b.store.keys()].some(key=>key.startsWith('gdap_wo_request_')),false);
});

test('project receipt replay avoids reading stale report versions, uploading photos and committing twice',async()=>{
 const calls=[];const run=createCompatibleHandler({supabaseUrl:'https://project.example',serverKey:'TEST',origins:['https://staging.example'],cryptoImpl:webcrypto,fetchImpl:async(url,options)=>{calls.push(url.split('/').at(-1));assert.equal(JSON.parse(options.body).method_input,'updateLaporanProyek');return Response.json({found:true,result:{sukses:true,reportVersion:'saved-version'}});}});
 const result=await run(request({method:'updateLaporanProyek',args:[{idProyek:'PRJ-FIXTURE',reportVersion:'old-version',kumpulanFoto:[{dataBase64:'photo'}]}],requestId:webcrypto.randomUUID()}));assert.equal(result.status,200);assert.equal((await result.json()).data.reportVersion,'saved-version');assert.deepEqual(calls,['gdap_wo_request_lookup']);
});
