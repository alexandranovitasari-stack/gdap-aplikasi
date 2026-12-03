/* Presentation only: session validation and menu permissions remain server-owned. */
(function(root){
 'use strict';
 var hash=root.location.hash.replace(/^#/,''),embedded=/(?:^|&)embedded=1(?:&|$)/.test(hash);
 try{embedded=embedded||root.sessionStorage.getItem('gdap_embedded')==='1';}catch(ignore){}
 var pending=embedded&&/^gdap_android=[a-f0-9]{64}(?:&embedded=1)?$/i.test(hash),timer=null;
 if(embedded)root.document.documentElement.classList.add('gdap-android');
 if(pending)root.document.documentElement.classList.add('gdap-android-handoff');
 function panel(message,failed){
  var doc=root.document,box=doc.getElementById('androidSessionStatus');
  if(!box){box=doc.createElement('section');box.id='androidSessionStatus';box.setAttribute('role','status');doc.body.appendChild(box);}
  box.textContent='';
  var title=doc.createElement('h2');title.textContent=failed?'Sesi belum tersambung':'Membuka ruang kerja';box.appendChild(title);
  var text=doc.createElement('p');text.textContent=message;box.appendChild(text);
  if(failed){var link=doc.createElement('a');link.href='gdapmigration://logout';link.textContent='Kembali ke login APK';box.appendChild(link);}
 }
 function failed(){
  if(!embedded)return;
  pending=true;root.clearTimeout(timer);root.document.documentElement.classList.add('gdap-android-handoff');
  panel('Sesi belum dapat diverifikasi. Periksa koneksi, lalu buka login APK kembali.',true);
 }
 function ready(){pending=false;root.clearTimeout(timer);root.document.documentElement.classList.remove('gdap-android-handoff');var box=root.document.getElementById('androidSessionStatus');if(box)box.remove();}
 function firstView(allowed,routes){
  if(Object.prototype.hasOwnProperty.call(routes,'technicianHomeView')&&allowed('technicianHomeView'))return 'technicianHomeView';
  if(allowed('dashboardView'))return 'dashboardView';
  if(allowed('techView'))return 'techView';
  if(allowed('odcView'))return 'odcView';return Object.keys(routes).find(allowed);
 }
 function loaded(){
  if(embedded){
   var form=root.document.getElementById('webAdminLogin');if(form)form.open=true;
   var subtitle=root.document.getElementById('loginSubtitle');if(subtitle)subtitle.textContent='Masuk ke akun GDAP Anda';
  }
  if(pending){panel('Memverifikasi sesi APK. Mohon tunggu…',false);timer=root.setTimeout(failed,50000);}
 }
 if(root.document.readyState==='loading')root.document.addEventListener('DOMContentLoaded',loaded,{once:true});else loaded();
 root.GDAP_ANDROID_SHELL=Object.freeze({embedded:embedded,ready:ready,failed:failed,firstView:firstView});
})(window);
