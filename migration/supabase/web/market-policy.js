(function(root){
 'use strict';
 function state(row){
  const status=String(row.Status_Pengerjaan||row.Status||'Baru').trim().toUpperCase(),team=String(row.Nama_Teknisi||'').trim();
  const members=/^(bebas|-)?$/i.test(team)?[]:team.split(',').map(n=>n.trim()).filter(Boolean),quota=Math.max(1,parseInt(row.Kuota_Teknisi,10)||1);
  const project=row.Tipe_Tiket==='PROYEK'||String(row.ID_WO||'').toUpperCase().startsWith('PRJ-');
  const closed=['SELESAI','CLOSED','BATAL','DELETED'].includes(status),active=['BARU','PROSES','DIKERJAKAN','IN PROGRESS','DARURAT'].includes(status);
  return {members,quota,occupied:members.length,open:!closed&&(!members.length||!project&&active&&members.length<quota)};
 }
 root.GDAP_MARKET_POLICY=Object.freeze({state});
})(typeof window==='undefined'?globalThis:window);
