// Pure graph recalculation; no Spreadsheet service calls inside the calculation.
function gisRoot_(m) { return gisText_(m.Arah_In).match(/^OLT\s+Rak\s*(\d+)\s*\/\s*Slot\s*(\d+)/i); }
function gisType_(m) { return gisText_(m.Tipe_Sambungan).split(/\s*\|\s*Port\s*:/i)[0].trim(); }
function gisPort_(m) { var a=gisText_(m.Tipe_Sambungan).match(/\|\s*Port\s*:\s*(\d+)\s*$/i); return a?a[1]:gisText_(m.Core_Out || m.Core_In); }
function gisDb_(v) {
  var s=gisText_(v).replace(/,/g,'.').replace(/\s*dBm\s*$/i,'');
  return /^[+-]?\d+(\.\d+)?$/.test(s) && Number.isFinite(Number(s)) ? Number(s) : null;
}
function gisDbText_(v) { return v===null || !Number.isFinite(v) ? '' : (v>0?'+':'')+v.toFixed(1); }
function hitungLossTitikGIS_(tipe, panjang, jenis) {
  var t=gisKey_(tipe).split(/\s*\|\s*PORT\s*:/)[0].replace(/\([^)]*\)/g,''), loss=(Number(panjang)||0)*0.00035;
  if (/LOOPING|TANPA SPLICING|TANPA PUTUS|LEWAT/.test(t)) return loss;
  var plc=t.match(/PLC\s*1\s*[:/]\s*(2|4|8|16|32|64)\b/), plcLoss=plc?({2:4,4:7.5,8:10.8,16:14,32:17.5,64:21})[plc[1]]:0;
  var pct=t.match(/(?:OUT\s*)?(\d+(?:\.\d+)?)\s*%/), fbtLoss=0;
  var calibrated={1:21,2:18,3:16,4:14.7,5:13.8,6:13,7:12.3,8:11.7,9:11.2,10:10.8,11:10.4,12:10,13:9.6,15:9,20:7.8,25:6.8,30:6,35:5.3,40:4.7,45:4.1,50:3.6,55:3,60:2.6,65:2.3,70:1.9,75:1.6,80:1.3,85:1.05,87:0.95,88:0.9,89:0.85,90:0.8,91:0.75,92:0.7,93:0.65,94:0.6,95:0.55,96:0.5,97:0.45,98:0.4,99:0.3};
  if (/FBT/.test(t)) {
    var ratio=t.match(/FBT\s*(\d+)\s*[:/]\s*(\d+)/);
    var p=pct?Number(pct[1]):(ratio?Number(/TERUSAN/.test(t)?ratio[2]:ratio[1]):null);
    if (p===null || p<=0 || p>=100) throw new Error('Rasio FBT tidak valid: '+tipe);
    fbtLoss=calibrated[p]!==undefined?calibrated[p]:-10*Math.log(p/100)/Math.LN10+0.3;
  }
  if (plcLoss || fbtLoss) return loss+plcLoss+fbtLoss+(plcLoss&&fbtLoss?0.4:0.2);
  if (/OTB|PATCHCORD/.test(t)) return loss+0.4;
  if (/DIRECT|LURUS|SAMBUNG/.test(t)) return loss+0.2;
  return loss;
}
function ringkasLabelPon_(arahIn,coreIn) { var a=gisRoot_({Arah_In:arahIn}); return a?'R'+a[1]+'/S'+a[2]+'-PON '+coreIn:'PON '+coreIn; }
function cekApakahBarisPelangganODP_(b) {
  if (gisKey_(b.status || b.Status_Core)!=='AKTIF') return false;
  var t=gisKey_(b.tipe || b.Tipe_Sambungan), out=gisKey_(b.arahOut || b.Arah_Out), ket=gisKey_(b.keterangan || b.Keterangan);
  if (/TERUSAN ODP|CABANG ODP|LOOPING/.test(t)||/^(ESTAFET|CABANG) /.test(ket)) return false;
  return /PLC/.test(t)||/DROPCORE|ONT/.test(out);
}
function gisMoveSplitReferences_(st, old, newId, target, middle) {
  var used={};
  st.matriks.forEach(function(m) {
    if (gisKey_(m.ID_Node)===gisKey_(target) && gisKey_(m.Arah_In)===gisKey_(old.ID_Kabel)) { used[gisText_(m.Core_In)]=true; m.Arah_In=newId; }
    if (gisKey_(m.Arah_Out)===gisKey_(old.ID_Kabel)) used[gisText_(m.Core_Out)]=true;
  });
  Object.keys(used).filter(Boolean).forEach(function(c) {
    if (st.matriks.some(function(m) { return gisKey_(m.ID_Node)===gisKey_(middle)&&gisKey_(m.Arah_In)===gisKey_(old.ID_Kabel)&&gisText_(m.Core_In)===c&&gisKey_(m.Arah_Out)===gisKey_(newId)&&gisText_(m.Core_Out)===c; })) return;
    var source=st.matriks.find(function(m) { return gisKey_(m.Arah_Out)===gisKey_(old.ID_Kabel)&&gisText_(m.Core_Out)===c; });
    st.matriks.push({ID_Node:middle,Arah_In:old.ID_Kabel,Core_In:c,Tipe_Sambungan:'Direct Splicing (Lurus) | Port: '+c,Arah_Out:newId,Core_Out:c,Status_Core:source?source.Status_Core:'Aktif',Keterangan:'Sambungan segmen kabel terpotong',Mode_Redaman:'Otomatis'});
  });
}
function gisRepairLegacy_(st) {
  // Repair only an unambiguous one-closure split; never guess across branched routes.
  st.nodes.forEach(function(n) {
    if (!gisText_(n.Status_Fisik) && /^(NORMAL|RUSAK|GANGGUAN|AKTIF|NONAKTIF)$/i.test(gisText_(n.Merk_Perangkat))) {
      n.Status_Fisik=n.Merk_Perangkat;
      n.Merk_Perangkat=gisText_(n.Pemilik_Tiang)==='-'?'':n.Pemilik_Tiang;
      n.Pemilik_Tiang='';
    }
  });
  st.kabel.forEach(function(k) {
    var middle=gisFind_(st.nodes,'ID_Node',k.Ke_Node);
    if (!middle || !/CLOSURE|SPLICING/.test(gisKey_(middle.Jenis_Node)) || gisText_(middle.Nama_Lokasi)!=='Cut: '+k.ID_Kabel) return;
    var next=st.kabel.filter(function(x) { return gisKey_(x.Dari_Node)===gisKey_(middle.ID_Node); });
    if (next.length!==1) return;
    gisMoveSplitReferences_(st,k,next[0].ID_Kabel,next[0].Ke_Node,middle.ID_Node);
  });
}
function gisUpdateTopology_(st,node,newType) {
  var oldType=gisText_(node.Topologi_Splitter);
  if (!oldType || oldType==='-' || !newType || oldType===newType) return;
  var rows=st.matriks.filter(function(m) { return gisKey_(m.ID_Node)===gisKey_(node.ID_Node); });
  if (!rows.length) return;
  var oldParts=oldType.split(',').map(gisText_), newParts=newType.split(',').map(gisText_);
  if (gisSentral_(node.Jenis_Node)) {
    rows.forEach(function(m) {
      var at=oldParts.indexOf(gisType_(m));
      if (at>=0 && oldParts.length===newParts.length) m.Tipe_Sambungan=newParts[at]+' | Port: '+gisPort_(m);
      else if (newParts.indexOf(gisType_(m))<0) throw new Error('OTB masih dipakai matriks. Edit/lepas sambungannya melalui matriks sebelum menghapus OTB.');
    });
    return;
  }
  var matched=rows.filter(function(m) { return gisType_(m)===oldType; });
  if (!matched.length) throw new Error('Topologi terdiri dari beberapa sambungan. Ubah jenis splitter pada matriks agar tiap port tetap jelas.');
  var oldPct=oldType.match(/FBT\s*(\d+)%/i), newPct=newType.match(/FBT\s*(\d+)%/i);
  var newPlc=newType.match(/PLC\s*1[:/](\d+)/i), groups={};
  if (oldPct && !newPct && rows.some(function(m) { return /TERUSAN ODP|CABANG ODP/.test(gisKey_(m.Tipe_Sambungan)); })) throw new Error('Kaki FBT masih tersambung ke hilir. Atur kembali terusan/cabang melalui matriks sebelum menghapus FBT.');
  matched.forEach(function(m) {
    var port=Number(gisPort_(m));
    if (newPlc && port>Number(newPlc[1])) {
      if (gisKey_(m.Status_Core)==='AKTIF') throw new Error('Port '+port+' masih Aktif. Kapasitas splitter tidak boleh mengecil sebelum port dilepas.');
      m._removeTopology=true; return;
    }
    var group=gisKey_(m.Arah_In)+'#'+m.Core_In;
    if (!groups[group]) groups[group]={template:m,ports:{}};
    groups[group].ports[port]=true;
    m.Tipe_Sambungan=newType+' | Port: '+port;
  });
  if (oldPct && newPct) rows.forEach(function(m) {
    if (!/TERUSAN ODP|CABANG ODP/.test(gisKey_(m.Tipe_Sambungan))) return;
    var newComplement=100-Number(newPct[1]), t=gisType_(m);
    if (/TERUSAN ODP/i.test(t)) { t='FBT '+Number(newPct[1])+':'+newComplement+' ➔ Out '+newComplement+'% (Terusan ODP)'; m.Tipe_Sambungan=t+' | Port: '+newComplement; }
    else m.Tipe_Sambungan=t.replace(/FBT\s*\d+%/i,'FBT '+newComplement+'%')+' | Port: '+gisPort_(m);
  });
  if (newPlc) Object.keys(groups).forEach(function(key) {
    var group=groups[key];
    for(var p=1;p<=Number(newPlc[1]);p++) if (!group.ports[p]) st.matriks.push(Object.assign({},group.template,{Tipe_Sambungan:newType+' | Port: '+p,Arah_Out:'Dropcore Pelanggan (ONT)',Core_Out:'1',Status_Core:'Idle',Mode_Redaman:'Otomatis',Redaman_Ukur_dBm:'',Redaman_Sebelum_Sinkron:'',Keterangan:'Port ODP '+p+' (Kosong)'}));
  });
  st.matriks=st.matriks.filter(function(m) { return !m._removeTopology; });
}
// Allocation is independent of optical power and physical faults.
function gisAllocated_(m) { return gisKey_(m.Status_Core) === 'AKTIF' || gisKey_(m.Status_Core) === 'RUSAK'; }
function gisDeviceFault_(n) { return /RUSAK|KRITIS|GANGGUAN|NONAKTIF|MATI/.test(gisKey_(n.Status_Fisik)); }
function gisCableFault_(k) { return /RUSAK|PUTUS|GAMAS|NONAKTIF/.test(gisKey_(k.Status_Jalur)); }
function gisOpticalNumber_(n, field, fallback) {
  if (!gisText_(n[field])) return fallback;
  return gisDb_(n[field]);
}
function gisRxAssessment_(rx, min, max) {
  if (rx === null) return 'Tidak ada estimasi RX';
  if (min === null || max === null) return 'Batas penerima belum diatur';
  if (min >= max) return 'Batas penerima tidak valid';
  if (rx < min) return 'Terlalu lemah';
  if (rx > max) return 'Terlalu kuat / overload';
  return 'Dalam rentang daya (estimasi)';
}
function gisRecalculate_(st) {
  st.warnings = []; st.optik = [];
  var nodes = {}, cables = {}, outputs = {}, nodeRows = {}, memo = {}, visiting = {}, rootKeys = {};
  st.nodes.forEach(function(n) {
    var key = gisKey_(n.ID_Node);
    if (nodes[key]) throw new Error('ID node ganda: ' + n.ID_Node);
    nodes[key] = n; n.Optik = null; n.OptikHilir = [];
  });
  st.kabel.forEach(function(k) {
    var key = gisKey_(k.ID_Kabel);
    if (cables[key]) throw new Error('ID kabel ganda: ' + k.ID_Kabel);
    cables[key] = k;
    if (!nodes[gisKey_(k.Dari_Node)] || !nodes[gisKey_(k.Ke_Node)]) throw new Error('Endpoint tidak ditemukan: ' + k.ID_Kabel);
  });
  st.matriks.forEach(function(m,i) {
    m._index = i;
    if (!nodes[gisKey_(m.ID_Node)]) throw new Error('Matriks merujuk node yang tidak ada: ' + m.ID_Node);
    if (!gisText_(m.Kondisi_Core)) m.Kondisi_Core = gisKey_(m.Status_Core) === 'RUSAK' ? 'Rusak' : 'Baik';
    // Legacy Rusak did not tell us whether the core was released. Keep its reservation.
    if (gisKey_(m.Status_Core) === 'RUSAK') { m.Kondisi_Core = 'Rusak'; m.Status_Core = 'Aktif'; }
    gisRestoreVacantPlcPort_(m,nodes[gisKey_(m.ID_Node)]);
    if (!gisText_(m.Redaman_Sebelum_Sinkron)) m.Redaman_Sebelum_Sinkron = gisText_(m.Redaman_dBm);
    m.Mode_Redaman = gisKey_(m.Mode_Redaman) === 'UKUR' ? 'Ukur' : 'Otomatis';
    var out = gisKey_(m.Arah_Out) + '#' + gisText_(m.Core_Out);
    (outputs[out] || (outputs[out] = [])).push(m);
    (nodeRows[gisKey_(m.ID_Node)] || (nodeRows[gisKey_(m.ID_Node)] = [])).push(m);
    var rt = gisRoot_(m);
    if (rt) {
      var rk = gisKey_(m.ID_Node) + '#' + rt[1] + '#' + rt[2] + '#' + gisText_(m.Core_In);
      if (rootKeys[rk] !== undefined) throw new Error('PON sumber dipakai lebih dari satu baris: ' + rk);
      rootKeys[rk] = i;
      // Source setpoint must survive a temporary device/core fault and recover afterwards.
      if (gisDb_(m.Tx_Sumber_dBm) === null && gisDb_(m.Redaman_dBm) !== null) m.Tx_Sumber_dBm = gisText_(m.Redaman_dBm);
    }
  });
  var mvGraph=gisMvEntries_(st).length?gisMvGraph_(st):null;
  function sourceFor(m) {
    var via=gisMvResolve_(st,mvGraph,m.ID_Node,m.Arah_In,m.Core_In,m._index);if(via)return {resolved:via,kabel:{Panjang_Kabel_M:0}};
    if(!/FBT|PLC|SPLITTER/i.test(gisType_(m))){var reverse=gisMvResolve_(st,mvGraph,m.ID_Node,m.Arah_Out,m.Core_Out,m._index);if(reverse)return {resolved:reverse,reversed:true,kabel:{Panjang_Kabel_M:0}};}
    var k = cables[gisKey_(m.Arah_In)];
    if (!k) return {error:'Kabel masuk tidak terdaftar'};
    if (gisKey_(k.Ke_Node) !== gisKey_(m.ID_Node)) return {error:'Endpoint kabel masuk tidak sesuai node'};
    if (Number(m.Core_In) < 1 || Number(m.Core_In) > Number(k.Kapasitas_Core)) return {error:'Core masuk di luar kapasitas kabel'};
    if (gisCableFault_(k)) return {error:'Kabel masuk ' + k.Status_Jalur};
    var mapped = (outputs[gisKey_(k.ID_Kabel) + '#' + gisText_(m.Core_In)] || []).filter(function(x) { return gisKey_(x.ID_Node) === gisKey_(k.Dari_Node); });
    var list = mapped.filter(gisAllocated_);
    if (!list.length && mapped.length) return {error:'Core hulu belum dialokasikan (Idle)'};
    if (!list.length && /ONT|CPE/.test(gisKey_(nodes[gisKey_(m.ID_Node)].Jenis_Node))) {
      list = (nodeRows[gisKey_(k.Dari_Node)] || []).filter(function(x) {
        return gisText_(x.Core_Out) === gisText_(m.Core_In) && /DROPCORE/.test(gisKey_(x.Arah_Out)) && gisAllocated_(x);
      });
      if (list.length > 1) {
        var name = gisKey_(nodes[gisKey_(m.ID_Node)].Nama_Lokasi), target = gisKey_(m.ID_Node);
        list = list.filter(function(x) { return gisKey_(x.Keterangan).indexOf(target) >= 0 || (name && gisKey_(x.Keterangan).indexOf(name) >= 0); });
      }
    }
    if (!list.length) {var resolved=gisMvResolve_(st,mvGraph,m.ID_Node,m.Arah_In,m.Core_In,m._index);if(resolved)return {resolved:resolved,kabel:{Panjang_Kabel_M:0}};}
    if (list.length !== 1) return {error:list.length ? 'Koneksi core hulu ambigu' : 'Core hulu belum dipetakan'};
    if (!gisAllocated_(list[0])) return {error:'Core hulu belum dialokasikan (Idle)'};
    return {row:list[0], kabel:k};
  }
  function calculate(m) {
    var i = m._index;
    if (memo[i]) return memo[i];
    if (visiting[i]) return {value:null,input:null,root:null,error:'Siklus koneksi terdeteksi'};
    visiting[i] = true;
    var node = nodes[gisKey_(m.ID_Node)], rt = gisRoot_(m), r = {value:null,input:null,root:null,trace:'',error:'',lossDown:0,lossUp:0,inputLossDown:0,inputLossUp:0};
    if (gisDeviceFault_(node)) r.error = 'Perangkat ' + node.ID_Node + ' ' + node.Status_Fisik;
    else if (gisKey_(m.Kondisi_Core) === 'RUSAK') r.error = 'Core / sambungan rusak';
    else if (rt) {
      var slot = st.slots.find(function(s) { return gisKey_(s.Lokasi) === gisKey_(m.ID_Node) && gisText_(s.Rak_Shelf) === rt[1] && gisText_(s.Nomor_Slot) === rt[2] && gisText_(s.PON) === gisText_(m.Core_In); });
      if (!gisSentral_(node.Jenis_Node)) r.error = 'Sumber OLT berada pada node non-sentral';
      else if (!slot) r.error = 'PON sumber tidak terdaftar pada slot';
      else {
        var alphaDown = gisOpticalNumber_(node,'Alpha_Down_dB_km',0.35), alphaUp = gisOpticalNumber_(node,'Alpha_Up_dB_km',0.35);
        var upLoss = gisText_(m.Loss_Upstream_dB) ? gisDb_(m.Loss_Upstream_dB) : 0.4;
        r.value = gisDb_(m.Mode_Redaman === 'Ukur' ? m.Redaman_Ukur_dBm : m.Tx_Sumber_dBm);
        if (r.value === null) r.error = 'Daya sumber PON belum diisi / format tidak valid';
        else if (alphaDown === null || alphaUp === null || alphaDown < 0 || alphaUp < 0 || upLoss === null || upLoss < 0) r.error = 'Profil loss optik tidak valid';
        else {
          r.input = r.value + 0.4; r.lossDown = 0.4; r.lossUp = upLoss;
          r.root = {node:node.ID_Node, pon:ringkasLabelPon_(m.Arah_In,m.Core_In), tx:r.input, alphaDown:alphaDown, alphaUp:alphaUp};
          r.trace = 'ROOT: ' + m.ID_Node + ' [' + r.root.pon + '] ➔ ' + gisType_(m) + ' [P' + gisPort_(m) + ']';
        }
      }
    } else {
      var source = sourceFor(m);
      if (!r.error && source.error) r.error = source.error;
      if (!r.error) {
        var h = source.resolved || calculate(source.row);
        if(h.error){var bypass=gisMvResolve_(st,mvGraph,m.ID_Node,m.Arah_In,m.Core_In,m._index);if(bypass){h=bypass;source.kabel={Panjang_Kabel_M:0};}}
        if (h.error) r.error = 'Hulu: ' + h.error;
        else {
          var length = Number(source.kabel.Panjang_Kabel_M) || 0;
          try {
            var passive = hitungLossTitikGIS_(gisType_(m),0,node.Jenis_Node);
            var passiveUp = gisText_(m.Loss_Upstream_dB) ? gisDb_(m.Loss_Upstream_dB) : passive;
            if (passiveUp === null || passiveUp < 0) throw new Error('Loss upstream komponen tidak valid');
            var fiberDown = length * h.root.alphaDown / 1000, fiberUp = length * h.root.alphaUp / 1000;
            r.root = h.root; r.input = h.value - fiberDown; r.value = r.input - passive;
            r.inputLossDown = h.lossDown + fiberDown; r.inputLossUp = h.lossUp + fiberUp;
            r.lossDown = r.inputLossDown + passive; r.lossUp = r.inputLossUp + passiveUp;
            r.trace = h.trace + ' ➔ ' + m.ID_Node + ' [C' + m.Core_In + ' / ' + gisType_(m).replace(/➔/g,'➜') + ' : Port ' + gisPort_(m) + ']';
            if (m.Mode_Redaman === 'Ukur') {
              var measured = gisDb_(m.Redaman_Ukur_dBm);
              if (measured === null) throw new Error('Mode Ukur memerlukan angka hasil ukur');
              r.value = measured;
            }
          } catch (e) { r.error = e.message; }
        }
      }
    }
    if (r.error) {
      r.value = null; r.input = null; r.root = null;
      r.trace = 'PERIKSA: ' + r.error + ' | ' + m.ID_Node + ' [C' + m.Core_In + ']';
      if (gisAllocated_(m)) st.warnings.push(m.ID_Node + ' C' + m.Core_In + ': ' + r.error);
    }
    delete visiting[i]; memo[i] = r;
    m.Arah_Sinyal=(!r.error&&typeof source!=='undefined'&&source&&source.reversed)?'Balik: '+m.Arah_Out+' C'+m.Core_Out+' → '+m.Arah_In+' C'+m.Core_In:'';
    if(m.Arah_Sinyal)r.trace+=' [MANUVER ARAH BALIK]';
    m.Redaman_dBm = gisDbText_(r.value); m.Jejak_Hulu_PON = r.trace; m.Status_Sinkronisasi = r.error || 'Terhubung';
    m.Status_Layanan = !gisAllocated_(m) ? 'Idle — belum dialokasikan' : (r.error ? 'Terganggu — ' + r.error : 'Jalur tersedia (estimasi)');
    return r;
  }
  st.matriks.forEach(calculate);
  // An ONT with a single unambiguous mapped cable/core does not need a fictitious splitter row.
  var syntheticIndex = st.matriks.length;
  st.nodes.filter(function(n) { return /ONT/.test(gisKey_(n.Jenis_Node)) && !(nodeRows[gisKey_(n.ID_Node)] || []).length; }).forEach(function(n) {
    var incoming = st.kabel.filter(function(k) { return gisKey_(k.Ke_Node) === gisKey_(n.ID_Node); });
    if (incoming.length !== 1) return;
    var k = incoming[0], candidates = (nodeRows[gisKey_(k.Dari_Node)] || []).filter(function(m) { return gisKey_(m.Arah_Out) === gisKey_(k.ID_Kabel) && gisAllocated_(m); });
    var cores = {};
    candidates.forEach(function(m) { cores[gisText_(m.Core_Out)] = true; });
    var core = Object.keys(cores);
    if (core.length !== 1 && Number(k.Kapasitas_Core) !== 1) return;
    var m = {_index:syntheticIndex++,ID_Node:n.ID_Node,Arah_In:k.ID_Kabel,Core_In:core.length === 1 ? core[0] : '1',Core_Out:'1',Tipe_Sambungan:'ONT receiver',Arah_Out:'',Status_Core:'Aktif',Kondisi_Core:'Baik',Mode_Redaman:'Otomatis'};
    nodeRows[gisKey_(n.ID_Node)] = [m]; calculate(m);
  });
  st.nodes.forEach(function(n) {
    var rows = nodeRows[gisKey_(n.ID_Node)] || [], used = {}, inValues = {}, outValues = {};
    rows.forEach(function(m) {
      var rt = gisRoot_(m), v = memo[m._index], label = rt ? ringkasLabelPon_(m.Arah_In,m.Core_In) : 'C' + m.Core_In;
      if (v.input !== null) inValues[label + ': ' + gisDbText_(v.input) + ' dBm'] = true;
      if (v.value !== null) outValues[(rt ? label : gisType_(m)) + ': ' + gisDbText_(v.value) + ' dBm'] = true;
      if (gisAllocated_(m) && (!/ODP/.test(gisKey_(n.Jenis_Node)) || cekApakahBarisPelangganODP_(m))) used[rt ? label : (gisKey_(m.Arah_In) + '#' + m.Core_In + '#' + gisType_(m) + '#' + gisPort_(m))] = true;
    });
    n.Port_Terpakai = Object.keys(used).length;
    n.Redaman_In = Object.keys(inValues).join(' | ') || '-'; n.Redaman_Out = Object.keys(outValues).join(' | ') || '-';
    var allocated = rows.filter(gisAllocated_), failed = allocated.filter(function(m) { return !!memo[m._index].error; });
    n.Status_Layanan = gisDeviceFault_(n) ? 'Terganggu — perangkat ' + n.Status_Fisik : (!allocated.length ? 'Belum ada alokasi layanan' : (failed.length ? (failed.length === allocated.length ? 'Terganggu' : 'Sebagian jalur terganggu') : 'Jalur tersedia (estimasi)'));
    if (gisSentral_(n.Jenis_Node)) {
      var slotIds = {};
      st.slots.filter(function(s) { return gisKey_(s.Lokasi) === gisKey_(n.ID_Node); }).forEach(function(s) { slotIds[s.Rak_Shelf + '#' + s.Nomor_Slot + '#' + s.PON] = true; });
      n.Kapasitas_Port = Object.keys(slotIds).length;
    }
    if (!/ONT/.test(gisKey_(n.Jenis_Node))) return;
    var tx = gisOpticalNumber_(n,'Tx_ONT_dBm',3), min = gisOpticalNumber_(n,'RX_Min_dBm',-27), max = gisOpticalNumber_(n,'RX_Max_dBm',-8);
    var opt = {ont:n.ID_Node,arahIn:rows.length === 1 ? rows[0].Arah_In : '',coreIn:rows.length === 1 ? rows[0].Core_In : '',txOnt:tx,sumberTx:gisText_(n.Tx_ONT_dBm) ? 'Input TX ONT' : 'Asumsi TX +3 dBm',rxOnt:null,rxOlt:null,lossDown:null,lossUp:null,olt:'',pon:'',rxMin:min,rxMax:max,alasan:''};
    if (rows.length !== 1) opt.alasan = rows.length ? 'Beberapa jalur ONT; pemetaan harus tunggal' : 'Jalur / core ONT belum dipetakan';
    else if (!gisAllocated_(rows[0])) opt.alasan = 'Sambungan ONT belum dialokasikan (Idle)';
    else {
      var v = memo[rows[0]._index];
      if (v.error || !v.root) opt.alasan = v.error || 'Sumber PON tidak ditemukan';
      else if (tx === null || min === null || max === null || min >= max) opt.alasan = 'Profil TX / batas RX ONT tidak valid';
      else {
        var sourceNode = nodes[gisKey_(v.root.node)];
        opt.olt = v.root.node; opt.pon = v.root.pon;
        opt.rxOnt = v.input; opt.lossDown = v.inputLossDown; opt.lossUp = v.inputLossUp;
        opt.rxOlt = tx - opt.lossUp;
        opt.rxOltMin = gisOpticalNumber_(sourceNode,'RX_OLT_Min_dBm',null); opt.rxOltMax = gisOpticalNumber_(sourceNode,'RX_OLT_Max_dBm',null);
        opt.statusDown = gisRxAssessment_(opt.rxOnt,min,max); opt.statusUp = gisRxAssessment_(opt.rxOlt,opt.rxOltMin,opt.rxOltMax);
        sourceNode.OptikHilir.push(opt);
        if (/Terlalu/.test(opt.statusDown) || /Terlalu/.test(opt.statusUp)) n.Status_Layanan = 'Daya di luar rentang penerima (estimasi)';
      }
    }
    if (opt.alasan) { opt.statusDown = 'Tidak ada estimasi RX'; opt.statusUp = 'Tidak ada estimasi RX'; n.Status_Layanan = 'Terganggu / belum lengkap — ' + opt.alasan; }
    n.Optik = opt; st.optik.push(opt);
  });
  st.kabel.forEach(function(k) {
    var occupied = {}, damaged = {}, mapped = {};
    st.matriks.forEach(function(m) {
      var core = null;
      if (gisKey_(m.Arah_In) === gisKey_(k.ID_Kabel) && gisKey_(m.ID_Node) === gisKey_(k.Ke_Node)) core = gisText_(m.Core_In);
      if (gisKey_(m.Arah_Out) === gisKey_(k.ID_Kabel) && gisKey_(m.ID_Node) === gisKey_(k.Dari_Node)) core = gisText_(m.Core_Out);
      if (!core) return;
      mapped[core] = true;
      if (gisAllocated_(m)) occupied[core] = true;
      if (gisKey_(m.Kondisi_Core) === 'RUSAK') damaged[core] = true;
    });
    if(mvGraph)mvGraph.entries.forEach(function(r){['A','B'].forEach(function(side){if(gisKey_(r.entry['kabel'+side])===gisKey_(k.ID_Kabel)){var core=String(r.entry['core'+side]);mapped[core]=true;if(r.entry.status==='Tersambung')occupied[core]=true;}});});
    k.Core_Terpakai = Object.keys(occupied).length; k.Core_Rusak = Object.keys(damaged).length;
    k.Core_Dipetakan = Object.keys(mapped).length; k.Core_Rencana = Object.keys(mapped).filter(function(core){return !occupied[core]&&!damaged[core];}).length;
    var unavailable = Object.assign({},occupied,damaged,mapped);
    k.Core_Idle_Tersedia = gisCableFault_(k) ? 0 : Math.max(0,Number(k.Kapasitas_Core) - Object.keys(unavailable).length);
    k.Status_Alokasi = k.Core_Terpakai ? 'Terpakai' : 'Belum dialokasikan';
    k.Status_Layanan = gisCableFault_(k) ? 'Terganggu — kabel ' + k.Status_Jalur : (k.Core_Terpakai ? 'Alokasi dipertahankan; periksa status jalur perangkat' : 'Kabel tersedia untuk alokasi');
  });
  var seenSlots = {};
  st.slots.forEach(function(s) {
    var key = gisKey_(s.Lokasi) + '#' + gisText_(s.Rak_Shelf) + '#' + gisText_(s.Nomor_Slot) + '#' + gisText_(s.PON);
    if (seenSlots[key]) throw new Error('PON ganda pada GIS_Slot_Modul: ' + key);
    seenSlots[key] = true;
    var idx = rootKeys[key], m = idx === undefined ? null : st.matriks[idx];
    if (m) { s.Redaman_SFP = gisDbText_(memo[idx].input); s.Status_Slot = m.Status_Core || 'Idle'; s.Tujuan_Wilayah = gisType_(m) + (m.Arah_Out ? ' ➔ ' + m.Arah_Out + ' [C' + m.Core_Out + ']' : ''); }
    else { s.Redaman_SFP = ''; s.Status_Slot = 'Idle'; s.Tujuan_Wilayah = ''; }
  });
  return st;
}

