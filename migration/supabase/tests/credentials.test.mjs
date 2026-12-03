import test from 'node:test';
import assert from 'node:assert/strict';
import {pbkdf2Sync,webcrypto} from 'node:crypto';
import {verifyLegacyPassword,encodePassword,opaqueToken,sha256,testCredentialSecurity} from '../functions/_shared/credentials.mjs';
test('existing PBKDF2 format verifies against independent Node crypto',async()=>{
 const password=' Uji-migrasi-E\u0301 ',salt='ab'.repeat(32),expected=pbkdf2Sync(password,Buffer.from(salt,'hex'),600000,32,'sha256').toString('hex');
 const stored='$gdap$pbkdf2-sha256$1$600000$'+salt+'$'+expected;
 assert.equal(await verifyLegacyPassword(password,stored,webcrypto),true);
 assert.equal(await verifyLegacyPassword(password.trim(),stored,webcrypto),false);
 assert.equal(await verifyLegacyPassword(password.normalize('NFC'),stored,webcrypto),false);
});
test('new credentials use the same standard with fresh salt and no plaintext fallback',async()=>{
 const stored=await encodePassword('Test-only-password',webcrypto);assert.match(stored,/^\$gdap\$pbkdf2-sha256\$1\$600000\$[0-9a-f]{64}\$[0-9a-f]{64}$/);
 assert.equal(await verifyLegacyPassword('Test-only-password',stored,webcrypto),true);
 assert.equal(await verifyLegacyPassword('plaintext','plaintext',webcrypto),false);
 assert.equal(await verifyLegacyPassword('\ud800',stored,webcrypto),false);
});
test('opaque sessions retain APK 64-hex format and are hashed for storage',async()=>{
 const token=opaqueToken(webcrypto);assert.match(token,/^[0-9a-f]{64}$/);assert.notEqual(token,opaqueToken(webcrypto));assert.notEqual(await sha256(token,webcrypto),token);
});
test('administrator self-test uses known synthetic vector without returning credentials',async()=>{
 const result=await testCredentialSecurity(webcrypto);
 assert.equal(result.ok,true);assert.equal(result.iterations,600000);
 assert.equal('password' in result,false);assert.equal('hash' in result,false);
 assert.ok(result.totalMs>=result.deriveMs);
});
