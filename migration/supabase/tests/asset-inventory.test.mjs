import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {createGisDomain} from '../functions/_shared/domain/gis.mjs';
const source=await fs.readFile(new URL('../app-source/JS_GIS_InventoryViews.html',import.meta.url),'utf8');
const model=vm.createContext({});
vm.runInContext(source.slice(source.indexOf('// Read-only'),source.indexOf('(function installOptical')),model);
const plain=v=>JSON.parse(JSON.stringify(v));
const sample={nodes:[{ID_Node:'RTR-10',Jenis_Node:'ROUTER',Nama_Lokasi:'Router kantor',Kode_Area:'JBN',Status_Fisik:'Normal',Merk_Perangkat:'MikroTik',Spesifikasi_Perangkat:JSON.stringify({fields:{model:'CCR2004',serial:'SN-AX12',keluargaOs:'RouterOS 7',versiFirmware:'7.20',alamatManajemen:'192.168.10.1'}})},{ID_Node:'ODP-2',Jenis_Node:'ODP',Kode_Area:'PRN',Status_Fisik:'Rusak',Spesifikasi_Perangkat:'broken-json'}],kabel:[{ID_Kabel:'FO-1',Nama_Kabel:'Jalur utama',Kode_Area:'JBN',Kapasitas_Core:24,Dari_Node:'RTR-10',Ke_Node:'ODP-2',Status_Jalur:'Normal'}]};
test('inventory projects legacy nodes and cables without modifying source records',()=>{
 const data=structuredClone(sample);data.nodes.push({ID_Node:'RTR-1',Jenis_Node:'ROUTER',Spesifikasi_Perangkat:'[]'});const before=JSON.stringify(data);
 const result=plain(model.gisInventoryRows(data));assert.deepEqual(result.map(r=>r.id),['FO-1','ODP-2','RTR-1','RTR-10']);assert.equal(result[1].model,'');assert.equal(result[3].brand,'MikroTik');assert.equal(JSON.stringify(data),before);
});
test('inventory combines type, area and condition with case-insensitive multiword metadata searches',()=>{
 const rows=model.gisInventoryRows(sample);
 assert.deepEqual(plain(model.gisInventoryFilter(rows,{query:'mikrotik AX12',kind:'ROUTER',area:'jbn',status:'normal'})).map(r=>r.id),['RTR-10']);
 assert.equal(model.gisInventoryFilter(rows,{query:'192.168.10.1'}).length,1);
 assert.equal(model.gisInventoryFilter(rows,{query:'7.20 CCR2004'}).length,1);
 assert.equal(model.gisInventoryFilter(rows,{query:'RTR-10 ODP-2',kind:'KABEL'}).length,1);
 assert.equal(model.gisInventoryFilter(rows,{query:'AX12',area:'PRN'}).length,0);
});
const state=()=>({nodes:[],kabel:[],slots:[],matriks:[]});
function save(fields,kind='ROUTER',snapshot=state()){
 const payload={id:'RTR-TEST',jenis:kind,namaLokasi:'UJI inventaris',gps:'-7.5,112.7',kapasitas:8,status:'Normal',revision:'rev',deviceSpec:{version:1,jenis:kind,fields}};
 if(kind==='OLT')payload.slotData=[{rak:1,slot:1,tipe:'ZTE / uji',kapasitas:8}];
 return createGisDomain({snapshot,revision:'rev',areas:[],sequences:{}}).execute('simpanDataNode',payload,'tester');
}
test('RouterOS 6 and 7 metadata round-trips through domain without network I/O or geometry changes',()=>{
 for(const major of ['6','7']){const snapshot=state(),before=JSON.stringify(snapshot),saved=save({merek:'MikroTik',model:'CCR2004',serial:'UNIQUE-'+major,kapasitas:8,keluargaOs:'RouterOS '+major,versiFirmware:major+'.49.1',alamatManajemen:'192.168.10.1'},'ROUTER',snapshot);const node=saved.mutation.nodes[0],fields=JSON.parse(node.Spesifikasi_Perangkat).fields;assert.equal(fields.keluargaOs,'RouterOS '+major);assert.equal(fields.alamatManajemen,'192.168.10.1');assert.equal(node.Koordinat_GPS,'-7.5, 112.7');assert.equal(JSON.stringify(snapshot),before);}
});
test('management address rejects URLs, credentials, ports, invalid IPv4 and malformed hostname',()=>{
 for(const host of ['https://router.local/','user:pass@router.local','router.local:8728','999.1.1.1','1.2.3','a..local','-router.local','router_.local'])assert.throws(()=>save({kapasitas:8,alamatManajemen:host}),/IPv4 atau hostname/);
 for(const host of ['router-pop-1','router.jabon.local','10.0.0.1'])assert.equal(JSON.parse(save({kapasitas:8,alamatManajemen:host}).mutation.nodes[0].Spesifikasi_Perangkat).fields.alamatManajemen,host);
 assert.throws(()=>save({kapasitas:8,keluargaOs:'RouterOS 6',versiFirmware:'7.20'}),/tidak sesuai/);
 assert.doesNotThrow(()=>save({kapasitas:8}));
});
test('ODC and ODP support serial numbers while retaining physical capacity separately from splitter',()=>{
 for(const kind of ['ODC','ODP']){const node=save({kapasitas:16,serial:'PASSIVE-'+kind,splitter:'PLC 1:8'},kind).mutation.nodes[0];assert.equal(node.Kapasitas_Port,16);assert.equal(JSON.parse(node.Spesifikasi_Perangkat).fields.serial,'PASSIVE-'+kind);assert.equal(node.Topologi_Splitter,'PLC 1:8');}
});
test('OLT brand, firmware and management inventory preserve documented PON slots',()=>{
 for(const brand of ['ZTE','HSGQ']){const plan=save({merek:brand,model:'Model uji',serial:'OLT-'+brand,versiFirmware:'V1.2-test',alamatManajemen:'olt.jabon.local'},'OLT');assert.equal(plan.mutation.slots.length,8);assert.equal(JSON.parse(plan.mutation.nodes[0].Spesifikasi_Perangkat).fields.merek,brand);}
});
test('editing an existing router retains identity, placement and connected cable geometry',()=>{
 const snapshot=structuredClone(sample);snapshot.slots=[];snapshot.matriks=[];snapshot.nodes[0].UID_Aset='fixed-router-uid';snapshot.nodes[0].Koordinat_GPS='-7.5,112.7';snapshot.nodes[0].Kapasitas_Port=8;snapshot.nodes[1].Koordinat_GPS='-7.51,112.71';snapshot.nodes[1].Kapasitas_Port=16;snapshot.kabel[0].Jalur_Koordinat='[[-7.5,112.7],[-7.51,112.71]]';snapshot.kabel[0].Panjang_Kabel_M=1566;
 const before=JSON.stringify(snapshot),plan=createGisDomain({snapshot,revision:'rev',areas:[],sequences:{}}).execute('updateDataNode',{id:'RTR-10',jenis:'ROUTER',namaLokasi:'Router kantor',gps:'-7.5,112.7',kapasitas:8,status:'Normal',revision:'rev',deviceSpec:{version:1,jenis:'ROUTER',fields:{kapasitas:8,merek:'MikroTik',keluargaOs:'RouterOS 7',versiFirmware:'7.20',alamatManajemen:'router.local'}}},'tester');
 const baseline=createGisDomain({snapshot,revision:'rev',areas:[],sequences:{}}).execute('getInfrastrukturGIS').result;
 assert.equal(plan.mutation.nodes[0].ID_Node,'RTR-10');assert.equal(plan.mutation.nodes[0].UID_Aset,'fixed-router-uid');assert.equal(plan.mutation.kabel[0].Jalur_Koordinat,snapshot.kabel[0].Jalur_Koordinat);assert.equal(plan.mutation.kabel[0].Panjang_Kabel_M,baseline.kabel[0].Panjang_Kabel_M);assert.equal(JSON.stringify(snapshot),before);
});
test('frontend and backend device schemas stay identical after adding inventory fields',async()=>{
 const backend=await fs.readFile(new URL('../app-source/GS_GIS.gs',import.meta.url),'utf8'),frontend=await fs.readFile(new URL('../app-source/JS_ODC_NodeKabel.html',import.meta.url),'utf8');
 const extract=text=>text.slice(text.indexOf('var GIS_DEVICE_SPECS ='),text.indexOf('})();',text.indexOf('var GIS_DEVICE_SPECS ='))+5).replaceAll('\r\n','\n');assert.equal(extract(frontend),extract(backend));
});
