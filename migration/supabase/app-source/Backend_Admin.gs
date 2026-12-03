function kirimPengumumanAdministrator_(tipe, isi, pengirim) {
  var pesan = "";
  if (tipe === 'semangat') { 
    pesan = escapeHtml_(isi) + "\n\n<i>- Pesan Resmi Komando " + escapeHtml_(pengirim) + " -</i>"; 
  } else if (tipe === 'gamas') { 
    pesan = "🚨 <b>PENGUMUMAN DARURAT (GAMAS)</b> 🚨\n\n" + escapeHtml_(isi) + "\n\n<i>- Pesan Resmi Komando " + escapeHtml_(pengirim) + " -</i>"; 
  }
  sendTelegramMessage_(pesan, false); 
  return "Pesan berhasil di-broadcast ke Pasukan!";
}

function getRekapHarian_() {
      // 1. KUNCI UTAMA: Gunakan getDisplayValues()
      var dataWO = SpreadsheetApp.openByUrl(DB_URL).getSheetByName("WorkOrders").getDataRange().getDisplayValues();
      if (dataWO.length <= 1) return { total: 0, selesai: 0, pending: 0, batal: 0, baru: 0 };
      
      var tglHariIni = Utilities.formatDate(new Date(), "GMT+7", "dd/MM/yyyy"); // Selalu "01/10/2026"
      var rekap = { total: 0, selesai: 0, pending: 0, batal: 0, baru: 0 };
      
      for (var i = 1; i < dataWO.length; i++) {
        var strTgl = String(dataWO[i][1]).trim();
        
        // 2. KUNCI PELINDUNG: Normalisasi format tanggal dari "1/10/2026" menjadi "01/10/2026"
        if (strTgl.indexOf('/') !== -1) {
            var parts = strTgl.split('/'); 
            if (parts.length >= 3) {
                var d = parts[0].padStart(2, '0'); // Paksa jadi 2 digit (1 jadi 01)
                var m = parts[1].padStart(2, '0'); // Paksa jadi 2 digit 
                var y = parts[2].substring(0, 4);  // Ambil 4 digit tahun
                strTgl = d + '/' + m + '/' + y;
            }
        }

        // Sekarang perbandingannya 100% akurat
        if (strTgl === tglHariIni) {
          rekap.total++;
          
          var status = String(dataWO[i][11]).trim(); // Kolom Status
          if (status === 'Selesai') rekap.selesai++;
          else if (status === 'Pending') rekap.pending++;
          else if (status === 'Batal') rekap.batal++;
          else rekap.baru++;
        }
      }
      return rekap;
    }

