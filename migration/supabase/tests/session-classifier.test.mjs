import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import vm from 'node:vm';
const source=await fs.readFile(new URL('../baseline/Index.html',import.meta.url),'utf8');
const start=source.indexOf('function sesiAksesWajibLogin('),end=source.indexOf('function statusKoneksiSesi(',start);
const overrides=await fs.readFile(new URL('../web/migration-overrides.js',import.meta.url),'utf8');
test('typed session expiry reaches login while actual outages retain the session',()=>{
 const window={},context={window};vm.createContext(context);vm.runInContext(source.slice(start,end),context);window.sesiAksesWajibLogin=context.sesiAksesWajibLogin;
 assert.equal(window.sesiAksesWajibLogin({code:'SESSION_EXPIRED',message:'Sesi atau QR berakhir. Silakan login kembali.'}),false);
 vm.runInContext(overrides,context);
 assert.equal(window.sesiAksesWajibLogin({code:'SESSION_EXPIRED',message:'Sesi atau QR berakhir. Silakan login kembali.'}),true);
 assert.equal(window.sesiAksesWajibLogin({code:'TIMEOUT',message:'Permintaan melewati batas waktu.'}),false);
 assert.equal(window.sesiAksesWajibLogin({code:'SERVER_UNAVAILABLE',message:'Server belum tersedia.'}),false);
 assert.equal(window.sesiAksesWajibLogin({code:'FORBIDDEN',message:'Akses ditolak.'}),false);
 assert.equal(window.sesiAksesWajibLogin({message:'Akun berubah atau dihapus'}),true);
});
