/** Manage only GIS transaction backup tabs; never touches source sheets or Drive files. */
function getBackupGIS(data, token) {
  bkmAuth_(token);
  return bkmLock_(function(){return bkmPublic_(bkmSnapshot_(bkmDb_(),bkmKeep_(data&&data.keep)));});
}
function previewHapusBackupGIS(data, token) {
  var owner=bkmAuth_(token),keep=bkmKeep_(data&&data.keep);
  return bkmLock_(function(){
    var ss=bkmDb_(),snap=bkmSnapshot_(ss,keep),ids=data&&data.ids;
    if(!Array.isArray(ids)||!ids.length||ids.length>100||new Set(ids).size!==ids.length)throw Error('Pilih 1–100 kelompok backup tanpa duplikasi.');
    var groups=ids.map(function(id){if(typeof id!=='string')throw Error('ID kelompok tidak valid.');var g=snap.groups.find(function(x){return x.id===id;});if(!g||g.protected)throw Error('Backup tidak ditemukan atau dilindungi: '+id);return g;});
    var plan={owner:owner,keep:keep,groups:groups.map(function(g){return {id:g.id,sheets:g.sheets.map(function(tab){var sh=ss.getSheetById(tab.id);if(!sh||sh.getName()!==tab.name)throw Error('Tab berubah saat pratinjau. Muat ulang daftar.');return {id:tab.id,name:tab.name,kind:tab.kind,rows:sh.getLastRow(),cols:sh.getLastColumn()};})};}),deleted:[],completed:[],created:Date.now()};
    var key=Utilities.getUuid();bkmCache_().put('BKM_'+key,JSON.stringify(plan),600);
    return {plan:key,expiresAt:Date.now()+600000,groups:groups.map(bkmGroupPublic_),groupCount:groups.length,sheetCount:groups.reduce(function(n,g){return n+g.sheets.length;},0),keep:keep};
  });
}
function hapusBackupGIS(data, token) {
  var owner=bkmAuth_(token);
  if(!data||typeof data.plan!=='string'||!/^[0-9a-f-]{36}$/i.test(data.plan)||data.confirm!=='HAPUS BACKUP')throw Error('Pratinjau dan konfirmasi penghapusan diperlukan.');
  return bkmLock_(function(){
    var cache=bkmCache_(),key='BKM_'+data.plan,raw=cache.get(key),plan=raw&&JSON.parse(raw);
    if(!plan||plan.owner!==owner||Date.now()-plan.created>600000)throw Error('Pratinjau kedaluwarsa atau sesi berbeda. Muat ulang dan buat pratinjau baru.');
    var ss=bkmDb_(),started=Date.now(),processed=0,error='';
    try{
      while(plan.groups.length&&processed<2&&Date.now()-started<20000){
        var target=plan.groups[0],snap=bkmSnapshot_(ss,plan.keep),current=snap.groups.find(function(g){return g.id===target.id;});
        if(current&&current.protected)throw Error('Backup kini dilindungi. Muat ulang daftar: '+target.id);
        if(current&&current.sheets.some(function(sh){return !target.sheets.some(function(expected){return expected.id===sh.id;});}))throw Error('Anggota kelompok berubah setelah pratinjau: '+target.id);
        // Verify all remaining tabs before deleting any member of this group.
        var remaining=target.sheets.filter(function(expected){return !plan.deleted.some(function(d){return d.id===expected.id;});});
        remaining.forEach(function(expected){var sh=ss.getSheetById(expected.id);if(!sh)return;if(sh.getName()!==expected.name||!bkmParse_(sh.getName())||sh.getLastRow()!==expected.rows||sh.getLastColumn()!==expected.cols)throw Error('Tab berubah setelah pratinjau: '+expected.name);});
        remaining.forEach(function(expected){
          var sh=ss.getSheetById(expected.id);
          if(sh){if(sh.getName()!==expected.name)throw Error('Nama tab berubah. Penghapusan dihentikan.');ss.deleteSheet(sh);}
          plan.deleted.push({id:expected.id,name:expected.name,missing:!sh});
          // Persist progress after every tab so a lost response can be resumed safely.
          cache.put(key,JSON.stringify(plan),600);
        });
        plan.completed.push(target.id);plan.groups.shift();processed++;cache.put(key,JSON.stringify(plan),600);
      }
      SpreadsheetApp.flush();
    }catch(e){error=e.message||String(e);cache.put(key,JSON.stringify(plan),600);}
    return {done:!plan.groups.length,completedGroups:plan.completed.length,deletedSheets:plan.deleted.filter(function(d){return !d.missing;}).length,missingSheets:plan.deleted.filter(function(d){return d.missing;}).length,remainingGroups:plan.groups.length,error:error};
  });
}
function bkmAuth_(token){
  if(typeof sesiWeb_!=='function')throw Error('Autentikasi GDAP belum tersedia.');
  var user=sesiWeb_(token);if(user.role!=='Administrator')throw Error('Kelola Backup hanya untuk Administrator.');
  return bkmHash_(token);
}
function bkmHash_(value){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(value),Utilities.Charset.UTF_8).map(function(b){return ('0'+((b+256)%256).toString(16)).slice(-2);}).join('');}
function bkmCache_(){return CacheService.getScriptCache();}
function bkmDb_(){if(typeof ID_SPREADSHEET_GIS==='undefined'||!ID_SPREADSHEET_GIS)throw Error('Database GIS belum dikonfigurasi.');return SpreadsheetApp.openById(ID_SPREADSHEET_GIS);}
function bkmKeep_(keep){keep=keep===undefined?3:Number(keep);if([3,5,10].indexOf(keep)<0)throw Error('Jumlah backup terlindungi harus 3, 5, atau 10.');return keep;}
function bkmLock_(fn){var lock=LockService.getScriptLock();if(!lock.tryLock(20000))throw Error('Database GIS sedang digunakan. Coba lagi.');try{return fn();}finally{lock.releaseLock();}}
function bkmParse_(name){
  var m=/^BKP_(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})_([0-9a-f]{8})_(nodes|slots|kabel|matriks)$/.exec(name);if(!m)return null;
  var y=+m[1],mo=+m[2],d=+m[3],h=+m[4],mi=+m[5],s=+m[6],dt=new Date(Date.UTC(y,mo-1,d,h,mi,s));
  if(y<2000||dt.getUTCFullYear()!==y||dt.getUTCMonth()!==mo-1||dt.getUTCDate()!==d||h>23||mi>59||s>59)return null;
  return {id:name.slice(0,-m[8].length-1),kind:m[8],time:dt.getTime()-7*3600000,label:m[3]+'/'+m[2]+'/'+m[1]+' '+m[4]+':'+m[5]+':'+m[6]+' WIB'};
}
function bkmSnapshot_(ss,keep){
  if(typeof GIS_SCHEMA==='undefined'||Object.keys(GIS_SCHEMA).sort().join(',')!=='kabel,matriks,nodes,slots')throw Error('Struktur cadangan GIS berubah; periksa konfigurasi sebelum menghapus.');
  var byId=Object.create(null),unknown=[];
  ss.getSheets().forEach(function(sh){var name=sh.getName(),p=bkmParse_(name);if(!p){if(/^BKP_/.test(name))unknown.push(name);return;}
    var g=byId[p.id]||(byId[p.id]={id:p.id,label:p.label,time:p.time,sheets:[],protected:false,reason:''});g.sheets.push({id:sh.getSheetId(),name:name,kind:p.kind});
  });
  var groups=Object.keys(byId).map(function(k){var g=byId[k];g.sheets.sort(function(a,b){return a.kind.localeCompare(b.kind);});g.complete=['nodes','slots','kabel','matriks'].every(function(k){return g.sheets.some(function(sh){return sh.kind===k;});});return g;}).sort(function(a,b){return b.time-a.time||b.id.localeCompare(a.id);});
  groups.slice(0,keep).forEach(function(g){g.protected=true;g.reason='Termasuk '+keep+' kelompok terbaru';});
  var latestComplete=groups.find(function(g){return g.complete;});if(latestComplete&&!latestComplete.protected){latestComplete.protected=true;latestComplete.reason='Cadangan lengkap terakhir';}
  return {groups:groups,unknown:unknown,keep:keep};
}
function bkmGroupPublic_(g){return {id:g.id,label:g.label,time:g.time,complete:g.complete,protected:g.protected,reason:g.reason,sheetCount:g.sheets.length,sheets:g.sheets.map(function(s){return {name:s.name,kind:s.kind};})};}
function bkmPublic_(snap){return {groups:snap.groups.map(bkmGroupPublic_),unknown:snap.unknown,keep:snap.keep,protectedGroups:snap.groups.filter(function(g){return g.protected;}).length,totalSheets:snap.groups.reduce(function(n,g){return n+g.sheets.length;},0)};}

