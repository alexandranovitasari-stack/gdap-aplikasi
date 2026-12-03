(function(root){
 'use strict';
 const pending=new Set(),requests=new Map(),doc=root.document,str=v=>String(v==null?'':v).trim(),key=v=>str(v).toLowerCase();
 function assigned(row){
  const p=(root.aksesSaya||{}).tugas||{},name=key((root.userLogin||{}).nama);
  return !!(p.lihat&&p.edit&&name&&row&&str(row.ID_WO)&&str(row.Nama_Teknisi).split(',').map(key).includes(name));
 }
 function canStart(row){return assigned(row)&&!str(row.Waktu_Mulai)&&!str(row.Waktu_Dilanjutkan)&&/^(BARU|DARURAT|PROSES|DIKERJAKAN|IN PROGRESS)$/.test(str(row.Status_Pengerjaan||row.Status||'Baru').toUpperCase());}
 function canResume(row){return assigned(row)&&key(row.Status_Pengerjaan||row.Status)==='pending';}
 function time(value){const date=new Date(value);return isNaN(date)?str(value):new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(date)+' WIB';}
 function mount(parent,row,refresh){
  const box=doc.createElement('div');box.className='gdap-task-workflow';
  function paint(){
   box.replaceChildren();
   function info(value){const p=doc.createElement('p');p.className='small text-muted text-break mb-2';p.textContent=value;box.appendChild(p);}
   if(str(row.Waktu_Mulai))info('Mulai '+time(row.Waktu_Mulai)+(row.Dimulai_Oleh?' · '+str(row.Dimulai_Oleh):''));
   if(str(row.Waktu_Dilanjutkan)){info('Dilanjutkan '+time(row.Waktu_Dilanjutkan)+(row.Dilanjutkan_Oleh?' · '+str(row.Dilanjutkan_Oleh):''));if(!str(row.Waktu_Mulai))info('Waktu mulai awal belum tercatat.');}
   const resume=canResume(row),eligible=()=>resume?canResume(row):canStart(row),label=resume?'Lanjutkan pengerjaan':'Mulai pengerjaan';
   if(resume){const note=str(row.Catatan_Laporan||row.Laporan_Teknisi||row.Catatan_Tugas);info('Catatan pending: '+(note||'Belum tercatat. Periksa instruksi tugas atau hubungi koordinator.'));}
   if(!eligible())return;
   const button=doc.createElement('button');button.type='button';button.className='btn btn-primary w-100 mb-2';button.style.minHeight='44px';button.textContent=label;box.appendChild(button);
   button.addEventListener('click',async()=>{
    const id=str(row.ID_WO),owner=root.localStorage.getItem('gdap_web_token'),name=(root.userLogin||{}).nama;
    const owned=()=>owner===root.localStorage.getItem('gdap_web_token')&&name===(root.userLogin||{}).nama;
    if(!eligible()||pending.has(id))return;pending.add(id);button.disabled=true;const requestKey=owner+'|'+id;
    try{
     const answer=await root.Swal.fire({title:label+'?',text:'Status '+id+' menjadi Proses. '+(resume?'Waktu mulai pertama dan catatan pending tetap disimpan.':'Waktu mulai dicatat oleh server.'),icon:'question',showCancelButton:true,confirmButtonText:label,cancelButtonText:'Batal'});
     if(!owned()||!answer.isConfirmed||!eligible()){pending.delete(id);button.disabled=false;return;}
     if(resume&&!requests.has(requestKey))requests.set(requestKey,root.crypto.randomUUID());
     button.textContent='Menyimpan…';
     const run=root.gdapRun.withSuccessHandler(receipt=>{
      pending.delete(id);if(!owned())return;
      if(!receipt||!str(resume?receipt.resumedAt:receipt.startedAt)){button.disabled=false;button.textContent=label;root.Swal.fire('Belum terkonfirmasi','Muat ulang tugas untuk memeriksa status sebelum mencoba kembali.','warning');return;}
      requests.delete(requestKey);row.Waktu_Mulai=receipt.startedAt||row.Waktu_Mulai||'';row.Dimulai_Oleh=receipt.startedBy||row.Dimulai_Oleh||'';row.Status_Pengerjaan=receipt.status;
      if(resume){row.Waktu_Dilanjutkan=receipt.resumedAt;row.Dilanjutkan_Oleh=receipt.resumedBy;}paint();
      if(typeof refresh==='function')refresh();
      root.Swal.fire(resume?'Pengerjaan dilanjutkan':'Pengerjaan dimulai',(resume?'Dilanjutkan ':'Waktu mulai ')+time(resume?receipt.resumedAt:receipt.startedAt),'success');
     }).withFailureHandler(error=>{
      pending.delete(id);if(!owned())return;button.disabled=false;button.textContent=label;root.Swal.fire('Belum berhasil',str(error&&error.message)||'Periksa koneksi, muat ulang status tugas, lalu coba kembali.','error');
     });
     if(resume)run.resumeWorkOrder(id,requests.get(requestKey));else run.startWorkOrder(id);
    }catch(error){pending.delete(id);if(owned()){button.disabled=false;button.textContent=label;root.Swal.fire('Belum berhasil',str(error&&error.message)||'Silakan coba kembali.','error');}}
   });
  }
  paint();if(box.children.length)parent.appendChild(box);return box;
 }
 root.GDAP_TASK_FLOW=Object.freeze({canStart,canResume,mount,time});
})(window);
