import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const base = new URL('../android/app/src/main/java/id/gdap/woabsensi/', import.meta.url);

test('signed-in Android polls incoming calls when Firebase client configuration is absent', async () => {
  const [presence, push, workPush] = await Promise.all([
    fs.readFile(new URL('VoicePresenceService.java', base), 'utf8'),
    fs.readFile(new URL('CallPush.java', base), 'utf8'),
    fs.readFile(new URL('WorkPush.java', base), 'utf8')
  ]);
  assert.match(presence, /callWebMethod\("pollVoiceCalls",token\)/);
  assert.match(presence, /CallPush\.reconcilePolled\(this,poll\.optJSONArray\("calls"\),current\)/);
  assert.match(push, /"incoming"\.equals\(call\.optString\("direction"\)\)/);
  assert.match(push, /"ringing"\.equals\(call\.optString\("state"\)\)/);
  assert.match(push, /call\.optBoolean\("canControl"\)/);
  assert.match(push, /parseServerTime\(call\.optString\("ringUntil"\)\)/);
  assert.match(push, /polledRings\|/);
  assert.match(workPush, /Firebase Android configuration is missing; call polling fallback remains active/);
});

test('Android explains disabled notification permission or call channel and opens its settings', async () => {
  const [push, activity, settings] = await Promise.all([
    fs.readFile(new URL('CallPush.java', base), 'utf8'),
    fs.readFile(new URL('MainActivity.java', base), 'utf8'),
    fs.readFile(new URL('CallNotificationSettings.java', base), 'utf8')
  ]);
  assert.match(push, /manager\.areNotificationsEnabled\(\)/);
  assert.match(push, /current\.getImportance\(\)!=NotificationManager\.IMPORTANCE_NONE/);
  assert.match(settings, /ACTION_CHANNEL_NOTIFICATION_SETTINGS/);
  assert.match(activity, /Notifikasi panggilan dimatikan/);
  assert.match(activity, /CallNotificationSettings\.open\(this\)/);
});