function getWorkOrders_(context) {
  context=context||workspaceReadContext_();
  try {
    var result = [];

    // 1. MENGAMBIL TIKET RITEL
    try {
      var wsRitel = workspaceSheet_(context,"WorkOrders");
      if (wsRitel) {
        var dataRitel = workspaceRows_(context,"WorkOrders",false).slice();
        if (dataRitel.length > 1) { 
          var headers = dataRitel.shift();
          dataRitel.forEach(function(row) {
            if(row[0] && String(row[0]).trim() !== "") {
              var obj = {};
              headers.forEach(function(header, i) { 
                // Aman dari bentrok format tanggal
                obj[header] = (row[i] instanceof Date) ? Utilities.formatDate(row[i], "GMT+7", "dd/MM/yyyy HH:mm") : row[i];
              });
              result.push(obj); 
            }
          });
        }
      }
    } catch(er) { throw new Error("Gagal membaca WorkOrders: " + er.message); }

    // 2. MENGAMBIL TIKET PROYEK
    try {
      var wsProyek = workspaceSheet_(context,"WO_Proyek");
      if (wsProyek) {
        var dataProyek = workspaceRows_(context,"WO_Proyek",false);
        if (dataProyek.length > 1) {
          for (var j = 1; j < dataProyek.length; j++) {
            var p = dataProyek[j];
            if (p[0] && String(p[0]).trim() !== "") {
              var statusP = p[10] || 'Baru'; 
              var timPelaksana = (p[7] || "").toString().trim(); 
              if (timPelaksana.toLowerCase() === "bebas" || timPelaksana === "-") {
                  timPelaksana = "";
              }

              // Aman dari bentrok format tanggal
              var tgl = (p[1] instanceof Date) ? Utilities.formatDate(p[1], "GMT+7", "dd/MM/yyyy HH:mm") : p[1];
              var sls = (p[11] instanceof Date) ? Utilities.formatDate(p[11], "GMT+7", "dd/MM/yyyy HH:mm") : p[11];

              var objP = {
                ID_WO: p[0],
                Tanggal_Dibuat: tgl,
                Nama_Pelanggan: p[2],
                Wilayah: p[3],
                Alamat: p[4],
                No_ODP: p[5],
                Jenis_Masalah: p[6],
                Nama_Teknisi: timPelaksana,
                Tim_Pelaksana: dataProyek[0].indexOf('Tim_Pelaksana')>=0 ? p[dataProyek[0].indexOf('Tim_Pelaksana')] || '' : '',
                Keterangan_Admin: p[8],
                Catatan_Tugas: p[8] || "",
                Bukti_Foto_Pekerjaan: p[9] || "",
                Status_Pengerjaan: statusP,
                Waktu_Selesai: sls || "",
                Waktu_Mulai: dataProyek[0].indexOf('Waktu_Mulai')>=0 ? p[dataProyek[0].indexOf('Waktu_Mulai')] || '' : '',
                Dimulai_Oleh: dataProyek[0].indexOf('Dimulai_Oleh')>=0 ? p[dataProyek[0].indexOf('Dimulai_Oleh')] || '' : '',
                Waktu_Dilanjutkan: dataProyek[0].indexOf('Waktu_Dilanjutkan')>=0 ? p[dataProyek[0].indexOf('Waktu_Dilanjutkan')] || '' : '',
                Dilanjutkan_Oleh: dataProyek[0].indexOf('Dilanjutkan_Oleh')>=0 ? p[dataProyek[0].indexOf('Dilanjutkan_Oleh')] || '' : '',
                Material_Digunakan: p[12] || "",
                Koordinat_Aktual: p[13] || "",
                No_WhatsApp: p[14] || "",
                Koordinat_Awal: p[15] || "",
                Paket_Layanan: "Infrastruktur",
                Tipe_Tiket: "PROYEK"
              };

              result.push(objP);
            }
          }
        }
      }
    } catch(ep) { throw new Error("Gagal membaca WO_Proyek: " + ep.message); }

    return result;
  } catch(e) {
    throw new Error(e.message);
  }
}

function getRiwayatPelanggan_(namaPelanggan, currentWoId) {
  try {
    var data = SpreadsheetApp.openByUrl(DB_URL).getSheetByName("WorkOrders").getDataRange().getDisplayValues();
    if(data.length <= 1) return []; 
    data.shift(); 
    var riwayat = []; 
    var keyword = String(namaPelanggan).toLowerCase().trim();
    for(var i=0; i<data.length; i++) {
      var rowWoId = String(data[i][0]); 
      var rowNama = String(data[i][2]).toLowerCase().trim();
      if (rowWoId !== currentWoId && rowNama.includes(keyword) && rowNama.length > 3) {
         var dateStr = String(data[i][1]).trim();
         riwayat.push({ wo: rowWoId, tanggal: dateStr, masalah: data[i][8] || "-", status: data[i][11] || "-", teknisi: data[i][12] || "-", catatan: data[i][19] || data[i][10] || "-" });
      }
    } 
    return riwayat.reverse().slice(0, 5); 
  } catch(e) { return []; }
}