function simpanMatriksCoreNode_(payload) {
  return gisTransaction_('Simpan matriks '+gisText_(payload.idNode),payload,function(st) {gisApplyMatrixPayload_(st,payload,false);});
}
function gisApplyMatrixPayload_(st,payload,allowPlanned) {
    var node=gisFind_(st.nodes,'ID_Node',payload.idNode);
    if (!node) throw new Error('Node matriks tidak ditemukan.');
    if (!Array.isArray(payload.barisMatriks)) throw new Error('Payload matriks tidak valid.');
    var old=st.matriks.filter(function(m) { return gisKey_(m.ID_Node)===gisKey_(node.ID_Node); });
    var reused={};
    var fresh=payload.barisMatriks.map(function(b) {
      var m={ID_Node:node.ID_Node,Arah_In:gisText_(b.arahIn),Core_In:gisText_(b.coreIn),Tipe_Sambungan:gisText_(b.tipe),Arah_Out:gisText_(b.arahOut),Core_Out:gisText_(b.coreOut),Redaman_dBm:gisText_(b.redaman),Status_Core:gisText_(b.status)||'Idle',Keterangan:gisText_(b.keterangan),Mode_Redaman:gisKey_(b.modeRedaman)==='UKUR'?'Ukur':'Otomatis',Redaman_Ukur_dBm:gisKey_(b.modeRedaman)==='UKUR'?gisText_(b.redamanUkur || b.redaman):''};
      gisInt_(m.Core_In,'Core/PON masuk',1,1728); gisInt_(m.Core_Out,'Core/port keluar',1,1728);
      if (!/^(Aktif|Idle|Rusak)$/.test(m.Status_Core)) throw new Error('Status core tidak valid.');
      var rt=gisRoot_(m), k=gisFind_(st.kabel,'ID_Kabel',m.Arah_In);
      if (!rt && (!k||gisKey_(k.Ke_Node)!==gisKey_(node.ID_Node))) throw new Error('Kabel masuk tidak berakhir di node ini: '+m.Arah_In);
      if (rt && !st.slots.some(function(slot) { return gisKey_(slot.Lokasi)===gisKey_(node.ID_Node) && String(slot.Rak_Shelf)===rt[1] && String(slot.Nomor_Slot)===rt[2] && Number(slot.PON)===Number(m.Core_In); })) throw new Error('Modul/PON masuk belum terdaftar pada node ini.');
      if (k && Number(m.Core_In)>Number(k.Kapasitas_Core)) throw new Error('Core masuk melebihi kapasitas kabel.');
      var ko=gisFind_(st.kabel,'ID_Kabel',m.Arah_Out);
      if (ko && (gisKey_(ko.Dari_Node)!==gisKey_(node.ID_Node)||Number(m.Core_Out)>Number(ko.Kapasitas_Core))) throw new Error('Endpoint/core kabel keluar tidak sesuai: '+m.Arah_Out);
      if (!ko && m.Arah_Out !== 'Dropcore Pelanggan (ONT)' && !(!m.Arah_Out && /ONT/.test(gisKey_(node.Jenis_Node)))) throw new Error('Pilih kabel keluar yang terdaftar pada node ini.');
      if (!ko && Number(m.Core_Out)!==1) throw new Error('Dropcore/penerima ONT menggunakan core 1.');
      var p=gisPort_(m), plc=gisType_(m).match(/PLC\s*1[:/](\d+)/i);
      gisInt_(p,'Port/kaki sambungan',1,1728);
      var leg=gisType_(m).match(/Out\s*(\d+)\s*%/i), fbt=gisType_(m).match(/FBT\s*(\d+)\s*:\s*(\d+)/i);
      if (!plc && leg && Number(p)!==Number(leg[1])) throw new Error('Kaki FBT tidak sesuai keluaran yang dipilih.');
      if (!plc && !leg && fbt && Number(p)!==Number(fbt[1]) && Number(p)!==Number(fbt[2])) throw new Error('Pilih kaki FBT sesuai rasio.');
      if (plc && Number(p)>Number(plc[1])) throw new Error('Port PLC melebihi rasio splitter.');
      var key=m.Arah_In+'#'+m.Core_In+'#'+gisType_(m)+'#'+p;
      if (reused[key]) throw new Error('Port matriks ganda: '+key); reused[key]=true;
      var prior=old.find(function(x) { return gisText_(x.Arah_In)===m.Arah_In&&gisText_(x.Core_In)===m.Core_In&&gisType_(x)===gisType_(m)&&gisPort_(x)===p; });
      m.Kondisi_Core = b.kondisi === undefined ? (prior && prior.Kondisi_Core || (m.Status_Core === 'Rusak' ? 'Rusak' : 'Baik')) : gisText_(b.kondisi);
      if (!/^(Baik|Rusak)$/.test(m.Kondisi_Core)) throw new Error('Kondisi core tidak valid.');
      m.Loss_Upstream_dB = b.lossUp === undefined ? gisText_(prior && prior.Loss_Upstream_dB) : gisText_(b.lossUp);
      if (m.Loss_Upstream_dB && (gisDb_(m.Loss_Upstream_dB) === null || gisDb_(m.Loss_Upstream_dB) < 0)) throw new Error('Loss upstream harus angka dB nonnegatif.');
      if (rt) m.Tx_Sumber_dBm = gisText_(b.redaman) || gisText_(prior && prior.Tx_Sumber_dBm);
      return Object.assign({},prior||{},m);
    });
    fresh.forEach(function(row,index){
      if(!gisRoot_(row))return;
      if(gisAllocated_(row)&&gisDb_(row.Tx_Sumber_dBm)===null)throw new Error('Isi daya keluar OTB untuk PON '+row.Core_In+' dalam dBm.');
      var type=gisType_(row), port=Number(gisPort_(row)), cap=type.match(/\((\d+)\s*C\)/i);
      if(cap&&port>Number(cap[1]))throw new Error('Port OTB melebihi kapasitas '+cap[1]+'.');
      if(fresh.some(function(other,i){return i!==index&&gisKey_(gisType_(other))===gisKey_(type)&&Number(gisPort_(other))===port;}))throw new Error('Port OTB '+port+' pada '+type+' sudah dipakai. Pilih port lain.');
    });
    gisOtbFixedCheckV1(old,fresh);
    gisCheckMatrixLinksV1(st,node.ID_Node,old,fresh,!!allowPlanned);
    st.matriks=st.matriks.filter(function(m) { return gisKey_(m.ID_Node)!==gisKey_(node.ID_Node); }).concat(fresh);
}
function sinkronkanSeluruhJejakHuluHilirOtomatis_() { return gisTransaction_('Sinkronisasi GIS',null,function() {}); }

