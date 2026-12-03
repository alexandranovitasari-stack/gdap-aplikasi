import assert from 'node:assert/strict';
const endpoint='https://ynfqolxzidbjvrujkbda.supabase.co/functions/v1/gdap-compatible';
const get=await fetch(endpoint,{signal:AbortSignal.timeout(30000)});assert.equal(get.status,405);
const unauthenticated=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({method:'getIPAM',args:[]}),signal:AbortSignal.timeout(30000)});
assert.equal(unauthenticated.status,401);const body=await unauthenticated.json();assert.equal(body.error.code,'SESSION_EXPIRED');
const wrongOrigin=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://unapproved.example'},body:JSON.stringify({method:'getIPAM',args:[]}),signal:AbortSignal.timeout(30000)});assert.equal(wrongOrigin.status,403);
console.log(JSON.stringify({liveEdgeChecks:3,getRejected:get.status,unauthenticatedRejected:unauthenticated.status,unapprovedOriginRejected:wrongOrigin.status,employeeCredentialsUsed:false,operationalWrites:false}));