function eksekusiLemparBursa_(woId, kuota) {
  const quota = Number(kuota);
  if (!['number','string'].includes(typeof kuota) || !Number.isInteger(quota) || quota < 1 || quota > 20) throw new Error('Kuota pengambil wajib diisi dengan angka bulat 1 sampai 20.');
  if (typeof woId !== 'string' || !woId.trim()) throw new Error('ID tiket wajib diisi.');
  const sheet = SpreadsheetApp.openByUrl(DB_URL).getSheetByName('WorkOrders');
  const data = sheet.getDataRange().getValues(), headers = data[0];
  const idIndex = headers.indexOf('ID_WO'), statusIndex = headers.indexOf('Status_Pengerjaan'), teamIndex = headers.indexOf('Nama_Teknisi');
  if (idIndex < 0 || statusIndex < 0 || teamIndex < 0) throw new Error('Struktur tiket belum lengkap.');
  const index = data.findIndex(function(row,i){ return i > 0 && String(row[idIndex]).trim() === woId.trim(); });
  if (index < 1) throw new Error('Tiket tidak ditemukan.');
  if (/^(selesai|closed|batal)$/i.test(String(data[index][statusIndex]).trim())) throw new Error('Tiket sudah ditutup dan tidak dapat dilempar ke bursa.');
  let quotaIndex = headers.indexOf('Kuota_Teknisi');
  if (quotaIndex < 0) { quotaIndex = headers.length; headers.push('Kuota_Teknisi'); sheet.getRange(1,1,1,headers.length).setValues([headers]); }
  sheet.getRange(index + 1, quotaIndex + 1).setValue(quota);
  sheet.getRange(index + 1, statusIndex + 1).setValue('Darurat');
  sheet.getRange(index + 1, teamIndex + 1).setValue('');
  return 'Tiket berhasil dilempar ke bursa dengan kuota ' + quota + ' orang. Semua pengguna aktif dapat mengambil sampai kuota penuh.';
}

