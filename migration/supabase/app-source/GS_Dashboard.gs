// Read-only operational dashboard. All counters share the operational ticket source.
function dashboardKey_(v) { return String(v == null ? '' : v).toLowerCase().replace(/[^a-z0-9]/g, ''); }
function dashboardDate_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  var s=String(v||'').trim(), m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if(m) return new Date(m[3]+'-'+('0'+m[2]).slice(-2)+'-'+('0'+m[1]).slice(-2)+'T'+('0'+(m[4]||0)).slice(-2)+':'+(m[5]||'00')+':'+(m[6]||'00')+'+07:00');
  var d=new Date(s); return isNaN(d.getTime()) ? null : d;
}
function getDashboardData_() {
  var context=workspaceReadContext_();
  var ss=workspaceSpreadsheet_(context), now=new Date(), today=Utilities.formatDate(now,'Asia/Jakarta','yyyy-MM-dd');
  var d={woBaru:0,woProses:0,woPending:0,woSelesai:0,teknisiHadir:0,teknisiTotal:0,lemburPending:0,woSla:0,proyekAktif:0,pelangganTotal:null,odcTotal:null,odpTotal:null,kabelMeter:null,woAktif:0,woDarurat:0,recent:[],trend:[],warnings:[],updatedAt:now.toISOString()};
  var settingsSheet=ss.getSheetByName('Data_Settings'), settings={};
  if(settingsSheet)workspaceRows_(context,'Data_Settings',false).slice(1).forEach(function(r){settings[r[0]]=r[1];});
  var sla=Number(settings.sla_ritel);if(!isFinite(sla)||sla<=0)sla=24;d.slaJam=sla;
  var days={};for(var k=6;k>=0;k--){var day=Utilities.formatDate(new Date(now.getTime()-k*86400000),'Asia/Jakarta','yyyy-MM-dd');days[day]={date:day,created:0,completed:0};}
  var tickets=getWorkOrders_(context);
  tickets.forEach(function(t){
    var status=String(t.Status_Pengerjaan||'Baru').trim().toUpperCase(), team=String(t.Nama_Teknisi||'').trim(), project=String(t.Tipe_Tiket||'').toUpperCase()==='PROYEK', closed=/^(SELESAI|CLOSED|BATAL)$/.test(status);
    var created=dashboardDate_(t.Tanggal_Dibuat), completed=dashboardDate_(t.Waktu_Selesai), createdDay=created?Utilities.formatDate(created,'Asia/Jakarta','yyyy-MM-dd'):'',completedDay=completed?Utilities.formatDate(completed,'Asia/Jakarta','yyyy-MM-dd'):'';
    if(days[createdDay])days[createdDay].created++;
    if(/^(SELESAI|CLOSED)$/.test(status)){if(completedDay===today)d.woSelesai++;if(days[completedDay])days[completedDay].completed++;}
    if(!closed){
      d.woAktif++;
      if(/PENDING|KENDALA/.test(status))d.woPending++;
      else if(!team||/^(BEBAS|-)$/i.test(team))d.woBaru++;
      else d.woProses++;
      if(/DARURAT/.test(status))d.woDarurat++;
      if(project)d.proyekAktif++;
      if(!project&&created&&now.getTime()-created.getTime()>sla*3600000)d.woSla++;
      d.recent.push({id:String(t.ID_WO||''),nama:String(t.Nama_Pelanggan||''),status:status,teknisi:team||'Belum ditugaskan',created:created?created.toISOString():'',proyek:project});
    }
  });
  d.recent.sort(function(a,b){return b.created.localeCompare(a.created);});d.recent=d.recent.slice(0,6);d.trend=Object.keys(days).map(function(key){return days[key];});
  var users=ss.getSheetByName('Users'), tech={};
  if(users){workspaceRows_(context,'Users',true).slice(1).forEach(function(r){if(String(r[3]).trim().toUpperCase()==='TEKNISI'&&r[2])tech[String(r[2]).trim().toLowerCase()]=true;});d.teknisiTotal=Object.keys(tech).length;}else d.warnings.push('Sheet Users tidak tersedia.');
  var absen=ss.getSheetByName('Absensi'), hadir={};
  if(absen){workspaceRows_(context,'Absensi',false).slice(1).forEach(function(r){var dt=dashboardDate_(r[0]);var st=String(r[13]||'').toUpperCase();if(String(r[15]).trim().toUpperCase()==='PENDING'||st.indexOf('PENDING LEMBUR')>=0)d.lemburPending++;if(dt&&Utilities.formatDate(dt,'Asia/Jakarta','yyyy-MM-dd')===today&&tech[String(r[1]).trim().toLowerCase()]&&r[3]&&!/^(IZIN|SAKIT|CUTI)/.test(st))hadir[String(r[1]).trim().toLowerCase()]=true;});d.teknisiHadir=Object.keys(hadir).length;}else d.warnings.push('Sheet Absensi tidak tersedia.');
  var psb=ss.getSheetByName('Data_PSB');if(psb)d.pelangganTotal=workspaceRows_(context,'Data_PSB',false).slice(1).filter(function(r){return r[2];}).length;else d.warnings.push('Sheet Data_PSB tidak tersedia.');
  var nodes=ss.getSheetByName('GIS_Titik_Node');if(nodes){var rows=workspaceRows_(context,'GIS_Titik_Node',false),h=rows[0].map(dashboardKey_),type=h.indexOf('jenisnode');if(type>=0){d.odcTotal=0;d.odpTotal=0;rows.slice(1).forEach(function(r){if(String(r[type]).toUpperCase()==='ODC')d.odcTotal++;if(String(r[type]).toUpperCase()==='ODP')d.odpTotal++;});}else d.warnings.push('Header Jenis_Node GIS tidak ditemukan.');}
  var kabel=ss.getSheetByName('GIS_Jalur_Kabel');if(kabel){var rows=workspaceRows_(context,'GIS_Jalur_Kabel',false),h=rows[0].map(dashboardKey_),idx=h.indexOf('panjangkabelm');if(idx>=0)d.kabelMeter=rows.slice(1).reduce(function(n,r){return n+(Number(r[idx])||0);},0);}
  try{var rawRoster=workspaceRows_(context,'Users',false);if(!rawRoster)throw Error('Database akun tidak ditemukan.');var roster=rawRoster.slice(1).filter(function(r){return String(r[0]).trim();}).map(function(r){return {username:String(r[0]).trim().toLowerCase(),nama:String(r[2]).trim(),role:normalisasiRole_(r[3])};}).filter(function(u){return u.role!=='Administrator';});d.karyawanTotal=roster.length;d.karyawanHadir=null;if(absen){var recap=indeksKehadiranTim_(roster,workspaceRows_(context,'Absensi',true),today,today);d.karyawanHadir=roster.filter(function(u){var c=recap.cells[u.username+'|'+today];return c&&c.hadir;}).length;}}catch(e){d.karyawanTotal=null;d.karyawanHadir=null;d.warnings.push('Ringkasan kehadiran karyawan belum tersedia.');}
  d.performance=workspaceReadPerformance_(context,'dashboard',tickets.length,d.recent.length);return d;
}

