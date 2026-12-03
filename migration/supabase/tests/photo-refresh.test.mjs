import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import vm from 'node:vm';
const source=await fs.readFile(new URL('../web/photo-refresh.js',import.meta.url),'utf8');
const photo=(name,expires)=>'https://ynfqolxzidbjvrujkbda.supabase.co/storage/v1/object/sign/gdap-private/'+name+'.jpg?token=x.'+Buffer.from(JSON.stringify({exp:expires})).toString('base64url')+'.x';
function setup(){let token='session-a';const calls=[],events={},elements=[],answers=[];
 const root={innerHeight:800,navigator:{onLine:true},localStorage:{getItem:()=>token},atob:s=>Buffer.from(s,'base64').toString(),document:{addEventListener:(name,fn)=>{events[name]=fn;},querySelectorAll:()=>elements,hidden:false},addEventListener:(name,fn)=>{events[name]=fn;},setInterval:fn=>{events.interval=fn;}};
 const runner={withSuccessHandler(fn){this.ok=fn;return this;},withFailureHandler(fn){this.fail=fn;return this;}};
 root.google={script:{get run(){return new Proxy({...runner},{get(target,key){return key in target?target[key]:(...args)=>{calls.push({method:key,args});answers.push({resolve:target.ok,reject:target.fail});};}});}}};
 vm.runInNewContext(source,{window:root,URL,Set,Map,Date});return {api:root.GDAP_PHOTOS,calls,events,elements,root,setToken:value=>{token=value;},reply:(value,index=answers.length-1)=>answers[index].resolve(value),reject:(index=answers.length-1)=>answers[index].reject(Error('offline'))};
}
function element(tag,url,visible=true){return {tagName:tag,dataset:{},isConnected:true,value:url,assignments:0,getAttribute(){return this.value;},setAttribute(_,value){this.value=value;this.assignments++;},getBoundingClientRect:()=>({top:visible?0:1000,bottom:1100,width:100})};}
const settled=()=>new Promise(setImmediate);
test('expired photos repeat only the original authorized read and coalesce requests',async()=>{
 const h=setup(),old=photo('fixture',1),next=photo('fixture',Date.now()/1000+900);h.api.remember('getFotoPSB',['PSB-fixture','ktp'],old);
 const a=h.api.refresh(old),b=h.api.refresh(old);assert.equal(h.calls.length,1);assert.equal(h.calls[0].method,'getFotoPSB');h.reply(next);assert.equal(await a,next);assert.equal(await b,next);
});
test('fresh URLs, unrecognized paths and writes never cause a request',async()=>{
 const h=setup(),old=photo('fixture',Date.now()/1000+900);h.api.remember('getFotoPSB',['fixture'],old);assert.equal(await h.api.refresh(old),old);
 h.api.remember('deleteTicket',[],photo('write',1));assert.equal(await h.api.refresh(photo('write',1)),null);assert.equal(await h.api.refresh('https://other.example/photo'),null);assert.equal(h.calls.length,0);
});
test('logout during photo refresh discards the previous account response',async()=>{
 const h=setup(),old=photo('fixture',1);h.api.remember('getFotoPSB',['fixture'],old);const pending=h.api.refresh(old);h.setToken('session-b');h.reply(photo('fixture',Date.now()/1000+900));assert.equal(await pending,null);assert.equal(await h.api.refresh(old),null);
});
test('offline photo reads fail once without retrying a write or looping',async()=>{
 const h=setup(),old=photo('fixture',1);h.api.remember('getFotoPSB',['fixture'],old);const pending=h.api.refresh(old);h.reject();await assert.rejects(pending,/offline/);assert.equal(h.calls.length,1);
});

