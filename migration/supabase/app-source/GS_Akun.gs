
function akunSalesValue_(headers,row){if(normalisasiRole_(row[3])==='Administrator')return false;var c=headers.indexOf('Sales Utama Aktif');if(c<0||row[c]===''||row[c]===undefined)return normalisasiRole_(row[3])==='Sales Utama';return row[c]===true||String(row[c]).toLowerCase()==='ya';}
function akunSalesDesired_(value,role,headers,row){if(value!==undefined&&typeof value!=='boolean')throw new Error('Pengaturan akses sales tidak valid.');if(role==='Administrator')return false;return value===undefined?(row?akunSalesValue_(headers,row):role==='Sales Utama'):value;}
function akunSalesSchema_(sheet){var h=sheet.getRange(1,1,1,Math.max(4,sheet.getLastColumn())).getValues()[0],c=h.indexOf('Sales Utama Aktif');if(c<0){c=h.length;sheet.getRange(1,c+1).setValue('Sales Utama Aktif');}return c;}
function getUsersListFull_(){var sheet=SpreadsheetApp.openByUrl(DB_URL).getSheetByName('Users');if(!sheet)return [];var rows=sheet.getDataRange().getValues(),h=rows[0]||[];return rows.slice(1).filter(function(r){return String(r[0]||'').trim();}).map(function(r){return {user:String(r[0]).trim(),nama:String(r[2]||'').trim(),role:normalisasiRole_(r[3]),salesUtama:akunSalesValue_(h,r)};});}
function createNewUser_(username,password,nama,role,salesUtama){
 username=String(username||'').trim().toLowerCase();nama=String(nama||'').trim();role=normalisasiRole_(role);
 if(!username||!password||!nama||['Administrator','Super Admin','Admin','Teknisi'].indexOf(role)<0)throw new Error('Data akun tidak valid.');
 var lock=LockService.getScriptLock();lock.waitLock(30000);
 try{var sheet=SpreadsheetApp.openByUrl(DB_URL).getSheetByName('Users');if(!sheet)throw new Error('Database akun tidak tersedia.');var rows=sheet.getDataRange().getValues();
  if(rows.slice(1).some(function(r){return String(r[0]).trim().toLowerCase()===username;}))throw new Error('Username sudah terdaftar.');
  var encoded=credentialWrite_(password,''),active=akunSalesDesired_(salesUtama,role,rows[0]||[],null);psbProvisionSales_(username,nama,active,rows);
  var col=akunSalesSchema_(sheet),row=new Array(Math.max(sheet.getLastColumn(),col+1)).fill('');row[0]=username;row[1]=encoded;row[2]=nama;row[3]=role;row[col]=active?'Ya':'Tidak';sheet.appendRow(row);
  return 'Akun '+nama+' berhasil dibuat'+(active?' dengan akses tambahan Sales Utama.':'.');
 }finally{lock.releaseLock();}
}
function updateUserApp_(username,password,nama,role,salesUtama){
 username=String(username||'').trim().toLowerCase();nama=String(nama||'').trim();role=normalisasiRole_(role);
 if(!username||!nama||['Administrator','Super Admin','Admin','Teknisi','Sales Utama'].indexOf(role)<0)throw new Error('Data akun tidak valid.');
 var lock=LockService.getScriptLock();lock.waitLock(30000);
 try{var sheet=SpreadsheetApp.openByUrl(DB_URL).getSheetByName('Users'),rows=sheet.getDataRange().getValues();
  for(var i=1;i<rows.length;i++)if(String(rows[i][0]).trim().toLowerCase()===username){
   var change=password!==undefined&&password!==null&&String(password)!=='',encoded=change?credentialWrite_(password,rows[i][1]):null;
   var active=akunSalesDesired_(salesUtama,role,rows[0]||[],rows[i]);psbProvisionSales_(username,nama,active,rows);var col=akunSalesSchema_(sheet);
   sheet.getRange(i+1,3,1,2).setValues([[nama,role]]);if(change)sheet.getRange(i+1,2).setValue(encoded);sheet.getRange(i+1,col+1).setValue(active?'Ya':'Tidak');
   return 'Akun '+username+' diperbarui. Akses tambahan Sales Utama: '+(active?'aktif.':'nonaktif.');
  }throw new Error('Akun tidak ditemukan.');
 }finally{lock.releaseLock();}
}
function deleteUserApp_(username) {
  var sheet = SpreadsheetApp.openByUrl(DB_URL).getSheetByName("Users");
  if (!sheet) throw new Error("Sheet 'Users' tidak ditemukan!");
  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (data[i][0].toString().toLowerCase() === username.toLowerCase()) {
      sheet.deleteRow(i + 1);
      return "Akses akun " + username + " telah dicabut.";
    }
  }
  throw new Error("Gagal: Akun tidak ditemukan!");
}