// Shared pure check: the browser gives immediate feedback; the server rechecks under lock.
function gisCheckMatrixLinksV1(st,nodeId,oldRows,newRows,allowPlanned){
    function key(v){return String(v==null?'':v).trim().toUpperCase();}
    function same(a,b){return key(a)===key(b);}
    function allocated(row){return /^(AKTIF|RUSAK)$/.test(key(row.Status_Core));}
    function fiber(a,b){return Number(a)===Number(b);}
    var rest=(st.matriks||[]).filter(function(row){return !same(row.ID_Node,nodeId);}), future=rest.concat(newRows);
    function drivers(cable,core){return future.filter(function(row){return same(row.ID_Node,cable.Dari_Node)&&same(row.Arah_Out,cable.ID_Kabel)&&fiber(row.Core_Out,core)&&allocated(row);});}
    newRows.forEach(function(row){
        var incoming=(st.kabel||[]).find(function(k){return same(k.ID_Kabel,row.Arah_In);});
        var previous=oldRows.some(function(old){return same(old.Arah_In,row.Arah_In)&&fiber(old.Core_In,row.Core_In);});
        if(incoming&&!previous&&(!allowPlanned||allocated(row))&&drivers(incoming,row.Core_In).length!==1&&!gisMvHasDriverV1(st,future,nodeId,row))throw new Error('Jalur masuk belum tersambung: '+incoming.Dari_Node+' harus meneruskan core '+row.Core_In+' ke '+incoming.ID_Kabel+'. Gunakan Ganti kabel / perangkat untuk mengalihkan kedua ujung.');
        var outgoing=(st.kabel||[]).find(function(k){return same(k.ID_Kabel,row.Arah_Out);});
        if(outgoing&&allocated(row)&&drivers(outgoing,row.Core_Out).length>1)throw new Error('Core keluar '+row.Core_Out+' pada '+outgoing.ID_Kabel+' sudah memiliki sambungan lain. Pilih core yang belum dialokasikan.');
    });
    oldRows.filter(allocated).forEach(function(row){
        var cable=(st.kabel||[]).find(function(k){return same(k.ID_Kabel,row.Arah_Out);});
        if(!cable||drivers(cable,row.Core_Out).length)return;
        var dependents=rest.filter(function(other){return same(other.ID_Node,cable.Ke_Node)&&same(other.Arah_In,cable.ID_Kabel)&&fiber(other.Core_In,row.Core_Out);});
        if(dependents.length)throw new Error('Perubahan akan memutus pemetaan '+cable.Ke_Node+' core '+row.Core_Out+'. Gunakan Ganti kabel / perangkat agar kedua ujung diperbarui sekaligus.');
    });
    return true;
}

