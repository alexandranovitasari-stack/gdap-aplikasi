import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';
test('settings and command/SOS screens offer no external delivery controls',async()=>{
 const settings=await fs.readFile(new URL('../app-source/View_Settings.html',import.meta.url),'utf8'),modal=await fs.readFile(new URL('../app-source/Modal_Index.html',import.meta.url),'utf8'),command=await fs.readFile(new URL('../app-source/Komando.html',import.meta.url),'utf8');
 for(const id of ['set_token_telegram','set_chatid_noc','set_chatid_teknisi'])assert.equal(settings.includes('id="'+id+'"'),false);
 assert.equal(modal.includes('onclick="kirimSOS('),false);assert.equal(modal.includes('kirimPesanKomandoBtn'),false);
 assert.equal(command.includes('.kirimPengumumanAdministrator('),false);
});
test('Android keeps GPS, work, incoming-call and ongoing-audio channels separate; Telegram stays retired',async()=>{
 const dir=new URL('../android/app/src/main/java/id/gdap/woabsensi/',import.meta.url),names=(await fs.readdir(dir)).filter(n=>/\.(java|kt)$/.test(n));
 const source=(await Promise.all(names.map(n=>fs.readFile(new URL(n,dir),'utf8')))).join('\n');
 assert.equal((source.match(/\bNotificationChannel\(/g)||[]).length,6);
 assert.match(source,/gdap-call-active-v2/);assert.match(source,/NotificationManager\.IMPORTANCE_HIGH\)\s*\n\s*channel\.setSound\(null,null\);channel\.enableVibration\(false\)/);assert.match(source,/Notification\.CallStyle\.forOngoingCall/);assert.match(source,/FOREGROUND_SERVICE_TYPE_MICROPHONE/);
 assert.match(source,/gdap-room-active-v1/);
 assert.match(source,/gdap-calls-v3/);assert.match(source,/"Telepon dari rekan"/);
 assert.match(source,/new NotificationChannel\(CHANNEL,"Pelacakan lokasi"/);
 assert.match(source,/extends FirebaseMessagingService/);assert.match(source,/gdap-work-v1/);assert.doesNotMatch(source,/OneSignal|api\.telegram/);
 assert.match(source,/startForeground\(/);
});
