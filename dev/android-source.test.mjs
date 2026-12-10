import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';
const android=new URL('../migration/supabase/android/',import.meta.url);
test('every local manifest component has Java or Kotlin source',async()=>{
 const manifest=await fs.readFile(new URL('app/src/main/AndroidManifest.xml',android),'utf8');
 const names=[...manifest.matchAll(/android:name="\.([A-Za-z0-9_]+)"/g)].map(m=>m[1]);assert(names.length>0);
 for(const name of names){let found=false;for(const ext of ['java','kt']){try{await fs.access(new URL('app/src/main/java/id/gdap/woabsensi/'+name+'.'+ext,android));found=true;}catch{}}
 assert(found,'Missing Android source: '+name);}
});
test('Gradle Wrapper is complete',async()=>{
 for(const rel of ['gradlew','gradlew.bat','gradle/wrapper/gradle-wrapper.jar','gradle/wrapper/gradle-wrapper.properties'])assert((await fs.stat(new URL(rel,android))).size>0,'Missing wrapper: '+rel);
});
test('Android defaults keep the DEV application and backend separate',async()=>{
 const build=await fs.readFile(new URL('app/build.gradle',android),'utf8');const props=await fs.readFile(new URL('gradle.properties',android),'utf8');
 assert.match(build,/applicationId 'id\.gdap\.woabsensi\.dev'/);assert.match(props,/woApiUrl=https:\/\/ynfqolxzidbjvrujkbda\.supabase\.co\//);
 assert(!props.includes('jyhiiraqabfmsvvoqyqf'));assert(!props.includes('https://gdap-workspace.movingdrum16.chatgpt.site'));
});
test('Walkie foreground service persists with background PTT and an explicit leave action',async()=>{
 const manifest=await fs.readFile(new URL('app/src/main/AndroidManifest.xml',android),'utf8');
 const service=await fs.readFile(new URL('app/src/main/java/id/gdap/woabsensi/VoiceRoomService.kt',android),'utf8');
 assert.match(manifest,/<service android:name="\.VoiceRoomService"[^>]*android:stopWithTask="false"/);
 assert.match(service,/actionIntent\(if\(talking\)"TALK_OFF" else "TALK_ON"\)/);
 assert.match(service,/Action\.Builder\(null,"Keluar kanal",actionIntent\("END"\)\)/);
 assert.match(service,/Tunggu giliran bicara/);assert.match(service,/notifyWalkieWait\(liveMessage\)/);
 assert.match(service,/speaker\.isNotEmpty\(\) -> "\$speaker sedang berbicara\. Tunggu sampai kanal kosong\."/);
});
test('native Voice Room preserves its session during LiveKit reconnect and mutes on recovery',async()=>{
 const service=await fs.readFile(new URL('app/src/main/java/id/gdap/woabsensi/VoiceRoomService.kt',android),'utf8');
 const start=service.indexOf('is RoomEvent.Reconnecting');
 const end=service.indexOf('is RoomEvent.TrackPublished',start);
 const reconnect=service.slice(start,end);
 assert(start>=0&&end>start);
 assert.match(reconnect,/if\(walkieMode\)finishRoom/);
 assert.match(reconnect,/liveState="reconnecting"/);
 assert.match(reconnect,/desiredTalk=false/);
 assert.match(reconnect,/connected\.localParticipant\.setMicrophoneEnabled\(false\)/);
 assert.match(reconnect,/is RoomEvent\.Reconnected/);
 assert.match(reconnect,/liveMessage="Terhubung kembali\. Mikrofon senyap\."/);
});
test('native Voice Room checks microphone publish results and closes if it cannot confirm mute',async()=>{
 const service=await fs.readFile(new URL('app/src/main/java/id/gdap/woabsensi/VoiceRoomService.kt',android),'utf8');
 const start=service.indexOf('private fun changeTalk('),end=service.indexOf('private fun stopWalkiePublisher()',start),talk=service.slice(start,end);
 assert(start>=0&&end>start);assert.match(talk,/val changed=connected\.localParticipant\.setMicrophoneEnabled\(target\)/);
 assert.match(talk,/if\(!changed\)/);assert.match(talk,/val silenced=try\{connected\.localParticipant\.setMicrophoneEnabled\(false\)\}/);
 assert.match(talk,/if\(silenced\)\{liveMuted=true/);assert.match(talk,/else finishRoom\("Mikrofon gagal .* Ruang ditutup demi menghentikan audio\."\)/);
});
