import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const dir=new URL('../android/app/src/main/',import.meta.url);
test('incoming call screen is private and Android 14 permission denial retains a normal call notification',async()=>{
 const manifest=await fs.readFile(new URL('AndroidManifest.xml',dir),'utf8');
 const push=await fs.readFile(new URL('java/id/gdap/woabsensi/CallPush.java',dir),'utf8');
 assert.match(manifest,/IncomingCallActivity[^>]+android:exported="false"/);
 assert.match(manifest,/USE_FULL_SCREEN_INTENT/);
 assert.match(push,/Build.VERSION.SDK_INT<34\|\|manager.canUseFullScreenIntent\(\)/);
 assert.match(push,/Notification.CallStyle.forIncomingCall/);
 assert.match(push,/setOngoing\(true\).setAutoCancel\(false\)/);
 assert.match(push,/setTimeoutAfter\(Math.min\(45000,expires-now\)\)/);
 assert.match(push,/Notification.FLAG_INSISTENT/);
 assert.doesNotMatch(push,/startActivity\(|startForegroundService\(|get\("callerName"\)/);
});
test('answer requires live recipient inspection, explicit action, mic grant and visible unchanged session',async()=>{
 const activity=await fs.readFile(new URL('java/id/gdap/woabsensi/IncomingCallActivity.java',dir),'utf8');
 assert.match(activity,/"id.gdap.ANSWER_CALL".equals\(getIntent\(\).getAction\(\)\)/);
 assert.match(activity,/if\(busy\|\|joined\|\|!visible\|\|!verified\|\|!validPending\(\)\)return/);
 assert.match(activity,/requestPermissions\(new String\[\]\{Manifest.permission.RECORD_AUDIO\}/);
 assert.match(activity,/"voice_inspect"/);assert.match(activity,/"voice_accept"/);
 assert.match(activity,/if\(closed\|\|!visible\|\|!sameSession\(\)\)\{endAbandoned\(session\);return;\}/);
 assert.match(activity,/NativeVoicePermit.issue/);
 assert.doesNotMatch(activity,/setMicrophoneEnabled|LiveKit.create|voice_token|putExtra\("token"/);
 assert.match(activity,/if\(!validPending\(\)\)\{finish\(\);return;\}/);
});
