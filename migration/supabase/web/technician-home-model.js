(function(root){
 'use strict';
 const text=v=>String(v==null?'':v).trim(),key=v=>text(v).toLocaleLowerCase('id-ID');
 function dateKey(value){
  const raw=text(value),m=/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s|$)/.exec(raw);
  if(m)return m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0');
  if(!raw)return '';
  const date=new Date(raw);return isNaN(date)?'':new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
 }
 function summary(rows,name,now){
  const mine=[],today=dateKey(now||new Date().toISOString());let done=0,market=0,pending=0;
  (Array.isArray(rows)?rows:[]).forEach(row=>{
   const team=text(row.Nama_Teknisi).split(',').map(key).filter(Boolean),status=text(row.Status_Pengerjaan||row.Status||'Baru').toUpperCase();
   const closed=/^(SELESAI|CLOSED|BATAL)$/.test(status),assigned=!!key(name)&&team.includes(key(name));
   if(root.GDAP_MARKET_POLICY?root.GDAP_MARKET_POLICY.state(row).open&&!assigned:!closed&&(!team.length||team.length===1&&['bebas','-'].includes(team[0])))market++;
   if(!assigned)return;
   if(/^(SELESAI|CLOSED)$/.test(status)&&dateKey(row.Waktu_Selesai)===today)done++;
   if(!closed){mine.push(row);if(/PENDING|KENDALA/.test(status))pending++;}
  });
  const priority=row=>/DARURAT/i.test(row.Status_Pengerjaan||row.Status)?0:/PENDING|KENDALA/i.test(row.Status_Pengerjaan||row.Status)?1:2;
  mine.sort((a,b)=>priority(a)-priority(b));return {mine,active:mine.length,pending,done,market};
 }
 function attendance(value){
  if(value&&value.status==='MASUK')return {title:'Sudah absen masuk',detail:'Masuk pukul '+text(value.jamMasuk||'belum tercatat')+' WIB.',action:'Buka absensi pulang',tone:'success'};
  if(value&&value.status==='PULANG')return {title:'Sesi kerja telah ditutup',detail:'Status hari ini tercatat pulang atau tidak bekerja. Lihat rincian di absensi.',action:'Lihat absensi',tone:'neutral'};
  if(value&&value.status==='BELUM')return {title:'Belum absen masuk',detail:'Lengkapi absensi sebelum memulai pekerjaan.',action:'Buka absensi masuk',tone:'warning'};
  return {title:'Status belum diketahui',detail:'Status absensi belum dapat dipastikan. Tekan Muat ulang.',action:'Buka absensi',tone:'warning'};
 }
 function destination(row){
  for(const raw of [row.Lokasi_Aktual_GPS,row.Koordinat_Aktual,row.Koordinat_Awal]){
   const p=text(raw).split(',');if(p.length!==2||p.some(v=>!v.trim()))continue;
   const n=p.map(Number);if(n.every(Number.isFinite)&&Math.abs(n[0])<=90&&Math.abs(n[1])<=180&&(n[0]!==0||n[1]!==0))return n.join(',');
  }
  return text(row.Alamat||row.Lokasi_Kerja||row.Lokasi);
 }
 root.GDAP_TECH_HOME_MODEL=Object.freeze({summary,attendance,destination,isTechnician:role=>key(role)==='teknisi'});
})(typeof window==='undefined'?globalThis:window);
