import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createOperationalReads} from '../functions/_shared/domain/operational-reads.mjs';
import {formatDate} from '../functions/_shared/read-workbook.mjs';
const directory=new URL('../exports/source-20261121/',import.meta.url);
const manifest=JSON.parse(await fs.readFile(new URL('manifest.json',directory),'utf8'));
const formats=JSON.parse(await fs.readFile(new URL('number-formats.json',directory),'utf8'));
const tables={};for(const entry of manifest.sheets.filter(s=>!s.historical)){const sheet=JSON.parse(await fs.readFile(new URL(entry.file,directory),'utf8'));tables[entry.name]={values:sheet.values,formats:formats[entry.name]};}
tables.Users.values=tables.Users.values.map((row,i)=>i===0?row:row.map((value,col)=>col===1?'':value));
const rolePolicy=JSON.parse(await fs.readFile(new URL('role-policy-mapped.json',directory),'utf8'));
const user=tables.Users.values.slice(1).find(r=>['Administrator','NOC'].includes(r[3]));
const employee=tables.Users.values.slice(1).find(r=>r[3]==='Teknisi');
const context={tables,rolePolicy,actor:{username:String(user[0]).trim().toLowerCase(),nama:user[2],role:'Administrator',salesUtama:false},permissions:rolePolicy.roles.Administrator};
const ticket=tables.WorkOrders.values[1];
const cases={
 getSesiAkses:[],getOpticalWorkspace:[],getAppUrl:[],getScriptAppUrl:[],getJadwalAbsensiSaya:[],getAkunSalesPSB:[],getGoogleEarthDraft:[],
 getDashboardData:[],getRekapHarian:[],getWorkOrders:[],getWorkOrderPage:[{page:1,pageSize:10}],getWorkOrderDetail:[ticket[0]],
 getRiwayatPelanggan:[ticket[2],ticket[0]],getWorkOrderById:[ticket[0]],getRiwayatPekerjaanTeknisi:[employee[2]],
 getUsersListForDropdown:[],getUsersListFull:[],getIdentitasPerusahaan:[],getAturanAbsensi:[],cekStatusAbsenHariIni:[],getPendingLembur:[],
 getJadwalKehadiranKaryawan:[],getPusatJadwal:[],getJadwalMingguanKaryawan:[employee[0],'*'],getAturanOperasional:[],getPengaturanSistem:[],getSalesPSB:[],getDaftarPelanggan:[]
};
for(const [method,args] of Object.entries(cases))test('production read contract: '+method,()=>{
 const before=JSON.stringify(tables);const result=createOperationalReads(context).execute(method,args);
 assert.notEqual(result,undefined);assert.equal(JSON.stringify(tables),before);assert.equal(JSON.stringify(result).includes('$gdap$pbkdf2'),false);
 if(method==='getWorkOrders')assert.equal(result.length,172);
 if(method==='getUsersListFull')assert.equal(result.length,17);
 if(method==='getDashboardData'){assert.equal(result.odpTotal,227);assert.equal(result.odcTotal,5);}
});
test('technician work list remains scoped and administrative page access is denied',()=>{
 const permissions={tugas:{lihat:true,tambah:true,edit:true,hapus:false},proyek:{lihat:true,tambah:true,edit:true,hapus:false}};
 const actor={username:employee[0],nama:employee[2],role:'Teknisi',salesUtama:false};
 const model=createOperationalReads({...context,permissions,actor});
 const list=model.execute('getWorkOrders',[]);
 for(const row of list){const team=String(row.Nama_Teknisi||'').trim();assert.ok(!team||/^(bebas|-)$/i.test(team)||team.split(',').map(v=>v.trim()).includes(actor.nama)||row.Status_Pengerjaan==='Darurat');}
 assert.throws(()=>model.execute('getWorkOrderPage',[{}]),/ditolak/);
 assert.throws(()=>model.execute('getUsersListFull',[]),/ditolak/);
});
test('APK work lease follows attendance and checkout immediately',()=>{
 const ctx=structuredClone(context);ctx.actor={username:employee[0],nama:employee[2],role:'Teknisi'};
 ctx.tables.Absensi={values:[tables.Absensi.values[0],[formatDate(new Date(),'Asia/Jakarta','dd/MM/yyyy'),employee[2],'Teknisi','00:00:00','','','','','','','','','','','','','']]};
 const active=createOperationalReads(ctx).workStatus();assert.equal(active.working,true);assert.equal(active.leaseMs,45000);assert.equal(active.startRequiresPhoto,true);
 ctx.tables.Absensi.values[1][6]='00:00:01';const closed=createOperationalReads(ctx).workStatus();assert.equal(closed.working,false);assert.equal(closed.attendanceStatus,'PULANG');
});
test('duplicate employee names prevent GPS identity ambiguity',()=>{
 const ctx=structuredClone(context);ctx.actor={username:employee[0],nama:employee[2],role:'Teknisi'};
 ctx.tables.Users.values.push(['different-fixture','',employee[2],'Teknisi','Tidak']);
 const status=createOperationalReads(ctx).workStatus();assert.equal(status.working,false);assert.equal(status.attendanceStatus,'IDENTITAS_TIDAK_UNIK');
});
test('Administrator work status never starts tracking',()=>{
 const status=createOperationalReads(context).workStatus();assert.equal(status.working,false);assert.equal(status.attendanceStatus,'Administrator');
});
test('session menu rights use current server grants even for a named role',()=>{
 const ctx={...context,permissions:structuredClone(context.permissions)};ctx.permissions.jaringan.tambah=false;
 const session=createOperationalReads(ctx).execute('getSesiAkses',[]);assert.equal(session.permissions.jaringan.tambah,false);assert.equal(session.permissions.jaringan.lihat,true);
});
