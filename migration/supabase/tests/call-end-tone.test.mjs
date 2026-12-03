import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';
test('original end cue is identical across clients, short, mono and fade-safe',async()=>{
 const [web,android]=await Promise.all(['web/gdap-call-end.wav','android/app/src/main/res/raw/gdap_call_end.wav'].map(p=>fs.readFile(new URL('../'+p,import.meta.url))));
 assert.deepEqual(web,android);assert.equal(web.toString('ascii',0,4),'RIFF');assert.equal(web.toString('ascii',8,12),'WAVE');
 assert.equal(web.readUInt16LE(22),1);assert.equal(web.readUInt16LE(34),16);const rate=web.readUInt32LE(24),samples=(web.length-44)/2;assert.equal(samples/rate,.52);
 let peak=0;for(let i=44;i<web.length;i+=2)peak=Math.max(peak,Math.abs(web.readInt16LE(i)));assert(peak>1000&&peak<12000);assert.equal(web.readInt16LE(44),0);assert.equal(web.readInt16LE(web.length-2),0);
});
test('native end cue closes microphone first, respects same session and has bounded player cleanup',async()=>{
 const service=await fs.readFile(new URL('../android/app/src/main/java/id/gdap/woabsensi/VoiceCallService.kt',import.meta.url),'utf8');
 const tone=await fs.readFile(new URL('../android/app/src/main/java/id/gdap/woabsensi/CallEndTone.java',import.meta.url),'utf8');
 assert(service.indexOf('room?.disconnect();room?.release();room=null')<service.indexOf('CallEndTone.play(applicationContext,output)'));
 assert.match(service,/val playEnd=everConnected&&sessionTag.isNotEmpty\(\)&&sessionTag==CallPush.sessionTag/);
 assert.match(service,/if\(closing\)return/);assert.match(tone,/setLooping\(false\)/);assert.match(tone,/postDelayed\(timeout,1800\)/);assert.match(tone,/setPreferredDevice\(preferred\)/);
 assert.match(tone,/postDelayed\(start,180\)/);assert.match(tone,/USAGE_MEDIA/);assert.match(tone,/prepareAsync\(\)/);assert.match(tone,/externalAvailable\(context,preferred\)/);
 assert.doesNotMatch(tone,/type!=AudioDeviceInfo.TYPE_BUILTIN_EARPIECE|type!=AudioDeviceInfo.TYPE_BLUETOOTH_SCO/);
 assert.doesNotMatch(tone,/setStreamVolume|setMode\(|setSpeakerphoneOn|startService|AudioRecord|RECORD_AUDIO/);
});
