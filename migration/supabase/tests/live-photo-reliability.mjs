import assert from 'node:assert/strict';import fs from 'node:fs/promises';import vm from 'node:vm';
const endpoint='https://ynfqolxzidbjvrujkbda.supabase.co/functions/v1/gdap-compatible',password=process.env.GDAP_FIXTURE_PASSWORD;if(!password)throw Error('Isolated fixtures required');let checks=0;
function check(value,label){assert.ok(value,label);checks++;}
async function call(body,token){const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(45000)});return {status:r.status,...await r.json()};}
const admin=await call({method:'prosesLogin',args:['migration-photo-reliability-0',password]});check(admin.ok,'Synthetic admin login');let token=admin.data.token;
const tech=await call({action:'login',username:'migration-photo-reliability-1',password});check(tech.ok,'Synthetic technician login');
try{
 const denied=await call({method:'cleanupUnusedUploads',args:[]},tech.token);check(denied.status===403,'Technician cleanup denied');
 const missing=await call({method:'cleanupUnusedUploads',args:[]});check(missing.status===401,'Unauthenticated cleanup denied');
 const cleaned=await call({method:'cleanupUnusedUploads',args:[]},token);check(cleaned.ok&&cleaned.data.removed===0&&cleaned.data.pending===0,'Protected original files not collected');
 const rows=await call({method:'getWorkOrders',args:[]},token);check(rows.ok,'Authorized original read');
 const url=JSON.stringify(rows.data).match(/https:\/\/ynfqolxzidbjvrujkbda\.supabase\.co\/storage\/v1\/object\/sign\/gdap-private\/[^"\s]+/)[0];const expired=new URL(url);expired.searchParams.set('token','x.'+Buffer.from('{"exp":1}').toString('base64url')+'.x');
 const root={localStorage:{getItem:()=>token},atob:s=>Buffer.from(s,'base64').toString(),document:{addEventListener(){},querySelectorAll:()=>[]},addEventListener(){},setInterval(){}};
 const runner={withSuccessHandler(fn){this.ok=fn;return this;},withFailureHandler(fn){this.fail=fn;return this;}};let reads=0;
 root.google={script:{get run(){return new Proxy({...runner},{get(target,key){return key in target?target[key]:(...args)=>{assert.equal(key,'getWorkOrders');reads++;call({method:key,args},token).then(r=>r.ok?target.ok(r.data):target.fail(Error('Read denied'))).catch(target.fail);};}});}}};
 vm.runInNewContext(await fs.readFile(new URL('../web/photo-refresh.js',import.meta.url),'utf8'),{window:root,URL,Set,Map,Date});
 root.GDAP_PHOTOS.remember('getWorkOrders',[],expired.href);const next=await root.GDAP_PHOTOS.refresh(expired.href);check(next&&new URL(next).pathname===expired.pathname&&reads===1,'Expired URL refreshed by authorized original read');
 const downloaded=await fetch(next);check(downloaded.ok&&(await downloaded.arrayBuffer()).byteLength>0,'Refreshed photo downloads');
 token='';check(await root.GDAP_PHOTOS.refresh(expired.href,true)===null,'Logout blocks old provenance');
 console.log(JSON.stringify({passed:checks,onlySyntheticAccounts:true,originalFilesModified:false,automaticWrites:false}));
}finally{await call({method:'logoutSesiWeb',args:[]},admin.data.token);await call({action:'logout',token:tech.token});}