/** Request-local data repository. Values and display values retain distinct semantics. */
function workspaceReadContext_(){return {started:Date.now(),ss:null,ranges:Object.create(null),tables:Object.create(null),opens:0,rangeReads:0,valuesReads:0,displayReads:0};}
function workspaceSpreadsheet_(c){if(!c.ss){c.ss=SpreadsheetApp.openByUrl(DB_URL);c.opens++;}return c.ss;}
function workspaceSheet_(c,name){return workspaceSpreadsheet_(c).getSheetByName(name);}
function workspaceRows_(c,name,display){
 var key=name+'|'+(display?'display':'values');
 if(Object.prototype.hasOwnProperty.call(c.tables,key))return c.tables[key];
 var sheet=workspaceSheet_(c,name);if(!sheet)return null;
 if(!Object.prototype.hasOwnProperty.call(c.ranges,name)){c.ranges[name]=sheet.getDataRange();c.rangeReads++;}
 var rows=display?c.ranges[name].getDisplayValues():c.ranges[name].getValues();
 if(display)c.displayReads++;else c.valuesReads++;c.tables[key]=rows;return rows;
}
function workspaceReadPerformance_(c,endpoint,scanned,returned){
 var p={serverMs:Math.max(0,Date.now()-c.started),spreadsheetOpens:c.opens,rangeReads:c.rangeReads,valuesReads:c.valuesReads,displayReads:c.displayReads,scanned:scanned||0,returned:returned||0};
 try{console.log(JSON.stringify({event:'GDAP_WORKSPACE_READ_V1',endpoint:['dashboard','wo_page','wo_detail'].indexOf(endpoint)>=0?endpoint:'unknown',metrics:p}));}catch(ignored){}
 return p;
}
function workspaceWoKey_(v){return String(v==null?'':v).trim().toUpperCase();}
function workspaceWoQuery_(q){
 if(!q||typeof q!=='object'||Array.isArray(q))throw Error('Filter WO tidak valid.');
 function text(key,max){var value=q[key]==null?'':q[key];if(typeof value!=='string'||value.length>max)throw Error('Filter WO tidak valid.');return value.trim().toLowerCase();}
 var page=q.page==null?1:q.page,size=q.pageSize==null?10:q.pageSize;
 if(!Number.isInteger(page)||page<1||page>1000000||[10,25,50,100,500].indexOf(size)<0)throw Error('Halaman WO tidak valid.');
 var tab=q.tab||'Aktif',status=text('status',20),mode=q.mode||'page';
 if(['Aktif','Selesai'].indexOf(tab)<0||['page','export'].indexOf(mode)<0||['','semua','darurat','pending','baru','proses'].indexOf(status)<0)throw Error('Filter WO tidak valid.');
 if(q.project!=null&&typeof q.project!=='boolean')throw Error('Filter proyek tidak valid.');
 var month=text('month',7),date=text('date',10);
 if(month&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw Error('Bulan tidak valid.');
 if(date&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T00:00:00Z'))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date))throw Error('Tanggal tidak valid.');
 if(q.revision!=null&&(typeof q.revision!=='string'||!/^[a-f0-9]{64}$/.test(q.revision)))throw Error('Revisi ekspor tidak valid.');
 return {page:page,pageSize:size,tab:tab,status:status,mode:mode,project:q.project===true,search:text('search',250),category:text('category',100),technician:text('technician',150),month:month,date:date,revision:q.revision||'',metadata:q.metadata!==false};
}
function workspaceWoFacts_(row){
 var id=String(row.ID_WO||''),status=String(row.Status_Pengerjaan||row.Status||'Baru').toLowerCase(),team=String(row.Nama_Teknisi||row.Teknisi||'').trim(),free=!team||team.toLowerCase()==='bebas';
 var date=String(row.Waktu||row.Tanggal_Dibuat||''),m=/^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(date),iso=m?m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0'):/^\d{4}-\d{2}-\d{2}/.test(date)?date.slice(0,10):'';
 var report=String(row.Catatan_Laporan||row.Keterangan_Admin||row.Catatan_Tugas||row.Laporan_Teknisi||row.Solusi||'').slice(0,300);
 var category=String(row.Kategori||row.Paket_Layanan||'Infrastruktur')+' '+String(row.Detail_Masalah||row.Jenis_Masalah||row.Detail_Keluhan||'-')+' '+report;
 return {id:id,status:status,team:team,free:free,closed:status.indexOf('selesai')>=0||status.indexOf('batal')>=0,project:row.Tipe_Tiket==='PROYEK'||id.toLowerCase().indexOf('prj-')===0,priority:status.indexOf('darurat')>=0||status.indexOf('pending')>=0||free,date:iso,category:category.toLowerCase(),search:[id,date,row.Nama_Pelanggan,row.Lokasi||row.Alamat,category,status,team].join(' ').toLowerCase()};
}
function workspaceWoMatches_(f,q){
 if(f.project!==q.project||(q.tab==='Aktif'?f.closed:!f.closed))return false;
 var urgent=f.status.indexOf('darurat')>=0||f.free,pending=f.status.indexOf('pending')>=0,newTicket=f.status.indexOf('baru')>=0&&!f.free;
 if(q.status==='darurat'&&!urgent||q.status==='pending'&&!pending||q.status==='baru'&&!newTicket||q.status==='proses'&&(urgent||pending||newTicket||f.closed))return false;
 return (!q.search||f.search.indexOf(q.search)>=0)&&(!q.category||f.category.indexOf(q.category)>=0)&&(!q.technician||f.team.toLowerCase().indexOf(q.technician)>=0)&&(!q.month||f.date.slice(0,7)===q.month)&&(!q.date||f.date===q.date);
}
function workspaceWoKinerja_(tickets){
 var stats=Object.create(null);
 tickets.slice().reverse().forEach(function(r){if((r.Status_Pengerjaan||r.Status||'Baru')!=='Selesai')return;
  function parse(v){if(!v)return null;if(v instanceof Date)return v;var a=String(v).split(' ');if(a.length<2)return null;var d=a[0].split('/'),t=a[1].split(':');return d.length<3||t.length<2?null:new Date(+d[2],+d[1]-1,+d[0],+t[0],+t[1]);}
  var start=parse(r.Tanggal_Dibuat),end=parse(r.Waktu_Selesai),hours=start&&end?(end-start)/3600000:0,valid=hours>0&&hours<720;
  String(r.Nama_Teknisi||'Tim Gabungan').split(',').forEach(function(n){n=n.trim()||'Tidak Terdata';if(!stats[n])stats[n]={selesai:0,totalJamSLA:0,tiketSLA:0};stats[n].selesai++;if(valid){stats[n].totalJamSLA+=hours;stats[n].tiketSLA++;}});
 });return stats;
}
function getWorkOrderPage_(input){
 var q=workspaceWoQuery_(input),c=workspaceReadContext_(),tickets=getWorkOrders_(c),facts=tickets.map(workspaceWoFacts_),ids=Object.create(null);
 facts.forEach(function(f){var id=workspaceWoKey_(f.id);if(ids[id])throw Error('Ditemukan ID WO duplikat. Periksa data sebelum membuka detail atau ekspor.');ids[id]=true;});
 var revision=q.mode==='export'?androidGpsHash_(JSON.stringify(tickets)):'';
 if(q.revision&&q.revision!==revision)throw Error('Data WO berubah saat menyiapkan ekspor. Silakan ulangi agar hasil lengkap dan konsisten.');
 var matched=[];for(var i=tickets.length-1;i>=0;i--)if(workspaceWoMatches_(facts[i],q))matched.push({row:tickets[i],facts:facts[i]});
 // Stable priority within reverse source order, matching the existing table.
 matched=matched.filter(function(x){return x.facts.priority;}).concat(matched.filter(function(x){return !x.facts.priority;}));
 var total=matched.length,pages=Math.max(1,Math.ceil(total/q.pageSize)),page=Math.min(q.page,pages);
 var result={rows:matched.slice((page-1)*q.pageSize,page*q.pageSize).map(function(x){return x.row;}),total:total,page:page,pageSize:q.pageSize,pages:pages,revision:revision};
 if(q.mode==='page'&&q.metadata){
  var technicians=Object.create(null);facts.forEach(function(f){if(f.project!==q.project||(q.tab==='Aktif'?f.closed:!f.closed))return;f.team.split(',').forEach(function(n){n=n.trim();if(n&&n.toLowerCase()!=='bebas')technicians[n]=true;});});
  result.technicians=Object.keys(technicians).sort();result.kinerja=workspaceWoKinerja_(tickets);
  var fields=['ID_WO','Nama_Pelanggan','Status_Pengerjaan','Status','Nama_Teknisi','Lokasi','Alamat','Detail_Masalah','Jenis_Masalah','Detail_Keluhan','Waktu','Tanggal_Dibuat','Lokasi_Aktual_GPS','Koordinat_Awal'];
  result.mapRows=matched.map(function(x){var r={};fields.forEach(function(k){if(x.row[k]!==undefined)r[k]=x.row[k];});return r;});
 }
 result.performance=workspaceReadPerformance_(c,'wo_page',tickets.length,result.rows.length);return result;
}
function getWorkOrderDetail_(id){
 if(typeof id!=='string'||!id.trim()||id.length>150)throw Error('ID WO tidak valid.');
 var c=workspaceReadContext_(),tickets=getWorkOrders_(c),found=tickets.filter(function(r){return workspaceWoKey_(r.ID_WO)===workspaceWoKey_(id);});
 if(found.length!==1)throw Error('WO tidak ditemukan atau ID duplikat. Muat ulang dan periksa data.');
 workspaceReadPerformance_(c,'wo_detail',tickets.length,1);return found[0];
}
