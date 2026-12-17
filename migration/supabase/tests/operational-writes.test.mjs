import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';
import {createOperationalWrites} from '../functions/_shared/domain/operational-writes.mjs';
import {createOperationalReads} from '../functions/_shared/domain/operational-reads.mjs';
import {createHash} from 'node:crypto';
const directory=new URL('../exports/source-20261121/',import.meta.url),manifest=JSON.parse(await fs.readFile(new URL('manifest.json',directory),'utf8'));
const formats=JSON.parse(await fs.readFile(new URL('number-formats.json',directory),'utf8')),tables={};
for(const entry of manifest.sheets.filter(s=>!s.historical)){const sheet=JSON.parse(await fs.readFile(new URL(entry.file,directory),'utf8'));tables[entry.name]={values:sheet.values,formats:formats[entry.name],revision:'11111111-1111-4111-8111-111111111111'};}
tables.Users.values=tables.Users.values.map((row,i)=>i===0?row:row.map((value,col)=>col===1?'':value));
for(const row of tables.Data_Settings.values){if(row[0]==='token_telegram')row[1]='12345:TEST_ONLY';if(['chatid_noc','chatid_teknisi'].includes(row[0]))row[1]='-1001';}
const rolePolicy=JSON.parse(await fs.readFile(new URL('role-policy-mapped.json',directory),'utf8'));
const context={tables,rolePolicy,actor:{username:'migration-admin-fixture',nama:'Migration Admin Fixture',role:'Administrator',salesUtama:false},permissions:rolePolicy.roles.Administrator};
const form={pelanggan:'Migration fixture',wa:'0000000000',alamat:'Fixture address',koordinat:'',odp:'',paket:'Fixture',masalah:'Fixture',jadwal:'',keterangan:'Fixture only',assignTo:'',kuota:1};
test('throwing to marketplace requires quota, clears assignment, and preserves report evidence',()=>{
 const ctx=structuredClone(context),headers=ctx.tables.WorkOrders.values[0];let q=headers.indexOf('Kuota_Teknisi');if(q<0){q=headers.length;headers.push('Kuota_Teknisi');}
 const row=Array(headers.length).fill('');row[0]='WO-QUOTA-TEST';row[headers.indexOf('Status_Pengerjaan')]='Pending';row[headers.indexOf('Nama_Teknisi')]='Previous worker';row[headers.indexOf('Catatan_Laporan')]='Keep report';row[q]=1;ctx.tables.WorkOrders.values.push(row);
 for(const value of [undefined,null,'',0,-1,1.5,21,true,{},'bad'])assert.throws(()=>createOperationalWrites(ctx).execute('eksekusiLemparBursa',[row[0],value]),/Kuota/);
 const plan=createOperationalWrites(ctx).execute('eksekusiLemparBursa',[row[0],3]),saved=plan.changes.WorkOrders.rows.find(r=>r[0]===row[0]);
 assert.equal(saved[q],3);assert.equal(saved[headers.indexOf('Nama_Teknisi')],'');assert.equal(saved[headers.indexOf('Status_Pengerjaan')],'Darurat');assert.equal(saved[headers.indexOf('Catatan_Laporan')],'Keep report');assert.equal(plan.notifications.length,0);
 row[headers.indexOf('Status_Pengerjaan')]='Selesai';assert.throws(()=>createOperationalWrites(ctx).execute('eksekusiLemparBursa',[row[0],2]),/ditutup/);
});

