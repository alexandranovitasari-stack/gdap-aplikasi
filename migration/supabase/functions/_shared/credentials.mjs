const FORMAT=/^\$gdap\$pbkdf2-sha256\$1\$600000\$([0-9a-f]{64})\$([0-9a-f]{64})$/;
const encoder=new TextEncoder();
export function validPassword(value){
 if(typeof value!=='string'||!value.length||value.length>256)throw Error('Password tidak valid.');
 // Keep existing GAS behavior for malformed UTF-16; do not trim/normalize.
 encodeURIComponent(value);return value;
}
export const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const unhex=value=>Uint8Array.from(value.match(/../g),v=>parseInt(v,16));
export function constantEqual(a,b){let difference=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)difference|=(a[i]||0)^(b[i]||0);return difference===0;}
export async function sha256(value,cryptoImpl=crypto){return hex(new Uint8Array(await cryptoImpl.subtle.digest('SHA-256',encoder.encode(value))));}
export function opaqueToken(cryptoImpl=crypto){return hex(cryptoImpl.getRandomValues(new Uint8Array(32)));}
export async function verifyLegacyPassword(password,stored,cryptoImpl=crypto){
 let bytes,derived;
 try{
  validPassword(password);const parsed=FORMAT.exec(stored);if(!parsed)return false;
  bytes=encoder.encode(password);
  const key=await cryptoImpl.subtle.importKey('raw',bytes,'PBKDF2',false,['deriveBits']);
  derived=new Uint8Array(await cryptoImpl.subtle.deriveBits({name:'PBKDF2',salt:unhex(parsed[1]),iterations:600000,hash:'SHA-256'},key,256));
  return constantEqual(derived,unhex(parsed[2]));
 }catch{return false;}finally{if(bytes)bytes.fill(0);if(derived)derived.fill(0);}
}
export async function encodePassword(password,cryptoImpl=crypto){
 validPassword(password);const salt=cryptoImpl.getRandomValues(new Uint8Array(32)),bytes=encoder.encode(password);let derived;
 try{const key=await cryptoImpl.subtle.importKey('raw',bytes,'PBKDF2',false,['deriveBits']);derived=new Uint8Array(await cryptoImpl.subtle.deriveBits({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},key,256));return '$gdap$pbkdf2-sha256$1$600000$'+hex(salt)+'$'+hex(derived);}
 finally{bytes.fill(0);if(derived)derived.fill(0);}
}
export async function testCredentialSecurity(cryptoImpl=crypto){
 const started=Date.now(),password='GDAP synthetic verification 2026';
 const salt='000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f';
 const expected='b43308392a5d04c599522a060f5e4399024e1dac822e3925d2e424f8d722ba52';
 const bytes=encoder.encode(password);let derived;
 try{
  const key=await cryptoImpl.subtle.importKey('raw',bytes,'PBKDF2',false,['deriveBits']);
  derived=new Uint8Array(await cryptoImpl.subtle.deriveBits({name:'PBKDF2',salt:unhex(salt),iterations:600000,hash:'SHA-256'},key,256));
  const deriveMs=Date.now()-started;
  if(!constantEqual(derived,unhex(expected)))throw Error('Uji derivasi password gagal.');
  const record='$gdap$pbkdf2-sha256$1$600000$'+salt+'$'+expected;
  if(!await verifyLegacyPassword(password,record,cryptoImpl)||await verifyLegacyPassword(password+'x',record,cryptoImpl)||await verifyLegacyPassword(password,record+'x',cryptoImpl))throw Error('Uji verifikasi password gagal.');
  return {ok:true,iterations:600000,deriveMs,totalMs:Date.now()-started,notice:'Vektor PBKDF2 cocok, password salah dan format rusak ditolak. Pengujian memakai data sintetis tanpa mengubah password atau sesi pengguna.'};
 }finally{bytes.fill(0);if(derived)derived.fill(0);}
}
