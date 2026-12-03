(function(root){
 'use strict';
 const app='id.gdap.woabsensi.dev',certificate='4fa3e8b4e466c29b8139e5ba985386743058064a27598b0e405a5e87f768fc24',abis=['arm64-v8a','armeabi-v7a','x86_64','x86'];
 function release(value,origin){
  if(!value||value.applicationId!==app||value.signingCertificateSha256!==certificate||!Number.isSafeInteger(value.versionCode)||value.versionCode<1||!/^\d+\.\d+\.\d+(?:-[a-z0-9-]+)?$/.test(value.versionName)||!Array.isArray(value.artifacts)||value.artifacts.length!==4||!Array.isArray(value.notes)||value.notes.length>10||value.notes.some(n=>typeof n!=='string'||n.length>400))throw Error('Informasi pembaruan tidak valid.');
  const seen=new Set(),files=value.artifacts.map(file=>{
   if(!file||!abis.includes(file.abi)||seen.has(file.abi)||!Number.isSafeInteger(file.bytes)||file.bytes<=0||file.bytes>25*1024*1024||!/^[a-f0-9]{64}$/.test(file.sha256)||typeof file.url!=='string')throw Error('Berkas APK tidak valid.');
   const url=new URL(file.url,origin);if(url.origin!==origin||url.username||url.password||url.search||url.hash||url.pathname!=='/releases/gdap-'+value.versionName+'-'+file.abi+'.apk')throw Error('Alamat unduhan tidak valid.');seen.add(file.abi);
   return Object.freeze({abi:file.abi,bytes:file.bytes,sha256:file.sha256,url:url.href});
  });
  return Object.freeze({versionName:value.versionName,versionCode:value.versionCode,artifacts:Object.freeze(files),notes:Object.freeze([...value.notes])});
 }
 function device(value){return value&&value.applicationId===app&&Number.isSafeInteger(value.versionCode)&&value.versionCode>0&&typeof value.versionName==='string'&&Array.isArray(value.abis)?{versionName:value.versionName,versionCode:value.versionCode,abis:value.abis.filter(a=>abis.includes(a))}:null;}
 function choose(info,current,manual){const abi=current?.abis.find(a=>info.artifacts.some(f=>f.abi===a))||manual;return info.artifacts.find(f=>f.abi===abi)||null;}
 root.GDAP_APK_POLICY=Object.freeze({release,device,choose});
})(window);