test('fresh remembered URL replaces an older expired URL without another server read',async()=>{
 const h=setup(),old=photo('same',1),fresh=photo('same',Date.now()/1000+900);h.api.remember('getFotoPSB',['fixture'],old);h.api.remember('getFotoPSB',['fixture'],fresh);assert.equal(await h.api.refresh(old),fresh);assert.equal(h.calls.length,0);
 h.api.remember('getFotoPSB',['fixture'],old);assert.equal(await h.api.refresh(old),fresh);
});
test('one visible image refresh updates hidden images and download links sharing the same path',async()=>{
 const h=setup(),old=photo('same',1),fresh=photo('same',Date.now()/1000+900),visible=element('IMG',old),hidden=element('IMG',old,false),link=element('A',old,false),other=element('A',photo('other',1));h.elements.push(visible,hidden,link,other);h.api.remember('getFotoPSB',['fixture'],old);h.events.focus();assert.equal(h.calls.length,1);h.reply(fresh);await settled();for(const target of [visible,hidden,link])assert.equal(target.value,fresh);assert.notEqual(other.value,fresh);
});
test('online recovery retries a failed forced read even while the image URL has not expired',async()=>{
 const h=setup(),fresh=photo('same',Date.now()/1000+900),next=photo('same',Date.now()/1000+1200),image=element('IMG',fresh);h.elements.push(image);h.api.remember('getFotoPSB',['fixture'],fresh);h.events.error({target:image});assert.equal(h.calls.length,1);h.reject();await settled();assert.equal(image.dataset.gdapPhotoRetry,'1');h.events.focus();assert.equal(h.calls.length,1);h.events.online();assert.equal(h.calls.length,2);h.reply(next);await settled();assert.equal(image.value,next);assert.equal(image.dataset.gdapPhotoRetry,undefined);h.events.load({target:image});assert.equal(image.dataset.gdapPhotoRetried,undefined);
});
test('offline and hidden scans pause refresh work; repeated errors cannot create a request loop',async()=>{
 const h=setup(),fresh=photo('same',Date.now()/1000+900),image=element('IMG',fresh);h.elements.push(image);h.api.remember('getFotoPSB',['fixture'],fresh);h.root.navigator.onLine=false;h.events.focus();assert.equal(h.calls.length,0);h.root.navigator.onLine=true;h.events.error({target:image});h.events.error({target:image});assert.equal(h.calls.length,1);h.reject();await settled();h.root.document.hidden=true;h.events.online();assert.equal(h.calls.length,1);
});
test('cache reset during refresh discards the old result without cancelling a newer request',async()=>{
 const h=setup(),old=photo('same',1),fresh=photo('same',Date.now()/1000+900);h.api.remember('getFotoPSB',['fixture'],old);const first=h.api.refresh(old);
 h.api.reset();h.api.remember('getFotoPSB',['fixture'],old);const second=h.api.refresh(old);h.reply(fresh,0);assert.equal(await first,null);const third=h.api.refresh(old);assert.equal(h.calls.length,2);h.reply(fresh,1);assert.equal(await second,fresh);assert.equal(await third,fresh);
});
test('malformed signed-token expiry is treated as expired; userinfo and untrusted origins are refused',async()=>{
 const h=setup(),invalid=photo('same',1).replace(/token=.*/,'token=malformed'),fresh=photo('same',Date.now()/1000+900);h.api.remember('getFotoPSB',['fixture'],invalid);const pending=h.api.refresh(invalid);assert.equal(h.calls.length,1);h.reply(fresh);assert.equal(await pending,fresh);assert.equal(await h.api.refresh(fresh.replace('https://','https://user:password@')),null);
});
test('a failed image download after a successful read stays retryable without an immediate loop',async()=>{
 const h=setup(),fresh=photo('same',Date.now()/1000+900),image=element('IMG',fresh);h.elements.push(image);h.api.remember('getFotoPSB',['fixture'],fresh);h.events.error({target:image});h.reply(fresh);await settled();assert.equal(image.assignments,1);h.events.error({target:image});assert.equal(h.calls.length,1);assert.equal(image.dataset.gdapPhotoRetry,'1');h.events.online();assert.equal(h.calls.length,2);h.reply(fresh);await settled();assert.equal(image.assignments,2);
});
test('authorization failure leaves old links unchanged and retry work is rate limited',async()=>{
 const h=setup(),old=photo('same',1),image=element('IMG',old),link=element('A',old,false);h.elements.push(image,link);h.api.remember('getFotoPSB',['fixture'],old);h.events.focus();h.reject();await settled();assert.equal(image.value,old);assert.equal(link.value,old);h.events.focus();assert.equal(h.calls.length,1);image.dataset.gdapPhotoRetryAt='0';h.events.interval();assert.equal(h.calls.length,2);h.reject();await settled();
});
