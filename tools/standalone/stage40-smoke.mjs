import assert from 'node:assert/strict';
import path from 'node:path';import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {createSplitCheckpoint,splitCheckpointStorage}=await load('split-checkpoint.mjs');
const {createSplitTransfer}=await load('remote-split.mjs');
const {createCloudSplitAdapter,CLOUD_SPLIT_DIRECTORY:directory}=await load('cloud-split.mjs');
const {prepareSplit,validateSplit}=await load('split-backup.mjs');
const {hashBlob}=await load('source-store.mjs');
const {decryptBackup,ENCRYPTION_OVERHEAD}=await load('remote-crypto.mjs');
// Transactional IDB adapter. Stores are copied on each transaction and only
// published on commit; injected failures roll back both data and metadata.
const data={job:new Map(),parts:new Map()};let failPut=false,peakReads=0,reads=0;
globalThis.indexedDB={open(name){assert.equal(name,'munloom-split-checkpoint-v1');const request={result:{createObjectStore(){},transaction(names,mode){const staged=Object.fromEntries(names.map(n=>[n,new Map(data[n])]));let pending=0,failed=false;const t={abort(){if(failed)return;failed=true;queueMicrotask(()=>t.onabort?.());},objectStore(n){function req(fn){pending++;const r={};queueMicrotask(()=>{try{if(!failed){r.result=fn();r.onsuccess?.();}}catch(e){t.error=e;t.abort();}finally{pending--;if(!pending&&!failed)queueMicrotask(()=>{if(!pending&&!failed){if(mode==='readwrite')for(const k of names)data[k]=staged[k];t.oncomplete?.();}});}});return r;}return {get:k=>req(()=>{if(n==='parts'){reads++;peakReads=Math.max(peakReads,1);}return staged[n].get(k);}),put:(v,k)=>req(()=>{if(failPut&&(n==='parts'||k==='upload'))throw Error('fixture quota');staged[n].set(k,v);}),delete:k=>req(()=>staged[n].delete(k)),clear:()=>req(()=>staged[n].clear())};}};return t;}}};queueMicrotask(()=>{request.onupgradeneeded?.();request.onsuccess?.();});return request;}};
let locked=false;Object.defineProperty(globalThis,'navigator',{configurable:true,value:{locks:{async request(name,opts,fn){assert(opts.ifAvailable);if(locked)return fn(null);locked=true;try{return await fn({name});}finally{locked=false;}}}}});

