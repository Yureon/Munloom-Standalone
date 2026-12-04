import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const {createRemoteLibrary}=await import(pathToFileURL(path.resolve(process.argv[2],'remote-library.mjs')));
const origin='https://app.invalid',endpoint='https://gateway.invalid/books/',name='fixture.txt',etag='"same-mtime-size"',size=2*1024*1024;
const d=(localName,...kids)=>({localName,namespaceURI:'DAV:',children:kids.filter(k=>typeof k==='object'),textContent:kids.map(k=>typeof k==='object'?k.textContent:k).join('')});
const parseXml=()=>({documentElement:d('multistatus',d('response',d('href',endpoint+name),d('propstat',d('status','HTTP/1.1 200 OK'),d('prop',d('resourcetype'),d('getcontentlength',String(size)),d('getetag',etag))))) });
const body=new Uint8Array(size).fill(65);let getCount=0,activeSignal;
const fetcher=async(url,init)=>{assert.equal(new URL(url).origin,new URL(endpoint).origin);if(init.method==='PROPFIND')return new Response('fixture',{status:207});assert.equal(init.headers.get('if-match'),etag);assert(!init.headers.has('range'));getCount++;activeSignal=init.signal;return new Response(body.slice(),{headers:{etag}});};
const make=()=>createRemoteLibrary({provider:'dav-gateway',endpoint,origin,parseXml,credentials:{username:'reader',password:'fixture'}},fetcher);
let session=make(),entry=(await session.list()).entries[0];
const original=await session.readStable(entry),repeat=await session.readStable(entry);assert.equal(original.token,repeat.token);assert.equal(original.file.size,size);
body[0]=66;const replaced=await session.readStable(entry);assert.notEqual(replaced.token,original.token);assert.equal(replaced.file.size,size);assert.equal(new Uint8Array(await original.file.slice(0,1).arrayBuffer())[0],65);assert.equal(new Uint8Array(await replaced.file.slice(0,1).arrayBuffer())[0],66);
const count=getCount;await assert.rejects(session.openRange(entry),/range source unavailable/);assert.equal(getCount,count);assert.equal(session.supportsRange,false);
// Pause the hashing step, not the network transfer, and disconnect. The same
// Gateway operation signal must remain active through hash calculation.
const native=Blob.prototype.arrayBuffer;let release,entered;const wait=new Promise(r=>entered=r);let calls=0;
try{
 Blob.prototype.arrayBuffer=async function(){calls++;if(calls===1){entered();await new Promise(r=>release=r);}return native.call(this);};
 const pending=session.readStable(entry);await wait;session.close();assert(activeSignal.aborted);release();await assert.rejects(pending);assert.equal(calls,1);
}finally{Blob.prototype.arrayBuffer=native;}
console.log(JSON.stringify({pass:'standalone-stage77-gateway-content-identity',identicalBytesStable:true,sameSizeSameETagDifferentBytes:true,oldSnapshotUnchanged:true,disconnectDuringHash:true,rangeDisabled:true}));