// A disconnected customer releases its allocation; the physical PLC port remains.
// Only explicit, valid PLC ports on ODPs are restored. Never infer a port number.
function gisRestoreVacantPlcPort_(m,node) {
  if (!node || gisKey_(node.Jenis_Node)!=='ODP' || gisKey_(m.Status_Core)!=='IDLE' || gisText_(m.Arah_Out) || Number(m.Core_Out)!==1) return false;
  var plc=gisType_(m).match(/PLC\s*1\s*[:/]\s*(\d+)/i), p=gisText_(m.Tipe_Sambungan).match(/\|\s*Port\s*:\s*(\d+)\s*$/i);
  if (!plc || !p || Number(p[1])<1 || Number(p[1])>Number(plc[1])) return false;
  m.Arah_Out='Dropcore Pelanggan (ONT)';
  m.Keterangan='Port ODP '+Number(p[1])+' (Kosong)';
  return true;
}

// Shared pure validation of physical fibers. Idle means reserved/planned, not absent.
function gisVeTopologyV1(st,nodeId,rows){
  function key(v){return String(v==null?'':v).trim().toUpperCase();}
  var outs={},groups={};
  rows.forEach(function(m){
    var cable=(st.kabel||[]).find(function(k){return key(k.ID_Kabel)===key(m.Arah_Out);});
    if(cable){var o=key(cable.ID_Kabel)+'#'+Number(m.Core_Out);if(outs[o])throw new Error('Core keluar '+m.Core_Out+' pada '+cable.ID_Kabel+' sudah dicadangkan.');outs[o]=true;}
    var g=key(m.Arah_In)+'#'+Number(m.Core_In);(groups[g]||(groups[g]=[])).push(m);
  });
  Object.keys(groups).forEach(function(k){
    var g=groups[k],plain=g.filter(function(m){return !/PLC|FBT/i.test(m.Tipe_Sambungan||'');});
    if(plain.length&&g.length>1)throw new Error('Satu core masuk tidak dapat dicabang tanpa splitter: '+k+'. Pilih keluaran splitter atau core lain.');
    var types={},ratios={},legs={};g.forEach(function(m){var t=String(m.Tipe_Sambungan||'').split('|')[0].trim(),plc=t.match(/PLC\s*1[:/]\s*(\d+)/i),fbt=t.match(/FBT\s*(\d+)\s*:\s*(\d+)/i),pct=t.match(/FBT\s*(\d+)\s*%/i),port=(String(m.Tipe_Sambungan||'').match(/\|\s*Port\s*:\s*(\d+)/i)||[])[1];
      if(plc)types[t]=true;if(fbt){if(Number(fbt[1])+Number(fbt[2])!==100)throw new Error('Rasio FBT harus berjumlah 100%.');ratios[[Number(fbt[1]),Number(fbt[2])].sort(function(a,b){return a-b;}).join(':')]=true;var leg=(t.match(/Out\s*(\d+)\s*%/i)||[])[1]||port;legs[Number(leg)]=(legs[Number(leg)]||0)+1;}
      if(pct){var n=Number(pct[1]);ratios[[n,100-n].sort(function(a,b){return a-b;}).join(':')]=true;}
    });
    if(Object.keys(types).length>1)throw new Error('Beberapa PLC berbeda pada core yang sama memerlukan sambungan splitter yang jelas.');
    if(Object.keys(ratios).length>1)throw new Error('Rasio FBT pada sumber yang sama tidak cocok.');
    Object.keys(legs).forEach(function(l){if(legs[l]>1)throw new Error('Kaki FBT '+l+'% sudah dipakai lebih dari sekali.');});
  });
  return true;
}

