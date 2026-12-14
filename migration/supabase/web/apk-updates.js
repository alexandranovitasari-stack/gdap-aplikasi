(function(root){
 'use strict';
 const doc=root.document,origin='https://gdap-dev-web.hendrik-nurdiansah5.workers.dev',labels={'arm64-v8a':'Android 64-bit','armeabi-v7a':'Android 32-bit','x86_64':'Android x86 64-bit','x86':'Android x86 32-bit'};
 let latest,busy=false,message='Tekan Periksa pembaruan untuk memuat versi APK terbaru.';
 const node=(tag,text,cls='')=>{const e=doc.createElement(tag);e.textContent=text;e.className=cls;return e;};
 function draw(){for(const container of doc.querySelectorAll('[data-apk-updates]')){
  const current=root.GDAP_APK_POLICY.device(root.GDAP_ANDROID_APP),body=node('div','','card-body');
  body.append(node('h3','Pembaruan APK','h5'),node('p','Periksa dan unduh GDAP Workspace terbaru. Pemasangan tetap memerlukan persetujuan di Android.','text-muted'));
  body.append(node('p',current?'Versi terpasang: '+current.versionName:root.GDAP_ANDROID_SHELL?.embedded?'Versi terpasang belum dapat dibaca pada APK ini.':'Anda membuka versi web. APK diunduh untuk dipasang pada HP Android.'));
  const status=node('p',busy?'Memeriksa pembaruan…':message);status.setAttribute('role','status');body.append(status);
  const check=node('button',busy?'Memeriksa…':'Periksa pembaruan','btn btn-outline-primary');check.type='button';check.disabled=busy;check.addEventListener('click',refresh);body.append(check);
  if(latest){body.append(node('p','Versi tersedia: '+latest.versionName,'fw-bold mt-3'));const notes=node('ul','');for(const text of latest.notes)notes.append(node('li',text));body.append(notes);
   if(current&&current.versionCode>latest.versionCode)body.append(node('p','Versi HP Anda lebih baru dari rilis ini. Tidak perlu memasang versi yang lebih lama.','text-muted'));
   else{
    if(current?.versionCode===latest.versionCode)body.append(node('p','Aplikasi sudah menggunakan versi terbaru.','text-success'));
    const select=node('select','','form-select mb-3');select.setAttribute('aria-label','Jenis APK Android');select.append(node('option','Pilih jenis Android'));select.firstChild.value='';
    for(const file of latest.artifacts){const option=node('option',labels[file.abi]);option.value=file.abi;select.append(option);}select.hidden=!!current;
    const link=node('a',current?.versionCode===latest.versionCode?'Unduh ulang APK':'Unduh APK terbaru','btn btn-primary');const detail=node('p','','small text-muted mt-2');
    const update=()=>{const file=root.GDAP_APK_POLICY.choose(latest,current,select.value);if(!file){link.removeAttribute('href');link.setAttribute('aria-disabled','true');detail.textContent=current?'Jenis perangkat belum didukung oleh rilis ini.':'Pilih Android 64-bit untuk HP modern (OPPO, Samsung, Xiaomi, Vivo, Realme, dan sejenisnya). Jika ragu, periksa Pengaturan > Tentang ponsel.';return;}
     link.href=file.url;link.removeAttribute('aria-disabled');if(!root.GDAP_ANDROID_SHELL?.embedded)link.download='GDAP-Workspace-'+latest.versionName+'.apk';detail.textContent=labels[file.abi]+' · '+(file.bytes/1048576).toFixed(1)+' MB. Jangan hapus aplikasi lama agar sesi dan draf tetap tersimpan.';
    };select.addEventListener('change',update);body.append(select,link,detail);update();
    body.append(node('p','Unduhan dibuka melalui browser. Setelah selesai, buka berkas APK lalu pilih Perbarui. Jika Android meminta izin pemasangan dari browser, tinjau dan izinkan hanya bila Anda ingin melanjutkan.','small text-muted mt-3'));
   }
  }
  container.replaceChildren(body);
 }}
 async function refresh(){if(busy)return;busy=true;draw();try{const response=await root.fetch(origin+'/android-release.json',{cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(15000)});if(!response.ok)throw Error();const text=await response.text();if(text.length>32768)throw Error();const data=JSON.parse(text);if(data.available===false){latest=null;message='Pembaruan APK DEV belum diterbitkan.';return;}latest=root.GDAP_APK_POLICY.release(data,origin);message='Pemeriksaan pembaruan selesai.';}catch{latest=null;message='Pembaruan belum dapat diperiksa. Periksa internet lalu coba lagi.';}finally{busy=false;draw();}}
 root.GDAP_APK_UPDATE=Object.freeze({check:refresh,deviceChanged:draw});
 root.loadDeviceSettings=()=>{root.GDAP_PUSH?.settings(doc.getElementById('personalDeviceNotifications'));draw();};
 doc.addEventListener('DOMContentLoaded',draw);
})(window);
