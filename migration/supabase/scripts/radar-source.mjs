export function radarSource(name,content){
 if(name==='View_Radar')return content.replace('Lokasi aktif setelah login dan izin GPS diberikan. Role Administrator tidak ditampilkan. Data lebih dari 2 menit disembunyikan.','Marker tetap tampil selama belum tercatat absen pulang. Saat GPS atau koneksi terputus, Radar menampilkan lokasi terakhir beserta waktu pembaruannya. Marker dihapus setelah absen pulang tercatat.');
 if(name!=='JS_Radar')return content;
 const old="if (usia > 120000 || info.status_sensor !== 'AKTIF') return;";
 if(!content.includes(old))throw Error('Radar freshness guard missing');
 return content.replace(old,"if ((usia > 120000 || info.status_sensor !== 'AKTIF') && !(String(info.sumber || '').toUpperCase() === 'ANDROID' && info.kerja_aktif === true)) return;")
 .replace('GPS dari APK aktif selama status absensi MASUK dan berhenti setelah absen pulang. Role Administrator tidak ditampilkan. Data lebih dari 2 menit disembunyikan.','Marker tetap tampil sampai absen pulang tercatat. Jika GPS atau koneksi terputus, lokasi terakhir tetap tampil redup beserta waktu pembaruannya. Setelah absen pulang tercatat, marker dihapus. Role Administrator tidak ditampilkan.')
 .replace('var terlihat = new Set();','var terlihat = new Set(); var radarSegar = 0, radarLama = 0;')
 .replace("var sumber = itemData.android ? 'APK Android' : 'Browser';","var sumber = itemData.android ? 'APK Android' : 'Browser';\n    var lokasiLama = usia > 120000 || info.status_sensor !== 'AKTIF' || info.lokasi_terakhir === true;\n    var labelLokasi = lokasiLama ? 'Lokasi terakhir · Tidak diperbarui' : 'Lokasi terbaru';")
 .replace("role + ' · ' + sumber + ' · Update: '","labelLokasi + ' · ' + role + ' · ' + sumber + ' · Update: '")
 .replace('terlihat.add(key);','terlihat.add(key); if (lokasiLama) radarLama++; else radarSegar++;')
 .replace("terlihat.size + ' aktif'","radarSegar + ' aktif · ' + radarLama + ' lokasi terakhir'")
 .replace("var item = document.createElement('div'); item.className = 'radar-person item-radar-tek';","liveMarkers[key].setOpacity(lokasiLama ? 0.5 : 1);\n    var item = document.createElement('div'); item.className = 'radar-person item-radar-tek';\n    item.style.borderLeft = lokasiLama ? '4px solid #8a95a5' : '4px solid #12805c';")
 .replace("(radarConnected ? 'Aktif · ' : 'Data terakhir · ')","(lokasiLama || !radarConnected ? 'Lokasi terakhir · ' : 'Aktif · ')")
 .replace("new Date(waktu).toLocaleTimeString('id-ID')","new Date(waktu).toLocaleString('id-ID')");
}