// One physical cable, both ends. The saved matrix remains the only connection store.
function gisVeSourceMoveData(data,node,rows){
  var key=function(v){return String(v==null?'':v).trim().toUpperCase();},moves={},copy=Object.assign({},data,{matriks:JSON.parse(JSON.stringify(data.matriks||[]))});
  rows.forEach(function(r){if(!r._veSourceMove)return;var m=r._veSourceMove,k=key(m.cable);if(!m.cable||!Number.isInteger(Number(m.from))||!Number.isInteger(Number(m.to))||Number(m.from)===Number(m.to)||key(r.arahIn)!==k||Number(r.coreIn)!==Number(m.to))throw new Error('Draf pindah core tidak valid.');if(moves[k]&&(Number(moves[k].from)!==Number(m.from)||Number(moves[k].to)!==Number(m.to)))throw new Error('Satu kabel hanya dapat dipindah ke satu core per draf.');moves[k]={cable:m.cable,from:Number(m.from),to:Number(m.to)};});
  Object.keys(moves).forEach(function(k){var m=moves[k],c=(data.kabel||[]).find(function(c){return key(c.ID_Kabel)===k&&key(c.Ke_Node)===key(node);});if(!c||m.from<1||m.to<1||m.from>Number(c.Kapasitas_Core)||m.to>Number(c.Kapasitas_Core)||/PUTUS|RUSAK|GAMAS|NONAKTIF/i.test(c.Status_Jalur||''))throw new Error('Kabel pindah core tidak sesuai atau sedang rusak.');
    var upstream=copy.matriks.filter(function(r){return key(r.ID_Node)===key(c.Dari_Node)&&key(r.Arah_Out)===k;}),drivers=upstream.filter(function(r){return Number(r.Core_Out)===m.from;});
    if(drivers.length!==1||drivers[0].Status_Core!=='Aktif'||drivers[0].Kondisi_Core==='Rusak')throw new Error('Core lama tidak mempunyai satu sumber aktif yang sehat di '+c.Dari_Node+'.');
    if(upstream.some(function(r){return Number(r.Core_Out)===m.to;}))throw new Error('Core '+m.to+' sudah digunakan/dicadangkan di '+c.Dari_Node+'.');
    var original=(data.matriks||[]).filter(function(r){return key(r.ID_Node)===key(node)&&key(r.Arah_In)===k&&Number(r.Core_In)===m.from;});
    if(!original.length||rows.some(function(r){return key(r.arahIn)===k&&Number(r.coreIn)===m.from;}))throw new Error('Seluruh sambungan pada core lama harus ikut dipindahkan.');
    if((data.matriks||[]).some(function(r){return key(r.ID_Node)===key(node)&&key(r.Arah_In)===k&&Number(r.Core_In)===m.to;}))throw new Error('Core tujuan sudah digunakan di '+node+'.');
    var marked=rows.filter(function(r){return r._veSourceMove&&key(r._veSourceMove.cable)===k;});
    if(marked.length!==original.length)throw new Error('Pindahkan seluruh cabang FBT/PLC sekaligus; urungkan perubahan cabang lain terlebih dahulu.');
    drivers[0].Core_Out=String(m.to);m.upstream=c.Dari_Node;m.node=node;
  });
  copy.veSourceMoves=Object.keys(moves).map(function(k){return moves[k];});
  var outputMoves={};rows.forEach(function(r){if(!r._veOutputMove)return;var m=r._veOutputMove,k=key(m.cable);if(!m.cable||!Number.isInteger(Number(m.from))||!Number.isInteger(Number(m.to))||Number(m.from)===Number(m.to)||key(r.arahOut)!==k||Number(r.coreOut)!==Number(m.to)||outputMoves[k+'#'+Number(m.from)])throw new Error('Draf pindah core keluar tidak valid.');outputMoves[k+'#'+Number(m.from)]={cable:m.cable,from:Number(m.from),to:Number(m.to)};});
  Object.keys(outputMoves).forEach(function(k){var m=outputMoves[k],c=(data.kabel||[]).find(function(c){return key(c.ID_Kabel)===key(m.cable)&&key(c.Dari_Node)===key(node);});if(!c||m.from<1||m.to<1||m.from>Number(c.Kapasitas_Core)||m.to>Number(c.Kapasitas_Core)||/PUTUS|RUSAK|GAMAS|NONAKTIF/i.test(c.Status_Jalur||''))throw new Error('Kabel keluar tidak sesuai kapasitas atau sedang rusak.');
    var old=(data.matriks||[]).filter(function(r){return key(r.ID_Node)===key(node)&&key(r.Arah_Out)===key(c.ID_Kabel)&&Number(r.Core_Out)===m.from;});if(old.length!==1)throw new Error('Sambungan keluaran lama tidak tunggal.');
    if((data.matriks||[]).some(function(r){return (key(r.ID_Node)===key(node)&&key(r.Arah_Out)===key(c.ID_Kabel)&&Number(r.Core_Out)===m.to)||(key(r.ID_Node)===key(c.Ke_Node)&&key(r.Arah_In)===key(c.ID_Kabel)&&Number(r.Core_In)===m.to);}))throw new Error('Core tujuan sudah digunakan/dicadangkan pada salah satu ujung kabel.');
    if(rows.some(function(r){return key(r.arahOut)===key(c.ID_Kabel)&&Number(r.coreOut)===m.from;}))throw new Error('Core keluaran lama masih digunakan dalam draf.');
    copy.matriks.filter(function(r){return key(r.ID_Node)===key(c.Ke_Node)&&key(r.Arah_In)===key(c.ID_Kabel)&&Number(r.Core_In)===m.from;}).forEach(function(r){r.Core_In=String(m.to);});m.upstream=node;m.node=c.Ke_Node;
  });
  copy.veOutputMoves=Object.keys(outputMoves).map(function(k){return outputMoves[k];});return copy;
}
function gisVeRewireModule(data,node,rows,moduleId,source,paired){
  if(source.root||source.kind!=='input')throw new Error('Pilih core kabel masuk.');
  var cable=(data.kabel||[]).find(function(k){return gisVeKey(k.ID_Kabel)===gisVeKey(source.cable)&&gisVeKey(k.Ke_Node)===gisVeKey(node);});if(!cable||!Number.isInteger(Number(source.core))||Number(source.core)<1||Number(source.core)>Number(cable.Kapasitas_Core)||/PUTUS|RUSAK|GAMAS|NONAKTIF/i.test(cable.Status_Jalur||''))throw new Error('Core masuk tidak sesuai kapasitas atau kabel sedang rusak.');
  var model=gisVeModel(data,node,rows),m=model.modules.find(function(m){return m.id===moduleId;});if(!m)throw new Error('Modul tidak ditemukan.');if(m.parent)throw new Error('Ganti sumber melalui IN FBT agar cabang PLC ikut dipindahkan.');
  var next=JSON.parse(JSON.stringify(rows)),indexes=m.feedRows||m.rows,originalMove=rows[indexes[0]]._veSourceMove,oldCore=originalMove?originalMove.from:m.core;
  if(source.cable!==m.input&&originalMove)throw new Error('Urungkan pindah core sebelum mengganti kabel sumber.');
  var hasActive=indexes.some(function(i){return rows[i].status==='Aktif';}),live=!!gisVeDriver(data,node,source),needsPair=!live&&hasActive;
  if(needsPair&&source.cable!==m.input)throw new Error('Sumber baru belum aktif. Gunakan pengalihan kabel/PON untuk jalur yang berbeda.');
  if(needsPair&&!paired){var e=new Error('Core baru belum diteruskan oleh hulu. Pindahkan kedua ujung kabel bersama.');e.needsPair=true;throw e;}
  indexes.forEach(function(i){next[i].arahIn=source.cable;next[i].coreIn=String(source.core);delete next[i]._veSourceMove;if(needsPair&&Number(source.core)!==Number(oldCore))next[i]._veSourceMove={cable:source.cable,from:Number(oldCore),to:Number(source.core)};});
  var effective=gisVeSourceMoveData(data,node,next);gisVeCheck(effective,node,rows,next);return next;
}
function gisVeRoute(data,node,rows,source,target){
  if(source.kind!=='moduleOut')return {rows:gisVeConnect(gisVeSourceMoveData(data,node,rows),node,rows,source,target,'splice')};
  var model=gisVeModel(data,node,rows),module=model.modules.find(function(m){return m.id===source.module;}),index=source.row,r=rows[index];if(!module)throw new Error('Splitter tidak ditemukan.');
  var occupied=rows.findIndex(function(m,i){return i!==index&&m.arahOut===target.cable&&Number(m.coreOut)===Number(target.core);});
  if(occupied>=0){
    var old=rows[occupied],oldModule=model.modules.find(function(m){return m.rows.indexOf(occupied)>=0;}),c=(data.kabel||[]).find(function(c){return c.ID_Kabel===target.cable;}),customer=c&&(data.nodes||[]).find(function(n){return n.ID_Node===c.Ke_Node;});
    if(!module.plc||!oldModule||oldModule.id!==module.id||!customer||!/ONT|CPE/i.test(customer.Jenis_Node||''))throw new Error('Core tujuan sudah digunakan/dicadangkan. Pilih core kosong.');
    if(!r||r.arahOut!=='Dropcore Pelanggan (ONT)'||r.status!=='Idle'||r.kondisi==='Rusak')throw new Error('Port tujuan belum kosong atau sedang rusak.');
    var next=JSON.parse(JSON.stringify(rows));Object.assign(next[index],{arahOut:old.arahOut,coreOut:old.coreOut,status:old.status,keterangan:old.keterangan,modeRedaman:old.modeRedaman,redamanUkur:old.redamanUkur,redaman:old.redaman});if(old._veOutputMove)next[index]._veOutputMove=JSON.parse(JSON.stringify(old._veOutputMove));
    next[occupied].arahOut='Dropcore Pelanggan (ONT)';next[occupied].coreOut='1';next[occupied].status='Idle';next[occupied].keterangan='Port ODP '+gisVePort(old)+' (Kosong)';next[occupied].modeRedaman='Otomatis';next[occupied].redamanUkur='';delete next[occupied]._veOutputMove;
    gisVeCheck(gisVeSourceMoveData(data,node,next),node,rows,next);return {rows:next,confirm:true,title:'Pindahkan port pelanggan?',text:(customer.Nama_Lokasi||customer.ID_Node)+': Port '+gisVePort(old)+' → Port '+source.port+'. Kabel pelanggan dan identitas ONT tetap; port lama kembali kosong.'};
  }
  if(r&&r.arahOut&&r.arahOut!=='Dropcore Pelanggan (ONT)'&&(r.arahOut!==target.cable||Number(r.coreOut)!==Number(target.core))){
    if(r.arahOut!==target.cable)throw new Error('Untuk mengganti kabel fisik, gunakan Ganti kabel / perangkat. Pengalihan core memakai kabel yang sama.');if(r.kondisi==='Rusak')throw new Error('Port splitter sedang rusak.');
    var next=JSON.parse(JSON.stringify(rows)),oldMove=r._veOutputMove,from=oldMove?oldMove.from:Number(r.coreOut);next[index].coreOut=String(target.core);delete next[index]._veOutputMove;if(Number(target.core)!==Number(from))next[index]._veOutputMove={cable:target.cable,from:Number(from),to:Number(target.core)};
    var effective=gisVeSourceMoveData(data,node,next);gisVeCheck(effective,node,rows,next);return {rows:next,confirm:true,title:'Pindahkan core keluaran?',text:target.cable+': Core '+r.coreOut+' → Core '+target.core+'. Masukan perangkat di ujung kabel ikut dipindahkan; keluaran berikutnya, splitter, dan port pelanggan tetap.'};
  }
  return {rows:gisVeConnect(gisVeSourceMoveData(data,node,rows),node,rows,source,target,'splice')};
}
function gisVeMoveCustomerPort(data,node,rows,index,port){var old=rows[index],module=gisVeModel(data,node,rows).modules.find(function(m){return m.plc&&m.rows.indexOf(index)>=0;}),source=module&&module.ports.find(function(p){return Number(p.port)===Number(port);});if(!old||!source||Number(port)===gisVePort(old))throw new Error('Pilih port pelanggan kosong yang berbeda.');return gisVeRoute(data,node,rows,source,{kind:'output',cable:old.arahOut,core:old.coreOut});}
function gisVeFiberLabel(core){var n=Number(core),names=['Biru','Oranye','Hijau','Coklat','Abu-abu','Putih','Merah','Hitam','Kuning','Ungu','Pink','Toska'],tube=Math.ceil(n/12);return {tube:tube,tubeColor:names[(tube-1)%12],fiberColor:names[(n-1)%12],label:'Core '+n+' · T'+tube+' '+names[(tube-1)%12],title:'Tube '+tube+' '+names[(tube-1)%12]+' · Core '+n+' '+names[(n-1)%12]+' · 12 core per tube (sesuai konvensi matriks)'};}

