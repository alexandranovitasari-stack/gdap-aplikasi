import test from 'node:test';import assert from 'node:assert/strict';
import {sealArtifact,openArtifact} from '../scripts/recovery-artifacts.mjs';
test('recovery artifacts round trip binaries and reject tampering or substitution',()=>{
 const key={key:'ab'.repeat(32),keyId:'fixture'},photo=Buffer.from([0,255,18,78]);const a=sealArtifact(photo,key,'photo/one');assert.deepEqual(openArtifact(a,key,'photo/one'),photo);assert.notDeepEqual(a,sealArtifact(photo,key,'photo/one'));assert.throws(()=>openArtifact(a,key,'photo/two'));assert.throws(()=>openArtifact(a,{...key,key:'cd'.repeat(32)},'photo/one'));const changed=JSON.parse(a);changed.ciphertext='AAAA';assert.throws(()=>openArtifact(Buffer.from(JSON.stringify(changed)),key,'photo/one'));
});
