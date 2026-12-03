import test from 'node:test';import assert from 'node:assert/strict';
import {createWorkbook} from '../functions/_shared/read-workbook.mjs';
test('candidate writes remain isolated until explicitly committed',()=>{
 const source={Sample:{headers:['ID','State'],rows:[['x','old']]}};
 const state=createWorkbook(source,{mutable:true}),sheet=state.workbook.getSheetByName('Sample');sheet.getRange(2,2).setValue('new');sheet.appendRow(['y','added']);
 assert.equal(source.Sample.rows[0][1],'old');assert.deepEqual(state.changes().Sample.rows,[['x','new'],['y','added']]);
});
test('row removal shifts retained formats and exposes only changed tables',()=>{
 const state=createWorkbook({A:{values:[['ID'],['x'],['y']],formats:{'2:0':'000'}},B:{values:[['untouched']]}},{mutable:true});state.workbook.getSheetByName('A').deleteRow(2);assert.equal(state.changes().A.formats['1:0'],'000');assert.equal(state.changes().B,undefined);
});
test('dates remain typed and write dimensions are checked',()=>{
 const state=createWorkbook({Sample:{values:[['Date']]}},{mutable:true}),sheet=state.workbook.getSheetByName('Sample');const date=new Date('2026-11-21T01:00:00Z');sheet.appendRow([date]);assert.equal(sheet.getRange('A2').getValue().toISOString(),date.toISOString());assert.equal(state.changes().Sample.rows[0][0].__gdapType,'Date');assert.throws(()=>sheet.getRange(1,1,2,2).setValues([[1]]),/dimensions/);
});
