(function(root){
 'use strict';
 // Refresh by repeating the original authorized READ, never by accepting a
 // caller-provided Storage path. Permissions are checked again on every read.
 var reads=new Set(['getWorkOrders','getWorkOrderPage','getWorkOrderDetail','getWorkOrderById','getRiwayatPelanggan','getRiwayatPekerjaanTeknisi','getFotoPSB','getFotoRumahPSBWO','getDashboardData','getRekapHarian','getPendingLembur','getJadwalKehadiranKaryawan','getPusatJadwal','getJadwalMingguanKaryawan','cekStatusAbsenHariIni']);
 var entries=new Map(),running=new Map(),generation=0;
 function identity(){return root.localStorage.getItem('gdap_web_token')||'';}
 function photoUrl(value){try{var url=new URL(value);return !url.username&&!url.password&&url.origin==='https://ynfqolxzidbjvrujkbda.supabase.co'&&url.pathname.indexOf('/storage/v1/object/sign/gdap-private/')===0?url:null;}catch{return null;}}
 function expires(url){try{var exp=JSON.parse(root.atob(url.searchParams.get('token').split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).exp;return typeof exp==='number'&&Number.isFinite(exp)?exp*1000:0;}catch{return 0;}}
 function walk(value,visit){if(typeof value==='string'){var matches=value.match(/https:\/\/ynfqolxzidbjvrujkbda\.supabase\.co\/storage\/v1\/object\/sign\/gdap-private\/[^\s"'<>]+/g)||[];matches.forEach(visit);}else if(Array.isArray(value))value.forEach(v=>walk(v,visit));else if(value&&typeof value==='object')Object.values(value).forEach(v=>walk(v,visit));}
 function remember(method,args,result){
  if(!reads.has(method)||!identity())return;
  var owner=identity(),serialized=JSON.stringify(args),key=method+'|'+serialized,context={method,args:JSON.parse(serialized),owner,key};
  walk(result,function(value){var url=photoUrl(value);if(!url)return;var previous=entries.get(url.pathname),expiry=expires(url);if(!previous||previous.context.owner!==owner||expiry>=previous.expires)entries.set(url.pathname,{context,url:value,expires:expiry});});
  while(entries.size>1000)entries.delete(entries.keys().next().value);
 }
 function read(context){return new Promise(function(resolve,reject){root.google.script.run.withSuccessHandler(resolve).withFailureHandler(reject)[context.method].apply(null,context.args);});}
 async function refresh(value,force){
  var url=photoUrl(value),entry=url&&entries.get(url.pathname);if(!entry||entry.context.owner!==identity())return null;
  if(!force){var expiry=expires(url);if(entry.expires>Date.now()+90000&&entry.expires>=expiry)return entry.url;if(expiry>Date.now()+90000)return value;}
  var context=entry.context,key=context.owner+'|'+context.key,version=generation;
  if(!running.has(key)){
   var pending=read(context).then(function(result){
    if(identity()!==context.owner||version!==generation)return new Map();
    var urls=new Map();walk(result,function(next){var parsed=photoUrl(next);if(parsed)urls.set(parsed.pathname,next);});remember(context.method,context.args,result);return urls;
   }).finally(function(){if(running.get(key)===pending)running.delete(key);});running.set(key,pending);
  }
  var urls=await running.get(key);return identity()===context.owner&&version===generation?urls.get(url.pathname)||null:null;
 }
 function replaceRelated(path,next){
  root.document.querySelectorAll('img[src],a[href]').forEach(function(element){var attribute=element.tagName==='IMG'?'src':'href',current=element.getAttribute(attribute),parsed=photoUrl(current);if(parsed&&parsed.pathname===path&&current!==next&&expires(parsed)<=expires(photoUrl(next))){element.setAttribute(attribute,next);delete element.dataset.gdapPhotoRetry;}});
 }
 async function update(element,force){
  var attribute=element.tagName==='IMG'?'src':'href',before=element.getAttribute(attribute),url=photoUrl(before),owner=identity(),version=generation;if(!url||element.dataset.gdapPhotoBusy==='1')return;
  element.dataset.gdapPhotoBusy='1';
  try{var next=await refresh(before,force);if(next&&identity()===owner&&generation===version&&element.isConnected&&element.getAttribute(attribute)===before){replaceRelated(url.pathname,next);if(element.getAttribute(attribute)===before&&(next!==before||force))element.setAttribute(attribute,next);delete element.dataset.gdapPhotoRetry;delete element.dataset.gdapPhotoRetryAt;}}
  catch{element.dataset.gdapPhotoRetry='1';element.dataset.gdapPhotoRetryAt=String(Date.now()+30000);}
  finally{delete element.dataset.gdapPhotoBusy;}
 }
 function scan(recovered){
  if(root.document.hidden||!identity()||root.navigator&&root.navigator.onLine===false)return;
  root.document.querySelectorAll('img[src],a[href]').forEach(function(element){var rect=element.getBoundingClientRect(),retry=element.dataset.gdapPhotoRetry==='1';if(rect.bottom>=0&&rect.top<=root.innerHeight&&rect.width>0&&(!retry||recovered===true||Number(element.dataset.gdapPhotoRetryAt||0)<=Date.now()))update(element,retry);});
 }
 root.GDAP_PHOTOS=Object.freeze({remember,refresh,reset:function(){generation++;entries.clear();running.clear();}});
 root.document.addEventListener('error',function(event){var element=event.target;if(element&&element.tagName==='IMG'&&photoUrl(element.getAttribute('src'))){element.dataset.gdapPhotoRetry='1';element.dataset.gdapPhotoRetryAt=String(Date.now()+30000);if(element.dataset.gdapPhotoRetried!=='1'){element.dataset.gdapPhotoRetried='1';update(element,true);}}},true);
 root.document.addEventListener('load',function(event){var element=event.target;if(element&&element.tagName==='IMG'){delete element.dataset.gdapPhotoRetried;delete element.dataset.gdapPhotoRetry;delete element.dataset.gdapPhotoRetryAt;}},true);
 root.document.addEventListener('visibilitychange',scan);root.addEventListener('focus',scan);root.addEventListener('online',function(){scan(true);});root.setInterval(scan,60000);
})(window);
