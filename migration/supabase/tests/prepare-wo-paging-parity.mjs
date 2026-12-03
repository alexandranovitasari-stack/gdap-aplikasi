// Generates a rollback-only database comparison against the production model.
import fs from 'node:fs/promises';
import {createOperationalReads} from '../functions/_shared/domain/operational-reads.mjs';
import {normalizeWorkOrderQuery} from '../functions/_shared/work-order-query.mjs';
const directory=new URL('../exports/source-20261121/',import.meta.url),manifest=JSON.parse(await fs.readFile(new URL('manifest.json',directory),'utf8')),tables={};
for(const name of ['WorkOrders','WO_Proyek']){const item=manifest.sheets.find(s=>s.name===name),sheet=JSON.parse(await fs.readFile(new URL(item.file,directory),'utf8'));tables[name]={values:sheet.values};}
// Compare the new SQL path with the current old Edge model, including migrated
// file references and typed phone values; the immutable GAS source is unchanged.
const current=JSON.parse(await fs.readFile(new URL('../exports/wo-current-tables.json',import.meta.url),'utf8'));
for(const name of ['WorkOrders','WO_Proyek'])tables[name]={values:[current[name].headers,...current[name].rows],formats:current[name].formats};
const rolePolicy=JSON.parse(await fs.readFile(new URL('role-policy-mapped.json',directory),'utf8'));tables.Data_Settings={values:[['Key','Value']]};tables.Users={values:[['Username','Password','Nama','Role','Sales Utama Aktif'],['migration-page-fixture','','Page Fixture','Administrator','Tidak']]};
const actor={username:'migration-page-fixture',nama:'Page Fixture',role:'Administrator'},context={tables,actor,rolePolicy,permissions:rolePolicy.roles.Administrator};
const headers=tables.WorkOrders.values[0],fixtures=[];
for(const [i,status,team,date] of [[0,'Darurat','','02/11/2026 10:00'],[1,'Pending','Zainul','02/11/2026 11:00'],[2,'Baru','Putra','03/11/2026 12:00'],[3,'Proses','Zainul, Putra','04/11/2026 13:00'],[4,'Selesai','Zainul, Putra','05/11/2026 10:00']]){
 const r=Array(headers.length).fill('');for(const [key,value] of Object.entries({ID_WO:'SQL-PAGE-FIXTURE-'+i,Tanggal_Dibuat:date,Nama_Pelanggan:'SQL paging synthetic '+i,Alamat:'Address % _ literal',Jenis_Masalah:'Maintenance',Paket_Layanan:'Fixture',Status_Pengerjaan:status,Nama_Teknisi:team,Waktu_Selesai:status==='Selesai'?'05/11/2026 12:30':'',Catatan_Laporan:'SQL fixture report'}))r[headers.indexOf(key)]=value;tables.WorkOrders.values.push(r);fixtures.push(r);
}
function clean(value){if(Array.isArray(value))return value.map(clean);if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([key])=>!/^Foto|^Bukti_Foto/.test(key)).map(([k,v])=>[k,clean(v)]));return value;}
const queries=[{},...['Selesai','Aktif'].flatMap(tab=>[10,25,50,100,500].map(pageSize=>({tab,pageSize,page:2}))),...['darurat','pending','baru','proses','semua'].map(status=>({status})),{search:'SQL paging synthetic'},{search:'% _'},{category:'fixture'},{technician:'putra'},{month:'2026-11'},{date:'2026-11-02'},{metadata:false},{project:true,tab:'Selesai'},{project:true},{tab:'Selesai',page:1000000}];
let sql=`begin;
select set_config('request.jwt.claim.role','service_role',true);
insert into gdap_private.accounts(subject,username,display_name,role_name) values('fafafafa-fafa-4faf-8faf-fafafafafa22','migration-page-fixture','Page Fixture','Administrator');
insert into gdap_private.credentials(subject,password_hash) values('fafafafa-fafa-4faf-8faf-fafafafafa22','$gdap$pbkdf2-sha256$1$600000$'||repeat('a',64)||'$'||repeat('b',64));
insert into gdap_private.permissions(subject,module,action) values('fafafafa-fafa-4faf-8faf-fafafafafa22','tiket','lihat');
insert into gdap_private.business_rows(table_name,ordinal,data) select 'WorkOrders',(select max(ordinal) from gdap_private.business_rows where table_name='WorkOrders')+n::integer,v from jsonb_array_elements('${JSON.stringify(fixtures).replaceAll("'","''")}'::jsonb) with ordinality f(v,n);
do $$ declare attempt jsonb; q jsonb; expected jsonb; actual jsonb; sanitized jsonb; first_export jsonb; rejected boolean; begin
attempt:=public.gdap_login_begin('migration-page-fixture','web');perform public.gdap_login_finish((attempt->>'attempt')::uuid,true,repeat('f',64));
`;
for(const [index,query] of queries.entries()){
 const q=normalizeWorkOrderQuery(query),expected=clean(createOperationalReads(context).execute('getWorkOrderPage',[query]));delete expected.performance;delete expected.revision;
 sql+=`q:='${JSON.stringify(q).replaceAll("'","''")}'::jsonb;expected:='${JSON.stringify(expected).replaceAll("'","''")}'::jsonb;
actual:=public.gdap_work_order_page(repeat('f',64),q)-'performance'-'revision';
select jsonb_agg((select jsonb_object_agg(key,case when jsonb_typeof(value)='number' and jsonb_typeof(expected->'rows'->(n::integer-1)->key)='number' and abs((value#>>'{}')::double precision-(expected->'rows'->(n::integer-1)->>key)::double precision)<=1e-8 then expected->'rows'->(n::integer-1)->key else value end) from jsonb_each(r) where key !~ '^(Foto|Bukti_Foto)') order by n) into sanitized from jsonb_array_elements(actual->'rows') with ordinality e(r,n);
actual:=jsonb_set(actual,'{rows}',coalesce(sanitized,'[]'::jsonb));
if expected ? 'kinerja' then
 if exists(select 1 from jsonb_each(expected->'kinerja') e where abs((e.value->>'totalJamSLA')::double precision-(actual->'kinerja'->e.key->>'totalJamSLA')::double precision)>1e-8) then raise exception 'SLA totals differ case ${index}';end if;
 select jsonb_object_agg(key,value-'totalJamSLA') into sanitized from jsonb_each(expected->'kinerja');expected:=jsonb_set(expected,'{kinerja}',coalesce(sanitized,'{}'::jsonb));
 select jsonb_object_agg(key,value-'totalJamSLA') into sanitized from jsonb_each(actual->'kinerja');actual:=jsonb_set(actual,'{kinerja}',coalesce(sanitized,'{}'::jsonb));
end if;
if actual is distinct from expected then raise exception 'WO paging parity failed case ${index}: %',q;end if;
`;
}
const q=normalizeWorkOrderQuery({mode:'export',tab:'Selesai',metadata:false});
sql+=`q:='${JSON.stringify(q)}'::jsonb;first_export:=public.gdap_work_order_page(repeat('f',64),q);
if length(first_export->>'revision')<>64 then raise exception 'Export revision missing';end if;
q:=q||jsonb_build_object('page',2,'revision',first_export->>'revision');perform public.gdap_work_order_page(repeat('f',64),q);
update gdap_private.business_rows set data=jsonb_set(data,'{2}','"Changed export fixture"') where table_name='WorkOrders' and data->>0='SQL-PAGE-FIXTURE-0';
rejected:=false;begin perform public.gdap_work_order_page(repeat('f',64),q);exception when sqlstate 'PT409' then rejected:=true;end;if not rejected then raise exception 'Changed export accepted';end if;
if has_function_privilege('anon','public.gdap_work_order_page(text,jsonb)','execute') or has_function_privilege('authenticated','public.gdap_work_order_detail(text,text)','execute') then raise exception 'Public WO access';end if;
delete from gdap_private.permissions where subject='fafafafa-fafa-4faf-8faf-fafafafafa22';
rejected:=false;begin perform public.gdap_work_order_page(repeat('f',64),q);exception when insufficient_privilege then rejected:=true;end;if not rejected then raise exception 'Revoked permission ignored';end if;
end $$;
rollback;
select 'PASS: ${queries.length} production parity cases and 5 export/access checks; all fixtures rolled back' as result;
`;
await fs.writeFile(new URL('../exports/wo-paging-parity.sql',import.meta.url),sql);console.log(JSON.stringify({parityCases:queries.length,additionalChecks:5,rollbackOnly:true,bytes:Buffer.byteLength(sql)}));
