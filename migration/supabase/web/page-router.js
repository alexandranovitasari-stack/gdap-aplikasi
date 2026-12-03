(function(){
 'use strict';
 var current=new URL(window.location.href),pages={daftar_psb:'daftar-psb.html',lapor_proyek:'lapor-proyek.html'};
 var page=current.searchParams.get('page');
 if(Object.prototype.hasOwnProperty.call(pages,page)){
  var target=new URL(pages[page],current);target.search=current.search;target.hash=current.hash;
  window.location.replace(target.href);
 }
})();
