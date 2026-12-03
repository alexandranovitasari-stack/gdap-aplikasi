export function psbSource(name,source){
 if(name==='JS_Pelanggan'){
  if(!source.includes('gdapRun.withSuccessHandler'))throw Error('PSB RPC markers changed');
  source=source.replaceAll('gdapRun.withSuccessHandler','psbSessionRun().withSuccessHandler');
 }
 if(name==='JS_ManajemenJaringan'){
  const open='var s=mjUI.kinds[kind];if(s.saving||s.loading||s.error||!mjCan(row?';
  if(!source.includes(open))throw Error('IPAM form marker changed');
  source=source.replace(open,"var s=mjUI.kinds[kind];if(mjUI.owner!==(localStorage.getItem('gdap_web_token')||'')){mjNotify('Sesi berubah. Buka ulang halaman IPAM/VLAN.',true);return;}if(s.saving||s.loading||s.error||!mjCan(row?");
  const submit="event.preventDefault();var s=mjUI.kinds[kind],form=mjEl('mj'+kind+'Form');";
  if(!source.includes(submit))throw Error('IPAM submit marker changed');
  source=source.replace(submit,submit+"if(mjUI.owner!==(localStorage.getItem('gdap_web_token')||'')){mjNotify('Sesi berubah. Buka ulang halaman IPAM/VLAN.',true);return;}");
 }
 return source;
}
