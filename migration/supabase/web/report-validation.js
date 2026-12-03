(function(root){
 // Shared by browser forms and server planning; no DOM or trusted client identity.
 function reportValidateFields_(input,project){
  if(!input||typeof input!=='object')throw Error('Laporan tidak valid.');
  if(!(project?['Selesai','Pending']:['Selesai','Pending','Batal']).includes(input.statusAkhir))throw Error('Status laporan tidak valid.');
  if(typeof input.catatan!=='string'||!input.catatan.trim()||input.catatan.length>4000)throw Error('Catatan pekerjaan atau alasan pending wajib diisi, maksimal 4000 karakter.');
  var location=input.lokasiAktual;
  if(typeof location!=='string'||location.length>100)throw Error('Koordinat GPS tidak valid.');
  location=location.trim();
  if(location){var p=location.split(',').map(Number);if(!/^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(location)||p.length!==2||!p.every(Number.isFinite)||Math.abs(p[0])>90||Math.abs(p[1])>180||p[0]===0&&p[1]===0)throw Error('Isi koordinat GPS yang valid; titik 0,0 tidak dapat digunakan.');}
  if((project||input.statusAkhir==='Selesai')&&!location)throw Error('Lokasi pekerjaan wajib diisi sebelum laporan disimpan.');
  if(!project&&input.statusAkhir==='Selesai'&&(typeof input.sinyal!=='string'||!/^[-+]?\d+(?:\.\d+)?$/.test(input.sinyal.trim())||!Number.isFinite(Number(input.sinyal))))throw Error('Hasil redaman harus berupa angka, contoh -20.5.');
  if(typeof input.material!=='string'||input.material.length>2000)throw Error('Daftar material tidak valid atau melebihi 2000 karakter.');
  input.material.split('|').map(function(s){return s.trim();}).filter(Boolean).forEach(function(entry){
   var m=/^(.{1,150}) \((.{1,50})\)$/.exec(entry),quantity=m&&/^\s*(\d+(?:[.,]\d+)?)\s*([a-zA-Z²³/\s]*)$/.exec(m[2]);
   if(!m||!m[1].trim()||!quantity||!Number.isFinite(Number(quantity[1].replace(',','.')))||Number(quantity[1].replace(',','.'))<=0)throw Error('Material harus memiliki nama dan jumlah lebih dari nol, contoh Kabel (50m).');
  });
  return true;
 }
 function reportMaterialRows_(rows){
  return rows.map(function(row){var name=String(row.name||'').trim(),quantity=String(row.quantity||'').trim();if(!name&&!quantity)return '';if(!name||!quantity)throw Error('Lengkapi nama dan jumlah pada setiap baris material, atau hapus baris yang tidak dipakai.');return name+' ('+quantity+')';}).filter(Boolean).join(' | ');
 }
 function reportValidateFiles_(files,existing){
  if(files.length>10||!files.length&&!existing)throw Error('Pilih minimal 1 dan maksimal 10 bukti foto.');
  files.forEach(function(file){if(!['image/jpeg','image/png','image/webp'].includes(file.type)||!Number.isFinite(file.size)||file.size<=0||file.size>5242880)throw Error('Gunakan foto JPEG, PNG atau WebP berukuran maksimal 5 MB per foto.');});return true;
 }

root.GDAP_REPORT_VALIDATION=Object.freeze({fields:reportValidateFields_,material:reportMaterialRows_,files:reportValidateFiles_});
})(window);
