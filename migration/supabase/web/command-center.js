(function(root){
 'use strict';
 const doc=root.document,priority={normal:'Normal',important:'Penting',urgent:'Darurat'},retentionLabels={day:'hari',week:'minggu',month:'bulan',forever:'selamanya'};
 let owner='',context,sequence=0,detailSequence=0,busy=false,next=null,rows=[],detailModal,composeModal,detailBody,detailFooter,publishing=false,communicationRefreshAt=0,communicationRefreshRun=0,communicationRefreshPromise=null,communicationRefreshOwner='';
 const communicationCounts={rooms:null,walkie:null,announcements:null};
 const token=()=>root.localStorage.getItem('gdap_web_token')||'';
 const node=(tag,classes='',text)=>{const e=doc.createElement(tag);e.className=classes;if(text!==undefined)e.textContent=text;return e;};
 const button=(text,fn,classes='btn btn-outline-primary')=>{const e=node('button',classes,text);e.type='button';e.addEventListener('click',fn);return e;};
 const time=value=>value?new Date(value).toLocaleString('id-ID',{timeZone:'Asia/Jakarta'})+' WIB':'Belum';
 const get=id=>doc.getElementById(id);
 function renderCommunicationCount(){const badge=get('communicationMenuCount');if(!badge)return;const counts=Object.values(communicationCounts),ready=counts.every(Number.isSafeInteger),total=ready?counts.reduce((sum,count)=>sum+count,0):0;badge.hidden=!ready||total===0;if(badge.hidden){badge.textContent='0';badge.removeAttribute('aria-label');badge.removeAttribute('title');return;}const label=total+' item di Communication Center';badge.textContent=String(total);badge.setAttribute('aria-label',label);badge.title=label;}
 function setCommunicationCount(kind,count){if(!Object.prototype.hasOwnProperty.call(communicationCounts,kind))throw Error('Kategori hitungan Communication Center tidak valid.');if(count!==null&&(!Number.isSafeInteger(count)||count<0))throw Error('Hitungan Communication Center tidak valid.');communicationCounts[kind]=count;renderCommunicationCount();}
 function resetCommunicationCounts(){communicationRefreshRun++;communicationRefreshPromise=null;communicationRefreshAt=0;communicationRefreshOwner=token();for(const kind of Object.keys(communicationCounts))communicationCounts[kind]=null;renderCommunicationCount();}
 root.GDAP_COMMUNICATION_COUNTS=Object.freeze({set:setCommunicationCount,reset:resetCommunicationCounts});
 function communicationNavigation(){
  const home=get('communicationHome'),backBar=get('communicationBackBar'),back=get('communicationBack');
  const pages=Array.from(doc.querySelectorAll('[data-center-screen]')),triggers=Array.from(doc.querySelectorAll('[data-center-open]'));
  if(!home||!backBar||!back)return;
  let lastTrigger=null;
  function showHome(){
   home.hidden=false;backBar.hidden=true;
   for(const page of pages)page.hidden=true;
   for(const trigger of triggers)trigger.removeAttribute('aria-current');
   lastTrigger?.focus();lastTrigger=null;
  }
  for(const trigger of triggers){
   trigger.addEventListener('click',()=>{
    const page=pages.find(candidate=>candidate.dataset.centerScreen===trigger.dataset.centerOpen);
    if(!page)return;
    lastTrigger=trigger;home.hidden=true;backBar.hidden=false;
    for(const candidate of pages)candidate.hidden=candidate!==page;
    for(const item of triggers)item.removeAttribute('aria-current');
    trigger.setAttribute('aria-current','page');page.tabIndex=-1;page.focus();
   });
  }
  back.addEventListener('click',showHome);
  showHome();
 }
 async function rpc(method,input){const t=token();if(!t)throw Error('Silakan login kembali.');const response=await root.fetch(root.GDAP_CONFIG.rpcUrl,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+t},body:JSON.stringify({method,args:input===undefined?[]:[input]}),signal:AbortSignal.timeout(25000)});let body;try{body=await response.json();}catch{throw Error('Respons server belum tersedia. Periksa hasil sebelum mengirim ulang.');}if(!response.ok||!body.ok)throw Error(body.error?.message||'Permintaan belum berhasil.');if(t!==token())throw Error('Akun berubah. Buka ulang halaman.');return body.data;}
 function current(){const t=token();if(t!==owner){owner=t;context=null;next=null;rows=[];busy=false;publishing=false;sequence++;detailSequence++;resetCommunicationCounts();setAnnouncementCount(null,'Memuat pengumuman…');if(detailModal){root.bootstrap.Modal.getInstance(detailModal)?.hide();detailBody.replaceChildren();detailFooter.replaceChildren();}if(composeModal){root.bootstrap.Modal.getInstance(composeModal)?.hide();composeModal.remove();composeModal=null;}get('commandList')?.replaceChildren();if(get('commandCompose'))get('commandCompose').hidden=true;get('commandStatus')?.replaceChildren();}return t;}
 function badge(p){const e=node('span','command-priority',priority[p]||'Normal');e.dataset.priority=p;return e;}
 function controls(){for(const id of ['commandRefresh','commandFilter','commandMode','commandPriority','commandSearch','commandMore'])if(get(id))get(id).disabled=busy;if(get('commandMore'))get('commandMore').hidden=!next;}
 function setAnnouncementCount(count,label){const badge=get('communicationAnnouncementCount'),summary=get('communicationAnnouncementSummary');if(badge){badge.textContent=count===null?'…':String(count);badge.hidden=count===null||count===0;badge.title=label;}if(summary)summary.textContent=label;root.GDAP_COMMUNICATION_COUNTS.set('announcements',count);}
 async function refreshAnnouncementUnreadCount(t,run){let total=0,cursor=null;const seen=new Set();try{do{if(cursor){if(seen.has(cursor))throw Error('Daftar pengumuman belum dapat dihitung.');seen.add(cursor);}const page=await rpc('getCommandAnnouncements',{mode:'received',search:'',priority:'all',before:cursor});if(t!==token()||run!==communicationRefreshRun)return;if(!Array.isArray(page.items))throw Error('Daftar pengumuman belum dapat dihitung.');total+=page.items.length;cursor=page.nextCursor||null;}while(cursor);if(t===token()&&run===communicationRefreshRun)setAnnouncementCount(total,total+' pengumuman aktif');}catch(error){if(t===token()&&run===communicationRefreshRun)setAnnouncementCount(null,error.message||'Jumlah pengumuman belum dapat dihitung.');}}
 function refreshCommunicationCounts(force=false){const t=token();if(!t)return Promise.resolve();if(communicationRefreshOwner!==t){communicationRefreshOwner=t;communicationRefreshRun++;communicationRefreshPromise=null;communicationRefreshAt=0;}if(communicationRefreshPromise)return communicationRefreshPromise;if(!force&&Date.now()-communicationRefreshAt<45000)return Promise.resolve();const rooms=root.GDAP_VOICE_ROOMS?.refreshMenuCount,walkie=root.GDAP_WALKIE_ROOMS?.refreshMenuCount;
  const run=++communicationRefreshRun,refreshes=[refreshAnnouncementUnreadCount(t,run)];if(typeof rooms==='function')refreshes.push(rooms.call(root.GDAP_VOICE_ROOMS));if(typeof walkie==='function')refreshes.push(walkie.call(root.GDAP_WALKIE_ROOMS));communicationRefreshAt=Date.now();communicationRefreshPromise=Promise.all(refreshes).then(()=>{}).finally(()=>{if(run===communicationRefreshRun)communicationRefreshPromise=null;});return communicationRefreshPromise;}
 function render(){const box=get('commandList');if(!box)return;box.replaceChildren();for(const item of rows){const card=node('article','command-card');const head=node('div','d-flex flex-wrap align-items-center gap-2');head.append(badge(item.priority),node('span','small text-muted',time(item.at)));if(item.withdrawnAt)head.append(node('span','badge text-bg-secondary','Ditarik'));if(item.editedAt)head.append(node('span','small text-muted','Diedit'));card.append(head,node('h3','h5 mt-3',item.title),node('p','text-muted mb-2','Dari '+item.author));
  card.append(node('p','small',item.confirmedAt?'Dikonfirmasi dibaca · '+time(item.confirmedAt):'Belum dikonfirmasi dibaca'));if(item.expiresAt)card.append(node('p','small text-muted','Tayang sampai '+time(item.expiresAt)));
  if(item.total!=null)card.append(node('p','small fw-bold',item.confirmed+' / '+item.total+' penerima mengonfirmasi'));
  card.append(button('Buka pengumuman',()=>open(item.id)));box.append(card);
 }if(!rows.length)box.append(node('p','text-muted','Belum ada pengumuman yang sesuai.'));}
 async function load(append=false){const t=current();if(!get('commandList')||busy||!t)return;refreshCommunicationCounts();const run=++sequence;busy=true;controls();get('commandStatus').textContent='Memuat pengumuman…';
  try{context=await rpc('getCommandContext');if(t!==token()||run!==sequence)return;get('commandCompose').hidden=!context.canPublish;get('commandPublishedOption').hidden=!context.canPublish;if(!context.canPublish)get('commandMode').value='received';
   const result=await rpc('getCommandAnnouncements',{mode:get('commandMode').value,search:get('commandSearch').value.trim(),priority:get('commandPriority').value,before:append?next:null});if(t!==token()||run!==sequence)return;
   rows=append?rows.concat(result.items.filter(item=>!rows.some(old=>old.id===item.id))):result.items;next=result.nextCursor;render();get('commandStatus').textContent=result.unconfirmed+' pengumuman untuk Anda belum dikonfirmasi dibaca.';
  }catch(error){if(t===token()&&run===sequence)get('commandStatus').textContent=error.message||'Pengumuman belum dapat dimuat.';}finally{if(run===sequence){busy=false;controls();}}
 }
 function modal(id,title){const outer=node('div','modal fade');outer.id=id;outer.tabIndex=-1;outer.setAttribute('aria-labelledby',id+'Title');const dialog=node('div','modal-dialog modal-dialog-scrollable modal-lg'),content=node('div','modal-content'),head=node('div','modal-header'),heading=node('h2','modal-title h5',title);heading.id=id+'Title';head.append(heading,button('Tutup',()=>root.bootstrap.Modal.getOrCreateInstance(outer).hide(),'btn btn-outline-secondary'));const body=node('div','modal-body'),footer=node('div','modal-footer');content.append(head,body,footer);dialog.append(content);outer.append(dialog);doc.body.append(outer);return {outer,body,footer};}
 function detail(result,run,t){detailBody.replaceChildren();detailFooter.replaceChildren();detailBody.append(badge(result.priority),node('h3','h4 mt-3',result.title),node('p','small text-muted','Dari '+result.author+' · '+time(result.at)),node('div','command-message',result.body));
  if(result.editedAt)detailBody.append(node('p','small text-muted mt-2','Diedit: '+time(result.editedAt)));
  const state=node('p','mt-3 fw-bold',result.withdrawnAt?'Ditarik: '+time(result.withdrawnAt)+'. Penerima tidak bisa membuka pengumuman ini.':result.confirmedAt?'Dikonfirmasi dibaca · '+time(result.confirmedAt):result.recipient?'Anda belum mengonfirmasi pengumuman ini.':'Anda melihat pengumuman sebagai pengelola.');detailBody.append(state);
  if(!result.withdrawnAt&&result.recipient&&!result.confirmedAt){const confirm=button('Saya sudah membaca',async()=>{confirm.disabled=true;try{const updated=await rpc('confirmCommandAnnouncement',{id:result.id,revision:result.revision});if(t!==token()||run!==detailSequence)return;detail(updated,run,t);root.GDAP_INBOX?.refresh();load();}catch(error){if(t===token())state.textContent=error.message;}finally{confirm.disabled=false;}},'btn btn-primary');detailFooter.append(confirm);}
  if(Number.isSafeInteger(result.revision)){
   if(result.canManage&&!result.withdrawnAt){detailFooter.append(button('Edit',()=>manage('edit',result,run,t),'btn btn-outline-primary'),button('Tarik',()=>manage('withdraw',result,run,t),'btn btn-outline-warning'));}
   if(result.canDelete)detailFooter.append(button('Hapus Permanen',()=>manage('delete',result,run,t),'btn btn-outline-danger'));
  }
  if(Array.isArray(result.recipients)){const section=node('section','mt-4'),heading=node('h4','h6','Konfirmasi penerima'),table=node('table','table align-middle'),head=node('thead'),tr=node('tr');for(const title of ['Penerima','Dibuka','Dikonfirmasi'])tr.append(node('th','',title));head.append(tr);const body=node('tbody');for(const r of result.recipients){const row=node('tr');row.append(node('td','',r.name+' · '+r.role),node('td','small',time(r.readAt)),node('td','small',time(r.confirmedAt)));body.append(row);}table.append(head,body);const wrap=node('div','table-responsive');wrap.append(table);section.append(heading,wrap);detailBody.append(section);}
 }
 function manage(action,result,run,t){
  if(t!==token()||run!==detailSequence)return;
  detailBody.replaceChildren();detailFooter.replaceChildren();
  const label={edit:'Edit pengumuman',withdraw:'Tarik pengumuman',delete:'Hapus permanen'}[action];
  const form=node('form'),status=node('p','text-muted mt-3'),fields=[];let saving=false;
  status.setAttribute('role','status');
  detailBody.append(node('h3','h5',label),node('p','fw-bold',result.title),form);
  function field(name,tag,id,value=''){
   const wrap=node('div','mb-3'),label=node('label','form-label',name),control=node(tag,tag==='select'?'form-select':'form-control');
   control.id=id;label.htmlFor=id;control.value=value;control.required=true;
   wrap.append(label,control);form.append(wrap);fields.push(control);return control;
  }
  let title,body,level,confirmation;
  if(action==='edit'){
   title=field('Judul','input','commandEditTitle',result.title);title.maxLength=180;
   body=field('Isi pengumuman','textarea','commandEditBody',result.body);body.maxLength=6000;body.rows=5;
   level=field('Prioritas','select','commandEditPriority');
   for(const [value,name] of Object.entries(priority)){const option=node('option','',name);option.value=value;level.append(option);}level.value=result.priority;
   form.append(node('p','small text-muted','Penerima tetap sama. Jika isi berubah, mereka perlu konfirmasi baca lagi.'));
  }else if(action==='withdraw'){
   form.append(node('p','','Pengumuman hilang dari daftar penerima. Riwayat dan konfirmasi baca tetap tersedia bagi pengelola.'));
  }else{
   form.append(node('p','','Isi dan konfirmasi baca dihapus dari aplikasi dan tidak bisa dipulihkan lewat menu ini. Notifikasi yang sudah terkirim tidak bisa ditarik kembali.'));
   confirmation=field('Ketik HAPUS untuk mengonfirmasi','input','commandDeleteConfirmation');confirmation.autocomplete='off';
  }
  const cancel=button('Batal',()=>detail(result,run,t),'btn btn-outline-secondary');
  const submit=node('button',action==='delete'?'btn btn-danger':action==='withdraw'?'btn btn-warning':'btn btn-primary',action==='edit'?'Simpan perubahan':action==='withdraw'?'Ya, tarik pengumuman':'Ya, hapus permanen');
  submit.type='submit';const actions=node('div','d-flex flex-wrap gap-2');actions.append(cancel,submit);form.append(status,actions);
  form.addEventListener('submit',async event=>{
   event.preventDefault();if(saving||t!==token()||run!==detailSequence)return;
   if(action==='delete'&&confirmation.value.trim()!=='HAPUS'){status.textContent='Ketik HAPUS untuk melanjutkan.';confirmation.focus();return;}
   if(action==='edit'&&(!title.value.trim()||!body.value.trim())){status.textContent='Isi judul dan pesan.';return;}
   const payload={id:result.id,revision:result.revision};
   if(action==='edit')Object.assign(payload,{title:title.value.trim(),body:body.value.trim(),priority:level.value});
   if(action==='delete')payload.confirmation=confirmation.value.trim();
   saving=true;for(const field of [...fields,cancel,submit])field.disabled=true;status.textContent='Menyimpan…';
   try{
    const updated=await rpc({edit:'editCommandAnnouncement',withdraw:'withdrawCommandAnnouncement',delete:'deleteCommandAnnouncement'}[action],payload);
    if(t!==token()||run!==detailSequence)return;
    if(!updated.changed){detail(result,run,t);return;}
    detailSequence++;root.bootstrap.Modal.getOrCreateInstance(detailModal).hide();
    root.GDAP_INBOX?.refresh();refreshCommunicationCounts(true);await load();
    if(t===token())get('commandStatus').textContent={edit:'Perubahan disimpan.',withdraw:'Pengumuman ditarik. Lihat riwayat di daftar Semua pengumuman terkirim.',delete:'Pengumuman dihapus permanen.'}[action];
   }catch(error){if(t===token()&&run===detailSequence)status.textContent=error.message;}
   finally{saving=false;for(const field of [...fields,cancel,submit])field.disabled=false;}
  });
  (fields[0]||cancel).focus();
 }
 async function open(id){const t=current();if(!t)return;const run=++detailSequence;if(!detailModal){const m=modal('commandDetailModal','Pengumuman tim');detailModal=m.outer;detailBody=m.body;detailFooter=m.footer;}
  detailBody.replaceChildren(node('p','','Memuat pengumuman…'));detailFooter.replaceChildren();root.bootstrap.Modal.getOrCreateInstance(detailModal).show();
  try{const result=await rpc('getCommandAnnouncement',{id});if(t!==token()||run!==detailSequence)return;detail(result,run,t);root.GDAP_INBOX?.refresh();refreshCommunicationCounts(true);}catch(error){if(t===token()&&run===detailSequence)detailBody.replaceChildren(node('p','text-danger',error.message));}
 }
 function compose(){current();if(!context?.canPublish||publishing)return;if(composeModal){root.bootstrap.Modal.getOrCreateInstance(composeModal).show();return;}
  const t=owner,m=modal('commandComposeModal','Buat pengumuman');composeModal=m.outer;const form=node('form'),fields=[];
  function field(label,tag,id){const wrapper=node('div','mb-3'),text=node('label','form-label',label);text.htmlFor=id;const input=node(tag,'form-control');input.id=id;wrapper.append(text,input);form.append(wrapper);fields.push(input);return input;}
  const title=field('Judul','input','commandTitle');title.maxLength=180;title.required=true;
  const message=field('Isi pengumuman','textarea','commandMessage');message.maxLength=6000;message.rows=6;message.required=true;
  const level=field('Prioritas','select','commandLevel');for(const [value,text] of Object.entries(priority)){const option=node('option','',text);option.value=value;level.append(option);}
  const retentionValue=field('Tampilkan selama','input','commandRetentionValue');retentionValue.type='number';retentionValue.min='1';retentionValue.max='12';retentionValue.value='1';retentionValue.required=true;
  const retentionUnit=field('Satuan masa tampil','select','commandRetentionUnit');for(const [value,text] of Object.entries(retentionLabels)){const option=node('option','',text);option.value=value;retentionUnit.append(option);}retentionUnit.value='month';
  function retentionLimit(){return retentionUnit.value==='day'?365:retentionUnit.value==='week'?52:12;}
  function normalizeRetention(){const forever=retentionUnit.value==='forever';retentionValue.closest?.('.mb-3')&&(retentionValue.closest('.mb-3').hidden=forever);retentionValue.disabled=forever;retentionValue.required=!forever;if(forever)return;retentionValue.max=String(retentionLimit());const value=Number(retentionValue.value);if(!Number.isInteger(value)||value<1)retentionValue.value='1';else if(value>retentionLimit())retentionValue.value=String(retentionLimit());}
  const scope=field('Penerima','select','commandScope');for(const [value,text] of [['all','Semua akun aktif'],['roles','Pilih role'],['users','Pilih akun']]){const option=node('option','',text);option.value=value;scope.append(option);}
  const choices=node('fieldset','command-choices mb-3'),legend=node('legend','h6','Pilih penerima');choices.append(legend);form.append(choices);
  let selectedRoles=new Set(),selectedUsers=new Set(),reviewed='',request;
  function audience(){choices.replaceChildren(legend);choices.hidden=scope.value==='all';const values=scope.value==='roles'?[...new Set(context.users.map(u=>u.role))].sort().map(role=>({id:role,name:role})):context.users;
   for(const user of values){const label=node('label','command-choice'),checkbox=node('input','form-check-input');checkbox.type='checkbox';const selected=scope.value==='roles'?selectedRoles:selectedUsers;checkbox.checked=selected.has(user.id);checkbox.addEventListener('change',()=>{checkbox.checked?selected.add(user.id):selected.delete(user.id);invalidate();});label.append(checkbox,node('span','',user.name+(scope.value==='users'?' · '+user.role:'')));choices.append(label);}
  }
  const status=node('p','text-muted');status.setAttribute('role','status');const preview=node('article','command-card mb-3');preview.hidden=true;const submit=node('button','btn btn-primary','Pratinjau pengumuman');submit.type='submit';form.append(status,preview,submit);m.body.append(form);
  function invalidate(){reviewed='';preview.hidden=true;submit.textContent='Pratinjau pengumuman';}
  function data(){return {title:title.value.trim(),body:message.value.trim(),priority:level.value,...(retentionUnit.value==='forever'?{}:{retentionValue:Number(retentionValue.value)}),retentionUnit:retentionUnit.value,scope:scope.value,...scope.value==='roles'?{roles:[...selectedRoles].sort()}:scope.value==='users'?{users:[...selectedUsers].sort()}: {}};}
  function recipients(d){return context.users.filter(u=>d.scope==='all'||d.scope==='roles'&&d.roles.includes(u.role)||d.scope==='users'&&d.users.includes(u.id));}
  form.addEventListener('input',invalidate);scope.addEventListener('change',()=>{audience();invalidate();});level.addEventListener('change',invalidate);retentionUnit.addEventListener('change',()=>{normalizeRetention();invalidate();});retentionValue.addEventListener('change',normalizeRetention);audience();normalizeRetention();
  composeModal.addEventListener('hide.bs.modal',event=>{if(publishing&&t===token())event.preventDefault();});
  form.addEventListener('submit',async event=>{event.preventDefault();if(publishing||t!==token())return;const input=data(),serialized=JSON.stringify(input),count=recipients(input).length;
   if(!input.title||!input.body||!count||input.retentionUnit!=='forever'&&(!Number.isInteger(input.retentionValue)||input.retentionValue<1||input.retentionValue>retentionLimit())){status.textContent='Isi judul, pesan, masa tampil, dan pilih minimal satu penerima aktif.';return;}
   if(reviewed!==serialized){reviewed=serialized;preview.replaceChildren(badge(input.priority),node('h3','h5 mt-3',input.title),node('div','command-message',input.body),node('p','small','Masa tampil: '+(input.retentionUnit==='forever'?'Selamanya':input.retentionValue+' '+retentionLabels[input.retentionUnit])),node('p','mt-3 fw-bold','Dikirim ke '+count+' akun aktif.'));preview.hidden=false;submit.textContent='Terbitkan ke '+count+' penerima';status.textContent='Periksa isi, masa tampil, dan penerima sebelum menerbitkan.';return;}
   if(!request||request.serialized!==serialized)request={serialized,id:root.crypto.randomUUID()};publishing=true;for(const e of form.querySelectorAll('input,textarea,select,button'))e.disabled=true;status.textContent='Menerbitkan pengumuman…';
   try{const result=await rpc('publishCommandAnnouncement',{...input,requestId:request.id});if(t!==token())return;publishing=false;root.bootstrap.Modal.getOrCreateInstance(composeModal).hide();composeModal.remove();composeModal=null;get('commandMode').value='published';await load();refreshCommunicationCounts(true);get('commandStatus').textContent='Pengumuman diterbitkan untuk '+result.recipients+' penerima. Push mengikuti izin dan koneksi perangkat.';root.GDAP_INBOX?.refresh();}
   catch(error){if(t===token())status.textContent=(error.message||'Status penerbitan belum pasti.')+' Isian dipertahankan. Jika mengulang tanpa mengubah isi, permintaan yang sama digunakan.';}
   finally{publishing=false;for(const e of form.querySelectorAll('input,textarea,select,button'))e.disabled=false;}
  });
  root.bootstrap.Modal.getOrCreateInstance(composeModal).show();
 }
 doc.addEventListener('DOMContentLoaded',()=>{communicationNavigation();get('commandRefresh')?.addEventListener('click',()=>load());get('commandFilter')?.addEventListener('click',()=>load());get('commandMode')?.addEventListener('change',()=>load());get('commandMore')?.addEventListener('click',()=>load(true));get('commandCompose')?.addEventListener('click',compose);get('commandSearch')?.addEventListener('keydown',event=>{if(event.key==='Enter')load();});});
 root.addEventListener('pagehide',()=>{sequence++;detailSequence++;});
 root.GDAP_COMMAND=Object.freeze({load,open,refreshCounts:refreshCommunicationCounts,sync(){root.GDAP_VOICE_SETTINGS?.sync();root.GDAP_VOICE?.sync();root.GDAP_VOICE_ROOMS?.sync();root.GDAP_WALKIE_ROOMS?.sync();const t=current();if(t)refreshCommunicationCounts();return t;}});
})(window);
