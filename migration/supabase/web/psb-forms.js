(function(root){
 'use strict';var seenOwner='',formOwner='',detailOwner='';
 function owner(){return root.localStorage.getItem('gdap_web_token')||'';}
 function el(id){return root.document.getElementById(id);}function val(id){return (el(id)?.value||'').trim();}
 function same(token){return !!token&&token===owner()&&token===seenOwner;}
 function warn(){return root.Swal.fire('Sesi berubah','Buka ulang halaman dan formulir PSB sebelum melanjutkan.','warning');}
 // Legacy read renderers keep their existing presentation, but callbacks are
 // bound to the account that issued the request, including delayed photo reads.
 root.psbSessionRun=function(){var token=owner();function runner(ok,fail,user){return new Proxy({},{get:function(_,method){if(method==='then')return undefined;if(method==='withSuccessHandler')return fn=>runner(fn,fail,user);if(method==='withFailureHandler')return fn=>runner(ok,fn,user);if(method==='withUserObject')return obj=>runner(ok,fail,obj);return function(){if(!same(token))return;var r=root.google.script.run.withSuccessHandler(function(result){if(same(token)&&ok)ok(result,user);}).withFailureHandler(function(error){if(same(token)&&fail)fail(error,user);});r[method].apply(r,arguments);};}});}return runner();};
 function rpc(method,args,token){return new Promise(function(ok,fail){if(!same(token)){fail(Error('Sesi berubah.'));return;}var run=root.google.script.run.withSuccessHandler(function(data){if(same(token))ok(data);else fail(Error('Sesi berubah.'));}).withFailureHandler(fail);run[method].apply(run,args);});}
 var load=root.loadDataPelanggan,open=root.bukaModalPelanggan,detail=root.psbDetail;
 root.loadDataPelanggan=function(){var token=owner();if(token!==seenOwner){seenOwner=token;formOwner=detailOwner='';root.psbData=[];root.psbSalesData=[];root.psbEdit=root.psbSelected=null;root.psbRequest='';root.psbBusy=false;el('psbForm')?.reset();if(el('psbSubmit'))el('psbSubmit').disabled=false;Object.values(root.psbPhotoUrls||{}).forEach(function(url){root.URL.revokeObjectURL(url);});root.psbPhotoUrls={};['psbPreviewKtp','psbPreviewRumah','psbDetail'].forEach(function(id){el(id)?.replaceChildren();});root.bootstrap.Modal.getInstance(el('modalValidasiPSB'))?.hide();}if(token&&typeof load==='function')load();};
 root.bukaModalPelanggan=function(id){if(root.psbBusy)return;if(!same(owner()))return warn();formOwner=owner();return open(id);};
 root.psbDetail=function(id){if(root.psbBusy)return;if(!same(owner()))return warn();detailOwner=owner();return detail(id);};
 root.psbCall=async function(method,args,done){if(root.psbBusy)return;var token=owner(),bound=['validasiPendaftaranPSB','aktivasiPendaftaranPSB'].includes(method)?detailOwner:seenOwner;if(!same(token)||bound!==token)return warn();root.psbBusy=true;root.Swal.fire({title:'Memproses…',allowOutsideClick:false,didOpen:function(){root.Swal.showLoading();}});try{var result=await rpc(method,args,token);if(!same(token))return;await root.Swal.fire('Berhasil',result?.message||String(result),'success');if(same(token)&&done)done(result);}catch(error){if(same(token))await root.Swal.fire('Gagal',error.message,'error');}finally{if(same(token))root.psbBusy=false;}};
 root.simpanPelangganBaru=async function(){
  if(root.psbBusy)return;var token=owner();if(!same(token)||formOwner!==token)return warn();if(!el('psbForm').reportValidity())return;
  root.psbBusy=true;el('psbSubmit').disabled=true;
  try{
   var record=root.psbEdit?{...root.psbEdit}:null,request=root.psbRequest,photos=await Promise.all([root.psbFile(el('psbFotoKtp')),root.psbFile(el('psbFotoRumah'))]);if(!same(token)||formOwner!==token)throw Error('Sesi berubah.');
   var data={id:record?.id||'',version:record?.version||0,requestId:request,salesId:val('psbSales'),fotoKTP:photos[0],fotoRumah:photos[1]};
   var fields={nama:'psbNama',whatsapp:'psbWa',jenis:'psbJenis',email:'psbEmail',alamat:'psbAlamat',area:'psbArea',patokan:'psbPatokan',gps:'psbGps',paket:'psbPaket',jadwal:'psbJadwal',odp:'psbOdp',catatan:'psbCatatan',tempat:'psbTempat',pic:'psbPic',jabatan:'psbJabatan',billing:'psbBilling',sla:'psbSla'};Object.keys(fields).forEach(function(key){data[key]=val(fields[key]);});
   if(data.jenis!=='Rumahan')data.tempat='';else data.jabatan='';if(data.jenis!=='Corporate')data.billing=data.sla='';
   root.Swal.fire({title:'Menyimpan PSB…',allowOutsideClick:false,didOpen:function(){root.Swal.showLoading();}});var result=await rpc('simpanPendaftaranPSB',[data],token);if(!same(token))return;
   root.psbEdit=null;formOwner='';root.psbTab('daftar');root.loadDataPelanggan();await root.Swal.fire('Berhasil',result.message,'success');
  }catch(error){if(same(token))await root.Swal.fire('Gagal',error.message,'error');}
  finally{if(same(token)){root.psbBusy=false;el('psbSubmit').disabled=false;}}
 };
})(window);
