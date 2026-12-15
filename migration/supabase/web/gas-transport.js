(function(root){
 'use strict';
 const config=root.GDAP_MIGRATION_CONFIG||{};
 function rpcConfig(){
  const cfg=root.GDAP_MIGRATION_CONFIG||root.GDAP_CONFIG;
  if(cfg&&cfg.rpcUrl)return cfg;
  try{const pageUrl=new URL(root.location.href);if(pageUrl.protocol==='http:'&&['localhost','127.0.0.1'].includes(pageUrl.hostname))return {rpcUrl:pageUrl.origin+'/functions/v1/gdap-compatible',timeoutMs:45000};}catch{}
  return cfg||config;
 }
 let verifiedOwner=null;
 function failure(message,code){const e=new Error(message);e.code=code;return e;}
 function canonical(value){function sort(item){if(Array.isArray(item))return item.map(sort);if(item&&typeof item==='object')return Object.fromEntries(Object.keys(item).sort().map(key=>[key,sort(item[key])]));return item;}return JSON.stringify(sort(JSON.parse(JSON.stringify(value))));}
 async function hash(value){return Array.from(new Uint8Array(await root.crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),v=>v.toString(16).padStart(2,'0')).join('');}
 async function prepareWo(method,args,token){
  if(!token)throw failure('Sesi berakhir. Silakan login kembali.','AUTH_REQUIRED');
  if(!verifiedOwner||verifiedOwner.token!==token){const identity=await request('getSesiAkses',[]);if(!identity?.username||token!==(root.localStorage.getItem('gdap_web_token')||''))throw failure('Sesi berubah. Silakan muat ulang.','AUTH_REQUIRED');verifiedOwner={token,username:identity.username};}
  const key='gdap_wo_request_'+await hash(rpcConfig().rpcUrl+'|'+verifiedOwner.username+'|'+method+'|'+await hash(canonical(args)));
  const allocate=()=>{let saved=root.localStorage.getItem(key),id;if(saved){const value=JSON.parse(saved);if(!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value.id))throw Error('Invalid journal');id=value.id;}
   else{id=root.crypto.randomUUID();root.localStorage.setItem(key,JSON.stringify({id,createdAt:Date.now()}));if(JSON.parse(root.localStorage.getItem(key)).id!==id)throw Error('Journal unavailable');}return {key,id};};
  try{if(!root.navigator?.locks?.request)throw Error('Web Locks unavailable');return await root.navigator.locks.request(key,allocate);}
  catch{throw failure('Permintaan belum dapat diamankan. Gunakan browser terbaru dengan izin penyimpanan aktif sebelum mencoba lagi.','REQUEST_STORAGE_UNAVAILABLE');}
 }
 async function request(method,args){
  // Bundle files contain public UI source, not user or network data.
  if(method==='panggilDenganAkses'&&args[1]==='getGisFrontendBundle'){
   const key=args[2]&&args[2][0];
   if(!['network-ui-v1','core-editor-v1'].includes(key))throw failure('Paket tidak dikenal.','INVALID_BUNDLE');
   const response=await root.fetch('./modules/'+key+'.json?v=20261204-inventory-layout',{credentials:'same-origin'});
   if(!response.ok)throw failure('Paket antarmuka gagal dimuat.','BUNDLE_FAILED');
   return response.json();
  }
  const cfg=rpcConfig();
  if(!cfg.rpcUrl)throw failure('Backend Supabase belum dikonfigurasi. Hubungi Administrator.','MIGRATION_NOT_CONFIGURED');
  const endpoint=new URL(cfg.rpcUrl),pageUrl=new URL(root.location.href);
  const localPreview=pageUrl.protocol==='http:'&&endpoint.protocol==='http:'&&
   ['localhost','127.0.0.1'].includes(pageUrl.hostname)&&endpoint.origin===pageUrl.origin&&
   endpoint.pathname==='/functions/v1/gdap-compatible';
  if(endpoint.protocol!=='https:'&&!localPreview)throw failure('Endpoint wajib menggunakan HTTPS.','INVALID_ENDPOINT');
  const token=root.localStorage.getItem('gdap_web_token')||'',effectiveMethod=method==='panggilDenganAkses'?args[1]:method,effectiveArgs=method==='panggilDenganAkses'?args[2]:args;
  const woRequest=['createTicket','simpanWOProyek','updateLaporanProyek','updateTicket','updateTicketProyek','deleteTicket','deleteTicketProyek','closeTicket'].includes(effectiveMethod)?await prepareWo(effectiveMethod,effectiveArgs,token):null;
  const controller=new AbortController();
  const timer=root.setTimeout(()=>controller.abort(),cfg.timeoutMs||45000);
  try{
   if(woRequest&&(root.localStorage.getItem('gdap_web_token')||'')!==token)throw failure('Sesi berubah. Silakan muat ulang.','AUTH_REQUIRED');
   const response=await root.fetch(endpoint.href,{method:'POST',credentials:'omit',signal:controller.signal,
    headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
    body:JSON.stringify({method,args,...(woRequest?{requestId:woRequest.id}:{})})});
   const body=await response.json();
   if(!response.ok||!body||body.ok!==true)throw failure(body&&body.error&&body.error.message||'Permintaan gagal.',body&&body.error&&body.error.code||'RPC_FAILED');
   if(effectiveMethod==='getSesiAkses'&&body.data?.username&&(root.localStorage.getItem('gdap_web_token')||'')===token)verifiedOwner={token,username:body.data.username};
   if(woRequest){try{if(JSON.parse(root.localStorage.getItem(woRequest.key)||'null')?.id===woRequest.id)root.localStorage.removeItem(woRequest.key);}catch{}}
   if(root.GDAP_PHOTOS&&(root.localStorage.getItem('gdap_web_token')||'')===token){var readMethod=method==='panggilDenganAkses'?args[1]:method,readArgs=method==='panggilDenganAkses'?args[2]:args;root.GDAP_PHOTOS.remember(readMethod,readArgs,body.data);}
   return body.data;
  }catch(error){if(error.name==='AbortError')throw failure('Permintaan melewati batas waktu. Periksa hasil sebelum mengulang penyimpanan.','TIMEOUT');throw error;}
  finally{root.clearTimeout(timer);}
 }
 function runner(ok,fail,userObject){return new Proxy({}, {get:function(_,method){
  if(method==='then')return undefined;
  if(method==='withSuccessHandler')return fn=>runner(fn,fail,userObject);
  if(method==='withFailureHandler')return fn=>runner(ok,fn,userObject);
  if(method==='withUserObject')return obj=>runner(ok,fail,obj);
  return function(){const args=Array.from(arguments);Promise.resolve().then(()=>request(method,args)).then(
   value=>{if(ok)ok(value,userObject);},error=>{if(fail)fail(error,userObject);else root.console.error('GDAP RPC gagal:',error.code||'UNKNOWN');});};
 }});}
 const google=root.google=root.google||{};google.script=google.script||{};
 google.script.run=runner();
 google.script.url={getLocation:function(callback){const url=new URL(root.location.href),parameters={},parameter={};url.searchParams.forEach((v,k)=>{(parameters[k]||(parameters[k]=[])).push(v);parameter[k]=v;});Promise.resolve().then(()=>callback({hash:url.hash.slice(1),parameter,parameters}));}};
 google.script.history={replace:function(state,params,hash){const url=new URL(root.location.href);url.search='';Object.entries(params||{}).forEach(([key,val])=>{for(const item of Array.isArray(val)?val:[val])url.searchParams.append(key,item);});url.hash=hash||'';root.history.replaceState(state,'',url.href);}};
})(typeof window!=='undefined'?window:globalThis);
