import test from 'node:test';
import assert from 'node:assert/strict';
import {createReadWorkbook,formatDate} from '../functions/_shared/read-workbook.mjs';
test('read adapters preserve missing trailing cells as blank and isolate returned arrays',()=>{
 const book=createReadWorkbook({Sample:{values:[['ID','Name','Extra'],['x','Test']]}}),sheet=book.getSheetByName('Sample');const rows=sheet.getDataRange().getValues();assert.equal(rows[1][2],'');rows[1][0]='changed';assert.equal(sheet.getRange('A2').getValue(),'x');assert.equal(book.getSheetByName('Missing'),null);
});
test('Excel month/minute formatting remains distinct in mixed timestamps',()=>{
 const book=createReadWorkbook({Sample:{values:[[{__gdapType:'Date',value:'2026-11-21T01:35:42Z'}]],formats:{'0:0':'dd/mm/yyyy h:mm:ss'}}});assert.equal(book.getSheetByName('Sample').getRange('A1').getDisplayValue(),'21/11/2026 8:35:42');
});
test('date-only attendance labels remain date-only',()=>{
 const book=createReadWorkbook({Sample:{values:[[{__gdapType:'Date',value:'2026-11-20T17:00:00Z'}]],formats:{'0:0':'dd"/"mm"/"yyyy'}}});assert.equal(book.getSheetByName('Sample').getRange('A1').getDisplayValue(),'21/11/2026');
});
test('duration cells preserve more than 24 hours and zero is not missing',()=>{
 const book=createReadWorkbook({Sample:{values:[[{__gdapType:'Duration',seconds:97205},0]],formats:{'0:0':'[h]:mm:ss'}}});assert.deepEqual(book.getSheetByName('Sample').getDataRange().getDisplayValues(),[['27:00:05','0']]);
});
test('read models have no mutation API',()=>{const sheet=createReadWorkbook({Sample:{values:[['test']]}}).getSheetByName('Sample');assert.equal(sheet.appendRow,undefined);assert.equal(sheet.getRange('A1').setValue,undefined);});
test('Jakarta calendar and ISO weekday match GAS semantics',()=>{const date=new Date('2026-11-20T18:00:00Z');assert.equal(formatDate(date,'GMT+7','yyyy-MM-dd HH:mm:ss'),'2026-11-21 01:00:00');assert.equal(formatDate(date,'Asia/Jakarta','u'),'6');});
