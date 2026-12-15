import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../web/gas-transport.js',import.meta.url),'utf8');
function setup(config={},fetch=async()=>{throw Error('Unexpected fetch');}){
 const context={GDAP_MIGRATION_CONFIG:config,URL,AbortController,Promise,setTimeout,clearTimeout,console,
  localStorage:{getItem:()=>''},location:{href:'https://staging.example/index.html?area=JBN&area=PND#qr=sample'},history:{replaceState(...args){context.changed=args;}},fetch};
 vm.runInNewContext(source,context);return context;
}
function call(ctx,name,...args){return new Promise((resolve,reject)=>ctx.google.script.run.withSuccessHandler(resolve).withFailureHandler(reject)[name](...args));}
test('unconfigured backend fails closed without sending data',async()=>{
 const ctx=setup();await assert.rejects(call(ctx,'prosesLogin','example','test'),e=>e.code==='MIGRATION_NOT_CONFIGURED');
});
test('loopback preview derives the RPC endpoint when config.js global is missing',async()=>{
 let sent;const ctx=setup({},async(url)=>{sent=url;return {ok:true,json:async()=>({ok:true,data:[]})};});
 ctx.location.href='http://127.0.0.1:4174/';
 assert.deepEqual(await call(ctx,'getIPAM'),[]);assert.equal(sent,'http://127.0.0.1:4174/functions/v1/gdap-compatible');
});
test('HTTPS is required for the migration endpoint',async()=>{
 await assert.rejects(call(setup({rpcUrl:'http://example.org/rpc'}),'getIPAM'),e=>e.code==='INVALID_ENDPOINT');
});
test('same-origin loopback RPC is allowed over HTTP for local preview',async()=>{
 let sent;const endpoint='http://localhost:4174/functions/v1/gdap-compatible';
 const ctx=setup({rpcUrl:endpoint},async(url)=>{sent=url;return {ok:true,json:async()=>({ok:true,data:[]})};});
 ctx.location.href='http://localhost:4174/';
 assert.deepEqual(await call(ctx,'getIPAM'),[]);assert.equal(sent,endpoint);
});
test('HTTP loopback exceptions reject a different origin or RPC path',async()=>{
 const ctx=setup({rpcUrl:'http://localhost:4175/functions/v1/gdap-compatible'});
 ctx.location.href='http://localhost:4174/';
 await assert.rejects(call(ctx,'getIPAM'),e=>e.code==='INVALID_ENDPOINT');
 ctx.GDAP_MIGRATION_CONFIG.rpcUrl='http://localhost:4174/rpc';
 await assert.rejects(call(ctx,'getIPAM'),e=>e.code==='INVALID_ENDPOINT');
});
test('existing callbacks and authenticated gateway envelope remain compatible',async()=>{
 let sent;const ctx=setup({rpcUrl:'https://project.example/functions/v1/gdap-rpc'},async(url,options)=>{sent={url,options};return {ok:true,json:async()=>({ok:true,data:[{id:'IPAM-test'}]})};});
 ctx.localStorage.getItem=()=> 'test-session';
 const value=await call(ctx,'panggilDenganAkses','test-session','getIPAM',[]);
 assert.equal(value[0].id,'IPAM-test');assert.equal(sent.options.headers.Authorization,'Bearer test-session');
 assert.deepEqual(JSON.parse(sent.options.body),{method:'panggilDenganAkses',args:['test-session','getIPAM',[]]});
});
test('server failure invokes failure handler, never success',async()=>{
 const ctx=setup({rpcUrl:'https://project.example/rpc'},async()=>({ok:false,json:async()=>({ok:false,error:{code:'FORBIDDEN',message:'Akses ditolak.'}})}));
 await assert.rejects(call(ctx,'getIPAM'),e=>e.code==='FORBIDDEN'&&e.message==='Akses ditolak.');
});
test('timed out writes are sent once and never retried automatically',async()=>{
 let count=0;const ctx=setup({rpcUrl:'https://project.example/rpc',timeoutMs:5},async(_,options)=>{count++;return new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(Object.assign(new Error('aborted'),{name:'AbortError'}))));});
 await assert.rejects(call(ctx,'addIPAM',{id:'test'}),e=>e.code==='TIMEOUT');assert.equal(count,1);
});
test('only two fixed UI bundles can be loaded locally',async()=>{
 let count=0;const ctx=setup({},async(url,options)=>{count++;assert.equal(url,'./modules/network-ui-v1.json?v=20261204-inventory-layout');assert.equal(options.credentials,'same-origin');return {ok:true,json:async()=>({bundle:'network-ui-v1'})};});
 assert.equal((await call(ctx,'panggilDenganAkses','','getGisFrontendBundle',['network-ui-v1'])).bundle,'network-ui-v1');
 await assert.rejects(call(ctx,'panggilDenganAkses','','getGisFrontendBundle',['../../secrets']),e=>e.code==='INVALID_BUNDLE');assert.equal(count,1);
});
test('URL adapter preserves hash and repeated parameters',async()=>{
 const ctx=setup();const loc=await new Promise(resolve=>ctx.google.script.url.getLocation(resolve));
 assert.equal(loc.hash,'qr=sample');assert.equal(loc.parameters.area.length,2);
 ctx.google.script.history.replace({}, {}, '');assert.equal(ctx.changed[2],'https://staging.example/index.html');
});
test('user object is returned to the callback without being serialized',async()=>{
 let body;const ctx=setup({rpcUrl:'https://project.example/rpc'},async(_,options)=>{body=options.body;return {ok:true,json:async()=>({ok:true,data:7})};});
 const object={button:'local'};const result=await new Promise((resolve,reject)=>ctx.google.script.run.withUserObject(object).withSuccessHandler((value,obj)=>resolve({value,obj})).withFailureHandler(reject).getIPAM());
 assert.equal(result.obj,object);assert.equal(result.value,7);assert.equal(body.includes('button'),false);
});