function gisVeCloneState_(st){var c={};Object.keys(GIS_SCHEMA).forEach(function(k){c[k]=JSON.parse(JSON.stringify(st[k]));});return c;}
function gisVeConnection_(m){var power=gisRoot_(m)?(gisDb_(m.Tx_Sumber_dBm)===null?gisDb_(m.Redaman_dBm):gisDb_(m.Tx_Sumber_dBm)):'';return JSON.stringify([gisKey_(m.ID_Node),gisKey_(m.Arah_In),Number(m.Core_In),gisKey_(gisType_(m)),Number(gisPort_(m)),gisKey_(m.Arah_Out),Number(m.Core_Out),gisKey_(m.Status_Core),gisKey_(m.Kondisi_Core)||'BAIK',power]);}
function gisVePlan_(st,p){
  if(!p||!p.idNode||!Array.isArray(p.barisMatriks)||p.barisMatriks.length>4096)throw new Error('Rencana editor tidak valid.');

  var base=gisVeCloneState_(st);gisRecalculate_(base);p=Object.assign({},p,{barisMatriks:gisMatrixAutoPairV1(base,p.idNode,p.barisMatriks)});var sim=gisVeSourceMoveData(gisVeCloneState_(base),p.idNode,p.barisMatriks),sourceMoves=sim.veSourceMoves.concat(sim.veOutputMoves);
  gisApplyMatrixPayload_(sim,p,true);
  var old=base.matriks.filter(function(m){return gisKey_(m.ID_Node)===gisKey_(p.idNode);}),fresh=sim.matriks.filter(function(m){return gisKey_(m.ID_Node)===gisKey_(p.idNode);});
  gisVeTopologyV1(sim,p.idNode,fresh);
  sourceMoves.forEach(function(move){var oldUp=base.matriks.filter(function(m){return gisKey_(m.ID_Node)===gisKey_(move.upstream);}),newUp=sim.matriks.filter(function(m){return gisKey_(m.ID_Node)===gisKey_(move.upstream);});gisVeTopologyV1(sim,move.upstream,newUp);gisCheckMatrixLinksV1(sim,move.upstream,oldUp,newUp,true);var oldDown=base.matriks.filter(function(m){return gisKey_(m.ID_Node)===gisKey_(move.node);}),newDown=sim.matriks.filter(function(m){return gisKey_(m.ID_Node)===gisKey_(move.node);});gisVeTopologyV1(sim,move.node,newDown);gisCheckMatrixLinksV1(sim,move.node,oldDown,newDown,true);});
  // Strictly validate splitter ports even where there is no active optical source yet.
  fresh.forEach(function(m){var plc=gisType_(m).match(/PLC\s*1[:/](\d+)/i);if(plc&&Number(gisPort_(m))>Number(plc[1]))throw new Error('Port PLC melebihi kapasitas.');});
  var before=base.matriks.map(gisVeConnection_),after=sim.matriks.map(gisVeConnection_),changedOld=base.matriks.filter(function(m){return after.indexOf(gisVeConnection_(m))<0;}),changedNew=sim.matriks.filter(function(m){return before.indexOf(gisVeConnection_(m))<0;});
  var affected=new Set(),queue=[];
  function downstream(m){var k=gisFind_(sim.kabel,'ID_Kabel',m.Arah_Out);if(k)queue.push({node:k.Ke_Node,cable:k.ID_Kabel,core:String(m.Core_Out)});}
  changedOld.concat(changedNew).forEach(downstream);
  var seen={},invalidate=new Set(changedNew);while(queue.length){var e=queue.shift(),k=e.node+'#'+e.cable+'#'+e.core;if(seen[k])continue;seen[k]=true;affected.add(e.node);sim.matriks.filter(function(m){return gisKey_(m.ID_Node)===gisKey_(e.node)&&gisKey_(m.Arah_In)===gisKey_(e.cable)&&Number(m.Core_In)===Number(e.core);}).forEach(function(m){invalidate.add(m);downstream(m);});}
  var measured=0;invalidate.forEach(function(m){if(m.Mode_Redaman==='Ukur'){measured++;m.Mode_Redaman='Otomatis';m.Redaman_Ukur_dBm='';}});
  gisRecalculate_(sim);
  // Allocated rows require a usable source; planned dark fibers may report a missing source.
  fresh.concat(changedNew).forEach(function(m){if(gisAllocated_(m)&&m.Kondisi_Core!=='Rusak'&&m.Status_Sinkronisasi!=='Terhubung')throw new Error('Sambungan aktif belum valid: '+m.Arah_In+' Core '+m.Core_In+' — '+m.Status_Sinkronisasi);});
  var summary={mode:'matriks-visual',alasan:gisText_(p.alasan)||'Perubahan pemetaan core pada '+p.idNode,nodeDilepas:'',kabelLama:[],kabelBaru:'',node:p.idNode,pindahCore:sourceMoves,barisSebelum:old.length,barisSesudah:fresh.length,diubah:changedNew.length,dilepas:changedOld.length,hilir:Array.from(affected).sort(),pengukuranDilepas:measured,rencana:fresh.filter(function(m){return !gisAllocated_(m);}).length,warnings:sim.warnings||[],perubahan:changedNew.slice(0,100).map(function(m){return {node:m.ID_Node,masuk:m.Arah_In,coreIn:m.Core_In,tipe:m.Tipe_Sambungan,keluar:m.Arah_Out,coreOut:m.Core_Out,status:m.Status_Core};})};
  if(!changedOld.length&&!changedNew.length)throw new Error('Belum ada perubahan sambungan.');
  return {future:sim.matriks,summary:summary};
}
// RPC object-property enumeration may differ between separate Apps Script calls.
// Sort object keys recursively; preserve array order and every bound value.
function gisVeStableValue_(value){if(value===null||typeof value!=='object')return value;if(value instanceof Date)return value.toISOString();if(Array.isArray(value))return value.map(gisVeStableValue_);var out=Object.create(null);Object.keys(value).sort().forEach(function(k){out[k]=gisVeStableValue_(value[k]);});return out;}
function gisVeToken_(revision,p,plan){return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(gisVeStableValue_([revision,p.idNode,p.barisMatriks,p.alasan,plan.summary,plan.future.map(gisReplacementClean_)]))));}
function pratinjauMatriksVisualGIS_(p){
  if(!p||!p.revision)throw new Error('Muat ulang data jaringan sebelum membuat pratinjau.');
  var lock=LockService.getScriptLock();lock.waitLock(30000);try{var st=gisLoad_(SpreadsheetApp.openById(ID_SPREADSHEET_GIS));gisCheckRevision_(st,{revision:p.revision});var plan=gisVePlan_(st,p);return {token:gisVeToken_(gisRevision_(st),p,plan),ringkasan:plan.summary};}finally{lock.releaseLock();}
}
function simpanMatriksVisualGIS_(p,actor){
  if(!actor)throw new Error('Sesi petugas diperlukan.');if(!p||!p.revision||!p.previewToken||p.konfirmasi!==true)throw new Error('Periksa pratinjau sebelum menyimpan.');
  var operation='VIS-'+Utilities.getUuid(),summary;
  var message=gisTransaction_('Editor core '+gisText_(p.idNode),p,function(st){var plan=gisVePlan_(st,p);summary=plan.summary;if(gisVeToken_(gisRevision_(st),p,plan)!==p.previewToken)throw new Error('Pratinjau sudah berubah. Periksa ulang.');
    st.replacementArchive={id:operation,waktu:new Date().toISOString(),petugas:actor,summary:summary,data:{jenis:'matriks-visual',ringkasan:summary,matriksSebelum:st.matriks.map(gisReplacementClean_),matriksSesudah:plan.future.map(gisReplacementClean_)}};st.matriks=plan.future;
  },true);return {idOperasi:operation,message:message,ringkasan:summary};
}

