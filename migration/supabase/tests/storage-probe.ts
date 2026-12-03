// Temporary live verifier. Deploy disabled after the check. Only the isolated
// synthetic migration account can run it; neither paths nor URLs come from input.
Deno.serve(async req=>{
 const base=Deno.env.get('SUPABASE_URL')!,key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
 const headers={apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'};
 const token=(req.headers.get('Authorization')||'').replace(/^Bearer /,'');
 if(req.method!=='POST'||!/^[a-f0-9]{64}$/.test(token))return new Response(null,{status:401});
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),v=>v.toString(16).padStart(2,'0')).join('');
 const auth=await fetch(base+'/rest/v1/rpc/gdap_operational_context',{method:'POST',headers,body:JSON.stringify({token_hash_input:hash,method_input:'getSesiAkses'})});
 const context=await auth.json();
 if(!auth.ok||context.actor?.username!=='migration-http-fixture'||context.actor?.role!=='Administrator')return new Response(null,{status:403});
 const path='__migration_probe/'+crypto.randomUUID()+'.png';const checks:Record<string,boolean>={};
 try{
  const bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jUKkAAAAASUVORK5CYII='),c=>c.charCodeAt(0));
  const upload=await fetch(base+'/storage/v1/object/gdap-private/'+path,{method:'POST',headers:{...headers,'Content-Type':'image/png'},body:bytes});checks.upload=upload.ok;
  const sign=await fetch(base+'/storage/v1/object/sign/gdap-private/'+path,{method:'POST',headers,body:JSON.stringify({expiresIn:60})});const signed=await sign.json();checks.sign=sign.ok&&typeof signed.signedURL==='string';
  if(checks.sign){const downloaded=await fetch(base+'/storage/v1'+signed.signedURL);checks.signedDownload=downloaded.ok&&(await downloaded.arrayBuffer()).byteLength===bytes.length;}
  const publicRead=await fetch(base+'/storage/v1/object/public/gdap-private/'+path);checks.publicDenied=!publicRead.ok;
 }finally{
  const removed=await fetch(base+'/storage/v1/object/gdap-private',{method:'DELETE',headers,body:JSON.stringify({prefixes:[path]})});checks.cleanup=removed.ok;
 }
 return Response.json({checks,passed:Object.values(checks).every(Boolean)});
});
