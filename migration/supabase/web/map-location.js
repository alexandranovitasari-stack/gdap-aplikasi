(function(root){
 'use strict';
 const doc=root.document,entries=new Map();let suspended=false,scheduled=false;
 function visible(entry){const node=doc.getElementById(entry.id);return !suspended&&doc.visibilityState!=='hidden'&&!!node&&node.getClientRects().length>0;}
 function stop(entry){entry.generation++;if(entry.watchId!==null){root.navigator.geolocation.clearWatch(entry.watchId);entry.watchId=null;}}
 function refresh(){
  entries.forEach(entry=>{
   if(!visible(entry)){if(entry.watchId!==null)stop(entry);return;}
   if(entry.watchId!==null||!root.navigator.geolocation)return;
   const generation=++entry.generation;
   const current=()=>entries.get(entry.id)===entry&&entry.generation===generation&&visible(entry);
   try{entry.watchId=root.navigator.geolocation.watchPosition(position=>{if(current())entry.success(position);},error=>{if(current()&&entry.error)entry.error(error);},entry.options);}
   catch(error){if(current()&&entry.error)entry.error(error);}
  });
 }
 function schedule(){if(scheduled)return;scheduled=true;root.setTimeout(()=>{scheduled=false;refresh();},0);}
 function watch(id,success,error,options){
  const previous=entries.get(id);if(previous)stop(previous);
  const entry={id,success,error,options,watchId:null,generation:0};entries.set(id,entry);refresh();
  return ()=>{if(entries.get(id)!==entry)return;stop(entry);entries.delete(id);};
 }
 doc.addEventListener('visibilitychange',refresh);
 root.addEventListener('pagehide',()=>{suspended=true;entries.forEach(stop);});
 root.addEventListener('pageshow',()=>{suspended=false;refresh();});
 if(root.MutationObserver)new root.MutationObserver(schedule).observe(doc.documentElement,{subtree:true,attributes:true,attributeFilter:['class','style','hidden','open']});
 root.GDAP_MAP_LOCATION=Object.freeze({watch,refresh});
})(window);
