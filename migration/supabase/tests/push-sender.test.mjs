import test from 'node:test';import assert from 'node:assert/strict';import {webcrypto} from 'node:crypto';
import {createPushSender,pushMessage} from '../functions/_shared/push-sender.mjs';
const eventId='11111111-1111-4111-8111-111111111111',job={eventId,platform:'android',token:'synthetic-device-token-123456'};

test('DEV sender refuses production or mismatched credentials before any network request',()=>{
 let requests=0;const fetchImpl=()=>{requests++;throw Error('unexpected request');};
 for(const serviceAccount of [
  {project_id:'work-order-dan-absensi-isp',client_email:'synthetic@work-order-dan-absensi-isp.iam.gserviceaccount.com',private_key:'synthetic'},
  {project_id:'gdap-team-dev',client_email:'synthetic@work-order-dan-absensi-isp.iam.gserviceaccount.com',private_key:'synthetic'},
  {project_id:'other',client_email:'synthetic@gdap-team-dev.iam.gserviceaccount.com',private_key:'synthetic'}
 ])assert.throws(()=>createPushSender({serviceAccount,fetchImpl}),/FCM not configured/);
 assert.equal(requests,0);
 assert.equal(pushMessage(job).webpush.fcm_options.link,'https://gdap-dev-team.movingdrum16.chatgpt.site/?gdap_inbox=1');
});
test('notification payload is generic, stable-tagged and cannot carry work/customer fields',()=>{
 const message=pushMessage({...job,customer:'PRIVATE_CUSTOMER',gps:'PRIVATE_GPS',report:'PRIVATE_REPORT'});
 assert.doesNotMatch(JSON.stringify(message),/PRIVATE_/);assert.equal(message.android.notification.channel_id,'gdap-work-connect-v2');assert.equal(message.data.gdapInbox,'1');assert.equal(message.android.notification.tag,'gdap-work-'+eventId);
 assert.throws(()=>pushMessage({...job,eventId:'invalid'}));assert.throws(()=>pushMessage({...job,platform:'telegram'}));
});
test('command push stays generic and never leaks announcement title, body or recipient list',()=>{const message=pushMessage({...job,kind:'announcement',project:false,title:'PRIVATE_TITLE',body:'PRIVATE_BODY',users:['PRIVATE_USER']});assert.equal(message.data.kind,'announcement');assert.doesNotMatch(JSON.stringify(message),/PRIVATE_|Tiket ritel|Proyek/);assert.match(message.notification.body,/pengumuman internal/);});
test('daily urgent reminder push is generic and tagged as a reminder',()=>{const message=pushMessage({...job,kind:'announcement',reminder:true,title:'PRIVATE_TITLE',body:'PRIVATE_BODY'});assert.equal(message.notification.title,'GDAP · Pengingat Darurat');assert.match(message.notification.body,/masih berlaku/);assert.equal(message.android.notification.title,'Pengingat Darurat');assert.equal(message.data.reminder,'1');assert.doesNotMatch(JSON.stringify(message),/PRIVATE_/);});
test('daily important reminder stays generic and carries its non-sensitive priority',()=>{const message=pushMessage({...job,kind:'announcement',priority:'important',reminder:true,title:'PRIVATE_TITLE',body:'PRIVATE_BODY'});assert.equal(message.notification.title,'GDAP · Pengingat Penting');assert.match(message.notification.body,/masih berlaku/);assert.equal(message.android.notification.title,'Pengingat Penting');assert.equal(message.data.priority,'important');assert.doesNotMatch(JSON.stringify(message),/PRIVATE_/);});
test('FCM OAuth is scoped, cached, sends only to fixed Google endpoints and handles expired tokens',async()=>{
 const keys=await webcrypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
 const pem='-----BEGIN PRIVATE KEY-----\n'+Buffer.from(await webcrypto.subtle.exportKey('pkcs8',keys.privateKey)).toString('base64')+'\n-----END PRIVATE KEY-----';
 const serviceAccount={project_id:'gdap-team-dev',client_email:'synthetic@gdap-team-dev.iam.gserviceaccount.com',private_key:pem};let auths=0,sends=0;
 const send=createPushSender({serviceAccount,cryptoImpl:webcrypto,fetchImpl:async(url,options)=>{
  if(url==='https://oauth2.googleapis.com/token'){auths++;const jwt=options.body.get('assertion').split('.'),claims=JSON.parse(Buffer.from(jwt[1],'base64url'));assert.equal(claims.scope,'https://www.googleapis.com/auth/firebase.messaging');assert.ok(await webcrypto.subtle.verify('RSASSA-PKCS1-v1_5',keys.publicKey,Buffer.from(jwt[2],'base64url'),new TextEncoder().encode(jwt[0]+'.'+jwt[1])));return Response.json({access_token:'synthetic-oauth',expires_in:3600});}
  assert.equal(url,'https://fcm.googleapis.com/v1/projects/gdap-team-dev/messages:send');assert.equal(options.headers.Authorization,'Bearer synthetic-oauth');sends++;
  return sends===1?Response.json({name:'test'}):Response.json({error:{details:[{'@type':'type.googleapis.com/google.firebase.fcm.v1.FcmError',errorCode:'UNREGISTERED'}]}},{status:404});
 }});
 assert.equal(await send(job),'sent');assert.equal(await send(job),'unregistered');assert.equal(auths,1);assert.equal(sends,2);
 assert.throws(()=>createPushSender({serviceAccount:{...serviceAccount,project_id:'unrelated'}}));
});
