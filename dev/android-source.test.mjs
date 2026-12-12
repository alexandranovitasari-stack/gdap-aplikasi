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
test('Android call presence runs independently from GPS while the app is backgrounded',async()=>{
 const manifest=await fs.readFile(new URL('app/src/main/AndroidManifest.xml',android),'utf8');
 const service=await fs.readFile(new URL('app/src/main/java/id/gdap/woabsensi/VoicePresenceService.java',android),'utf8');
 const activity=await fs.readFile(new URL('app/src/main/java/id/gdap/woabsensi/MainActivity.java',android),'utf8');
 const tracking=await fs.readFile(new URL('app/src/main/java/id/gdap/woabsensi/TrackingService.java',android),'utf8');
 assert.match(manifest,/<service android:name="\.VoicePresenceService"[^>]*android:stopWithTask="false"/);
 assert.match(manifest,/FOREGROUND_SERVICE_SPECIAL_USE/);assert.match(manifest,/PROPERTY_SPECIAL_USE_FGS_SUBTYPE/);
 assert.match(service,/INTERVAL_MS\s*=\s*10000/);assert.match(service,/put\("action","voice_presence"\)/);
 assert.match(service,/online",true/);assert.match(service,/START_STICKY/);assert.match(service,/onTaskRemoved/);
 assert.match(activity,/onStart\(\).*startVoicePresence\(\)/);assert.match(activity,/VoicePresenceService\.stop\(this\)/);
 assert.match(activity,/put\("action","voice_presence"\).*put\("online",false\)/);
 assert.doesNotMatch(tracking,/voice_presence|sendVoicePresence/);
});
test('Walkie foreground service persists with background PTT and an explicit leave action',async()=>{
 const manifest=await fs.readFile(new URL('app/src/main/AndroidManifest.xml',android),'utf8');
 const service=await fs.readFile(new URL('app/src/main/java/id/gdap/woabsensi/VoiceRoomService.kt',android),'utf8');
 assert.match(manifest,/<service android:name="\.VoiceRoomService"[^>]*android:stopWithTask="false"/);
 assert.match(service,/actionIntent\(if\(talking\)"TALK_OFF" else "TALK_ON"\)/);
 assert.match(service,/Action\.Builder\(null,"Keluar kanal",actionIntent\("END"\)\)/);
 assert.match(service,/grant\.optInt\("protocol"\)!=3/);assert.match(service,/Terhubung\. Tahan tombol untuk langsung bicara; anggota dapat bicara bersamaan/);
 assert.doesNotMatch(service,/Tunggu giliran bicara|notifyWalkieWait|Meminta giliran bicara/);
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
 const start=service.indexOf('private fun changeTalk('),end=service.indexOf('private fun endIfOwned(',start),talk=service.slice(start,end);
 assert(start>=0&&end>start);assert.match(talk,/withContext\(Dispatchers\.IO\)\{connected\.localParticipant\.setMicrophoneEnabled\(target\)\}/);
 assert.match(talk,/if\(!changed\)/);assert.match(talk,/val silenced=try\{withContext\(Dispatchers\.IO\)\{connected\.localParticipant\.setMicrophoneEnabled\(false\)\}\}/);
 assert.match(talk,/if\(silenced\)\{liveMuted=true/);assert.match(talk,/else finishRoom\("Mikrofon gagal .* Ruang ditutup demi menghentikan audio\."\)/);
});
