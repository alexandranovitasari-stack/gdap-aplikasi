// Real authorized reads/downloads; network failure is simulated only in the local
// refresh harness. No operational writes, uploads or notification delivery.
import fs from 'node:fs/promises';import vm from 'node:vm';import assert from 'node:assert/strict';import {randomBytes,webcrypto} from 'node:crypto';
import {encodePassword} from '../functions/_shared/credentials.mjs';
const directory=new URL('../exports/photo-recovery-20261122/',import.meta.url),subject='eeeeeeee-eeee-4eee-8eee-eeeeeeeeee22',username='migration-photo-recovery-fixture';
if(process.argv[2]==='prepare'){
 await fs.mkdir(directory,{recursive:false});const password=randomBytes(24).toString('hex'),hash=await encodePassword(password,webcrypto);await fs.writeFile(new URL('identity.json',directory),JSON.stringify({password}),{mode:0o600});
 await fs.writeFile(new URL('seed.sql',directory),`begin;
 insert into gdap_private.accounts(subject,username,display_name,role_name) values('${subject}','${username}','Photo Recovery Fixture','Administrator');
 insert into gdap_private.credentials(subject,password_hash) values('${subject}','${hash}');
 insert into gdap_private.permissions(subject,module,action) select '${subject}',module,'lihat' from unnest(array['dashboard','tugas','tiket']) module;
 commit;select 'Read-only photo fixture ready' as result;`);console.log('Private photo fixture prepared.');
}else{
 const endpoint='https://ynfqolxzidbjvrujkbda.supabase.co/functions/v1/gdap-compatible',{password}=JSON.parse(await fs.readFile(new URL('identity.json',directory),'utf8'));let token,checks=0;const check=(value,label)=>{assert.ok(value,label);checks++;};
 async function call(body,auth=token){const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',...(auth?{Authorization:'Bearer '+auth}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(45000)});return {status:r.status,...await r.json()};}
 try{
  const login=await call({method:'prosesLogin',args:[username,password]});check(login.ok,'Fixture login');token=login.data.token;
  const rows=await call({method:'getWorkOrders',args:[]});check(rows.ok,'Authorized work orders');const pattern=/https:\/\/ynfqolxzidbjvrujkbda\.supabase\.co\/storage\/v1\/object\/sign\/gdap-private\/[^"\s]+/;
  const record=rows.data.find(row=>pattern.test(row.Foto_Rumah_Admin||row.Foto_KTP_Admin||''))||rows.data.find(row=>pattern.test(JSON.stringify(row)));check(record,'A recorded photo exists');
  if(process.argv[2]==='handoff'){const native=await call({action:'login',username,password}),ticket=await call({action:'web_ticket',token:native.token});await fs.writeFile(new URL('browser.json',directory),JSON.stringify({url:'https://gdap-team-development.invalid/#gdap_android='+ticket.ticket,id:record.ID_WO}));console.log('Read-only photo browser handoff prepared privately.');}
  else{
   const url=JSON.stringify(record).match(pattern)[0],expired=new URL(url);expired.searchParams.set('token','x.'+Buffer.from('{"exp":1}').toString('base64url')+'.x');const events={},elements=[];let reads=0,offline=false,pending=[];
   const root={innerHeight:800,navigator:{onLine:true},localStorage:{getItem:()=>token},atob:s=>Buffer.from(s,'base64').toString(),document:{hidden:false,addEventListener:(name,fn)=>{events[name]=fn;},querySelectorAll:()=>elements},addEventListener:(name,fn)=>{events[name]=fn;},setInterval:fn=>{events.interval=fn;}};
   const runner={withSuccessHandler(fn){this.ok=fn;return this;},withFailureHandler(fn){this.fail=fn;return this;}};
   root.google={script:{get run(){return new Proxy({...runner},{get(target,key){return key in target?target[key]:(...args)=>{assert.equal(key,'getWorkOrders');reads++;pending.push(Promise.resolve().then(async()=>{if(offline)throw Error('Simulated offline');const response=await call({method:key,args});if(!response.ok)throw Error('Read denied');return response.data;}).then(target.ok,target.fail));};}});}}};
   vm.runInNewContext(await fs.readFile(new URL('../web/photo-refresh.js',import.meta.url),'utf8'),{window:root,URL,Set,Map,Date});const api=root.GDAP_PHOTOS;
   api.remember('getWorkOrders',[],expired.href);const a=api.refresh(expired.href),b=api.refresh(expired.href);const fresh=await a;check(fresh&&await b===fresh&&reads===1,'Expired URLs coalesce into one authorized read');
   check(await api.refresh(expired.href)===fresh&&reads===1,'Old URL returns current cached URL without another read');
   const image={tagName:'IMG',dataset:{},isConnected:true,value:fresh,getAttribute(){return this.value;},setAttribute(_,value){this.value=value;},getBoundingClientRect:()=>({top:0,bottom:100,width:100})},link={...image,tagName:'A',dataset:{},value:expired.href,getBoundingClientRect:()=>({top:1000,bottom:1100,width:100})};elements.push(image,link);
   offline=true;events.error({target:image});await Promise.all(pending);await new Promise(setImmediate);check(image.dataset.gdapPhotoRetry==='1'&&reads===2,'Offline read leaves a retry marker');events.focus();check(reads===2,'Rapid focus does not loop');offline=false;events.online();await Promise.all(pending);await new Promise(setImmediate);check(reads===3&&image.dataset.gdapPhotoRetry===undefined,'Online event retries despite unexpired URL');check(link.value===image.value&&new URL(link.value).pathname===expired.pathname,'Hidden link updated with image');
   const downloaded=await fetch(link.value,{signal:AbortSignal.timeout(30000)});check(downloaded.ok&&(await downloaded.arrayBuffer()).byteLength>0,'Refreshed URL downloads actual private photo');
   const savedToken=token;token='';check(await api.refresh(expired.href,true)===null,'Logout blocks cached provenance');token=savedToken;
   const result={checks,passed:true,realAuthorizedReads:2,simulatedOfflineReads:1,existingPhotosModified:false,operationalWrites:0};await fs.writeFile(new URL('results.json',directory),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
  }
 }finally{if(token)await call({method:'logoutSesiWeb',args:[]}).catch(()=>{});}
}
