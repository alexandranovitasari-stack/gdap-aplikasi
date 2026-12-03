// Guided additive capture. All assets and connections commit under one script lock.
function catatKey_(r) {
  return JSON.stringify([gisKey_(r.ID_Node),gisKey_(r.Arah_In),Number(r.Core_In),gisKey_(gisType_(r)),Number(gisPort_(r))]);
}
function catatAvailable_(st,id) {
  return st.matriks.filter(function(r) {
    return gisKey_(r.ID_Node)===gisKey_(id) && gisKey_(r.Status_Core)==='IDLE' && gisKey_(r.Kondisi_Core)!=='RUSAK' &&
      (!gisText_(r.Arah_Out)||r.Arah_Out==='Dropcore Pelanggan (ONT)');
  });
}
function catatPayload_(p) {
  if(!p||typeof p!=='object'||Array.isArray(p)||JSON.stringify(p).length>16000)throw Error('Data pencatatan tidak valid.');
  if(!/^[a-f0-9]{32}$/i.test(p.requestId||''))throw Error('Identitas pencatatan tidak valid. Buka ulang pencatatan.');
  if(!p.revision)throw Error('Muat data jaringan terbaru terlebih dahulu.');
  var v={requestId:p.requestId.toLowerCase(),revision:String(p.revision),target:gisText_(p.target),source:gisText_(p.source),sourcePort:gisText_(p.sourcePort),
    kind:gisText_(p.kind),name:gisText_(p.name),gps:gisText_(p.gps),splitter:String(p.splitter||'0'),capacity:p.capacity,deviceCapacity:p.deviceCapacity,core:p.core,
    length:gisText_(p.length),note:gisText_(p.note),physical:gisText_(p.physical)||'Normal'};
  if(v.name.length>160||v.note.length>1500||v.source.length>250||v.target.length>250)throw Error('Nama atau catatan terlalu panjang.');
  if(['Normal','Rusak','Nonaktif'].indexOf(v.physical)<0)throw Error('Kondisi fisik tidak valid.');
  return v;
}
function catatPlan_(original,p) {
  var st=gisVeCloneState_(original),todo=[],created=[],key=p.requestId.slice(0,12).toUpperCase();
  var source=p.source&&gisFind_(st.nodes,'ID_Node',p.source),target=p.target&&gisFind_(st.nodes,'ID_Node',p.target);
  if(p.source&&!source)throw Error('Perangkat asal sudah tidak tersedia. Muat ulang data.');
  if(p.target&&!target)throw Error('Perangkat tujuan sudah tidak tersedia. Muat ulang data.');
  if(source&&target&&gisKey_(source.ID_Node)===gisKey_(target.ID_Node))throw Error('Perangkat asal dan tujuan harus berbeda.');
  if(!target) {
    var prefixes={ODP:'ODP',ODC:'ODC','CLOSURE / SPLICING':'JC',ONT:'ONT',TIANG:'TNG'};
    if(!prefixes[p.kind])throw Error('Pilih jenis perangkat yang tersedia.');
    if(!p.name)throw Error('Isi nama lokasi atau pelanggan.');
    var id=prefixes[p.kind]+'-CAT-'+key;
    if(gisFind_(st.nodes,'ID_Node',id))throw Error('Kode perangkat sudah ada. Periksa hasil pencatatan sebelumnya.');
    var cap=p.kind==='ONT'?1:p.kind==='TIANG'?0:gisInt_(p.splitter==='0'?p.deviceCapacity:p.splitter,'Kapasitas perangkat',1,4096);
    if(['0','2','4','8','16','32','64'].indexOf(p.splitter)<0)throw Error('Pilihan splitter tidak valid.');
    if(!/^(ODP|ODC)$/.test(p.kind)&&p.splitter!=='0')throw Error('Splitter hanya untuk ODP atau ODC pada pencatatan cepat.');
    target={ID_Node:id,UID_Aset:p.requestId,Nama_Lokasi:p.name,Jenis_Node:p.kind,Koordinat_GPS:p.gps?gisGps_(p.gps):'',
      Kapasitas_Port:cap,Port_Terpakai:0,Topologi_Splitter:p.splitter==='0'?'':'PLC 1:'+p.splitter,Status_Fisik:p.physical,
      Kode_Area:source?gisText_(source.Kode_Area):'',Spesifikasi_Perangkat:JSON.stringify({version:1,jenis:p.kind,fields:{catatan:p.note}})};
    st.nodes.push(target);created.push(target.ID_Node);
  }
  var cable=null,sourceRow=null;
  if(p.sourcePort&&!source)throw Error('Pilih perangkat asal sebelum memilih port.');
  if(source) {
    if(/TIANG|RUANG|RAK/.test(gisKey_(source.Jenis_Node))||/TIANG|RUANG|RAK/.test(gisKey_(target.Jenis_Node)))throw Error('Kabel optik harus menghubungkan perangkat terminasi, bukan tiang atau rak.');
    if(st.kabel.some(function(k){return gisKey_(k.Dari_Node)===gisKey_(source.ID_Node)&&gisKey_(k.Ke_Node)===gisKey_(target.ID_Node);}))throw Error('Jalur asal ke tujuan sudah ada. Buka Diagram untuk melengkapi sambungan kabel tersebut.');
    var capacity=gisInt_(p.capacity,'Kapasitas kabel',1,1728),core=gisInt_(p.core,'Core kabel',1,capacity);
    var len=p.length===''?0:Number(p.length);
    if(!Number.isFinite(len)||len<0||len>1000000)throw Error('Panjang kabel harus 0 sampai 1.000.000 meter.');
    cable={ID_Kabel:'FO-CAT-'+key,UID_Aset:p.requestId+'-FO',Dari_Node:source.ID_Node,Ke_Node:target.ID_Node,Kapasitas_Core:capacity,
      Panjang_Kabel_M:len,Core_Terpakai:0,Status_Jalur:'Normal',Jalur_Koordinat:'[]',Kode_Area:gisText_(source.Kode_Area),
      Nama_Kabel:(source.Nama_Lokasi||source.ID_Node)+' → '+(target.Nama_Lokasi||target.ID_Node)};
    if(gisFind_(st.kabel,'ID_Kabel',cable.ID_Kabel))throw Error('Kode kabel sudah ada. Periksa hasil pencatatan sebelumnya.');
    st.kabel.push(cable);created.push(cable.ID_Kabel);
    if(p.sourcePort) {
      sourceRow=catatAvailable_(st,source.ID_Node).find(function(r){return catatKey_(r)===p.sourcePort;});
      if(!sourceRow)throw Error('Port asal tidak tersedia lagi. Pilih port kosong lain.');
      var fault=gisDeviceFault_(source);
      if(fault)throw Error('Perangkat asal sedang rusak/nonaktif. Catat kabel dahulu tanpa mengalokasikan port.');
      sourceRow.Arah_Out=cable.ID_Kabel;sourceRow.Core_Out=String(core);sourceRow.Status_Core='Aktif';
      gisVeTopologyV1(st,source.ID_Node,st.matriks.filter(function(r){return r.ID_Node===source.ID_Node;}));
    } else todo.push('Pilih dan verifikasi port/core asal pada '+source.ID_Node);
    var existing=st.matriks.filter(function(r){return gisKey_(r.ID_Node)===gisKey_(target.ID_Node);});
    if(!existing.length) {
      var plc=gisText_(target.Topologi_Splitter).match(/^PLC 1:(2|4|8|16|32|64)$/),rows=[];
      if(plc)for(var port=1;port<=Number(plc[1]);port++)rows.push({ID_Node:target.ID_Node,Arah_In:cable.ID_Kabel,Core_In:String(core),
        Tipe_Sambungan:plc[0]+' | Port: '+port,Arah_Out:'Dropcore Pelanggan (ONT)',Core_Out:'1',Status_Core:'Idle',Kondisi_Core:'Baik',
        Keterangan:'Port '+port+' (Kosong)',Mode_Redaman:'Otomatis'});
      else if(gisKey_(target.Jenis_Node)==='ONT')rows.push({ID_Node:target.ID_Node,Arah_In:cable.ID_Kabel,Core_In:String(core),
        Tipe_Sambungan:'Direct Splicing (Lurus) | Port: 1',Arah_Out:'',Core_Out:'1',Status_Core:sourceRow?'Aktif':'Idle',Kondisi_Core:'Baik',Mode_Redaman:'Otomatis'});
      if(rows.length){st.matriks=st.matriks.concat(rows);gisVeTopologyV1(st,target.ID_Node,rows);}
      else todo.push('Lengkapi sambungan internal '+target.ID_Node+' melalui Diagram');
    } else todo.push('Petakan kabel baru pada diagram '+target.ID_Node+'; sambungan lama dipertahankan');
    todo.push('Gambar dan verifikasi rute '+cable.ID_Kabel);
    if(p.length==='')todo.push('Ukur panjang kabel; nilai 0 belum merupakan hasil ukur');
  } else todo.push('Lengkapi perangkat asal, kabel, dan sambungannya');
  if(!gisText_(target.Koordinat_GPS))todo.push('Ambil lokasi GPS '+target.ID_Node);
  if(!gisText_(target.Foto_Lokasi))todo.push('Lengkapi foto lokasi '+target.ID_Node);
  todo.push('Verifikasi kondisi dan hasil ukur di lapangan');
  gisValidateInventory_(st);gisRecalculate_(st);
  if(sourceRow&&sourceRow.Status_Sinkronisasi!=='Terhubung')throw Error('Sumber belum dapat diaktifkan: '+(sourceRow.Status_Sinkronisasi||'jalur hulu belum lengkap')+'. Simpan tanpa port asal atau lengkapi diagram hulu.');
  // Keep data completeness separate from physical/optical health.
  var summary={mode:'catat-jaringan',alasan:p.note||'Pencatatan jaringan terpandu',nodeDilepas:'',kabelLama:[],kabelBaru:cable?cable.ID_Kabel:'',
    node:target.ID_Node,nama:target.Nama_Lokasi,sumber:source?source.ID_Node:'Belum diketahui',splitter:target.Topologi_Splitter||'Tanpa splitter',
    core:cable?Number(p.core):null,portAsal:sourceRow?gisType_(sourceRow)+' / Port '+gisPort_(sourceRow):'Belum diverifikasi',
    asetBaru:created,tindakLanjut:todo,status:'Perlu dilengkapi',kondisi:target.Status_Fisik||'Belum diperiksa'};
  target.Pendataan_JSON=JSON.stringify({id:p.requestId,ringkasan:summary});
  if(cable)cable.Pendataan_JSON=JSON.stringify({rute:'Belum didata',panjang:p.length===''?'Belum diukur':'Diisi petugas',id:p.requestId});
  return {state:st,summary:summary};
}
function catatDigest_(p){return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(gisVeStableValue_(p))));}
function pratinjauCatatJaringan_(raw) {
  var p=catatPayload_(raw),lock=LockService.getScriptLock();lock.waitLock(30000);
  try {var st=gisLoad_(SpreadsheetApp.openById(ID_SPREADSHEET_GIS));gisCheckRevision_(st,p);return catatPlan_(st,p).summary;}finally{lock.releaseLock();}
}
function simpanCatatJaringan_(raw,actor) {
  if(!actor)throw Error('Sesi petugas diperlukan.');
  var p=catatPayload_(raw),digest=catatDigest_(p),operation='CAT-'+p.requestId,lock=LockService.getScriptLock();lock.waitLock(30000);
  try {
    var ss=SpreadsheetApp.openById(ID_SPREADSHEET_GIS),archive=ss.getSheetByName(GIS_REPLACEMENT_ARCHIVE);
    if(archive&&archive.getLastRow()>1){
      var matches=archive.getDataRange().getValues().slice(1).filter(function(r){return String(r[0])===operation;});
      if(matches.length){
        if(String(matches[0][2])!==actor)throw Error('Identitas operasi sudah digunakan.');
        var saved=JSON.parse(matches.sort(function(a,b){return Number(a[8])-Number(b[8]);}).map(function(r){return String(r[10]);}).join(''));
        if(saved.digest!==digest)throw Error('Operasi ini sudah disimpan dengan isian berbeda. Muat ulang data sebelum mencatat lagi.');
        return {idOperasi:operation,ringkasan:saved.ringkasan,message:'Pencatatan ini sudah tersimpan. Tidak dibuat ganda.'};
      }
    }
    var st=gisLoad_(ss);gisCheckRevision_(st,p);var plan=catatPlan_(st,p);
    Object.keys(GIS_SCHEMA).forEach(function(k){st[k]=plan.state[k];});
    st.replacementArchive={id:operation,waktu:new Date().toISOString(),petugas:actor,summary:plan.summary,
      data:{jenis:'catat-jaringan',digest:digest,ringkasan:plan.summary}};
    gisCommit_(st);
    return {idOperasi:operation,ringkasan:plan.summary,message:'Perangkat, kabel, dan sambungan yang dipilih tersimpan bersama.'};
  } finally {lock.releaseLock();}
}
// A read under the same lock resolves interrupted submissions before editing again.
function statusCatatJaringan_(raw,actor) {
  var p=catatPayload_(raw);if(!actor)throw Error('Sesi petugas diperlukan.');
  var lock=LockService.getScriptLock();lock.waitLock(30000);
  try {
    var ss=SpreadsheetApp.openById(ID_SPREADSHEET_GIS),sh=ss.getSheetByName(GIS_REPLACEMENT_ARCHIVE),id='CAT-'+p.requestId;
    var rows=sh&&sh.getLastRow()>1?sh.getDataRange().getValues().slice(1).filter(function(r){return String(r[0])===id;}):[];
    if(!rows.length)return {tersimpan:false};
    if(String(rows[0][2])!==actor)throw Error('Identitas operasi sudah digunakan.');
    var data=JSON.parse(rows.sort(function(a,b){return Number(a[8])-Number(b[8]);}).map(function(r){return String(r[10]);}).join(''));
    if(data.digest!==catatDigest_(p))throw Error('Isian berbeda dari operasi tersimpan. Periksa riwayat jaringan.');
    return {tersimpan:true,idOperasi:id,ringkasan:data.ringkasan,message:'Pencatatan sudah tersimpan. Tidak dibuat ganda.'};
  }finally{lock.releaseLock();}
}
