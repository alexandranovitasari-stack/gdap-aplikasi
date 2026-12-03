import test from 'node:test';
import assert from 'node:assert/strict';
import {createNetworkHandler} from '../functions/_shared/network-handler.mjs';
const request=(payload,headers={})=>new Request('https://edge.example/gdap-rpc',{method:'POST',headers:{Authorization:'Bearer test-jwt',Origin:'https://staging.example',...headers},body:JSON.stringify(payload)});
function handler(fetchImpl){return createNetworkHandler({supabaseUrl:'https://database.example',anonKey:'public-test-key',origins:['https://staging.example'],fetchImpl});}
test('unapproved origins are rejected before accessing Auth or database',async()=>{
 const run=handler(()=>{throw Error('must not fetch');});const res=await run(request({method:'getIPAM',args:[]},{Origin:'https://other.example'}));assert.equal(res.status,403);
});
test('invalid auth never reaches data RPC',async()=>{
 let count=0;const run=handler(async()=>{count++;return Response.json({},{status:401});});assert.equal((await run(request({method:'getIPAM',args:[]}))).status,401);assert.equal(count,1);
});
test('unknown legacy RPCs are explicitly rejected without generic forwarding',async()=>{
 let count=0;const run=handler(async()=>{count++;return Response.json({id:'test'});});const res=await run(request({method:'panggilDenganAkses',args:['ignored','deleteAllData',[]]}));assert.equal(res.status,501);assert.equal(count,1);
});
test('IPAM route forwards verified header and opaque input to fixed SQL function',async()=>{
 let sent;const run=handler(async(url,options)=>{if(url.endsWith('/user'))return Response.json({id:'test'});sent={url,options};return Response.json({id:'IPAM-test',version:'test-version'});});
 const res=await run(request({method:'addIPAM',args:[{blokIP:'192.168.10.0/24',role:'Administrator'},'untrusted-body-token']}));
 assert.equal(res.status,200);assert.equal(sent.url,'https://database.example/rest/v1/rpc/gdap_write_ipam');assert.equal(sent.options.headers.Authorization,'Bearer test-jwt');assert.equal(JSON.parse(sent.options.body).operation,'add');
});
test('optimistic concurrency failures become HTTP 409',async()=>{
 const run=handler(async url=>url.endsWith('/user')?Response.json({id:'test'}):Response.json({code:'40001'},{status:400}));const res=await run(request({method:'updateVLAN',args:[{vlanId:10,version:'stale'}]}));assert.equal(res.status,409);assert.equal((await res.json()).error.code,'CONFLICT');
});
test('database internals are not returned to browser on unexpected failure',async()=>{
 const run=handler(async url=>url.endsWith('/user')?Response.json({id:'test'}):Response.json({code:'XX000',message:'private internals'},{status:500}));const res=await run(request({method:'getVLAN',args:[]}));assert.equal(res.status,500);assert.equal((await res.text()).includes('private internals'),false);
});
