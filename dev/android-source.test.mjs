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
test('Voice Room video preview does not mirror camera frames',async()=>{
 const source=await fs.readFile(new URL('app/src/main/java/id/gdap/woabsensi/RoomVideoActivity.kt',android),'utf8');
 assert.match(source,/entry\.track\.addRenderer\(renderer\);renderer\.setMirror\(false\);renderer\.scaleX=-1f/);
});
test('Walkie background push-to-talk is opt-in and releases on touch end',async()=>{
 const manifest=await fs.readFile(new URL('app/src/main/AndroidManifest.xml',android),'utf8');
 const service=await fs.readFile(new URL('app/src/main/java/id/gdap/woabsensi/VoiceRoomService.kt',android),'utf8');
 const activity=await fs.readFile(new URL('app/src/main/java/id/gdap/woabsensi/MainActivity.java',android),'utf8');
 assert.match(manifest,/android\.permission\.SYSTEM_ALERT_WINDOW/);
 assert.match(service,/Settings\.canDrawOverlays\(this\)/);
 assert.match(service,/TYPE_APPLICATION_OVERLAY/);
 assert.match(service,/MotionEvent\.ACTION_DOWN/);
 assert.match(service,/MotionEvent\.ACTION_UP,MotionEvent\.ACTION_CANCEL/);
 assert.match(service,/if\(wasPressed&&!closing\)changeTalk\(roomId,sessionTag,false\)/);
 assert.match(activity,/ACTION_MANAGE_OVERLAY_PERMISSION/);
 assert.match(activity,/completeWalkieOverlayRequest\(\)/);
 assert.match(activity,/VoiceRoomService\.setWalkieOverlay/);
 const stop=activity.match(/@Override public void onStop\(\)\{([\s\S]*?)\n    \}/)?.[1];
 assert(stop);assert.match(stop,/VoiceRoomService\.setTalk/);
 assert.doesNotMatch(stop,/VoiceRoomService\.endFromActivity|stopService/);
});
test('Walkie notification shows listening and speaking status with background controls',async()=>{
 const manifest=await fs.readFile(new URL('app/src/main/AndroidManifest.xml',android),'utf8');
 const service=await fs.readFile(new URL('app/src/main/java/id/gdap/woabsensi/VoiceRoomService.kt',android),'utf8');
 assert.match(manifest,/\.VoiceRoomService"[^>]*stopWithTask="false"/);
 assert.match(service,/startForeground\(NOTIFICATION,notification\(\)/);
 assert.match(service,/Masih tergabung · \$roomTitle · Mendengarkan/);
 assert.match(service,/Masih tergabung · \$roomTitle · Sedang ON MIC/);
 assert.match(service,/TERGABUNG\\nMENDENGARKAN/);
 assert.match(service,/TERGABUNG\\nON MIC · LEPAS/);
 assert.match(service,/Masih tergabung di Walkie Talkie dan sedang mendengarkan/);
 assert.match(service,/Masih tergabung; sedang ON MIC/);
 assert.match(service,/Walkie Talkie · Masih tergabung · Mendengarkan/);
 assert.match(service,/Walkie Talkie · Masih tergabung · Sedang ON MIC/);
 assert.match(service,/Jaringan terputus sementara\. Tetap tergabung; menyambungkan kembali\./);
 assert.match(service,/grant\.optBoolean\("granted"\)\|\|!grant\.optBoolean\("releasing"\)\|\|cleanupRetries>=2/);
 assert.match(service,/setPublicVersion\(publicVersion\)/);
 assert.match(service,/WALKIE_CHANNEL/);
 assert.match(service,/if\(walkie\)NotificationManager\.IMPORTANCE_DEFAULT else NotificationManager\.IMPORTANCE_LOW/);
 assert.match(service,/if\(!walkie\)channel\.setSound\(null,null\)/);
 assert.match(service,/"OVERLAY_ON" -> changeWalkieOverlay/);
 assert.match(service,/Tampilkan tombol HT/);
 assert.match(service,/Sembunyikan tombol HT/);
});
test('Android defaults keep the DEV application and backend separate',async()=>{
 const build=await fs.readFile(new URL('app/build.gradle',android),'utf8');const props=await fs.readFile(new URL('gradle.properties',android),'utf8');
 assert.match(build,/applicationId 'id\.gdap\.woabsensi\.dev'/);assert.match(props,/woApiUrl=https:\/\/ynfqolxzidbjvrujkbda\.supabase\.co\//);
 assert(!props.includes('jyhiiraqabfmsvvoqyqf'));assert(!props.includes('https://gdap-workspace.movingdrum16.chatgpt.site'));
});
