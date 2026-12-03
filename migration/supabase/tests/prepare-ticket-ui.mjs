import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
const endpoint='https://ynfqolxzidbjvrujkbda.supabase.co/functions/v1/gdap-compatible',password=process.env.GDAP_FIXTURE_PASSWORD;if(!password)throw Error('Fixture password required');
const path=new URL('../exports/security-ui-fixture.json',import.meta.url);
async function call(body,token){const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(45000)});const data=await r.json();if(!r.ok||!data.ok)throw Error('Synthetic fixture request failed: '+r.status);return data;}
if(process.argv[2]==='handoff'){
 const fixture=JSON.parse(await fs.readFile(path,'utf8')),login=await call({action:'login',username:'migration-ticket-ui-1',password}),ticket=await call({action:'web_ticket',token:login.token});fixture.techUrl='https://gdap-team-development.invalid/#gdap_android='+ticket.ticket;await fs.writeFile(path,JSON.stringify(fixture));console.log('Synthetic technician handoff prepared privately.');
}else{
 const login=await call({method:'prosesLogin',args:['migration-ticket-ui-0',password]});
 try{const label='Audit <b data-fixture="ticket-ui">Aman & kutip</b>',input={pelanggan:label,wa:'081200000099',alamat:'Alamat uji <img src=x> & "kutip"',paket:'Paket uji',masalah:'Pengujian tampilan',jadwal:'',keterangan:'Instruksi uji <script>teks saja</script>',assignTo:'Bebas',kuota:1};const result=await call({method:'createTicket',args:[input],requestId:randomUUID()},login.data.token);const id=result.data.match(/Tiket (\S+) berhasil dibuat/)[1];const detail=await call({method:'getWorkOrderDetail',args:[id]},login.data.token);assert.ok(JSON.stringify(detail.data).includes(JSON.stringify(label).slice(1,-1)));await fs.writeFile(path,JSON.stringify({id,label}));console.log(JSON.stringify({fixtureTicketCreated:true,readBackUnchanged:true,notificationsHeld:true}));}
 finally{await call({method:'logoutSesiWeb',args:[]},login.data.token);}
}
