(function(root){
 'use strict';
 const doc=root.document,priority={normal:'Normal',important:'Penting',urgent:'Darurat'};
 let owner='',context,sequence=0,detailSequence=0,busy=false,next=null,rows=[],detailModal,composeModal,detailBody,detailFooter,publishing=false;
 const token=()=>root.localStorage.getItem('gdap_web_token')||'';
 const node=(tag,classes='',text)=>{const e=doc.createElement(tag);e.className=classes;if(text!==undefined)e.textContent=text;return e;};
 const button=(text,fn,classes='btn btn-outline-primary')=>{const e=node('button',classes,text);e.type='button';e.addEventListener('click',fn);return e;};
 const time=value=>value?new Date(value).toLocaleString('id-ID',{timeZone:'Asia/Jakarta'})+' WIB':'Belum';
 const get=id=>doc.getElementById(id);
 function menuCount(count){const badge=get('announcementCount');if(badge){if(count===null)badge.hidden=true;else{badge.textContent=String(count);badge.hidden=count===0;badge.setAttribute('aria-label','Pengumuman belum dikonfirmasi: '+count);}}root.GDAP_COMMUNICATION_BADGES?.set('announcements',count);}
 async function rpc(method,input){const t=token();if(!t)throw Error('Silakan login kembali.');const response=await root.fetch(root.GDAP_CONFIG.rpcUrl,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+t},body:JSON.stringify({method,args:input===undefined?[]:[input]}),signal:AbortSignal.timeout(25000)});let body;try{body=await response.json();}catch{throw Error('Respons server belum tersedia. Periksa hasil sebelum mengirim ulang.');}if(!response.ok||!body.ok)throw Error(body.error?.message||'Permintaan belum berhasil.');if(t!==token())throw Error('Akun berubah. Buka ulang halaman.');return body.data;}
 function current(){const t=token();if(t!==owner){owner=t;context=null;next=null;rows=[];busy=false;publishing=false;sequence++;detailSequence++;menuCount(null);if(detailModal){root.bootstrap.Modal.getInstance(detailModal)?.hide();detailBody.replaceChildren();detailFooter.replaceChildren();}if(composeModal){root.bootstrap.Modal.getInstance(composeModal)?.hide();composeModal.remove();composeModal=null;}get('commandList')?.replaceChildren();if(get('commandCompose'))get('commandCompose').hidden=true;get('commandStatus')?.replaceChildren();}return t;}
 function badge(p){const e=node('span','command-priority',priority[p]||'Normal');e.dataset.priority=p;return e;}
 function controls(){for(const id of ['commandRefresh','commandFilter','commandMode','commandPriority','commandSearch','commandMore'])if(get(id))get(id).disabled=busy;if(get('commandMore'))get('commandMore').hidden=!next;}
 function render(){const box=get('commandList');if(!box)return;box.replaceChildren();for(const item of rows){const card=node('article','command-card');const head=node('div','d-flex flex-wrap align-items-center gap-2');head.append(badge(item.priority),node('span','small text-muted',time(item.at)));card.append(head,node('h3','h5 mt-3',item.title),node('p','text-muted mb-2','Dari '+item.author));
  card.append(node('p','small',item.confirmedAt?'Dikonfirmasi dibaca · '+time(item.confirmedAt):'Belum dikonfirmasi dibaca'));
  if(item.total!=null)card.append(node('p','small fw-bold',item.confirmed+' / '+item.total+' penerima mengonfirmasi'));
  card.append(button('Buka pengumuman',()=>open(item.id)));box.append(card);
 }if(!rows.length)box.append(node('p','text-muted','Belum ada pengumuman yang sesuai.'));}
 async function load(append=false){const t=current();if(!get('commandList')||busy||!t)return;const run=++sequence;busy=true;controls();get('commandStatus').textContent='Memuat pengumuman…';
  try{context=await rpc('getCommandContext');if(t!==token()||run!==sequence)return;get('commandCompose').hidden=!context.canPublish;get('commandPublishedOption').hidden=!context.canPublish;if(!context.canPublish)get('commandMode').value='received';
   const result=await rpc('getCommandAnnouncements',{mode:get('commandMode').value,search:get('commandSearch').value.trim(),priority:get('commandPriority').value,before:append?next:null});if(t!==token()||run!==sequence)return;
   rows=append?rows.concat(result.items.filter(item=>!rows.some(old=>old.id===item.id))):result.items;next=result.nextCursor;menuCount(result.unconfirmed);render();get('commandStatus').textContent=result.unconfirmed+' pengumuman untuk Anda belum dikonfirmasi dibaca.';
  }catch(error){if(t===token()&&run===sequence)get('commandStatus').textContent=error.message||'Pengumuman belum dapat dimuat.';}finally{if(run===sequence){busy=false;controls();}}
 }
 function modal(id,title){const outer=node('div','modal fade');outer.id=id;outer.tabIndex=-1;outer.setAttribute('aria-labelledby',id+'Title');const dialog=node('div','modal-dialog modal-dialog-scrollable modal-lg'),content=node('div','modal-content'),head=node('div','modal-header'),heading=node('h2','modal-title h5',title);heading.id=id+'Title';head.append(heading,button('Tutup',()=>root.bootstrap.Modal.getOrCreateInstance(outer).hide(),'btn btn-outline-secondary'));const body=node('div','modal-body'),footer=node('div','modal-footer');content.append(head,body,footer);dialog.append(content);outer.append(dialog);doc.body.append(outer);return {outer,body,footer};}
 function detail(result,run,t){detailBody.replaceChildren();detailFooter.replaceChildren();detailBody.append(badge(result.priority),node('h3','h4 mt-3',result.title),node('p','small text-muted','Dari '+result.author+' · '+time(result.at)),node('div','command-message',result.body));
  const state=node('p','mt-3 fw-bold',result.confirmedAt?'Dikonfirmasi dibaca · '+time(result.confirmedAt):result.recipient?'Anda belum mengonfirmasi pengumuman ini.':'Anda melihat pengumuman sebagai pengelola.');detailBody.append(state);
  if(result.recipient&&!result.confirmedAt){const confirm=button('Saya sudah membaca',async()=>{confirm.disabled=true;try{const updated=await rpc('confirmCommandAnnouncement',{id:result.id});if(t!==token()||run!==detailSequence)return;detail(updated,run,t);root.GDAP_INBOX?.refresh();load();}catch(error){if(t===token())state.textContent=error.message;}finally{confirm.disabled=false;}},'btn btn-primary');detailFooter.append(confirm);}
  if(Array.isArray(result.recipients)){const section=node('section','mt-4'),heading=node('h4','h6','Konfirmasi penerima'),table=node('table','table align-middle'),head=node('thead'),tr=node('tr');for(const title of ['Penerima','Dibuka','Dikonfirmasi'])tr.append(node('th','',title));head.append(tr);const body=node('tbody');for(const r of result.recipients){const row=node('tr');row.append(node('td','',r.name+' · '+r.role),node('td','small',time(r.readAt)),node('td','small',time(r.confirmedAt)));body.append(row);}table.append(head,body);const wrap=node('div','table-responsive');wrap.append(table);section.append(heading,wrap);detailBody.append(section);}
 }
 async function open(id){const t=current();if(!t)return;const run=++detailSequence;if(!detailModal){const m=modal('commandDetailModal','Pengumuman tim');detailModal=m.outer;detailBody=m.body;detailFooter=m.footer;}
  detailBody.replaceChildren(node('p','','Memuat pengumuman…'));detailFooter.replaceChildren();root.bootstrap.Modal.getOrCreateInstance(detailModal).show();
  try{const result=await rpc('getCommandAnnouncement',{id});if(t!==token()||run!==detailSequence)return;detail(result,run,t);root.GDAP_INBOX?.refresh();}catch(error){if(t===token()&&run===detailSequence)detailBody.replaceChildren(node('p','text-danger',error.message));}
 }
 function compose(){current();if(!context?.canPublish||publishing)return;if(composeModal){root.bootstrap.Modal.getOrCreateInstance(composeModal).show();return;}
  const t=owner,m=modal('commandComposeModal','Buat pengumuman');composeModal=m.outer;const form=node('form'),fields=[];
  function field(label,tag,id){const wrapper=node('div','mb-3'),text=node('label','form-label',label);text.htmlFor=id;const input=node(tag,'form-control');input.id=id;wrapper.append(text,input);form.append(wrapper);fields.push(input);return input;}
  const title=field('Judul','input','commandTitle');title.maxLength=180;title.required=true;
  const message=field('Isi pengumuman','textarea','commandMessage');message.maxLength=6000;message.rows=6;message.required=true;
  const level=field('Prioritas','select','commandLevel');for(const [value,text] of Object.entries(priority)){const option=node('option','',text);option.value=value;level.append(option);}
  const scope=field('Penerima','select','commandScope');for(const [value,text] of [['all','Semua akun aktif'],['roles','Pilih role'],['users','Pilih akun']]){const option=node('option','',text);option.value=value;scope.append(option);}
  const choices=node('fieldset','command-choices mb-3'),legend=node('legend','h6','Pilih penerima');choices.append(legend);form.append(choices);
  let selectedRoles=new Set(),selectedUsers=new Set(),reviewed='',request;
  function audience(){choices.replaceChildren(legend);choices.hidden=scope.value==='all';const values=scope.value==='roles'?[...new Set(context.users.map(u=>u.role))].sort().map(role=>({id:role,name:role})):context.users;
   for(const user of values){const label=node('label','command-choice'),checkbox=node('input','form-check-input');checkbox.type='checkbox';const selected=scope.value==='roles'?selectedRoles:selectedUsers;checkbox.checked=selected.has(user.id);checkbox.addEventListener('change',()=>{checkbox.checked?selected.add(user.id):selected.delete(user.id);invalidate();});label.append(checkbox,node('span','',user.name+(scope.value==='users'?' · '+user.role:'')));choices.append(label);}
  }
  const status=node('p','text-muted');status.setAttribute('role','status');const preview=node('article','command-card mb-3');preview.hidden=true;const submit=node('button','btn btn-primary','Pratinjau pengumuman');submit.type='submit';form.append(status,preview,submit);m.body.append(form);
  function invalidate(){reviewed='';preview.hidden=true;submit.textContent='Pratinjau pengumuman';}
  function data(){return {title:title.value.trim(),body:message.value.trim(),priority:level.value,scope:scope.value,...scope.value==='roles'?{roles:[...selectedRoles].sort()}:scope.value==='users'?{users:[...selectedUsers].sort()}: {}};}
  function recipients(d){return context.users.filter(u=>d.scope==='all'||d.scope==='roles'&&d.roles.includes(u.role)||d.scope==='users'&&d.users.includes(u.id));}
  form.addEventListener('input',invalidate);scope.addEventListener('change',()=>{audience();invalidate();});level.addEventListener('change',invalidate);audience();
  composeModal.addEventListener('hide.bs.modal',event=>{if(publishing&&t===token())event.preventDefault();});
  form.addEventListener('submit',async event=>{event.preventDefault();if(publishing||t!==token())return;const input=data(),serialized=JSON.stringify(input),count=recipients(input).length;
   if(!input.title||!input.body||!count){status.textContent='Isi judul, pesan, dan pilih minimal satu penerima aktif.';return;}
   if(reviewed!==serialized){reviewed=serialized;preview.replaceChildren(badge(input.priority),node('h3','h5 mt-3',input.title),node('div','command-message',input.body),node('p','mt-3 fw-bold','Dikirim ke '+count+' akun aktif.'));preview.hidden=false;submit.textContent='Terbitkan ke '+count+' penerima';status.textContent='Periksa isi dan penerima sebelum menerbitkan. Pengumuman yang terbit disimpan sebagai riwayat.';return;}
   if(!request||request.serialized!==serialized)request={serialized,id:root.crypto.randomUUID()};publishing=true;for(const e of form.querySelectorAll('input,textarea,select,button'))e.disabled=true;status.textContent='Menerbitkan pengumuman…';
   try{const result=await rpc('publishCommandAnnouncement',{...input,requestId:request.id});if(t!==token())return;publishing=false;root.bootstrap.Modal.getOrCreateInstance(composeModal).hide();composeModal.remove();composeModal=null;get('commandMode').value='published';await load();get('commandStatus').textContent='Pengumuman diterbitkan untuk '+result.recipients+' penerima. Push mengikuti izin dan koneksi perangkat.';root.GDAP_INBOX?.refresh();}
   catch(error){if(t===token())status.textContent=(error.message||'Status penerbitan belum pasti.')+' Isian dipertahankan. Jika mengulang tanpa mengubah isi, permintaan yang sama digunakan.';}
   finally{publishing=false;for(const e of form.querySelectorAll('input,textarea,select,button'))e.disabled=false;}
  });
  root.bootstrap.Modal.getOrCreateInstance(composeModal).show();
 }
 doc.addEventListener('DOMContentLoaded',()=>{get('commandRefresh')?.addEventListener('click',()=>load());get('commandFilter')?.addEventListener('click',()=>load());get('commandMode')?.addEventListener('change',()=>load());get('commandMore')?.addEventListener('click',()=>load(true));get('commandCompose')?.addEventListener('click',compose);get('commandSearch')?.addEventListener('keydown',event=>{if(event.key==='Enter')load();});});
 root.addEventListener('pagehide',()=>{sequence++;detailSequence++;});
 root.GDAP_COMMAND=Object.freeze({load,open,sync(){root.GDAP_VOICE_SETTINGS?.sync();root.GDAP_VOICE?.sync();root.GDAP_VOICE_ROOMS?.sync();return current();}});
})(window);
