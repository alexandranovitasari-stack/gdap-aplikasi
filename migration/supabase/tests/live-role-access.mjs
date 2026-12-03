import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const endpoint='https://ynfqolxzidbjvrujkbda.supabase.co/functions/v1/gdap-compatible';
const password=process.env.GDAP_FIXTURE_PASSWORD;if(!password)throw Error('Isolated fixtures required');
async function call(body,token){const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(45000)});return {status:r.status,...await r.json()};}
let checks=0;const results=[];
function check(condition,label){assert.ok(condition,label);checks++;}
for(const [i,role] of ['Administrator','Super Admin','Admin','Teknisi'].entries()){
 const username='migration-role-'+i;
 const login=await call({action:'login',username,password});check(login.ok,role+' APK login');const token=login.token;
 try{
  const ticket=await call({action:'web_ticket',token});check(ticket.ok,role+' handoff');
  const web=await call({method:'masukWebDariAndroid',args:[ticket.ticket]});check(web.ok,role+' web redemption');const webToken=web.data.token;
  const session=await call({method:'getSesiAkses',args:[]},webToken);check(session.ok&&session.data.role===role,role+' session identity');
  const isOwner=role==='Administrator',isTech=role==='Teknisi',hasSchedule=isOwner||role==='Super Admin';
  const routes=[['getIPAM',true],['getVLAN',true],['getInfrastrukturGIS',true],['getWorkOrders',true],['getDaftarPelanggan',!isTech],['getPengaturanSistem',isOwner],['getUsersListFull',isOwner],['getMaintenanceStatus',isOwner],['getBackupRuns',isOwner],['getPusatJadwal',hasSchedule],['getPendingLembur',hasSchedule],['getDashboardData',!isTech]];
  const outcomes=[];
  for(const [method,allowed] of routes){const result=await call({method,args:[]},webToken);check(allowed?result.ok:result.status===403,role+' '+method+' expected '+(allowed?'allowed':'denied')+' got '+result.status);outcomes.push({method,allowed,status:result.status});}
  const logout=await call({method:'logoutSesiWeb',args:[]},webToken);check(logout.ok,role+' web logout');
  results.push({role,routes:outcomes});
 }finally{await call({action:'logout',token});}
}
await fs.writeFile(new URL('../exports/role-access-results.json',import.meta.url),JSON.stringify({checks,results,syntheticOnly:true},null,2));
console.log(JSON.stringify({passed:checks,roles:results.map(x=>x.role),syntheticOnly:true,employeeCredentialsUsed:false}));
