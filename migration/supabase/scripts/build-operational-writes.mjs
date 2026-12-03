import fs from 'node:fs/promises';
const root='migration/supabase';
let source=await fs.readFile(root+'/functions/_shared/domain/operational-reads.mjs','utf8');
const marker='\n function sesiWeb_(){return context.actor;}';
const start=source.lastIndexOf(marker);if(start<0)throw Error('Adapter marker missing');
const androidSource=await fs.readFile(root+'/app-source/GS_Android_API.gs','utf8');
const shiftStart=androidSource.indexOf('function androidGpsStartShift_('),shiftEnd=androidSource.indexOf('// Called only after an attendance update',shiftStart);
if(shiftStart<0||shiftEnd<shiftStart)throw Error('APK start-shift source missing');
const androidShift=androidSource.slice(shiftStart,shiftEnd)+'\nfunction androidGpsFail_(code,message){throw Object.assign(new Error(message),{code});}\nfunction androidGpsSession_(){return {value:context.actor};}\n';
source=source.slice(0,start).replace('import {createReadWorkbook,formatDate}','import {createWorkbook,formatDate}').replace('export function createOperationalReads','export function createOperationalWrites')
 .replace('const workbook=createReadWorkbook(context.tables);','const workbookState=createWorkbook(context.tables,{mutable:true});\n const workbook=workbookState.workbook;\n const notifications=[],effects=[];')
 .replace("flush:()=>{throw Error('Read model attempted a database write');}","flush:()=>{}")
 +androidShift+await fs.readFile(root+'/domain/psb-request-adapter.txt','utf8')+'\n'+await fs.readFile(root+'/domain/ticket-form-adapter.txt','utf8')+'\n'+await fs.readFile(root+'/domain/retail-report-adapter.txt','utf8')+'\n'+await fs.readFile(root+'/domain/operational-write-adapter.txt','utf8')+'\n}\n';
if(!source.includes('function closeTicket_(data) {'))throw Error('Legacy retail report marker missing');
source=source.replace('function closeTicket_(data) {','function closeTicketLegacy_(data) {');
const fileCompatibility=await fs.readFile(root+'/domain/file-compatibility.txt','utf8');
source=source.replace(' const workbookState=',()=>fileCompatibility+'\n const workbookState=');
source=source.replace('getUuid:()=>randomUUID()','base64Decode:value=>Array.from(Buffer.from(value,"base64")),newBlob:blob_,getUuid:()=>randomUUID()');
const legacyHome="home?'https://drive.google.com/file/d/'+home+'/view':''";
if(!source.includes(legacyHome))throw Error('PSB home reference marker missing');
source=source.replace(legacyHome,"home?(String(home).startsWith('gdap-file:')?home:'https://drive.google.com/file/d/'+home+'/view'):''");
const psbExtraColumns="['ID_PSB','Sales_PSB','Upline_PSB','Biaya_Pemasangan']",psbQuota="row[header.indexOf('ID_PSB')]=id;";
if(!source.includes(psbExtraColumns)||!source.includes(psbQuota))throw Error('PSB quota source markers changed');
source=source.replace(psbExtraColumns,"['ID_PSB','Sales_PSB','Upline_PSB','Biaya_Pemasangan','Kuota_Teknisi']").replace(psbQuota,"row[3]=String(row[3]).replace(/^'/,'');row[header.indexOf('Foto_Rumah_Admin')]=row[20];row[20]='';row[21]='';row[header.indexOf('Kuota_Teknisi')]=quota;"+psbQuota);
const publicUploadCatch='catch(e){if(/Lengkapi|wajib|tidak valid|terlalu panjang|Foto harus|foto 5 MB|Isi foto|Koordinat/';
if(!source.includes(publicUploadCatch))throw Error('Public upload boundary marker missing');
source=source.replace(publicUploadCatch,"catch(e){if(e.code==='UPLOAD_REQUIRED'||e.code==='CONFLICT')throw e;if(/Lengkapi|wajib|tidak valid|terlalu panjang|Foto harus|foto 5 MB|Isi foto|Koordinat/");
// Capture notification requests as a transaction outbox. No message is sent
// while planning, testing, or if the subsequent database commit fails.
source=source.replace(' const workbookState=',()=>` const UrlFetchApp=Object.freeze({fetch:(url,options)=>{
 const target=new URL(url);
 if(target.origin!=='https://api.telegram.org'||!new RegExp('^/bot[^/]+/(sendMessage|sendPhoto|sendMediaGroup|sendDocument)$').test(target.pathname))throw Error('Unsupported outbound integration');
 // Telegram delivery and outbox creation are retired; legacy calls are harmless.
 return Object.freeze({getResponseCode:()=>202,getContentText:()=>'{"ok":true,"disabled":true}'});
 }});
 const workbookState=`);
await fs.writeFile(root+'/functions/_shared/domain/operational-writes.mjs',source);console.log(JSON.stringify({writeDomainBytes:Buffer.byteLength(source)}));
