import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {createRemoteLibrary}=await load('remote-library.mjs'),{remoteEntryActions}=await load('remote-library-ui.mjs');
const endpoint='https://gateway.invalid/books/',origin='https://app.invalid',name='한글 #%.txt',url=endpoint+encodeURIComponent(name),etag='"same"',size=4,api='https://gateway.invalid/.munloom-snapshot/v1/leases';
const d=(localName,...kids)=>({localName,namespaceURI:'DAV:',children:kids.filter(k=>typeof k==='object'),textContent:kids.map(k=>typeof k==='object'?k.textContent:k).join('')});
const parseXml=()=>({documentElement:d('multistatus',d('response',d('href',url),d('propstat',d('status','HTTP/1.1 200 OK'),d('prop',d('resourcetype'),d('getcontentlength',String(size)),d('getetag',etag))))) });
const calls=[],live=new Map();let count=0,mode='',revision='a',clock=Date.now(),paused;
const fetcher=async(target,init)=>{
 const h=new Headers(init.headers);assert.equal(new URL(target).origin,new URL(endpoint).origin);assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');assert(h.has('authorization'));calls.push([init.method,target]);
 if(init.method==='PROPFIND')return new Response('xml',{status:207});
 if(init.method==='POST'){
  assert.equal(target,api);assert.equal(h.get('content-type'),'application/json');assert.deepEqual(JSON.parse(init.body),{path:'books/'+name,size,etag});
  if(mode==='disabled')return new Response(null,{status:405});
  if(mode==='pause')return new Promise((_,reject)=>{paused=init.signal;paused.addEventListener('abort',()=>reject(paused.reason),{once:true});});
  const id=(++count).toString(16).padStart(48,'0'),tag='"sha256-'+revision.repeat(64)+'"';live.set(id,{auth:h.get('authorization'),tag});
  return new Response(JSON.stringify({id:mode==='malicious'?'https://evil.invalid/x':id,size:mode==='invalid'?size+1:size,etag:tag,expiresAt:new Date(clock+60000).toISOString()}),{status:201});
 }
 if(target===url){assert.equal(init.method,'GET');assert(!h.has('range'));return new Response('test',{headers:{etag}});}
 assert(target.startsWith(api+'/'));const id=target.split('/').at(-1),l=live.get(id);assert(l);assert.equal(h.get('authorization'),l.auth);
 if(init.method==='DELETE'){assert.equal(init.keepalive,true);live.delete(id);return new Response(null,{status:204});}
 assert.equal(init.method,'GET');assert.equal(h.get('if-match'),l.tag);assert.equal(h.get('range'),'bytes=0-1');
 if(mode==='rejected')return new Response(null,{status:404});
 return new Response('te',{status:206,headers:{etag:l.tag,'content-range':'bytes 0-1/4'}});
};
const make=(opt=true,user='reader')=>createRemoteLibrary({provider:'dav-gateway',endpoint,origin,parseXml,credentials:{username:user,password:'fixture'},snapshotRange:opt},fetcher);
let session=make(false),entry=(await session.list()).entries[0];assert.equal(session.supportsRange,false);await assert.rejects(session.openRange(entry),/unavailable/);session.close();
session=make();entry=(await session.list()).entries[0];assert.equal(session.supportsRange,true);assert.deepEqual(remoteEntryActions(entry,true,{full(){},range(){},copy(){}}).map(x=>x.key),['open','range','copy']);await assert.rejects(session.openRange({...entry}),/unavailable/);
let reader=await session.openRange(entry);const original=reader.token;assert.equal(await (await reader.readRange(0,2)).text(),'te');assert.equal(await (await reader.readRange(0,2)).text(),'te');assert.equal(calls.filter(c=>c[0]==='GET').length,2,'no authenticated-range cache bypass');reader.close();session.close();assert.equal(live.size,0);assert.equal(calls.filter(c=>c[0]==='DELETE').length,1);
async function reopen(user='reader'){session=make(true,user);entry=(await session.list()).entries[0];return session.openRange(entry);}
reader=await reopen();assert.equal(reader.token,original);session.close();assert.equal(live.size,0);
reader=await reopen('other');assert.notEqual(reader.token,original);reader.close();revision='b';reader=await reopen();assert.notEqual(reader.token,original);mode='rejected';await assert.rejects(reader.readRange(0,2),/404/);assert(reader.closed);assert.equal(live.size,0);
mode='invalid';await assert.rejects(reopen(),/Invalid Gateway snapshot/);assert.equal(live.size,0);session.close();mode='malicious';await assert.rejects(reopen(),/Invalid Gateway snapshot/);assert.equal(calls.filter(c=>c[1].includes('evil.invalid')).length,0);live.clear();session.close();
mode='disabled';session=make();entry=(await session.list()).entries[0];await assert.rejects(session.openRange(entry),/405/);assert.equal(await (await session.read(entry)).text(),'test');session.close();
mode='pause';session=make();entry=(await session.list()).entries[0];const pending=session.openRange(entry);await assert.rejects(session.list(),/Close remote reader/);await assert.rejects(session.openRange(entry),/unavailable/);session.close();await assert.rejects(pending);assert(paused.aborted);
mode='';clock=Date.now();reader=await reopen();const realNow=Date.now;try{Date.now=()=>clock+61000;const before=calls.filter(c=>c[0]==='GET').length;await assert.rejects(reader.readRange(0,2),/404/);assert(reader.closed);assert.equal(calls.filter(c=>c[0]==='GET').length,before);assert.equal(live.size,0);}finally{Date.now=realNow;}
console.log(JSON.stringify({pass:'standalone-stage80-snapshot-reader',explicitOptIn:true,exactRange:true,noRangeCache:true,stableContentToken:true,accountIsolation:true,expiry:true,release:true,failedCaptureRecovery:true,concurrentOpenBlocked:true,maliciousResponseRejected:true,realGateway:false}));
