const routes=Object.freeze({
 getIPAM:{rpc:'gdap_read_ipam'},getVLAN:{rpc:'gdap_read_vlan'},
 addIPAM:{rpc:'gdap_write_ipam',operation:'add'},updateIPAM:{rpc:'gdap_write_ipam',operation:'update'},deleteIPAM:{rpc:'gdap_write_ipam',operation:'delete'},
 addVLAN:{rpc:'gdap_write_vlan',operation:'add'},updateVLAN:{rpc:'gdap_write_vlan',operation:'update'},deleteVLAN:{rpc:'gdap_write_vlan',operation:'delete'}
});
// Only explicit routes are available. Never eval an incoming method name or
// forward arbitrary SQL/RPC names supplied by the browser.
export function createNetworkHandler({supabaseUrl,anonKey,origins=[],fetchImpl=fetch}){
 return async function handle(request){
  const origin=request.headers.get('Origin');
  const allowed=origin&&origins.includes(origin);
  const headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin',...(allowed?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,apikey,content-type','Access-Control-Allow-Methods':'POST, OPTIONS'}:{})};
  const respond=(status,body)=>new Response(JSON.stringify(body),{status,headers});
  const fail=(status,code,message)=>respond(status,{ok:false,error:{code,message}});
  if(origin&&!allowed)return fail(403,'ORIGIN_DENIED','Asal aplikasi tidak diizinkan.');
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(request.method!=='POST')return fail(405,'METHOD_NOT_ALLOWED','Gunakan POST.');
  if(!supabaseUrl||!anonKey)return fail(503,'NOT_CONFIGURED','Backend belum dikonfigurasi.');
  const authorization=request.headers.get('Authorization')||'';
  if(!/^Bearer [^\s]+$/.test(authorization))return fail(401,'UNAUTHENTICATED','Silakan login ulang.');
  try{
   // Server verifies the token with Supabase Auth. No trust in role/name/token
   // arguments copied from localStorage or sent in a legacy GAS payload.
   const auth=await fetchImpl(supabaseUrl+'/auth/v1/user',{headers:{apikey:anonKey,Authorization:authorization}});
   if(!auth.ok)return fail(401,'UNAUTHENTICATED','Sesi tidak valid. Silakan login ulang.');
   const user=await auth.json();if(!user||typeof user.id!=='string')return fail(401,'UNAUTHENTICATED','Sesi tidak valid.');
   const text=await request.text();if(text.length>65536)return fail(413,'TOO_LARGE','Permintaan terlalu besar.');
   let payload;try{payload=JSON.parse(text);}catch{return fail(400,'INVALID_JSON','JSON tidak valid.');}
   if(!payload||typeof payload.method!=='string'||!Array.isArray(payload.args))return fail(400,'INVALID_REQUEST','Permintaan tidak valid.');
   let method=payload.method,args=payload.args;
   if(method==='panggilDenganAkses'){
    if(args.length!==3||typeof args[1]!=='string'||!Array.isArray(args[2]))return fail(400,'INVALID_REQUEST','Permintaan tidak valid.');
    method=args[1];args=args[2];
   }
   if(!Object.hasOwn(routes,method))return fail(501,'NOT_PORTED','Fungsi ini belum selesai dimigrasikan. Gunakan aplikasi GAS untuk operasional.');
   const route=routes[method];
   if(args.length>2)return fail(400,'INVALID_REQUEST','Parameter terlalu banyak.');
   if(route.operation&&(!args[0]||typeof args[0]!=='object'||Array.isArray(args[0])))return fail(400,'INVALID_REQUEST','Data harus berupa objek.');
   const response=await fetchImpl(supabaseUrl+'/rest/v1/rpc/'+route.rpc,{
    method:'POST',headers:{apikey:anonKey,Authorization:authorization,'Content-Type':'application/json'},
    body:JSON.stringify(route.operation?{operation:route.operation,data:args[0]}:{})
   });
   const result=await response.json();
   if(!response.ok){
    if(result.code==='42501')return fail(403,'FORBIDDEN','Akses ditolak.');
    if(result.code==='40001')return fail(409,'CONFLICT','Data telah berubah. Muat ulang sebelum menyimpan.');
    if(result.code==='23505')return fail(409,'DUPLICATE','ID atau alamat IP sudah digunakan.');
    if(['23514','22P02','22023','22003','P0001'].includes(result.code))return fail(400,'VALIDATION','Isian tidak valid atau data tidak ditemukan. Periksa kembali formulir.');
    return fail(500,'DATABASE_ERROR','Permintaan database gagal.');
   }
   return respond(200,{ok:true,data:result});
  }catch{return fail(502,'UPSTREAM_ERROR','Layanan sementara tidak tersedia. Periksa hasil sebelum mengulang penyimpanan.');}
 };
}
