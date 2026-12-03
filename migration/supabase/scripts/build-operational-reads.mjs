import fs from 'node:fs/promises';
import path from 'node:path';
const root=path.resolve('migration/supabase');
// The legacy gateway builds its fixed handler map eagerly. Include the declared
// handlers, while the read-only adapter exposes only the selected read methods.
const names=['Config.gs','Telegram.gs','Backend_Tiket.gs','Backend_Admin.gs','Backend_Teknisi.gs','Backend_Proyek.gs','GS_Akun.gs','GS_Absensi.gs','GS_Pelanggan.gs','GS_Settings.gs','GS_Dashboard.gs','GS_GIS.gs','GS_GIS_Matriks.gs','GS_CatatJaringan.gs','GS_ManajemenJaringan.gs'];
let content='// Generated read models retain production filtering and response contracts.\nimport {createHash,randomUUID} from "node:crypto";\nimport {Buffer} from "node:buffer";\nimport {createReadWorkbook,formatDate} from "../read-workbook.mjs";\nexport function createOperationalReads(context){\n';
content+=await fs.readFile(path.join(root,'domain/operational-prelude.txt'),'utf8');
for(const name of names)content+='\n// '+name+'\n'+await fs.readFile(path.join(root,'app-source',name),'utf8');
const androidSource=await fs.readFile(path.join(root,'app-source/GS_Android_API.gs'),'utf8');
const statusStart=androidSource.indexOf('function statusKerjaRadar_('),statusEnd=androidSource.indexOf('function androidGpsClearWork_(',statusStart);
if(statusStart<0||statusEnd<statusStart)throw Error('Android work status source missing');
content+='\n'+androidSource.slice(statusStart,statusEnd)+'\nfunction androidApiUsers_(){return workbook.getSheetByName("Users").getDataRange().getValues();}\n';
content+='\n'+await fs.readFile(path.join(root,'domain/report-validation.txt'),'utf8');
content+='\n'+await fs.readFile(path.join(root,'domain/project-report-adapter.txt'),'utf8');
content+='\n'+await fs.readFile(path.join(root,'domain/psb-read-adapter.txt'),'utf8');
content+='\n'+await fs.readFile(path.join(root,'domain/overtime-adapter.txt'),'utf8');
content+='\n'+await fs.readFile(path.join(root,'domain/operational-adapter.txt'),'utf8')+'\n}\n';
await fs.writeFile(path.join(root,'functions/_shared/domain/operational-reads.mjs'),content);console.log(JSON.stringify({sourceFiles:names.length,bytes:Buffer.byteLength(content)}));
// Reuse the production input validator without loading its workbook data.
const queryStart=content.indexOf('function workspaceWoQuery_('),queryEnd=content.indexOf('function workspaceWoFacts_(',queryStart);
if(queryStart<0||queryEnd<queryStart)throw Error('WO query validator source missing');
await fs.writeFile(path.join(root,'functions/_shared/work-order-query.mjs'),'// Generated from immutable production input validation.\n'+content.slice(queryStart,queryEnd).replace('function workspaceWoQuery_','export function normalizeWorkOrderQuery'));