// Infer only a unique relocation of an existing connection on the same cable.
// PON identity always follows the actual upstream driver, never the fiber number.
function gisMatrixAutoPairV1(data,node,rows){
  var key=function(v){return String(v==null?'':v).trim().toUpperCase();};
  var next=JSON.parse(JSON.stringify(rows)),old=(data.matriks||[]).filter(function(m){return key(m.ID_Node)===key(node);});
  function anchor(r){return JSON.stringify([key(r.tipe),key(r.arahOut),Number(r.coreOut),key(r.status),key(r.kondisi||'Baik')]);}
  function payload(m){return {arahIn:m.Arah_In,coreIn:m.Core_In,tipe:m.Tipe_Sambungan,arahOut:m.Arah_Out,coreOut:m.Core_Out,status:m.Status_Core,kondisi:m.Kondisi_Core||'Baik'};}
  var groups={};old.forEach(function(m){var k=key(m.Arah_In)+'#'+Number(m.Core_In);(groups[k]||(groups[k]=[])).push(m);});
  Object.keys(groups).forEach(function(k){
    var group=groups[k],first=group[0],cable=(data.kabel||[]).find(function(c){return key(c.ID_Kabel)===key(first.Arah_In)&&key(c.Ke_Node)===key(node);});
    if(!cable||next.some(function(r){return key(r.arahIn)===key(first.Arah_In)&&Number(r.coreIn)===Number(first.Core_In);}))return;
    var signatures=group.map(function(m){return anchor(payload(m));}).sort().join('\n');
    var targets={};next.forEach(function(r){if(key(r.arahIn)===key(first.Arah_In)){var c=String(Number(r.coreIn));(targets[c]||(targets[c]=[])).push(r);}});
    var candidates=Object.keys(targets).filter(function(c){return targets[c].length===group.length&&targets[c].map(anchor).sort().join('\n')===signatures;});
    if(candidates.length!==1)return;
    var to=Number(candidates[0]),drivers=(data.matriks||[]).filter(function(m){return key(m.ID_Node)===key(cable.Dari_Node)&&key(m.Arah_Out)===key(cable.ID_Kabel)&&Number(m.Core_Out)===to&&key(m.Status_Core)==='AKTIF';});
    // An already supplied destination is an explicit choice of that source.
    if(drivers.length===1)return;
    targets[candidates[0]].forEach(function(r){if(!r._veSourceMove)r._veSourceMove={cable:cable.ID_Kabel,from:Number(first.Core_In),to:to};});
  });
  next.forEach(function(r){
    if(r._veOutputMove)return;
    var cable=(data.kabel||[]).find(function(c){return key(c.ID_Kabel)===key(r.arahOut)&&key(c.Dari_Node)===key(node);});if(!cable)return;
    var matches=old.filter(function(m){return key(m.Arah_In)===key(r.arahIn)&&Number(m.Core_In)===Number(r.coreIn)&&key(m.Tipe_Sambungan)===key(r.tipe)&&key(m.Arah_Out)===key(r.arahOut)&&key(m.Status_Core)===key(r.status)&&key(m.Kondisi_Core||'Baik')===key(r.kondisi||'Baik');});
    if(matches.length===1&&Number(matches[0].Core_Out)!==Number(r.coreOut))r._veOutputMove={cable:cable.ID_Kabel,from:Number(matches[0].Core_Out),to:Number(r.coreOut)};
  });
  return next;
}

// Fixed 1:1 termination for root OTBs. PON numbers remain freely patchable.
function gisOtbFixedCheckV1(oldRows,newRows){
  function val(r,a,b){return String(r[a]===undefined?r[b]||'':r[a]).trim();}
  function sig(r){return ['arahIn','coreIn','tipe','arahOut','coreOut'].map(function(k,i){return val(r,k,['Arah_In','Core_In','Tipe_Sambungan','Arah_Out','Core_Out'][i]).toUpperCase();}).join('\u0001');}
  newRows.forEach(function(r){var input=val(r,'arahIn','Arah_In'),type=val(r,'tipe','Tipe_Sambungan'),port=Number((type.match(/\|\s*Port\s*:\s*(\d+)/i)||[])[1]),core=Number(val(r,'coreOut','Core_Out'));if(!/^OLT\s+RAK/i.test(input)||!/OTB/i.test(type)||!port||port===core)return;if(oldRows.some(function(old){return sig(old)===sig(r);}))return;throw new Error('Terminasi OTB tetap: Port '+port+' harus ke Core '+port+'. Pilih port OTB tujuan patchcord PON; jangan mengubah core di sisi kabel.');});
}
