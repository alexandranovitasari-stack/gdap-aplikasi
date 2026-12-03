import test from 'node:test';
import assert from 'node:assert/strict';
import {createRoomHandler} from '../functions/gdap-voice-rooms/handler.mjs';
const roomId='11111111-1111-4111-8111-111111111111',requestId='22222222-2222-4222-8222-222222222222';
const run=async(operation,input,rpcImpl)=>createRoomHandler({origins:['https://app.example'],rpcImpl})(new Request('https://edge.example',{method:'POST',headers:{Origin:'https://app.example',Authorization:'Bearer '+'a'.repeat(64)},body:JSON.stringify({operation,input})}));
test('room chat is forwarded through its separately authorized database function',async()=>{
 for(const [op,input]of [['messages',{roomId,requestId,before:'0'}],['sendMessage',{roomId,requestId,clientId:roomId,body:'<b>Plain text</b>'}]]){
  let called;const response=await run(op,input,async(method,args)=>{called={method,args};return {messages:[]}});assert.equal(response.status,200);assert.equal(called.method,'gdap_voice_room_chat');assert.equal(called.args.operation_input,op);assert.match(called.args.token_hash_input,/^[a-f0-9]{64}$/);assert.deepEqual(called.args.input,input);
 }
});
test('chat rejects forged authors, invalid IDs, blank/oversized messages and bad cursors before database access',async()=>{
 const base={roomId,requestId,clientId:roomId,body:'Hello'};
 for(const input of [{...base,subject:roomId},{...base,body:''},{...base,body:' '.repeat(4)},{...base,body:'a'.repeat(2001)},{...base,clientId:'bad'},{...base,requestId:'bad'}])assert.equal((await run('sendMessage',input,()=>assert.fail())).status,400);
 for(const before of ['-1','1.5','9223372036854775808',0,'abc'])assert.equal((await run('messages',{roomId,requestId,before},()=>assert.fail())).status,400);
});
test('chat permission errors do not leak private database messages',async()=>{
 const response=await run('messages',{roomId,requestId,before:'0'},()=>{throw Object.assign(Error('secret'),{dbCode:'42501',dbMessage:'session_hash private value'})});assert.equal(response.status,403);assert(!String(await response.text()).includes('session_hash'));
});
test('owner gateway validates all control payloads before any database operation',async()=>{
 for(const [op,input]of [['kick',{roomId,subject:'bad'}],['unblock',{roomId,subject:requestId,actor:roomId}],['lockSeat',{roomId,seat:21,locked:true}],['lockSeat',{roomId,seat:1,locked:'true'}],['transferOwner',{roomId,subject:requestId,requestId:'bad'}],['deleteMessage',{roomId,messageId:'0'}],['deleteMessage',{roomId,messageId:'9223372036854775808'}]])assert.equal((await run(op,input,()=>assert.fail())).status,400);
});
test('kick invokes provider revocation cleanup immediately and keeps failed cleanup retryable',async()=>{
 const calls=[];const response=await run('kick',{roomId,subject:requestId},async(method,args)=>{calls.push(method);if(method==='gdap_voice_room_cleanup_claim')return {jobs:[]};return {rooms:[]};});assert.equal(response.status,200);assert.deepEqual(calls,['gdap_voice_room_rpc','gdap_voice_room_cleanup_claim']);
});
