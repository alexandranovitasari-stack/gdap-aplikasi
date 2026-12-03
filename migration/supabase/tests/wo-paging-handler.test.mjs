import test from 'node:test';import assert from 'node:assert/strict';import {webcrypto} from 'node:crypto';
import {createCompatibleHandler} from '../functions/_shared/compatible-handler.mjs';import {normalizeWorkOrderQuery} from '../functions/_shared/work-order-query.mjs';
const headers={Origin:'https://staging.example',Authorization:'Bearer '+'a'.repeat(64)};
function setup(callback){const calls=[];return {calls,run:createCompatibleHandler({supabaseUrl:'https://project.example',serverKey:'SERVER-TEST',origins:['https://staging.example'],cryptoImpl:webcrypto,fetchImpl:async(url,options)=>{calls.push({url,input:JSON.parse(options.body)});return callback(url,JSON.parse(options.body));}})};}
function request(method,args,auth=true){return new Request('https://edge.example',{method:'POST',headers:auth?headers:{Origin:headers.Origin},body:JSON.stringify({method,args})});}
test('SQL paging uses the production validator including dates, literal search and page bounds',()=>{
 assert.deepEqual(normalizeWorkOrderQuery({search:' %_ JABON ',metadata:false}),{page:1,pageSize:10,tab:'Aktif',status:'',mode:'page',project:false,search:'%_ jabon',category:'',technician:'',month:'',date:'',revision:'',metadata:false});
 for(const input of [null,{pageSize:11},{page:0},{date:'2026-02-30'},{month:'2026-13'},{project:'true'},{mode:'delete'},{search:'x'.repeat(251)},{revision:'invalid'}])assert.throws(()=>normalizeWorkOrderQuery(input));
});
test('page reads call dedicated paged RPC without loading workbook tables',async()=>{
 const h=setup(async url=>{assert.ok(url.endsWith('gdap_work_order_page'));return Response.json({rows:[{ID_WO:'TEST'}],total:1,page:1,pageSize:10,pages:1,revision:'',performance:{sqlPaging:true}});});const r=await h.run(request('getWorkOrderPage',[{metadata:false}]));assert.equal(r.status,200);assert.equal((await r.json()).data.rows.length,1);assert.equal(h.calls.length,1);assert.equal(h.calls[0].input.query_input.metadata,false);assert.notEqual(h.calls[0].input.token_hash_input,'a'.repeat(64));
});
test('detail reads use indexed identity RPC and reject invalid IDs before database access',async()=>{
 const h=setup(async url=>{assert.ok(url.endsWith('gdap_work_order_detail'));return Response.json({ID_WO:'TEST'});});assert.equal((await h.run(request('getWorkOrderDetail',['TEST']))).status,200);for(const id of ['',null,{},'x'.repeat(151)])assert.equal((await h.run(request('getWorkOrderDetail',[id]))).status,400);assert.equal(h.calls.length,1);
});
test('page/detail access requires a bearer and keeps permission, validation and export-conflict errors',async()=>{
 const h=setup(()=>{throw Error('No database call expected');});for(const m of ['getWorkOrderPage','getWorkOrderDetail'])assert.equal((await h.run(request(m,[{}],false))).status,401);assert.equal(h.calls.length,0);
 for(const [code,status] of [['42501',403],['28000',401],['40001',409],['PT409',409],['22023',400]]){const denied=setup(()=>Response.json({code},{status:400}));assert.equal((await denied.run(request('getWorkOrderPage',[{}]))).status,status);}
});
