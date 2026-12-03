(function(root){
 'use strict';
 const doc=root.document,text=v=>String(v==null?'':v);let modal,body,title,reload,sequence=0,currentId='',owner='';
 const labels={created:'Tugas dibuat',assigned:'Penugasan diperbarui',started:'Pengerjaan dimulai',pending:'Pekerjaan pending',resumed:'Pengerjaan dilanjutkan',completed:'Pekerjaan selesai',cancelled:'Pekerjaan dibatalkan',reopened:'Tugas dibuka kembali',report_updated:'Laporan diperbarui',status_changed:'Status diperbarui',deleted:'Tugas dihapus'};
 function node(tag,css,value){const e=doc.createElement(tag);if(css)e.className=css;if(value!=null)e.textContent=text(value);return e;}
 function time(value){const date=new Date(value);return !value||isNaN(date)?'Waktu belum tercatat':new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'}).format(date)+' WIB';}
 function recordedTime(value){return /^\d{4}-\d{2}-\d{2}T/.test(text(value))?time(value):text(value);}
 function duration(value){if(typeof value!=='number'||!Number.isFinite(value)||value<0)return 'Belum dapat dihitung';const s=Math.floor(value),h=Math.floor(s/3600),m=Math.floor(s%3600/60);return (h?h+' jam ':'')+(m?m+' menit ':'')+(!h&&!m?s+' detik':'');}
 function ensure(){
  if(modal)return;
  modal=node('div','modal fade');modal.id='woTimelineModal';modal.tabIndex=-1;modal.setAttribute('aria-labelledby','woTimelineTitle');
  const dialog=node('div','modal-dialog modal-lg modal-dialog-scrollable'),content=node('div','modal-content'),header=node('div','modal-header');title=node('h5','modal-title','Riwayat & durasi');title.id='woTimelineTitle';
  const close=node('button','btn-close');close.type='button';close.setAttribute('aria-label','Tutup riwayat');close.setAttribute('data-bs-dismiss','modal');header.append(title,close);
  body=node('div','modal-body');body.setAttribute('aria-live','polite');const footer=node('div','modal-footer');reload=node('button','btn btn-outline-primary','Muat ulang riwayat');reload.type='button';reload.style.minHeight='44px';reload.addEventListener('click',()=>open(currentId));footer.appendChild(reload);content.append(header,body,footer);dialog.appendChild(content);modal.appendChild(dialog);doc.body.appendChild(modal);
  modal.addEventListener('hidden.bs.modal',()=>{++sequence;body.replaceChildren();owner='';});
 }
 function render(data){
  body.replaceChildren();body.appendChild(node('p','small text-muted text-break',text(data.id)+' · '+text(data.status)));
  const d=data.duration||{},grid=node('div','row g-2 mb-3');
  [['Kerja aktif',d.activeSeconds],['Jeda pending',d.pendingSeconds],['Durasi keseluruhan',d.elapsedSeconds]].forEach(([label,value])=>{const col=node('div','col-12 col-sm-4'),card=node('div','border rounded p-3 h-100');card.append(node('p','small text-muted mb-1',label),node('strong','d-block text-break',duration(value)));col.appendChild(card);grid.appendChild(col);});body.appendChild(grid);
  if(!d.complete)body.appendChild(node('p','alert alert-warning',d.reason==='NO_RECORDED_START'?(data.recordedStart?'Durasi belum dapat dihitung karena riwayat perpindahan status sejak waktu mulai belum lengkap. Waktu mulai tersimpan tetap ditampilkan.':'Durasi belum dapat dihitung karena waktu mulai belum tercatat dalam riwayat. Data lama tetap ditampilkan tanpa perkiraan waktu kerja.'):'Sebagian perpindahan status belum tercatat lengkap. Durasi kerja belum dapat dipastikan.'));
  if(d.startedAt||data.recordedStart)body.appendChild(node('p','small mb-1','Mulai: '+(d.startedAt?time(d.startedAt):recordedTime(data.recordedStart))));
  if(d.endedAt||data.recordedFinish)body.appendChild(node('p','small mb-1','Selesai / ditutup: '+(d.endedAt?time(d.endedAt):recordedTime(data.recordedFinish))));
  body.appendChild(node('p','small text-muted','Kerja aktif tidak mencakup jeda pending. Dihitung sampai '+time(d.asOf)+'. Tekan Muat ulang riwayat untuk memperbarui.'));
  const events=Array.isArray(data.events)?data.events:[];
  if(data.truncated)body.appendChild(node('p','small text-muted','Menampilkan 100 kejadian terbaru dari '+text(data.totalEvents)+'. Durasi tetap dihitung dari seluruh riwayat yang tercatat.'));
  if(!events.length)body.appendChild(node('p','border rounded p-3','Belum ada perpindahan status yang tercatat sejak fitur riwayat ini diaktifkan.'));
  const list=node('ol','list-unstyled mb-0');events.forEach(event=>{const row=node('li','border rounded p-3 mb-2');row.append(node('strong','d-block',labels[event.kind]||'Perubahan pekerjaan'),node('p','small text-muted mb-1',time(event.at)));if(event.actor)row.appendChild(node('p','small mb-1','Oleh: '+text(event.actor)));row.appendChild(node('p','small mb-1','Status: '+(event.from?text(event.from)+' → ':'')+text(event.to)));if(event.team)row.appendChild(node('p','small text-break mb-1','Tim: '+text(event.team)));if(event.note){const note=node('p','small text-break mb-0',event.note);note.style.whiteSpace='pre-wrap';row.appendChild(note);}list.appendChild(row);});body.appendChild(list);
 }
 function open(id){
  ensure();currentId=text(id);owner=root.localStorage.getItem('gdap_web_token')||'';const token=owner,name=(root.userLogin||{}).nama,run=++sequence;const owned=()=>run===sequence&&token===(root.localStorage.getItem('gdap_web_token')||'')&&name===(root.userLogin||{}).nama;
  title.textContent='Riwayat & durasi';body.replaceChildren(node('p','text-muted','Memuat riwayat pekerjaan…'));reload.disabled=true;
  const previous=doc.querySelector('.modal.show:not(#woTimelineModal)');if(previous){previous.addEventListener('hidden.bs.modal',()=>{if(owned())root.bootstrap.Modal.getOrCreateInstance(modal).show();},{once:true});root.bootstrap.Modal.getOrCreateInstance(previous).hide();}else root.bootstrap.Modal.getOrCreateInstance(modal).show();
  const runner=root.gdapRun||root.google?.script?.run;
  runner.withSuccessHandler(data=>{if(!owned())return;reload.disabled=false;if(!data||!Array.isArray(data.events)){body.replaceChildren(node('p','alert alert-warning','Riwayat belum dapat dibaca. Muat ulang untuk mencoba kembali.'));return;}render(data);}).withFailureHandler(error=>{if(!owned())return;reload.disabled=false;body.replaceChildren(node('p','alert alert-warning','Riwayat belum tersedia: '+text(error&&error.message||'Periksa koneksi dan coba kembali.')));}).getWorkOrderTimeline(currentId);
 }
 function button(parent,id){const b=node('button','btn btn-outline-primary w-100 mb-2','Riwayat & durasi');b.type='button';b.style.minHeight='44px';b.addEventListener('click',()=>open(id));parent.appendChild(b);return b;}
 root.GDAP_WO_TIMELINE=Object.freeze({open,button,duration,time});
})(window);