const folderId='fixture-folder',token='fixture-secret-token',passphrase='fixture strong passphrase',origin='https://app.invalid';
const prefix=new Blob(['TXT-READER-LOCAL-BACKUP/1\n',new Uint8Array(12*1024**2).fill(97)]),payload=new Blob([prefix,await hashBlob(prefix)]);
const prepare=({signal})=>prepareSplit({signal,sources:async()=>[],prepare:async()=>({count:1,bytes:payload.size,stream:()=>payload.stream(),isComplete:()=>true,async cleanup(){}})});
const fresh=()=>createSplitCheckpoint({prepare});
const json=(v,status=200)=>new Response(JSON.stringify(v),{status});
function fixture(provider){
 const google=provider==='google',objects=new Map(),sessions=new Map(),calls=[];let serial=0,creates=0,stop=null,expired=false,quota=false;
 const offset=google?2*1024**2:2.5*1024**2;
 const gm=o=>({id:o.id,name:o.name,size:String(o.body.size),mimeType:'application/octet-stream',parents:[folderId],trashed:false});
 const om=o=>({id:o.id,name:o.name,size:o.body.size,file:{},parentReference:{id:folderId},'@microsoft.graph.downloadUrl':`https://fixture.1drv.com/download/${o.id}`});
 const missing=()=>new Response(null,{status:404});
 return {objects,sessions,calls,offset,get creates(){return creates;},interrupt(ac){stop=ac;},expire(v){expired=v;},async fetch(url,init){
  init.signal?.throwIfAborted();const u=new URL(url),method=init.method;calls.push({url,method,range:init.headers?.['Content-Range']});
  assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');
  const api=['https://www.googleapis.com','https://graph.microsoft.com'].includes(u.origin);assert.equal(init.headers?.Authorization,api?'Bearer '+token:undefined);
  if(google){
   if(u.pathname===`/drive/v3/files/${folderId}`)return json({id:folderId,mimeType:'application/vnd.google-apps.folder',trashed:false});
   if(u.pathname==='/drive/v3/files/generateIds')return json({ids:[`g-${++serial}`]});
   if(u.pathname==='/drive/v3/files'){const name=u.searchParams.get('q').match(/name = '([^']+)'/)[1];return json({files:[...objects.values()].filter(o=>o.name===name).map(gm)});}
   if(u.pathname.startsWith('/drive/v3/files/')){const o=objects.get(u.pathname.split('/').at(-1));return o?(u.searchParams.get('alt')==='media'?new Response(o.body):json(gm(o))):missing();}
   if(method==='POST'){const meta=JSON.parse(init.body);creates++;sessions.set(meta.id,{id:meta.id,name:meta.name,parts:[],committed:0,total:Number(init.headers['X-Upload-Content-Length'])});return new Response(null,{headers:{location:`https://www.googleapis.com/upload/drive/v3/files?upload_id=${meta.id}`}});}
  }else{
   if(u.pathname===`/v1.0/me/drive/items/${folderId}`)return json({id:folderId,folder:{}});
   if(api){const name=u.pathname.split(':/')[1].split(':')[0];if(method==='GET'){const found=[...objects.values()].find(o=>o.name===name);return found?json(om(found)):missing();}assert.equal(JSON.parse(init.body).item['@microsoft.graph.conflictBehavior'],'fail');const id=`o-${++serial}`;creates++;sessions.set(id,{id,name,parts:[],committed:0});return json({uploadUrl:`https://fixture.1drv.com/upload/${id}`});}
   if(u.pathname.startsWith('/download/'))return new Response(objects.get(u.pathname.split('/').at(-1)).body);
  }
  const id=google?u.searchParams.get('upload_id'):u.pathname.split('/').at(-1),session=sessions.get(id);assert(session);
  const probe=method==='GET'||init.headers?.['Content-Range']?.startsWith('bytes */');
  if(probe){if(expired)return missing();return google?new Response(null,{status:308,headers:{Range:`bytes=0-${session.committed-1}`}}):json({nextExpectedRanges:[`${session.committed}-`]});}
  const [,a,b,total]=init.headers['Content-Range'].match(/^bytes (\d+)-(\d+)\/(\d+)$/).map(Number);assert.equal(a,session.committed);if(session.total)assert.equal(total,session.total);session.total=total;
  if(stop){const ac=stop;stop=null;session.parts.push(init.body.slice(0,offset));session.committed+=offset;ac.abort();throw new DOMException('fixture browser closed','AbortError');}
  session.parts.push(init.body);session.committed=b+1;
  if(session.committed<total)return google?new Response(null,{status:308,headers:{Range:`bytes=0-${session.committed-1}`}}):json({nextExpectedRanges:[`${session.committed}-`]},202);
  const body=new Blob(session.parts);assert.equal(body.size,total);objects.set(id,{id,name:session.name,body});return json({id,name:session.name,size:body.size},201);
 }};
}
for(const provider of ['google','onedrive']){
 const target=JSON.stringify(['v2',provider,folderId,'fixture-account']),storage=fixture(provider),first=fresh();
 const session=(secret=passphrase)=>createSplitTransfer({directory,origin,passphrase:secret,transfer:createCloudSplitAdapter({provider,folderId,token},storage.fetch)});
 const args={target,encrypted:true,persistSession:true};
 await first.prepare();const job=await first.status();const ac=new AbortController();storage.interrupt(ac);
 await assert.rejects(first.resume(session(),{...args,signal:ac.signal}),{name:'AbortError'});assert.equal(storage.creates,1);assert.equal(storage.objects.size,0);
 const persisted=data.job.get('upload');assert.deepEqual(Object.keys(persisted).sort(),['sealed','wire']);const meta=JSON.parse(await (await decryptBackup(persisted.sealed,passphrase,{maxBytes:32768})).text());assert.equal(meta.set,job.set);assert.equal(meta.target,(await first.status()).target);assert.equal(meta.wireHash,await hashBlob(persisted.wire));assert(!JSON.stringify(meta).includes(token));assert(!await persisted.sealed.text().then(t=>t.includes(meta.upload)));assert.equal(persisted.wire.size,payload.size+ENCRYPTION_OVERHEAD);
 const before=storage.calls.length;
 await assert.rejects(fresh().resume(session(),{...args,persistSession:false}),/encrypted upload checkpoint exists/);
 await assert.rejects(fresh().resume(session(),{...args,target:'other'}),/destination/);
 await assert.rejects(fresh().resume(session('wrong fixture passphrase'),args),/Cannot unlock/);
 data.job.set('upload',{...persisted,wire:new Blob([persisted.wire.slice(0,-1),new Uint8Array([(new Uint8Array(await persisted.wire.slice(-1).arrayBuffer()))[0]^1])])});
 await assert.rejects(fresh().resume(session(),args),/does not match/);data.job.set('upload',persisted);assert.equal(storage.calls.length,before);
 storage.expire(true);await assert.rejects(fresh().resume(session(),args),/HTTP 404/);assert.equal(storage.creates,1);assert.equal(data.job.get('upload'),persisted);storage.expire(false);
 const result=await fresh().resume(session(),args);assert.equal(result.uploaded,2);assert.equal(result.skipped,0);assert.equal(storage.creates,2);assert.equal(data.job.has('upload'),false);
 const resumed=storage.calls.filter(c=>c.range?.startsWith(`bytes ${storage.offset}-`));assert.equal(resumed.length,1);
 const saved=[...storage.objects.values()];assert.equal(await hashBlob(saved[0].body),meta.wireHash);assert(saved[1].name.endsWith('.munloom-set'));
 const read=session();const manifest=await read.manifest(job.set),part=await read.part(job.set,0);await validateSplit([manifest.file,part]);assert.equal(await hashBlob(part),await hashBlob(payload));
 assert.equal((await fresh().resume(session(),args)).skipped,2);assert.equal(storage.creates,2);await first.clear();assert.equal(data.job.size,0);
 console.log(JSON.stringify({provider,reopenedOffset:storage.offset,exactCiphertext:true,authenticatedBinding:true,wrongPassphraseRejected:true,corruptWireRejected:true,expiredSessionRetained:true,noDuplicateCreate:true,verifiedJournalCleared:true}));
}
// Quota failure at journal write: a provider session may be allocated, but no
// fragment is sent and no incomplete journal is published.
const small=fresh(),cloud=fixture('onedrive');await small.prepare();failPut=true;await assert.rejects(small.resume(createSplitTransfer({directory,origin,passphrase,transfer:createCloudSplitAdapter({provider:'onedrive',folderId,token},cloud.fetch)}),{target:'quota',encrypted:true,persistSession:true}),/quota/);failPut=false;assert.equal(cloud.calls.filter(c=>c.range).length,0);assert(!data.job.has('upload'));await small.clear();
console.log(JSON.stringify({pass:'standalone-stage40-encrypted-upload-journal',providers:2,quotaFailBeforeBytes:true,actualCloud:false,actualBrowser:false}));
