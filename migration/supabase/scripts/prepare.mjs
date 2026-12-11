import {readFile,writeFile,mkdir,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {staffSource} from './staff-source.mjs';
import {radarSource} from './radar-source.mjs';
import {psbSource} from './psb-source.mjs';
import {ticketSource} from './ticket-source.mjs';
import {projectReportSource} from './project-report-source.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const source=path.join(root,'app-source');
const reportValidation=await readFile(path.join(root,'domain/report-validation.txt'),'utf8');
await writeFile(path.join(root,'web/report-validation.js'),'(function(root){\n'+reportValidation+'\nroot.GDAP_REPORT_VALIDATION=Object.freeze({fields:reportValidateFields_,material:reportMaterialRows_,files:reportValidateFiles_});\n})(window);\n');
const hash=text=>createHash('sha256').update(text).digest('hex');
const files=new Map();
for(const name of (await readdir(source)).sort()) files.set(name,await readFile(path.join(source,name),'utf8'));
await mkdir(path.join(root,'web/modules'),{recursive:true});
const manifest=[];
for(const [name,content] of files){
  manifest.push({name,sha256:hash(content),bytes:Buffer.byteLength(content)});
}
function expand(name,stack=[]){
  if(stack.includes(name)) throw Error('Recursive include: '+name);
  const content=files.get(name+'.html');
  if(content===undefined) throw Error('Missing include: '+name);
  return radarSource(name,staffSource(name,psbSource(name,ticketSource(name,content)))).replace(/<\?!=\s*include_?\('([^']+)'\);?\s*\?>/g,(_,child)=>expand(child,[...stack,name]));
}
let html=expand('Index').replaceAll('gdapwo://','gdapmigration://').replace(/<\?=\s*appUrl\s*\?>/g,'./index.html');
html=html.replace(/<html\b/, '<html data-gdap-theme="stitch"');
html=html.replace('<head>','<head>\n<link rel="stylesheet" href="./staff-layout.css">');
// Held notifications must never be described as delivered by the old UI.
html=html.replace(/Swal\.fire\('Terkirim',/g,"Swal.fire('Status notifikasi',");
const reportNotice="function(){ Swal.fire('Berhasil', 'Laporan terkirim ke Telegram!', 'success'); }";
if(!html.includes(reportNotice))throw Error('Telegram report notice marker missing');
html=html.replace(reportNotice,"function(res){ Swal.fire('Status notifikasi', res, 'info'); }");
if(/<\?/.test(html))throw Error('Unresolved GAS template');
// The migrated radar reads only the new backend. Keep the production source
// intact, while removing the old Firebase clients from this generated artifact.
html=html.replace(/<script src="https:\/\/www\.gstatic\.com\/firebasejs\/[^"\n]+"><\/script>\s*/g,'');
html=html.replace(/<script>\s*const firebaseConfig = \{[\s\S]*?firebase\.initializeApp\(firebaseConfig\);[\s\S]*?<\/script>/,'');
html=html.replace('</head>','<script src="./market-policy.js"></script>\n<script src="./work-notification-copy.js?v=20261129"></script>\n<script src="./work-push.js?v=20261129-connect"></script>\n</head>');
const bodyEnd=html.lastIndexOf('</body>');
if(bodyEnd<0)throw Error('Document body end missing');
const reportEnd=html.lastIndexOf('</body>');
const reportFormsRevision=hash(await readFile(path.join(root,'web/report-forms.js'),'utf8')).slice(0,16);
const reportPhotosRevision=hash(await readFile(path.join(root,'web/report-photo-drafts.js'),'utf8')).slice(0,16);
html=html.slice(0,reportEnd)+'<script src="./report-validation.js"></script>\n<script src="./report-photo-drafts.js?v='+reportPhotosRevision+'"></script>\n<script src="./report-forms.js?v='+reportFormsRevision+'"></script>\n<script src="./work-order-timeline.js"></script>\n'+html.slice(reportEnd);
const commandCenterRevision=hash(await readFile(path.join(root,'web/command-center.js'),'utf8')).slice(0,16);
html=html.slice(0,bodyEnd)+'<script src="./migration-overrides.js"></script>\n<script src="./maintenance.js"></script>\n<script src="./photo-refresh.js"></script>\n<script src="./ticket-ui.js"></script>\n<script src="./ticket-forms.js"></script>\n<script src="./psb-forms.js"></script>\n<script src="./staff-forms.js"></script>\n<script src="./voice-settings.js?v=20261129-verify-mask"></script>\n<script src="./command-center.js?v='+commandCenterRevision+'"></script>\n<link rel="stylesheet" href="./command-center.css?v=20261129">\n<script src="./work-inbox.js?v=20261129"></script>\n<link rel="stylesheet" href="./work-inbox.css?v=20261128">\n<link rel="stylesheet" href="./application-theme.css">\n'+html.slice(bodyEnd);
// Install before the original scripts: existing gdapRun and callback contracts remain intact.
const transportRevision=hash(await readFile(path.join(root,'web/gas-transport.js'),'utf8')).slice(0,16);
html=html.replace('<head>','<head>\n<script src="./config.js"></script>\n<script src="./gas-transport.js?v='+transportRevision+'"></script>');
const mapLocationRevision=hash(await readFile(path.join(root,'web/map-location.js'),'utf8')).slice(0,16);
html=html.replace('<head>','<head>\n<script src="./map-location.js?v='+mapLocationRevision+'"></script>');
// Preserve old ?page= links while serving the same standalone source views.
html=html.replace('<head>','<head>\n<script src="./page-router.js"></script>');
// Detect APK mode before first paint, rather than waiting for window.onload.
const homeBodyEnd=html.lastIndexOf('</body>');
html=html.slice(0,homeBodyEnd)+'<script src="./task-workflow.js"></script>\n'+html.slice(homeBodyEnd);
const workflowBodyEnd=html.lastIndexOf('</body>');
html=html.slice(0,workflowBodyEnd)+'<script src="./technician-home-model.js"></script>\n<script src="./technician-home.js"></script>\n<link rel="stylesheet" href="./technician-home.css">\n'+html.slice(workflowBodyEnd);
html=html.replace('<head>','<head>\n<link rel="stylesheet" href="./android-shell.css">\n<script src="./android-shell.js"></script>');
html=html.replace('</head>','<link rel="stylesheet" href="./workspace-theme.css">\n</head>');
html=html.replace('</head>','<link rel="stylesheet" href="./login-theme.css">\n</head>');
const voiceEnd=html.lastIndexOf('</body>');
// The channel controls are inert unless the assembled entry page loads this
// controller. Fingerprint both assets so a published fix replaces cached code.
const walkieRevision=hash(await readFile(path.join(root,'web/walkie-rooms.js'),'utf8')).slice(0,16);
const walkieStyleRevision=hash(await readFile(path.join(root,'web/walkie-rooms.css'),'utf8')).slice(0,16);
const voiceRoomsRevision=hash(await readFile(path.join(root,'web/voice-rooms.js'),'utf8')).slice(0,16);
const voiceRoomsStyleRevision=hash(await readFile(path.join(root,'web/voice-rooms.css'),'utf8')).slice(0,16);
const voiceCallsRevision=hash(await readFile(path.join(root,'web/voice-calls.js'),'utf8')).slice(0,16);
const voiceCallsStyleRevision=hash(await readFile(path.join(root,'web/voice-calls.css'),'utf8')).slice(0,16);
html=html.slice(0,voiceEnd)+'<script src="./voice-calls.js?v='+voiceCallsRevision+'"></script><script src="./voice-rooms.js?v='+voiceRoomsRevision+'"></script><link rel="stylesheet" href="./voice-rooms.css?v='+voiceRoomsStyleRevision+'"><link rel="stylesheet" href="./voice-calls.css?v='+voiceCallsStyleRevision+'"><script src="./apk-update-policy.js?v=20261129"></script><script src="./apk-updates.js?v=20261129"></script>'+html.slice(voiceEnd);
const walkieEnd=html.lastIndexOf('</body>');
html=html.slice(0,walkieEnd)+'<script src="./walkie-rooms.js?v='+walkieRevision+'"></script><link rel="stylesheet" href="./walkie-rooms.css?v='+walkieStyleRevision+'">\n'+html.slice(walkieEnd);
await writeFile(path.join(root,'web/index.html'),html);
for(const [filename,view] of Object.entries({'daftar-psb.html':'View_PSB_Publik','lapor-proyek.html':'View_LaporProyek'})){
 let page=expand(view).replace(/<\?=\s*appUrl\s*\?>/g,'./index.html').replace('<head>','<head>\n<script src="./config.js"></script>\n<script src="./gas-transport.js"></script>');
 if(view==='View_LaporProyek')page=projectReportSource(page,{photos:reportPhotosRevision,report:hash(await readFile(path.join(root,'web/project-report.js'),'utf8')).slice(0,16)});
 page=page.replace(/<html\b/,'<html data-gdap-theme="stitch"').replace(/<body\b/,'<body class="gdap-public"');
 page=page.replace(/(<body\b[^>]*>)/,'$1<script src="./public-theme.js"></script>');
 page=page.replace('</head>','<link rel="stylesheet" href="./application-theme.css">\n</head>');
 if(/<\?/.test(page)||!page.includes('./gas-transport.js'))throw Error('Supporting page assembly failed: '+filename);
 await writeFile(path.join(root,'web',filename),page);
}
const bundles={
 'network-ui-v1':['JS_NetworkVisual','JS_GIS_AssetAudit','JS_GIS_MapSearchLayers','JS_GIS_InventoryViews','JS_GIS_NetworkReadModel','JS_GIS_ManagementViews','JS_GIS_MapInspector','JS_GIS_MapLayout'],
 'core-editor-v1':['JS_GIS_CoreDraft','JS_GIS_CoreRpc','JS_GIS_CoreEditor']
};
for(const [bundle,names] of Object.entries(bundles)){
 const contents=names.map(name=>({name,content:files.get(name+'.html')}));
 if(contents.some(f=>typeof f.content!=='string'))throw Error('Missing bundle source');
 await writeFile(path.join(root,'web/modules',bundle+'.json'),JSON.stringify({bundle,revision:hash(JSON.stringify(contents)),files:contents}));
}
await writeFile(path.join(root,'active-source-manifest.json'),JSON.stringify({source:'app-source',backend:'supabase',files:manifest},null,2));
console.log(JSON.stringify({activeSourceFiles:manifest.length,backend:'supabase',frontendBytes:Buffer.byteLength(html),bundles:Object.keys(bundles)},null,2));
