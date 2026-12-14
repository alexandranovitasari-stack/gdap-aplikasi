import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const service = await fs.readFile(new URL('../android/app/src/main/java/id/gdap/woabsensi/VoiceCallService.kt', import.meta.url), 'utf8');

test('server and media reconnect states stay distinct and transient server failures retry', () => {
  assert.match(service, /private var mediaReconnecting = false/);
  assert.match(service, /private var serverReconnecting = false/);
  assert.match(service, /if\(mediaReconnecting\)"reconnecting" else "active"/);
  assert.match(service, /serverReconnecting=true/);
  assert.match(service, /delay\(2000\)/);
});

test('native ongoing call notification keeps safe controls during reconnect', () => {
  assert.match(service, /gdap-call-active-v2/);
  assert.match(service, /NotificationChannel\(CHANNEL,"Audio panggilan aktif",NotificationManager\.IMPORTANCE_HIGH\)/);
  assert.match(service, /channel\.setSound\(null,null\);channel\.enableVibration\(false\)/);
  assert.match(service, /Notification\.CallStyle\.forOngoingCall/);
  assert.match(service, /actionIntent\("END"\)/);
  assert.match(service, /everConnected&&!mediaReconnecting&&\(liveState=="active"\|\|liveState=="reconnecting"\)/);
  assert.match(service, /if\(closing\|\|muteBusy\|\|!everConnected\|\|mediaReconnecting/);
});
