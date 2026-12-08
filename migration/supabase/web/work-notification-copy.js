/* Shared presentation for the workspace inbox and browser device notifications. */
(function(root){
'use strict';
const NOTIFICATION_TYPES = {
  "announcement": {"title":"Pengumuman tim","message":"Ada pengumuman internal untuk Anda.","category":"Pusat Komando","tone":"blue","icon":"bi-megaphone","action":"Buka pengumuman"},
  "created": {
    "title": "Tugas baru untuk Anda",
    "message": "Ada pekerjaan baru yang ditugaskan kepada Anda.",
    "category": "Penugasan",
    "tone": "blue",
    "icon": "bi-clipboard-plus",
    "action": "Lihat tugas"
  },
  "assigned": {
    "title": "Penugasan diperbarui",
    "message": "Tim atau penanggung jawab pekerjaan telah diperbarui.",
    "category": "Penugasan",
    "tone": "blue",
    "icon": "bi-people",
    "action": "Lihat penugasan"
  },
  "market_open": {
    "title": "Tiket baru di bursa",
    "message": "Ada pekerjaan yang tersedia di bursa tiket.",
    "category": "Bursa tiket",
    "tone": "purple",
    "icon": "bi-ticket-perforated",
    "action": "Lihat bursa"
  },
  "claimed": {
    "title": "Tiket bursa diambil",
    "message": "Tiket dari bursa telah diambil dan penugasannya diperbarui.",
    "category": "Bursa tiket",
    "tone": "purple",
    "icon": "bi-person-check",
    "action": "Lihat penugasan"
  },
  "pending": {
    "title": "Pekerjaan berstatus pending",
    "message": "Laporan pending telah dikirim. Pekerjaan belum selesai dan perlu ditinjau.",
    "category": "Laporan · Pending",
    "tone": "amber",
    "icon": "bi-pause-circle",
    "action": "Lihat laporan"
  },
  "completed": {
    "title": "Pekerjaan selesai",
    "message": "Laporan penyelesaian pekerjaan telah dikirim.",
    "category": "Laporan · Selesai",
    "tone": "green",
    "icon": "bi-check-circle",
    "action": "Lihat laporan"
  },
  "cancelled": {
    "title": "Pekerjaan dibatalkan",
    "message": "Laporan pembatalan pekerjaan telah dikirim.",
    "category": "Laporan · Pembatalan",
    "tone": "red",
    "icon": "bi-x-circle",
    "action": "Lihat laporan"
  },
  "report_updated": {
    "title": "Laporan pekerjaan diperbarui",
    "message": "Isi laporan pekerjaan telah diperbarui.",
    "category": "Laporan · Pembaruan",
    "tone": "blue",
    "icon": "bi-file-earmark-text",
    "action": "Lihat laporan"
  }
};
const UNKNOWN_NOTIFICATION = {"title":"Notifikasi pekerjaan","message":"Ada kejadian pekerjaan yang jenisnya belum diketahui.","category":"Pembaruan","tone":"neutral","icon":"bi-bell","action":"Buka pekerjaan"};
function notificationCopy(kind, project, reminder=false, priority='urgent') {
 if(reminder&&kind==='announcement'){
  const info=NOTIFICATION_TYPES.announcement;
  const important=priority==='important',title=important?'Pengingat Penting':'Pengingat Darurat';
  return {...info,title,pushTitle:'GDAP · '+title,pushBody:(important?'Pengumuman Penting':'Pengumuman Darurat')+' masih berlaku. Buka GDAP untuk melihatnya.'};
 }
 const info=Object.prototype.hasOwnProperty.call(NOTIFICATION_TYPES,kind)?NOTIFICATION_TYPES[kind]:UNKNOWN_NOTIFICATION;
 const workType=kind==='announcement'?'':project===true||project==='1'?'Proyek':project===false||project==='0'?'Tiket ritel':'';
 return {...info,workType,title:info.title,pushTitle:'GDAP · '+info.title,pushBody:(workType?workType+': ':'')+info.message+' Buka GDAP untuk detail.'};
}

root.GDAP_NOTIFICATION_COPY=Object.freeze({forKind:notificationCopy});
})(typeof self!=='undefined'?self:globalThis);
