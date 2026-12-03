// Synthetic APK-to-web handoff through the real login API, never a session bypass.
import fs from 'node:fs/promises';
const i=Number(process.argv[2]);if(![0,1,2,3].includes(i))throw Error('Fixture index required');
const password=process.env.GDAP_FIXTURE_PASSWORD;if(!password)throw Error('Fixture password required');
const endpoint='https://ynfqolxzidbjvrujkbda.supabase.co/functions/v1/gdap-compatible';
async function call(body){const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const data=await r.json();if(!r.ok||!data.ok)throw Error('Synthetic handoff failed');return data;}
const login=await call({action:'login',username:'migration-role-'+i,password});
const ticket=await call({action:'web_ticket',token:login.token});
await fs.writeFile(new URL('../exports/role-browser-handoff.json',import.meta.url),JSON.stringify({role:['Administrator','Super Admin','Admin','Teknisi'][i],url:'https://gdap-team-development.invalid/#gdap_android='+ticket.ticket}));
console.log('Synthetic role handoff prepared; capability URL kept private.');
