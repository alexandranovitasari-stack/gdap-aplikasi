const HOST='gdap-team-dev-enwiygsx.livekit.cloud';
const encoder=new TextEncoder();
const encode=value=>btoa(String.fromCharCode(...encoder.encode(JSON.stringify(value)))).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
// Only a fixed read-only RoomService method is used. No join/create/record grant
// and no provider credential, token, room names or raw provider error is returned.
export async function verifyLiveKit(credentials,{fetchImpl=fetch,cryptoImpl=crypto,now=()=>Date.now()}={}){
 if(!credentials||credentials.serverUrl!=='wss://'+HOST||typeof credentials.apiKey!=='string'||!/^API[A-Za-z0-9_-]{5,197}$/.test(credentials.apiKey)||typeof credentials.apiSecret!=='string'||credentials.apiSecret.length<20||credentials.apiSecret.length>512||/\s/.test(credentials.apiSecret))return 'invalid_configuration';
 try{
  const seconds=Math.floor(now()/1000),header=encode({alg:'HS256',typ:'JWT'}),claims=encode({iss:credentials.apiKey,iat:seconds,nbf:seconds-5,exp:seconds+30,video:{roomList:true}}),unsigned=header+'.'+claims;
  const key=await cryptoImpl.subtle.importKey('raw',encoder.encode(credentials.apiSecret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const signature=btoa(String.fromCharCode(...new Uint8Array(await cryptoImpl.subtle.sign('HMAC',key,encoder.encode(unsigned))))).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
  const response=await fetchImpl('https://'+HOST+'/twirp/livekit.RoomService/ListRooms',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+unsigned+'.'+signature},body:'{}',redirect:'error',signal:AbortSignal.timeout(8000)});
  if(response.status===401||response.status===403)return 'credentials_rejected';
  if(response.status===429)return 'provider_busy';
  if(!response.ok)return 'unreachable';
  const result=await response.json();if(!result||typeof result!=='object'||Array.isArray(result)||result.rooms!==undefined&&!Array.isArray(result.rooms))return 'invalid_response';
  return 'ok';
 }catch{return 'unreachable';}
}
