import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {execFileSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../migration/supabase/android/',import.meta.url));
const directory=await fs.mkdtemp(path.join(os.tmpdir(),'gdap-walkie-policy-'));
const executable=name=>process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,'bin',name+(process.platform==='win32'?'.exe':'')):name;
try{
 const sources=['WalkieInterruptionPolicy','WebNavigationPolicy','NativeVoiceRoomPolicy','NativeVoiceRoomPermit'].map(n=>path.join(root,'app/src/main/java/id/gdap/woabsensi/'+n+'.java'));
 const tests=['WalkieInterruptionPolicyTest','NativeVoiceRoomPolicyTest'];
 execFileSync(executable('javac'),['-d',directory,...sources,...tests.map(n=>path.join(root,'tests/'+n+'.java'))],{stdio:'inherit',windowsHide:true});
 for(const test of tests)execFileSync(executable('java'),['-cp',directory,'id.gdap.woabsensi.'+test],{stdio:'inherit',windowsHide:true});
}finally{
 const target=path.resolve(directory);
 if(path.dirname(target)!==path.resolve(os.tmpdir())||!path.basename(target).startsWith('gdap-walkie-policy-'))throw Error('Unexpected temporary test directory');
 await fs.rm(target,{recursive:true,force:true});
}
