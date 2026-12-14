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
  assert.match(activity, /if\(!GpsRuntime\.locationPermission\(this\)\)\{status\.setText\("Izinkan akses lokasi/);
  assert.doesNotMatch(activity.match(/private void startTracking\(\)\{[\s\S]*?\n    }/)?.[0] ?? '', /notificationPermission/);
});
