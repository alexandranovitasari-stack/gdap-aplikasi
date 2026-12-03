import test from 'node:test';
import assert from 'node:assert/strict';
import {createOperationalWrites} from '../functions/_shared/domain/operational-writes.mjs';
const headers=Array.from({length:17},(_,i)=>'Field '+i);
function row(date,name,{start='08:00:00',end='',status=''}={}){const r=Array(17).fill('');r[0]=date;r[1]=name;r[3]=start;r[6]=end;r[13]=status;return r;}
function context(rows,now='2026-11-27T05:00:00+07:00'){return {now,actor:{username:'attendance-test',nama:'Synthetic Administrator',role:'Administrator'},permissions:{},tables:{Absensi:{values:[headers,...rows]},Data_Settings:{values:[['Key','Value']]},Data_Tim_Jadwal:{values:[['Key','Value']]},Data_Jadwal_Karyawan:{values:[['Key','Value']]},Users:{values:[['Username','Password','Nama','Role','Sales Utama Aktif']]}}};}
test('auto-close touches only overdue open work sessions and labels calculated hours',()=>{
 const inputs=[row('26/11/2026','Overdue'),row('25/11/2026','Older'),row('27/11/2026','Today'),row('28/11/2026','Future'),row('26/11/2026','Closed',{end:'16:30:00'}),row('26/11/2026','Leave',{status:'Izin'}),row('26/11/2026','Sick',{status:'Sakit'}),row('26/11/2026','Holiday',{status:'Cuti'}),row('26/11/2026','No check-in',{start:''}),row('invalid-date','Invalid')];
 const ctx=context(inputs),before=structuredClone(ctx),plan=createOperationalWrites(ctx).closeOverdue();
 assert.equal(plan.result,2);assert.deepEqual(ctx,before);
 for(const r of plan.changes.Absensi.rows.slice(0,2)){assert.equal(r[6],'17:00:00');assert.equal(r[9],'8.00 Jam');assert.equal(r[10],'0 Jam');assert.equal(r[11],'0 Jam');assert.equal(r[12],'9.00 Jam');assert.match(r[13],/AUTO-CLOSE/);assert.equal(r[15],'AUTO-CLOSE');}
 assert.deepEqual(plan.changes.Absensi.rows.slice(2),inputs.slice(2));
 assert.deepEqual(plan.effects,[{kind:'stop-radar',nama:'Overdue'},{kind:'stop-radar',nama:'Older'}]);
 assert.deepEqual(plan.notifications||[],[]);
 ctx.tables.Absensi=plan.changes.Absensi;const replay=createOperationalWrites(ctx).closeOverdue();assert.equal(replay.result,0);assert.deepEqual(replay.effects,[]);
});
test('auto-close uses WIB day boundaries and preserves existing evidence',()=>{
 const r=row('26/11/2026','Boundary');r[14]='Existing approval note';r[16]='Existing session policy';
 const beforeMidnight=createOperationalWrites(context([r],'2026-11-26T16:59:59Z')).closeOverdue();assert.equal(beforeMidnight.result,0);
 const afterMidnight=createOperationalWrites(context([r],'2026-11-26T17:00:00Z')).closeOverdue();assert.equal(afterMidnight.result,1);
 assert.equal(afterMidnight.changes.Absensi.rows[0][14],r[14]);assert.equal(afterMidnight.changes.Absensi.rows[0][16],r[16]);
});
