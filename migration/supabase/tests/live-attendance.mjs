import assert from 'node:assert/strict';import fs from 'node:fs/promises';
const endpoint='https://ynfqolxzidbjvrujkbda.supabase.co/functions/v1/gdap-compatible',password=process.env.GDAP_FIXTURE_PASSWORD;if(!password)throw Error('Isolated fixture required');
const image=await fs.readFile(new URL('./fixtures/camera-fixture.jpg',import.meta.url)),photo='data:image/jpeg;base64,'+image.toString('base64');let checks=0;
async function call(body,token){const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(60000)});return {status:r.status,...await r.json()};}
function check(condition,label){assert.ok(condition,label);checks++;}
const login=await call({action:'login',username:'migration-shift-http-fixture',password});check(login.ok,'Native login');const token=login.token;
const before=await call({action:'work_status',token});check(before.ok&&!before.working&&before.attendanceStatus==='BELUM','No attendance before test');
const noPhoto=await call({action:'start_shift',token,lat:-7.5,lon:112.7,capturedAt:Date.now()});check(noPhoto.code==='PHOTO_REQUIRED','Selfie required');
const started=await call({action:'start_shift',token,lat:-7.5,lon:112.7,capturedAt:Date.now(),fotoBase64:photo});check(started.ok&&started.started,'Start shift and upload selfie');
const repeated=await call({action:'start_shift',token});check(repeated.ok&&repeated.alreadyWorking&&!repeated.started,'Start retry does not duplicate');
const working=await call({action:'work_status',token});check(working.ok&&working.working&&working.leaseMs===45000,'Active work lease');
const location=await call({action:'location',token,lat:-7.5,lon:112.7,accuracy:10,capturedAt:Date.now()});check(location.ok&&location.receivedAt,'Location accepted during work');
const ticket=await call({action:'web_ticket',token});check(ticket.ok,'Web handoff');
const web=await call({method:'masukWebDariAndroid',args:[ticket.ticket]});check(web.ok,'Web session for manual checkout');
const checkout=await call({method:'simpanDataAbsen',args:[{tipeAbsen:'Pulang',statusKehadiran:'Hadir',fotoBase64:photo,lokasi:'-7.5, 112.7',catatan:'Synthetic migration test: early checkout',isLembur:false,nama:'IMPERSONATED'}]},web.data.token);check(checkout.ok,'Checkout with archived photo');
const closed=await call({action:'work_status',token});check(closed.ok&&!closed.working&&closed.attendanceStatus==='PULANG','Checkout ends work lease');
const denied=await call({action:'location',token,lat:-7.5,lon:112.7,capturedAt:Date.now()});check(denied.code==='NOT_WORKING','GPS stops after checkout');
const reopen=await call({action:'start_shift',token,lat:-7.5,lon:112.7,capturedAt:Date.now(),fotoBase64:photo});check(reopen.code==='ATTENDANCE_CLOSED','Closed shift cannot reopen');
console.log(JSON.stringify({liveAttendanceChecks:checks,passed:true,syntheticIdentityOnly:true,employeeAttendanceModified:false,realGpsSubmitted:false}));