// Read-only roster. Raw locations, selfies and employee notes are never returned.
function jamKehadiranTim_(v){var m=/^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(String(v||'').trim());return m&&+m[1]<24&&+m[2]<60?String(m[1]).padStart(2,'0')+':'+m[2]:'';}
function tanggalKehadiranTim_(v){var s=String(v||'').trim();if(/^\d{4}-\d{2}-\d{2}$/.test(s))return s;var m=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);return m?m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0'):'';}
function indeksKehadiranTim_(users,values,start,end){
 var byUser={},byName={},byNameRole={},events={},ambiguous={},warnings=0;
 function key(v){return String(v||'').trim().toLowerCase().replace(/\s+/g,' ');}
 users.forEach(function(u){byUser[u.username]=u;(byName[key(u.nama)]||(byName[key(u.nama)]=[])).push(u);var pair=key(u.nama)+'|'+key(normalisasiRole_(u.role));(byNameRole[pair]||(byNameRole[pair]=[])).push(u);});
 var headers=(values[0]||[]).map(function(x){return String(x).toLowerCase().replace(/[^a-z0-9]/g,'');}),snapshot=headers.indexOf('aturanabsensijson');
 values.slice(1).forEach(function(r){
  var date=tanggalKehadiranTim_(r[0]);if(!date||date<start||date>end)return;
  var username='';if(snapshot>=0&&r[snapshot]){try{var saved=JSON.parse(r[snapshot]);username=String(saved.jadwal_karyawan&&saved.jadwal_karyawan.username||'').trim().toLowerCase();}catch(e){}}
  var candidates=username?(byUser[username]?[byUser[username]]:[]):(byNameRole[key(r[1])+'|'+key(normalisasiRole_(r[2]))]||byName[key(r[1])]||[]);
  if(candidates.length!==1){if(candidates.length>1){warnings++;candidates.forEach(function(u){ambiguous[u.username+'|'+date]=true;});}return;}
  var id=candidates[0].username+'|'+date;var st=String(r[13]||'').trim();var leave=/^(izin|sakit|cuti)/i.test(st);var masuk=jamKehadiranTim_(r[3]),pulang=jamKehadiranTim_(r[6]);
  (events[id]||(events[id]=[])).push({status:st,leave:leave,masuk:leave?'':masuk,pulang:leave?'':pulang});
 });
 var result={};Object.keys(events).forEach(function(id){var records=events[id],physical=records.filter(function(r){return !r.leave&&r.masuk;});
  if(physical.length){var starts=physical.map(function(r){return r.masuk;}).sort(),ends=physical.map(function(r){return r.pulang;}).filter(Boolean).sort();result[id]={status:ends.length?'Pulang':'Hadir',hadir:true,masuk:starts[0],pulang:ends.length?ends[ends.length-1]:''};}
  else {var izin=records.find(function(r){return r.leave;});var status=izin?(/^izin\s+telat/i.test(izin.status)?'Izin telat':/^sakit/i.test(izin.status)?'Sakit':/^cuti/i.test(izin.status)?'Cuti':'Izin'):'Periksa catatan';result[id]={status:status,hadir:false,masuk:'',pulang:''};}
 });
 Object.keys(ambiguous).forEach(function(id){if(!result[id])result[id]={status:'Periksa identitas',hadir:false,masuk:'',pulang:''};});
 return {cells:result,warnings:warnings};
}
function getJadwalKehadiranKaryawan_(week){
 week=seninJadwal_(week||tanggalJadwal_());var end=tambahHariJadwal_(week,6),today=tanggalJadwal_(),users=akunJadwal_().filter(function(u){return u.role!=='Administrator';}),ss=SpreadsheetApp.openByUrl(DB_URL),sh=ss.getSheetByName('Absensi');
 if(!sh)throw new Error('Sheet Absensi belum tersedia. Data kehadiran belum dapat ditampilkan.');
 var records=indeksKehadiranTim_(users,sh.getDataRange().getDisplayValues(),week,end),rows=bacaBarisJadwal_(),teams=bacaTimJadwal_(),base=getAturanAbsensi_(),days=[];
 for(var i=0;i<7;i++)days.push(tambahHariJadwal_(week,i));
 var result=users.map(function(u){var tim=timUntukJadwal_(u.username,teams);return {username:u.username,nama:u.nama,role:u.role,team:tim?tim.name:'Tanpa tim',days:days.map(function(date){var p=aturanDenganJadwal_(u.username,date,base,rows,teams),actual=records.cells[u.username+'|'+date];return {date:date,kerja:p.jadwal_karyawan.masuk,jadwalMasuk:p.jam_masuk,jadwalPulang:p.jam_pulang,sumber:p.jadwal_karyawan.sumber,status:actual?actual.status:!p.jadwal_karyawan.masuk?'Libur':date>today?'Terjadwal':date===today?'Belum absen':'Tidak ada absen',hadir:!!(actual&&actual.hadir),masuk:actual?actual.masuk:'',pulang:actual?actual.pulang:''};})};});
 result.sort(function(a,b){return a.nama.localeCompare(b.nama,'id')||a.username.localeCompare(b.username);});
 return {week:week,end:end,today:today,days:days,users:result,warnings:records.warnings?['Ada '+records.warnings+' catatan dengan nama akun ganda. Identitas perlu diperiksa; catatan tersebut tidak dihitung sebagai hadir.']:[],updatedAt:new Date().toISOString()};
}
