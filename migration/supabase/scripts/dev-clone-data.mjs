// Manager-only data transfer helpers. No credentials, sessions or external jobs.
export const primary='jyhiiraqabfmsvvoqyqf',development='ynfqolxzidbjvrujkbda';
export const tables=['accounts','permissions','business_tables','business_rows','network_rows','network_state','areas','area_state','ipam','vlan','files','configuration'];
const identifier=n=>{if(!tables.includes(n))throw Error('Table is outside DEV copy scope');return 'gdap_private.'+n;};
export function copySql(table,rows,target){
 if(target!==development||target===primary)throw Error('Copy target must be the approved DEV project');
 const relation=identifier(table);if(!Array.isArray(rows)||rows.length>40)throw Error('Expected a small copy batch');
 for(const row of rows){
  if(table==='accounts'&&(row.auth_subject!==null||Object.keys(row.original_asset||{}).length))throw Error('Account authentication material must not be copied');
  if(table==='configuration'&&row.key!=='role_policy')throw Error('Only role policy may be copied');
  if(table==='business_rows'&&row.table_name==='Data_Settings'&&/token|secret|password|chatid|api.?key/i.test(row.data?.[0]||'')&&row.data[1]!=='')throw Error('Service settings must be blank');
  if(table==='files'&&(row.public_link_hash!==null||row.cleanup_claim!==null||row.cleanup_at!==null))throw Error('File capabilities cannot be copied');
 }
 const data=JSON.stringify(rows).replaceAll("'","''");
 // Existing DEV edits win; the verification report must account for every conflict.
 return `begin; set local lock_timeout='5s'; insert into ${relation} select * from jsonb_populate_recordset(null::${relation},'${data}'::jsonb) on conflict do nothing; commit;`;
}