test('admin project reads retain reported participants independently from assigned team',()=>{
 const ctx=structuredClone(context),sheet=ctx.tables.WO_Proyek.values,header=sheet[0];
 let participantIndex=header.indexOf('Tim_Pelaksana');if(participantIndex<0){participantIndex=header.length;header.push('Tim_Pelaksana');}
 const row=Array(header.length).fill('');row[0]='PRJ-REVIEW-FIXTURE';row[1]='27/11/2026';row[2]='Synthetic review';row[7]='Assigned team';row[10]='Pending';row[13]='-7.5,112.7';row[participantIndex]='Reported participants';sheet.push(row);
 const detail=createOperationalReads(ctx).execute('getWorkOrderDetail',[row[0]]);
 assert.equal(detail.Nama_Teknisi,'Assigned team');assert.equal(detail.Tim_Pelaksana,'Reported participants');assert.equal(detail.Koordinat_Aktual,'-7.5,112.7');
 const old=structuredClone(ctx);old.tables.WO_Proyek.values[0].splice(participantIndex,1);old.tables.WO_Proyek.values.at(-1).splice(participantIndex,1);
 assert.equal(createOperationalReads(old).execute('getWorkOrderDetail',[row[0]]).Tim_Pelaksana,'');
});
test('ticket creation changes only a candidate and does not prepare external notifications',()=>{
 const before=JSON.stringify(context.tables);const plan=createOperationalWrites(context).execute('createTicket',[form]);
 assert.equal(JSON.stringify(context.tables),before);assert.equal(plan.changes.WorkOrders.rows.at(-1)[2],form.pelanggan);assert.equal(plan.changes.Users,undefined);
 assert.equal(plan.notifications.length,0);
});
test('overtime decisions require the exact pending row version instead of a bare spreadsheet position',()=>{
 const ctx=structuredClone(context),sheet=ctx.tables.Absensi.values,record=Array(sheet[0].length).fill('');record[0]='22/11/2026';record[1]='Overtime Fixture';record[3]='08:00:00';record[6]='19:00:00';record[13]='🟡 PENDING LEMBUR';record[15]='PENDING';sheet.push(record);
 const pending=createOperationalReads(ctx).execute('getPendingLembur',[]).find(r=>r.nama==='Overtime Fixture');assert.match(pending.version,/^[a-f0-9]{64}$/);
 assert.throws(()=>createOperationalWrites(ctx).execute('prosesValidasiLembur',[pending.rowIdx,'TOLAK']),/Form validasi/);assert.throws(()=>createOperationalWrites(ctx).execute('prosesValidasiLembur',[{rowIdx:pending.rowIdx,aksi:'TOLAK',version:'stale'}]),error=>error.code==='CONFLICT');
 const next=structuredClone(ctx);next.tables.Absensi.values.at(-1)[16]='Changed evidence';assert.throws(()=>createOperationalWrites(next).execute('prosesValidasiLembur',[{rowIdx:pending.rowIdx,aksi:'TOLAK',version:pending.version}]),/Pengajuan berubah/);
});
test('ticket edits and deletes retain the source contract',()=>{
 const row=tables.WorkOrders.values.find((r,i)=>i>0&&r[0]);const id=row[0];
 const updated=createOperationalWrites(context).execute('updateTicket',[{...form,woId:id,editVersion:context.tables.WorkOrders.revision}]);
 const target=updated.changes.WorkOrders.rows.find(r=>r[0]===id);assert.equal(target[2],form.pelanggan);
 const deleted=createOperationalWrites(context).execute('deleteTicket',[{woId:id,editVersion:context.tables.WorkOrders.revision}]);assert.equal(deleted.changes.WorkOrders.rows.some(r=>r[0]===id),false);
});
test('claiming a task uses server identity instead of body-supplied employee name',()=>{
 const fixture=structuredClone(context),headers=fixture.tables.WorkOrders.values[0],row=Array(headers.length).fill('');row[0]='MIGRATION-FIXTURE';row[11]='Baru';row[21]=1;fixture.tables.WorkOrders.values.push(row);
 const plan=createOperationalWrites(fixture).execute('claimTicket',['MIGRATION-FIXTURE','IMPERSONATED']);const saved=plan.changes.WorkOrders.rows.find(r=>r[0]==='MIGRATION-FIXTURE');
 assert.equal(saved[headers.indexOf('Nama_Teknisi')],fixture.actor.nama);assert.equal(JSON.stringify(saved).includes('IMPERSONATED'),false);
});
test('project creation uses its own table and retains the current ID prefix',()=>{
 const plan=createOperationalWrites(context).execute('simpanWOProyek',[{judul:'Migration project fixture',wilayah:'Fixture',lokasi:'Fixture',area:'Fixture',jenis:'Fixture',tim:'',catatan:'Fixture',wa:'',koordinat:''}]);
 assert.equal(plan.changes.WorkOrders,undefined);assert.equal(plan.changes.WO_Proyek.rows.at(-1)[2],'Migration project fixture');
});
test('retail uploads use dedicated photo columns and quota never overwrites report evidence',()=>{
 const ctx=structuredClone(context),content=Buffer.from('fixture image').toString('base64'),reference='gdap-file:11111111-1111-4111-8111-111111111111';ctx.files={[createHash('sha256').update(content).digest('hex')]:{reference}};
 const plan=createOperationalWrites(ctx).execute('createTicket',[{...form,kuota:3,fotoKTP:content,fotoRumah:content}]),table=plan.changes.WorkOrders,row=table.rows.at(-1),get=name=>row[table.headers.indexOf(name)];
 assert.equal(get('Foto_KTP_Admin'),reference);assert.equal(get('Foto_Rumah_Admin'),reference);assert.equal(get('Kuota_Teknisi'),3);for(const name of ['Catatan_Laporan','Foto_Perangkat','Foto_OPM'])assert.equal(get(name),'');
 assert.equal(plan.notifications.length,0);
});
test('retail edit preserves status, report and photo columns while rejecting stale or wrong-table deletes',()=>{
 const ctx=structuredClone(context),row=ctx.tables.WorkOrders.values.find((r,i)=>i>0&&r[0]),headers=ctx.tables.WorkOrders.values[0];for(const name of ['Foto_KTP_Admin','Foto_Rumah_Admin','Catatan_Laporan','Foto_OPM'])row[headers.indexOf(name)]='existing-'+name;row[11]='Pending';
 const input={...form,woId:row[0],editVersion:ctx.tables.WorkOrders.revision},plan=createOperationalWrites(ctx).execute('updateTicket',[input]),saved=plan.changes.WorkOrders.rows.find(r=>r[0]===row[0]);
 for(const name of ['Foto_KTP_Admin','Foto_Rumah_Admin','Catatan_Laporan','Foto_OPM'])assert.equal(saved[headers.indexOf(name)],'existing-'+name);assert.equal(saved[11],'Pending');
 assert.throws(()=>createOperationalWrites(ctx).execute('updateTicket',[{...input,editVersion:'stale'}]),/Data berubah/);assert.throws(()=>createOperationalWrites(ctx).execute('deleteTicketProyek',[input]),/tidak ditemukan/);assert.throws(()=>createOperationalWrites(ctx).execute('deleteTicket',[row[0]]),/ID tiket/);
});
test('project edit persists every editable field and retains result, status, materials and evidence exactly once',()=>{
 const ctx=structuredClone(context),row=ctx.tables.WO_Proyek.values.find((r,i)=>i>0&&r[0]);row[8]='Old instruction\n[HASIL]: Existing result';row[9]='Evidence';row[10]='Selesai';row[11]='Material';row[12]='GPS';row[13]='Finished';
 const input={woId:row[0],editVersion:ctx.tables.WO_Proyek.revision,judul:'New title',wilayah:'New region',lokasi:'New location',area:'New area',jenis:'New type',assignTo:'',catatan:'New instruction\n[HASIL]: Forged duplicate',wa:'+6281234000000',koordinat:'-7.5,112.7'},plan=createOperationalWrites(ctx).execute('updateTicketProyek',[input]),saved=plan.changes.WO_Proyek.rows.find(r=>r[0]===row[0]);
 assert.deepEqual(saved.slice(2,9),['New title','New region','New location','New area','New type','','New instruction\n[HASIL]: Existing result']);assert.deepEqual(saved.slice(9,14),row.slice(9,14));assert.deepEqual(saved.slice(14,16),[input.wa,input.koordinat]);
 const removed=createOperationalWrites(ctx).execute('deleteTicketProyek',[{woId:row[0],editVersion:ctx.tables.WO_Proyek.revision}]);assert.equal(removed.changes.WO_Proyek.rows.some(r=>r[0]===row[0]),false);
 const denied={...ctx,permissions:{...ctx.permissions,proyek:{lihat:true,edit:true}}};assert.throws(()=>createOperationalWrites(denied).execute('deleteTicketProyek',[input]),/ditolak/);
});
test('ticket forms reject invalid coordinates, phones, team and quota without mutating input tables',()=>{
 for(const change of [{koordinat:'91,0'},{wa:'javascript:bad'},{assignTo:'Not an employee'},{kuota:0},{pelanggan:''}])assert.throws(()=>createOperationalWrites(context).execute('createTicket',[{...form,...change}]));
 const a=createOperationalWrites(context).execute('createTicket',[form]).changes.WorkOrders.rows.at(-1)[0],b=createOperationalWrites(context).execute('createTicket',[form]).changes.WorkOrders.rows.at(-1)[0];assert.notEqual(a,b);assert.match(a,/[a-f0-9]{12}$/);
});
test('new retail quota is honored after the ticket is released to the emergency task pool',()=>{
 const ctx=structuredClone(context),created=createOperationalWrites(ctx).execute('createTicket',[{...form,kuota:1}]);ctx.tables.WorkOrders=created.changes.WorkOrders;const id=ctx.tables.WorkOrders.rows.at(-1)[0];ctx.tables.WorkOrders=createOperationalWrites(ctx).execute('eksekusiLemparBursa',[id,2]).changes.WorkOrders;
 ctx.permissions={tugas:{lihat:true,edit:true}};for(const name of ['Claim Fixture One','Claim Fixture Two','Claim Fixture Three'])ctx.tables.Users.values.push([name,'',name,'Teknisi','Tidak']);
 for(const name of ['Claim Fixture One','Claim Fixture Two']){ctx.actor={username:name,nama:name,role:'Teknisi'};ctx.tables.WorkOrders=createOperationalWrites(ctx).execute('claimTicket',[id,'FORGED']).changes.WorkOrders;}
 ctx.actor={username:'Claim Fixture Three',nama:'Claim Fixture Three',role:'Teknisi'};assert.throws(()=>createOperationalWrites(ctx).execute('claimTicket',[id,'FORGED']),/penuh|tidak tersedia/);
});
test('weekly schedule changes use the read version and preserve server actor',()=>{
 const employee=tables.Users.values.slice(1).find(row=>row[3]==='Teknisi');const current=createOperationalReads(context).execute('getJadwalMingguanKaryawan',[employee[0],'*']);
 const plan=createOperationalWrites(context).execute('simpanJadwalMingguanKaryawan',[{username:current.username,scope:'*',version:current.version,days:current.days}]);
 assert.equal(plan.changes.Data_Jadwal_Karyawan.rows.at(-1)[5],context.actor.username);
});
test('unauthorized write attempts never produce candidate changes',()=>{
 const restricted={...context,actor:{...context.actor,role:'Teknisi'},permissions:{tugas:{lihat:true,edit:true}}};assert.throws(()=>createOperationalWrites(restricted).execute('deleteTicket',['arbitrary']),/ditolak/);
});
test('optical catalog creation, versioned edit and archive retain original contracts',()=>{
 const before=JSON.stringify(context.tables),input={kind:'catalog',data:{name:'Migration fixture',vendor:'Fixture',category:'ODP',capacity:16,splitter:'1:16',loss:10,notes:'Fixture only'}};
 const created=createOperationalWrites(context).execute('saveOpticalRecord',[input]);assert.equal(JSON.stringify(context.tables),before);assert.equal(created.notifications.length,0);
 const next=structuredClone(context);next.tables.OSS_OpticalWorkspace=created.changes.OSS_OpticalWorkspace;
 const read=createOperationalReads(next).execute('getOpticalWorkspace',[]);const record=read.records.find(r=>r.id===created.result.id);assert.ok(record);assert.equal(record.version,created.result.version);
 const edit=createOperationalWrites(next).execute('saveOpticalRecord',[{...input,id:record.id,version:record.version,data:{...input.data,capacity:8}}]);assert.equal(edit.result.data.capacity,8);
 assert.throws(()=>createOperationalWrites(next).execute('saveOpticalRecord',[{...input,id:record.id,version:'stale'}]),/berubah/);
 const archive=createOperationalWrites(next).execute('archiveOpticalRecord',[{id:record.id,version:record.version}]);assert.equal(archive.result.success,true);assert.equal(archive.changes.OSS_OpticalWorkspace.rows.find(r=>r[0]===record.id)[3],'true');
});
test('APK start requires a selfie, uses server identity, and does not duplicate or reopen attendance',()=>{
 const ctx=structuredClone(context);ctx.actor={username:'migration-shift-fixture',nama:'Migration Shift Fixture',role:'Teknisi'};ctx.permissions={absensi:{lihat:true,tambah:true}};
 ctx.tables.Users.values.push([ctx.actor.username,'',ctx.actor.nama,'Teknisi','Tidak']);
 const body={lat:-7.5,lon:112.7,capturedAt:Date.now(),nama:'IMPERSONATED'};
 assert.throws(()=>createOperationalWrites(ctx).startShift(body),error=>error.code==='PHOTO_REQUIRED');
 const bytes=Buffer.alloc(80);bytes[0]=255;bytes[1]=216;bytes[78]=255;bytes[79]=217;const content=bytes.toString('base64');
 ctx.files={[createHash('sha256').update(content).digest('hex')]:{reference:'gdap-file:11111111-1111-4111-8111-111111111111'}};
 const plan=createOperationalWrites(ctx).startShift({...body,fotoBase64:'data:image/jpeg;base64,'+content});assert.equal(plan.result.started,true);assert.equal(plan.changes.Absensi.rows.at(-1)[1],ctx.actor.nama);assert.equal(plan.changes.Absensi.rows.at(-1)[5],ctx.files[Object.keys(ctx.files)[0]].reference);assert.equal(plan.changes.Absensi.rows.at(-1)[16],'Masuk & Mulai Kerja dari APK');
 ctx.tables.Absensi=plan.changes.Absensi;const resumed=createOperationalWrites(ctx).startShift(body);assert.equal(resumed.result.alreadyWorking,true);assert.deepEqual(resumed.changes,{});
 ctx.tables.Absensi.rows.at(-1)[6]='23:59:59';assert.throws(()=>createOperationalWrites(ctx).startShift(body),error=>error.code==='ATTENDANCE_CLOSED');
});
test('PSB registration, approval and activation preserve versions, photos and linked WO',()=>{
 const ctx=structuredClone(context),sales=createOperationalReads(ctx).execute('getSalesPSB',[]).find(item=>item.aktif&&!item.upline);
 assert.ok(sales);const bytes=Buffer.alloc(80);bytes[0]=255;bytes[1]=216;bytes[78]=255;bytes[79]=217;const content=bytes.toString('base64'),reference='gdap-file:11111111-1111-4111-8111-111111111111';ctx.files={[createHash('sha256').update(content).digest('hex')]:{reference}};
 const input={nama:'Migration PSB Fixture',whatsapp:'0812340000099',alamat:'Migration fixture address',area:'Fixture',jenis:'Rumahan',paket:'Fixture',salesId:sales.id,requestId:'migration-psb-fixture',fotoRumah:'data:image/jpeg;base64,'+content};
 const created=createOperationalWrites(ctx).execute('simpanPendaftaranPSB',[input]);assert.match(created.result.id,/^PSB-/);assert.equal(created.changes.WorkOrders,undefined);ctx.tables.Data_PSB=created.changes.Data_PSB;
 const replay=createOperationalWrites(ctx).execute('simpanPendaftaranPSB',[structuredClone(input)]);assert.equal(replay.result.id,created.result.id);assert.deepEqual(replay.changes,{});
 for(const changed of [{...input,nama:'Changed body'},{...input,fotoRumah:''},{...input,requestFingerprint:'forged',paket:'Other package'}])assert.throws(()=>createOperationalWrites(ctx).execute('simpanPendaftaranPSB',[changed]),error=>error.code==='CONFLICT');
 const found=createOperationalReads(ctx).execute('getDaftarPelanggan',[]).find(item=>item.id===created.result.id);assert.ok(found);
 const approved=createOperationalWrites(ctx).execute('validasiPendaftaranPSB',[{id:found.id,version:found.version,decision:'Setujui',identitas:true,jaringan:true,biayaSetuju:true,odp:'ODP-FIXTURE',port:1,biaya:0,metode:'bursa',kuota:1}]);
 assert.match(approved.result.wo,/^WO-PSB-/);assert.equal(approved.changes.WorkOrders.rows.at(-1)[approved.changes.WorkOrders.headers.indexOf('Foto_Rumah_Admin')],reference);assert.equal(approved.changes.WorkOrders.rows.at(-1)[20],'');ctx.tables.Data_PSB=approved.changes.Data_PSB;ctx.tables.WorkOrders=approved.changes.WorkOrders;
 assert.equal(ctx.tables.WorkOrders.rows.at(-1)[21],'');assert.equal(ctx.tables.WorkOrders.rows.at(-1)[ctx.tables.WorkOrders.headers.indexOf('Kuota_Teknisi')],1);assert.match(ctx.tables.WorkOrders.rows.at(-1)[3],/^\d+$/);
 assert.throws(()=>createOperationalWrites(ctx).execute('aktivasiPendaftaranPSB',[found.id]),/selesai/);
 const statusColumn=ctx.tables.WorkOrders.headers.indexOf('Status_Pengerjaan');ctx.tables.WorkOrders.rows.at(-1)[statusColumn]='Selesai';
 const activated=createOperationalWrites(ctx).execute('aktivasiPendaftaranPSB',[found.id]);assert.match(activated.result,/Aktif/);
 assert.equal(createOperationalReads(ctx).execute('getFotoPSB',[found.id,'rumah']),reference);
});
test('PSB JSON reads normalize Sheets phone markers and flag misplaced legacy photo status',()=>{
 const ctx=structuredClone(context),rows=ctx.tables.Data_PSB.values,headers=rows[0],row=rows.find((r,i)=>i>0&&r[2]);row[headers.indexOf('No WhatsApp')]="'0812340000000";row[headers.indexOf('Status')]='gdap-file:11111111-1111-4111-8111-111111111111';
 const result=createOperationalReads(ctx).execute('getDaftarPelanggan',[]).find(r=>r.nama===row[2]);assert.equal(result.whatsapp,'0812340000000');assert.equal(result.status,'Perlu verifikasi data lama');assert.equal(row[headers.indexOf('Status')],'gdap-file:11111111-1111-4111-8111-111111111111');
});
test('account planning uses a server-generated hash and provisions its sales binding together',()=>{
 const ctx=structuredClone(context);ctx.passwordHash='$gdap$pbkdf2-sha256$1$600000$'+'a'.repeat(64)+'$'+'b'.repeat(64);
 const plan=createOperationalWrites(ctx).execute('createNewUser',['migration-new-fixture','temporary-test-only','Migration New Fixture','Teknisi',true]);
 const account=plan.changes.Users.rows.find(row=>row[0]==='migration-new-fixture');assert.equal(account[1],ctx.passwordHash);assert.equal(account[4],'Ya');assert.equal(JSON.stringify(plan).includes('temporary-test-only'),false);
 assert.ok(plan.changes.Data_Sales_PSB.rows.some(row=>row[4]==='migration-new-fixture'&&row[3]==='Ya'));
 ctx.tables.Users=plan.changes.Users;ctx.tables.Data_Sales_PSB=plan.changes.Data_Sales_PSB;
 const edit=createOperationalWrites(ctx).execute('updateUserApp',['migration-new-fixture','','Migration Edited Fixture','Teknisi',false]);assert.equal(edit.changes.Users.rows.find(row=>row[0]==='migration-new-fixture')[2],'Migration Edited Fixture');
 const removed=createOperationalWrites(ctx).execute('deleteUserApp',['migration-new-fixture']);assert.equal(removed.changes.Users.rows.some(row=>row[0]==='migration-new-fixture'),false);
});
test('Google Earth review preserves source geometry and never changes the live network',()=>{
 const ctx=structuredClone(context),empty=createOperationalReads(ctx).execute('getGoogleEarthDraft',[]),feature={type:'Feature',id:'fixture:n1',properties:{source_project_id:'fixture',source_feature_id:'n1',import_key:'fixture:n1',original_name:'Original fixture',display_name:'Review fixture',asset_code_proposed:'GE-'+'A'.repeat(16),asset_type:'ODP',folder_path:[],photos:[]},geometry:{type:'Point',coordinates:[112.7,-7.5]}};
 const saved=createOperationalWrites(ctx).execute('saveGoogleEarthDraft',[{features:[feature],revision:empty.revision}]);assert.deepEqual(Object.keys(saved.changes),['GIS_Impor_GoogleEarth']);assert.equal(saved.result.features.length,1);ctx.tables.GIS_Impor_GoogleEarth=saved.changes.GIS_Impor_GoogleEarth;
 const changed=structuredClone(feature);changed.geometry.coordinates=[111,-8];changed.properties.display_name='Renamed review';
 const updated=createOperationalWrites(ctx).execute('saveGoogleEarthDraft',[{features:[changed],revision:saved.result.revision}]);assert.deepEqual(updated.result.features[0].geometry,feature.geometry);assert.equal(updated.result.features[0].properties.display_name,'Renamed review');
 assert.throws(()=>createOperationalWrites(ctx).execute('saveGoogleEarthDraft',[{features:[feature],revision:'stale'}]),/berubah/);
});
test('sales link creation, rotation and revoke preserve the production contract',()=>{
 const ctx=structuredClone(context);ctx.appUrl='https://migration.example';
 const sales=createOperationalReads(ctx).execute('getSalesPSB',[]).find(item=>item.aktif&&!item.upline);
 const created=createOperationalWrites(ctx).execute('kelolaLinkSalesPSB',[{id:sales.id,action:'create'}]);
 assert.equal(created.result.active,true);assert.match(created.result.url,/^https:\/\/migration\.example\?page=daftar_psb#t=[a-f0-9]{64}$/);
 assert.deepEqual(created.changes,{});ctx.properties=created.properties;
 const same=createOperationalWrites(ctx).execute('kelolaLinkSalesPSB',[{id:sales.id}]);assert.equal(same.result.url,created.result.url);assert.deepEqual(same.properties,{});
 const rotated=createOperationalWrites(ctx).execute('kelolaLinkSalesPSB',[{id:sales.id,action:'rotate'}]);assert.notEqual(rotated.result.url,created.result.url);
 ctx.properties={...ctx.properties,...rotated.properties};
 const revoked=createOperationalWrites(ctx).execute('kelolaLinkSalesPSB',[{id:sales.id,action:'revoke'}]);assert.equal(revoked.result.active,false);assert.equal(revoked.result.url,'');
 ctx.actor={username:'unbound-fixture',nama:'Fixture',role:'Teknisi',salesUtama:true};ctx.permissions={pelanggan:{lihat:true,edit:true,tambah:true}};
 assert.throws(()=>createOperationalWrites(ctx).execute('kelolaLinkSalesPSB',[{id:sales.id}]),/ditautkan|akses|Akses/);
});
test('public registration uses link ownership, enforces consent and deduplicates retries',()=>{
 const ctx=structuredClone(context),sales=createOperationalReads(ctx).execute('getSalesPSB',[]).find(item=>item.aktif&&!item.upline);
 const link=createOperationalWrites(ctx).execute('kelolaLinkSalesPSB',[{id:sales.id,action:'create'}]);ctx.properties=link.properties;
 const token=link.result.url.split('#t=')[1];
 const publicRead=createOperationalReads(ctx).publicSalesForm(token);assert.deepEqual(Object.keys(publicRead).sort(),['nama','upline']);
 const input={persetujuan:true,requestId:'migration-public-fixture-001',nama:'Public Fixture',whatsapp:'081200009999',alamat:'Synthetic address',area:'Fixture',jenis:'Rumahan',paket:'Fixture',salesId:'FORGED',id:'FORGED'};
 assert.throws(()=>createOperationalWrites(ctx).publicRegistration(token,{...input,persetujuan:false}),/persetujuan/);
 assert.throws(()=>createOperationalWrites(ctx).publicRegistration(token,{...input,website:'bot'}),/persetujuan/);
 const plan=createOperationalWrites(ctx).publicRegistration(token,input);assert.match(plan.result.id,/^PSB-/);
 const table=plan.changes.Data_PSB,row=table.rows.at(-1);assert.equal(row[table.headers.indexOf('ID Sales')],sales.id);assert.equal(plan.result.nama,undefined);
 ctx.tables.Data_PSB=table;assert.deepEqual(createOperationalWrites(ctx).publicRegistration(token,input).changes,{});
 assert.throws(()=>createOperationalWrites(ctx).publicRegistration(token,{...input,paket:'Changed package'}),error=>error.code==='CONFLICT');
 const legacy=structuredClone(ctx);legacy.tables.Data_PSB.rows.at(-1)[legacy.tables.Data_PSB.headers.indexOf('Fingerprint Permintaan')]='';
 assert.throws(()=>createOperationalWrites(legacy).publicRegistration(token,input),error=>error.code==='CONFLICT');
 assert.throws(()=>createOperationalWrites(ctx).publicRegistration('0'.repeat(64),input),/berlaku|aktif/);
});
test('public photos retain upload boundary and stable private references',()=>{
 const ctx=structuredClone(context),sales=createOperationalReads(ctx).execute('getSalesPSB',[]).find(item=>item.aktif&&!item.upline);
 const link=createOperationalWrites(ctx).execute('kelolaLinkSalesPSB',[{id:sales.id,action:'create'}]);ctx.properties=link.properties;
 const token=link.result.url.split('#t=')[1],bytes=Buffer.alloc(80);bytes[0]=255;bytes[1]=216;bytes[78]=255;bytes[79]=217;
 const content=bytes.toString('base64'),reference='gdap-file:11111111-1111-4111-8111-111111111111';
 const input={persetujuan:true,requestId:'migration-public-photo-001',nama:'Public Photo Fixture',whatsapp:'081200009991',alamat:'Synthetic photo address',area:'Fixture',jenis:'Rumahan',paket:'Fixture',fotoKTP:'data:image/jpeg;base64,'+content};
 assert.throws(()=>createOperationalWrites(ctx).publicRegistration(token,input),e=>e.code==='UPLOAD_REQUIRED');
 ctx.files={[createHash('sha256').update(content).digest('hex')]:{reference}};
 const plan=createOperationalWrites(ctx).publicRegistration(token,input);assert.equal(plan.changes.Data_PSB.rows.at(-1)[plan.changes.Data_PSB.headers.indexOf('Foto KTP ID')],reference);
});
test('retired Telegram commands are unavailable for every role',()=>{
 for(const role of ['Administrator','Super Admin','Admin','Teknisi'])for(const method of ['kirimPengumumanAdministrator','sendTelegramMessage','kirimSOSTelegram']){
  const ctx=structuredClone(context);ctx.actor.role=role;
  assert.throws(()=>createOperationalWrites(ctx).execute(method,['Synthetic']),/Telegram sudah dinonaktifkan/);
 }
});

test('retired Telegram settings are not returned and cannot be configured again',()=>{
 const ctx=structuredClone(context),before=JSON.stringify(ctx.tables.Data_Settings);
 const settings=createOperationalReads(ctx).execute('getPengaturanSistem',[]);
 for(const key of ['token_telegram','chatid_noc','chatid_teknisi']){
  assert.equal(Object.hasOwn(settings,key),false);
  assert.throws(()=>createOperationalWrites(ctx).execute('simpanPengaturanSistem',[{[key]:'synthetic'}]),/Telegram sudah dinonaktifkan/);
 }
 assert.equal(JSON.stringify(ctx.tables.Data_Settings),before);
});
test('maintenance closes yesterday only and remains idempotent',()=>{
 const ctx=structuredClone(context);ctx.now='2026-11-21T00:30:00+07:00';
 const headers=ctx.tables.Absensi.values[0];const row=(date,name,leave='',checkout='')=>[date,name,'','08:00:00','','',checkout,'','','','','','',leave,'','',''];
 ctx.tables.Absensi={values:[headers,row('20/11/2026','Fixture Overdue'),row('21/11/2026','Fixture Working Today'),row('20/11/2026','Fixture On Leave','Izin'),row('20/11/2026','Fixture Closed','','17:00:00')]};
 const plan=createOperationalWrites(ctx).closeOverdue();assert.equal(plan.result,1);assert.equal(plan.changes.Absensi.rows[0][6],'17:00:00');assert.equal(plan.changes.Absensi.rows[1][6],'');assert.equal(plan.changes.Absensi.rows[2][6],'');assert.deepEqual(plan.effects,[{kind:'stop-radar',nama:'Fixture Overdue'}]);
 ctx.tables.Absensi=plan.changes.Absensi;assert.equal(createOperationalWrites(ctx).closeOverdue().result,0);
});
