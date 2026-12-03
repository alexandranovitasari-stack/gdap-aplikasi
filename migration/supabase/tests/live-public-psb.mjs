import assert from 'node:assert/strict';
const endpoint='https://ynfqolxzidbjvrujkbda.supabase.co/functions/v1/gdap-compatible';
const password=process.env.GDAP_FIXTURE_PASSWORD;if(!password)throw Error('Seed an isolated fixture before testing');
let checks=0;
async function call(method,args=[],token){const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify({method,args}),signal:AbortSignal.timeout(30000)});return {status:response.status,body:await response.json()};}
function check(value,message){assert.ok(value,message);checks++;}
const login=await call('prosesLogin',['migration-public-http-fixture',password]);check(login.body.ok,'Fixture login');const token=login.body.data.token;
const status=await call('getCredentialSecurityStatus',[],token);check(status.body.ok&&status.body.data.counts.legacy===0&&!JSON.stringify(status.body).includes('$gdap$'),'Credential status without hashes');
const selfTest=await call('testCredentialSecurity',[],token);check(selfTest.body.ok&&selfTest.body.data.ok,'Live synthetic PBKDF2 self-test');
const limited=await call('testCredentialSecurity',[],token);check(limited.status===429,'Live self-test rate limit');
const created=await call('kelolaLinkSalesPSB',[{id:'S-PUBLIC-HTTP-FIXTURE',action:'create'}],token);check(created.body.ok&&created.body.data.active,'Create isolated sales link');let linkToken=created.body.data.url.split('#t=')[1];
const form=await call('getFormSalesPublik',[linkToken]);check(form.body.ok&&Object.keys(form.body.data).sort().join(',')==='nama,upline','Public read discloses only sales label');
const forbidden=await call('getDaftarPelanggan',[]);check(forbidden.status===401,'No anonymous customer list');
const input={requestId:'migration-public-http-fixture-0001',persetujuan:true,nama:'Migration Public HTTP Fixture',whatsapp:'081200001999',alamat:'Synthetic HTTP test address',area:'Fixture',jenis:'Rumahan',paket:'Fixture',salesId:'FORGED',id:'FORGED'};
const consent=await call('kirimFormSalesPublik',[linkToken,{...input,persetujuan:false}]);check(consent.status===400,'Consent required');
const submitted=await call('kirimFormSalesPublik',[linkToken,input]);check(submitted.body.ok&&/^PSB-/.test(submitted.body.data.id),'Public registration committed');
const repeated=await call('kirimFormSalesPublik',[linkToken,input]);check(repeated.body.ok&&repeated.body.data.id===submitted.body.data.id,'Retry returns same PSB ID');
const customers=await call('getDaftarPelanggan',[],token);const fixture=customers.body.data?.filter(row=>row.id===submitted.body.data.id);check(customers.body.ok&&fixture.length===1&&fixture[0].salesId==='S-PUBLIC-HTTP-FIXTURE','One row bound to link sales');
const rotated=await call('kelolaLinkSalesPSB',[{id:'S-PUBLIC-HTTP-FIXTURE',action:'rotate'}],token);check(rotated.body.ok&&rotated.body.data.url.split('#t=')[1]!==linkToken,'Rotation changes token');
const stale=await call('getFormSalesPublik',[linkToken]);check(stale.status===403,'Old token rejected after rotation');linkToken=rotated.body.data.url.split('#t=')[1];
const revoked=await call('kelolaLinkSalesPSB',[{id:'S-PUBLIC-HTTP-FIXTURE',action:'revoke'}],token);check(revoked.body.ok&&!revoked.body.data.active,'Revoke link');
const closed=await call('getFormSalesPublik',[linkToken]);check(closed.status===403,'Revoked token rejected');
console.log(JSON.stringify({passed:checks,syntheticOnly:true,fixtureSales:'S-PUBLIC-HTTP-FIXTURE',notificationsSent:false,requiresCleanup:true}));
