// Generated from immutable production input validation.
export function normalizeWorkOrderQuery(q){
 if(!q||typeof q!=='object'||Array.isArray(q))throw Error('Filter WO tidak valid.');
 function text(key,max){var value=q[key]==null?'':q[key];if(typeof value!=='string'||value.length>max)throw Error('Filter WO tidak valid.');return value.trim().toLowerCase();}
 var page=q.page==null?1:q.page,size=q.pageSize==null?10:q.pageSize;
 if(!Number.isInteger(page)||page<1||page>1000000||[10,25,50,100,500].indexOf(size)<0)throw Error('Halaman WO tidak valid.');
 var tab=q.tab||'Aktif',status=text('status',20),mode=q.mode||'page';
 if(['Aktif','Selesai'].indexOf(tab)<0||['page','export'].indexOf(mode)<0||['','semua','darurat','pending','baru','proses'].indexOf(status)<0)throw Error('Filter WO tidak valid.');
 if(q.project!=null&&typeof q.project!=='boolean')throw Error('Filter proyek tidak valid.');
 var month=text('month',7),date=text('date',10);
 if(month&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw Error('Bulan tidak valid.');
 if(date&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T00:00:00Z'))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date))throw Error('Tanggal tidak valid.');
 if(q.revision!=null&&(typeof q.revision!=='string'||!/^[a-f0-9]{64}$/.test(q.revision)))throw Error('Revisi ekspor tidak valid.');
 return {page:page,pageSize:size,tab:tab,status:status,mode:mode,project:q.project===true,search:text('search',250),category:text('category',100),technician:text('technician',150),month:month,date:date,revision:q.revision||'',metadata:q.metadata!==false};
}
