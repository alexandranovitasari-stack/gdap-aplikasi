// Temporary migration endpoint. Only pre-reserved exact file bytes are accepted.
// The database gate expires after one hour; deploy a 410 stub after import.
Deno.serve(async req=>{
 const base=Deno.env.get('SUPABASE_URL')!,key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
 const headers={apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'};
 const hash=async(value:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),v=>v.toString(16).padStart(2,'0')).join('');
 const token=(req.headers.get('Authorization')||'').replace(/^Bearer /,'');if(req.method!=='POST'||!/^[a-f0-9]{64}$/.test(token))return new Response(null,{status:401});
 const tokenHash=await hash(token);
 try{
  const input=await req.json();if(typeof input.id!=='string'||!/^[0-9a-f-]{36}$/.test(input.id))return new Response(null,{status:400});
  async function context(complete=false){const r=await fetch(base+'/rest/v1/rpc/gdap_legacy_file_import',{method:'POST',headers,body:JSON.stringify({token_hash_input:tokenHash,id_input:input.id,complete_input:complete})});if(!r.ok)throw Error('IMPORT_DENIED');return r.json();}
  const plan=await context();if(plan.ready)return Response.json({ok:true,alreadyReady:true});
  if(typeof input.base64!=='string'||input.base64.length>6990510||!/^[A-Za-z0-9+/]+={0,2}$/.test(input.base64)||await hash(input.base64)!==plan.hash)return new Response(null,{status:400});
  const bytes=Uint8Array.from(atob(input.base64),c=>c.charCodeAt(0));if(bytes.length!==plan.bytes)return new Response(null,{status:400});
  const uploaded=await fetch(base+'/storage/v1/object/gdap-private/'+plan.path,{method:'POST',headers:{...headers,'Content-Type':plan.mime,'x-upsert':'true'},body:bytes});
  if(!uploaded.ok)throw Error('UPLOAD_FAILED');await context(true);return Response.json({ok:true});
 }catch{return Response.json({ok:false},{status:502});}
});
