// Remove the replaced legacy renderers from generated UI, never from baseline.
export function ticketSource(name,source){
 if(name==='JS_Tech_Lapor'){
  const a=source.indexOf('function openCloseModal(woId)'),b=source.indexOf('async function prosesScanFile(event)',a);
  if(a<0||b<a)throw Error('Retail report opening marker changed');source=source.slice(0,a)+source.slice(b);
  const c=source.indexOf('async function submitCloseTicket()'),d=source.indexOf('</script>',c);
  if(c<0||d<c)throw Error('Retail report submission marker changed');source=source.slice(0,c)+source.slice(d);
 }
 const ranges={
  JS_Admin_WO:['function lihatDetailAdmin(woId)','async function kirimTiketManual()'],
  JS_Tech_WO:['function renderTechList(dataArray)','function urutkanJarak()'],
  JS_Tech_Ekstra:['function lihatRiwayat(nama, woId)','function filterRiwayatTeknisi()'],
  JS_Utama:['function bukaModalWA(role, nama, waRaw, idWo, masalah, teknisi, catatan)','function bukaModalSOS()']
 };
 if(ranges[name]){const [start,end]=ranges[name],a=source.indexOf(start),b=source.indexOf(end,a);if(a<0||b<0)throw Error('Ticket renderer source markers changed: '+name);source=source.slice(0,a)+source.slice(b);}
 if(name==='JS_Tech_WO'){
  const old="container.innerHTML = '<div class=\"alert alert-danger mt-4\"><b>Gagal Memuat:</b><br>'+err.message+'</div>';";
  if(!source.includes(old))throw Error('Technician error marker changed');
  source=source.replace(old,"container.textContent = 'Gagal Memuat: '+String(err.message||'Permintaan belum berhasil.');");
 }
 if(name==='JS_Admin_Peta'||name==='JS_Tech_Peta'){
  const modes=name==='JS_Admin_Peta'?['admin']:['tech','history'];
  for(const mode of modes){const a=source.indexOf('var popupTxt ='),end='marker.bindPopup(popupTxt)',b=source.indexOf(end,a);if(a<0||b<0)throw Error('Ticket map popup marker changed: '+name);source=source.slice(0,a)+'marker.bindPopup(GDAP_TICKET_UI.popup('+(mode==='history'?'r':'row')+",lat,lon,'"+mode+"'))"+source.slice(b+end.length);}
 }
 return source;
}
