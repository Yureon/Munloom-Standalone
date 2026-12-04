import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const {createRemoteLibrary}=await import(pathToFileURL(path.resolve(process.argv[2],'remote-library.mjs')));
const endpoint='https://gateway.invalid/books/',origin='https://app.invalid',name='fixture.txt',etag='"fixture"',body='test';
const d=(localName,...kids)=>({localName,namespaceURI:'DAV:',children:kids.filter(k=>typeof k==='object'),textContent:kids.map(k=>typeof k==='object'?k.textContent:k).join('')});
const parseXml=()=>({documentElement:d('multistatus',d('response',d('href',endpoint+name),d('propstat',d('status','HTTP/1.1 200 OK'),d('prop',d('resourcetype'),d('getcontentlength','4'),d('getetag',etag)))))});
let mode='ok',pending,aborts=0;
const fetcher=async(url,init)=>{
 if(mode==='hang'){return new Promise((resolve,reject)=>{pending=init.signal;assert(pending);pending.addEventListener('abort',()=>{aborts++;reject(pending.reason);},{once:true});});}
 if(init.method==='PROPFIND')return new Response('xml',{status:207});
 if(mode==='stalled-body')return new Response(new ReadableStream({start(c){pending=init.signal;pending.addEventListener('abort',()=>{aborts++;c.error(pending.reason);},{once:true});}}),{headers:{etag}});
 if(mode==='unavailable')return new Response(null,{status:503});
 return new Response(body,{headers:{etag}});
};
const make=()=>createRemoteLibrary({provider:'dav-gateway',endpoint,origin,parseXml,credentials:{username:'reader',password:'fixture'}},fetcher);
let session=make();mode='hang';let operation=session.list();session.close();await assert.rejects(operation);assert(pending.aborted);assert.equal(aborts,1);
session=make();mode='ok';let entry=(await session.list()).entries[0];mode='stalled-body';operation=session.read(entry);await new Promise(r=>setImmediate(r));session.close();await assert.rejects(operation);assert(pending.aborted);assert.equal(aborts,2);
session=make();mode='ok';entry=(await session.list()).entries[0];mode='hang';const user=new AbortController();operation=session.read(entry,{signal:user.signal});user.abort();await assert.rejects(operation);assert(pending.aborted);assert.equal(aborts,3);
const nativeTimer=globalThis.setTimeout;
try{globalThis.setTimeout=(fn,ms,...args)=>nativeTimer(fn,ms===30000||ms===120000?5:ms,...args);mode='hang';await assert.rejects(session.list(),e=>e.name==='TimeoutError');assert(pending.aborted);assert.equal(aborts,4);}finally{globalThis.setTimeout=nativeTimer;}
mode='unavailable';await assert.rejects(session.read(entry),/503/);mode='ok';assert.equal(await (await session.read(entry)).text(),body);assert.equal(session.supportsRange,false);session.close();
console.log(JSON.stringify({pass:'standalone-stage76-gateway-cancellation',disconnectList:true,disconnectBody:true,userAbort:true,manualRetry:true,deadline:true,rangeDisabled:true}));
