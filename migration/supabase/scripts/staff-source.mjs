export function staffSource(name,source){
 if(name==='JS_Akun'){const at=source.indexOf('function akunSalesRole(');if(at<0)throw Error('Account role helper changed');return '<script>\n'+source.slice(at);}
 if(name==='JS_ValidasiLembur')return '';
 if(name==='JS_Settings'||name==='JS_Absensi'){
  const scope=name==='JS_Settings'?'settings':'attendance';
  source=source.replaceAll('gdapRun',"staffSessionRun('"+scope+"')").replaceAll('google.script.run',"staffSessionRun('"+scope+"')");
 }
 if(name==='JS_Absensi'){
  const line=source.split('\n').find(line=>line.includes("getElementById('namaKaryawanText').innerHTML"));if(!line)throw Error('Attendance identity marker changed');source=source.replace(line,"    document.getElementById('namaKaryawanText').textContent = namaKaryawan+' · '+roleKaryawan;");
  source=source.replace('function previewFoto(event) {',"function previewFoto(event) {\n  const photoOwner=staffViewToken('attendance');");
  source=source.replace('  img.onload = function() {',"  img.onload = function() {\n    if(!staffViewCurrent('attendance',photoOwner)){URL.revokeObjectURL(imgUrl);return;}");
  source=source.replace('  }; img.src = imgUrl;',"  }; img.onerror=function(){URL.revokeObjectURL(imgUrl);if(staffViewCurrent('attendance',photoOwner))Swal.fire('Foto belum dapat dibaca','Pilih foto lain.','warning');}; img.src = imgUrl;");
 }
 return source;
}
