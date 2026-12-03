export function projectReportSource(source,versions={}){
 const script=source.lastIndexOf('<script>'),end=source.indexOf('</script>',script);
 if(script<0||end<script||!source.slice(script,end).includes('async function kirimLaporan'))throw Error('Project report script marker changed');
 source=source.slice(0,script)+'<script src="./photo-refresh.js"></script>\n<script src="./report-validation.js"></script>\n<script src="./report-photo-drafts.js'+(versions.photos?'?v='+versions.photos:'')+'"></script>\n<script src="./project-report.js'+(versions.report?'?v='+versions.report:'')+'"></script>'+source.slice(end+9);
 const team=source.indexOf('<div class="row g-1">'),teamEnd=source.indexOf('\n             </div>',team);
 if(team<0||teamEnd<team)throw Error('Project team marker changed');
 source=source.slice(0,team)+'<div id="projectAssignedTeam" aria-live="polite"></div>'+source.slice(teamEnd+'\n             </div>'.length);
 return source.replace('Data otomatis terisi. Koreksi jika ada kesalahan dari Admin.','Identitas dan tim mengikuti penugasan tersimpan. Laporkan hasil, material dan lokasi aktual di bawah.');
}
