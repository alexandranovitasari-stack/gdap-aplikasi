import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createGisDomain} from '../functions/_shared/domain/gis.mjs';
const base=()=>({nodes:[{ID_Node:'POP-1',Jenis_Node:'DATA CENTER / POP',Koordinat_GPS:'-7.5,112.7',Penempatan_Aset:''},{ID_Node:'ODP-1',Jenis_Node:'ODP',Koordinat_GPS:'-7.51,112.71',Penempatan_Aset:'',Kapasitas_Port:8}],kabel:[{ID_Kabel:'FO-1',Dari_Node:'POP-1',Ke_Node:'ODP-1',Kapasitas_Core:24,Panjang_Kabel_M:100,Jalur_Koordinat:'[[-7.5,112.7],[-7.51,112.71]]'}],slots:[],matriks:[]});
const context=snapshot=>({snapshot,revision:'source-revision',areas:[],sequences:{}});
test('real source geometry and all asset IDs survive production graph recalculation',async()=>{
 const source=JSON.parse(await fs.readFile(new URL('../exports/source-20261121/gis-projection.json',import.meta.url),'utf8'));
 const original=JSON.stringify(source);const response=createGisDomain(context(source)).execute('getInfrastrukturGIS');
 assert.equal(JSON.stringify(source),original);assert.equal(response.mutation,null);
 assert.deepEqual(response.result.nodes.map(r=>[r.ID_Node,r.Koordinat_GPS]),source.nodes.map(r=>[r.ID_Node,r.Koordinat_GPS]));
 assert.deepEqual(response.result.kabel.map(r=>[r.ID_Kabel,r.Jalur_Koordinat]),source.kabel.map(r=>[r.ID_Kabel,r.Jalur_Koordinat]));
});
test('stale revisions prevent mutation planning',()=>{
 const domain=createGisDomain(context(base()));assert.throws(()=>domain.execute('updateDataNode',{id:'ODP-1',geserPosisi:true,gps:'-7.52,112.72',revision:'stale'},'admin'),/berubah/);
});
test('moving a node produces a separate candidate and preserves the original',()=>{
 const snapshot=base(),before=JSON.stringify(snapshot);const plan=createGisDomain(context(snapshot)).execute('updateDataNode',{id:'ODP-1',geserPosisi:true,gps:'-7.52,112.72',revision:'source-revision'},'admin');
 assert.equal(JSON.stringify(snapshot),before);assert.equal(plan.mutation.nodes[1].Koordinat_GPS,'-7.52, 112.72');assert.ok(plan.mutation.kabel[0].Jalur_Koordinat.includes('112.72'));
});
test('unknown function names cannot invoke host or maintenance methods',()=>{
 const domain=createGisDomain(context(base()));assert.throws(()=>domain.execute('tesIzinDrive'),/Unsupported/);assert.throws(()=>domain.execute('__proto__'),/Unsupported/);
});
test('deletion requires explicit confirmation and releases connected records',()=>{
 const snapshot=base();assert.throws(()=>createGisDomain(context(snapshot)).execute('hapusDataNode',{id:'ODP-1',revision:'source-revision'},'admin'),/konfirmasi/);
 const result=createGisDomain(context(snapshot)).execute('hapusDataNode',{id:'ODP-1',revision:'source-revision',lepasKoneksi:true},'admin');assert.equal(result.mutation.nodes.length,1);assert.equal(result.mutation.kabel.length,0);
});
test('area planning preserves the network and validates duplicates and stale edits',()=>{
 const snapshot=base(),ctx={...context(snapshot),areas:[{kode:'JBN15',nama:'Jabon',status:'Aktif'}]},before=JSON.stringify(ctx);
 const domain=createGisDomain(ctx),area=domain.execute('getAreaGIS').result;
 assert.throws(()=>domain.planArea('tambahAreaGIS',{kode:'JBN15',nama:'Other'},'admin'),/digunakan/);
 assert.throws(()=>domain.planArea('tambahAreaGIS',{kode:'NEW15',nama:' JABON '},'admin'),/terdaftar/);
 assert.throws(()=>domain.planArea('updateAreaGIS',{kode:'JBN15',nama:'Jabon',status:'Nonaktif',revision:'stale'},'admin'),/berubah/);
 const planned=domain.planArea('updateAreaGIS',{kode:'JBN15',nama:'Jabon Baru',status:'Nonaktif',revision:area.revision},'admin');assert.deepEqual(planned.slice(0,3),['JBN15','Jabon Baru','Nonaktif']);assert.equal(JSON.stringify(ctx),before);
});
test('guided capture plans atomically and recognizes retries from its persistent archive',()=>{
 const ctx=context(base()),request={requestId:'a'.repeat(32),revision:'source-revision',kind:'ODP',name:'Migration guided fixture',gps:'-7.52,112.72',splitter:'8',physical:'Normal',note:'Fixture only'};
 const preview=createGisDomain(ctx).execute('pratinjauCatatJaringan',request,'fixture');assert.equal(preview.mutation,null);assert.match(preview.result.node,/^ODP-CAT-/);
 const saved=createGisDomain(ctx).execute('simpanCatatJaringan',request,'fixture');assert.equal(saved.mutation.nodes.length,3);assert.equal(ctx.snapshot.nodes.length,2);assert.equal(saved.archive.id,'CAT-'+request.requestId);
 const archive=saved.archive,headers=['ID_Operasi','Waktu','Petugas','Mode','Alasan','Node_Dilepas','Kabel_Lama','Kabel_Baru','Bagian','Total_Bagian','Data_Arsip_JSON'];
 const retry={...ctx,revision:'new-revision',snapshot:saved.mutation,tables:{GIS_Riwayat_Penggantian:{headers,rows:[[archive.id,archive.waktu,archive.petugas,archive.summary.mode,archive.summary.alasan,'','[]','',1,1,JSON.stringify(archive.data)]]}}};
 const repeated=createGisDomain(retry).execute('simpanCatatJaringan',request,'fixture');assert.equal(repeated.mutation,null);assert.match(repeated.result.message,/Tidak dibuat ganda/);
 const status=createGisDomain(retry).execute('statusCatatJaringan',request,'fixture');assert.equal(status.result.tersimpan,true);
 assert.throws(()=>createGisDomain(retry).execute('simpanCatatJaringan',{...request,name:'Changed'},'fixture'),/isian berbeda/);
 assert.throws(()=>createGisDomain(retry).execute('statusCatatJaringan',request,'other'),/Identitas operasi/);
 assert.equal(createGisDomain(retry).execute('getRiwayatPenggantianGIS').result[0].id,archive.id);
});
