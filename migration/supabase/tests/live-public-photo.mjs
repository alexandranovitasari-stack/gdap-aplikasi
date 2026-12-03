import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const root='https://ynfqolxzidbjvrujkbda.supabase.co',endpoint=root+'/functions/v1/gdap-compatible';
const password=process.env.GDAP_FIXTURE_PASSWORD;if(!password)throw Error('Isolated fixture required');
const image=await fs.readFile(new URL('./fixtures/camera-fixture.jpg',import.meta.url));
const photo='data:image/jpeg;base64,'+image.toString('base64');let checks=0;
async function call(method,args=[],token){const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify({method,args}),signal:AbortSignal.timeout(60000)});return {status:r.status,...await r.json()};}
function check(condition,label){assert.ok(condition,label);checks++;}
const login=await call('prosesLogin',['migration-public-http-fixture',password]);check(login.ok,'Synthetic fixture login');const token=login.data.token;
const link=await call('kelolaLinkSalesPSB',[{id:'S-PUBLIC-HTTP-FIXTURE',action:'create'}],token);check(link.ok,'Isolated public link');const linkToken=link.data.url.split('#t=')[1];
const input={requestId:'migration-public-http-fixture-0001',persetujuan:true,nama:'Migration Public HTTP Fixture',whatsapp:'081200001999',alamat:'Synthetic HTTP test address',area:'Fixture',jenis:'Rumahan',paket:'Fixture',fotoKTP:photo,fotoRumah:photo};
const bad=await call('kirimFormSalesPublik',[linkToken,{...input,fotoKTP:'data:image/png;base64,'+image.toString('base64')}]);check(bad.status===400,'MIME mismatch rejected');
const saved=await call('kirimFormSalesPublik',[linkToken,input]);check(saved.ok,'Public form with two photo fields saved');const id=saved.data.id;
const repeated=await call('kirimFormSalesPublik',[linkToken,input]);check(repeated.ok&&repeated.data.id===id,'Retry is idempotent');
const anonymous=await call('getFotoPSB',[id,'ktp']);check(anonymous.status===401,'Photo cannot be read anonymously');
const urls=[];
for(const kind of ['ktp','rumah']){
 const read=await call('getFotoPSB',[id,kind],token);check(read.ok&&typeof read.data==='string','Authorized '+kind+' read');
 const url=new URL(read.data);assert.equal(url.origin,root);assert.ok(url.pathname.startsWith('/storage/v1/object/sign/gdap-private/'));urls.push(url.href);
 const download=await fetch(url,{signal:AbortSignal.timeout(15000)});check(download.ok&&Buffer.from(await download.arrayBuffer()).equals(image),'Exact '+kind+' image downloaded');
 const publicUrl=root+url.pathname.replace('/object/sign/','/object/public/');const publicRead=await fetch(publicUrl);check(!publicRead.ok,'Public Storage access denied');
}
check(urls[0].split('?')[0]===urls[1].split('?')[0],'Identical photo fields reuse one stored object');
const rows=await call('getDaftarPelanggan',[],token),row=rows.data?.find(x=>x.id===id);check(rows.ok&&row?.ktp&&row?.rumah&&row.salesId==='S-PUBLIC-HTTP-FIXTURE','Both photo flags and link ownership retained');
const logout=await call('logoutSesiWeb',[],token);check(logout.ok,'Test session revoked');
console.log(JSON.stringify({passed:checks,syntheticOnly:true,notificationsSent:false,requiresCleanup:true}));
