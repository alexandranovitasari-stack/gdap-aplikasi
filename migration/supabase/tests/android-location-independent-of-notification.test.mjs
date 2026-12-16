import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const android = new URL('../android/app/src/main/java/id/gdap/woabsensi/', import.meta.url);

test('denying notification permission does not lock GPS tracking or the work screen', async () => {
  const runtime = await fs.readFile(new URL('GpsRuntime.java', android), 'utf8');
  const activity = await fs.readFile(new URL('MainActivity.java', android), 'utf8');
  const gate = await fs.readFile(new URL('GpsAccessGate.java', android), 'utf8');
  assert.match(runtime, /locationPermission\(context\)\s*&&\s*locationEnabled\(context\)/);
  assert.doesNotMatch(runtime.match(/static boolean deviceReady[\s\S]*?\n    }/)?.[0] ?? '', /notificationPermission/);
  assert.doesNotMatch(gate, /notificationPermission/);
  assert.match(gate, /now - readyAt < 30000/);
  const sessionStore = await fs.readFile(new URL('SessionStore.java', android), 'utf8');
  assert.doesNotMatch(sessionStore.match(/catch \(Exception e\) \{[^}]*\}/)?.[0] ?? '', /clear\(\)/);
  assert.match(activity, /if\(!GpsRuntime\.locationPermission\(this\)\)\{status\.setText\("Izinkan akses lokasi/);
  assert.doesNotMatch(activity.match(/private void startTracking\(\)\{[\s\S]*?\n    }/)?.[0] ?? '', /notificationPermission/);
});

test('Android 14 location foreground service requires background location and never crashes the login gate', async () => {
  const manifest = await fs.readFile(new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');
  const runtime = await fs.readFile(new URL('GpsRuntime.java', android), 'utf8');
  const activity = await fs.readFile(new URL('MainActivity.java', android), 'utf8');
  const tracking = await fs.readFile(new URL('TrackingService.java', android), 'utf8');
  assert.match(manifest, /android\.permission\.ACCESS_BACKGROUND_LOCATION/);
  assert.match(runtime, /static boolean backgroundLocationPermission\(Context context\)/);
  assert.match(runtime, /static boolean canStartLocationService\(Context context\)[\s\S]*?Build\.VERSION\.SDK_INT < 34/);
  assert.match(runtime.match(/static boolean deviceReady[\s\S]*?\n    }/)?.[0] ?? '', /canStartLocationService\(context\)/);
  assert.match(tracking, /!GpsRuntime\.canStartLocationService\(this\)/);
  assert.match(tracking, /catch\(Exception unavailable\)\{ stopSelf\(\); return START_NOT_STICKY; \}/);
  assert.match(activity, /ACCESS_BACKGROUND_LOCATION\},LOCATION_REQUEST\)/);
  assert.match(activity, /Izinkan lokasi sepanjang waktu/);
  assert.match(activity, /Izinkan lokasi Sepanjang waktu agar GPS berjalan di Android 14 ke atas/);
});
