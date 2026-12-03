import fs from 'node:fs/promises';
// Deterministic, original two-note descending cue; no downloaded audio.
const rate=48000,samples=Math.round(rate*.52),pcm=Buffer.alloc(samples*2);
for(let i=0;i<samples;i++){
 const time=i/rate;let value=0;
 for(const [start,duration,frequency] of [[.02,.19,620],[.28,.20,440]]){
  const t=time-start;if(t<0||t>=duration)continue;
  const fade=Math.min(1,t/.012,(duration-t)/.045);
  value+=.20*fade*(Math.sin(2*Math.PI*frequency*t)+.12*Math.sin(4*Math.PI*frequency*t));
 }
 pcm.writeInt16LE(Math.round(Math.max(-1,Math.min(1,value))*32767),i*2);
}
const header=Buffer.alloc(44);header.write('RIFF');header.writeUInt32LE(36+pcm.length,4);header.write('WAVEfmt ',8);header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(1,22);header.writeUInt32LE(rate,24);header.writeUInt32LE(rate*2,28);header.writeUInt16LE(2,32);header.writeUInt16LE(16,34);header.write('data',36);header.writeUInt32LE(pcm.length,40);
const wav=Buffer.concat([header,pcm]);
for(const path of ['migration/supabase/web/gdap-call-end.wav','migration/supabase/android/app/src/main/res/raw/gdap_call_end.wav'])await fs.writeFile(path,wav);
console.log(JSON.stringify({callEndToneSeconds:.52,bytes:wav.length}));
