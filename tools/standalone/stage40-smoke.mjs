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
const recovery=process.argv.includes('--expired-session');
const prefix=new Blob(['TXT-READER-LOCAL-BACKUP/1\n',new Uint8Array(recovery?768*1024:12*1024**2).fill(97)]),payload=new Blob([prefix,await hashBlob(prefix)]);
const prepare=({signal})=>prepareSplit({metadata:async()=>null,signal,sources:async()=>[],prepare:async()=>({count:1,bytes:payload.size,stream:()=>payload.stream(),isComplete:()=>true,async cleanup(){}})});
const fresh=()=>createSplitCheckpoint({prepare});
const json=(v,status=200)=>new Response(JSON.stringify(v),{status});
function fixture(provider){
 const google=provider==='google',objects=new Map(),sessions=new Map(),calls=[];let serial=0,creates=0,stop=null,expired=false,probeStatus=0,probeHook=null;
 const offset=recovery?(google?256*1024:320*1024):(google?2*1024**2:2.5*1024**2);
 const gm=o=>({id:o.id,name:o.name,size:String(o.body.size),mimeType:'application/octet-stream',parents:[folderId],trashed:false});
 const om=o=>({id:o.id,name:o.name,size:o.body.size,file:{},parentReference:{id:folderId},'@microsoft.graph.downloadUrl':`https://fixture.1drv.com/download/${o.id}`});
 const missing=()=>new Response(null,{status:404});
 return {objects,sessions,calls,offset,get creates(){return creates;},interrupt(ac){stop=ac;},expire(v){expired=v;},probeStatus(v){probeStatus=v;},onProbe(fn){probeHook=fn;},async fetch(url,init){
  init.signal?.throwIfAborted();const u=new URL(url),method=init.method;calls.push({url,method,range:init.headers?.['Content-Range']});
  assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');
  const api=['https://www.googleapis.com','https://graph.microsoft.com'].includes(u.origin);assert.equal(init.headers?.Authorization,api?'Bearer '+token:undefined);
  if(google){
   if(u.pathname===`/drive/v3/files/${folderId}`)return json({id:folderId,mimeType:'application/vnd.google-apps.folder',trashed:false});
   if(u.pathname==='/drive/v3/files/generateIds')return json({ids:[`g-${++serial}`]});
   if(u.pathname==='/drive/v3/files'){const name=u.searchParams.get('q').match(/name = '([^']+)'/)[1];return json({files:[...objects.values()].filter(o=>o.name===name).map(gm)});}
   if(u.pathname.startsWith('/drive/v3/files/')){const o=objects.get(u.pathname.split('/').at(-1));return o?(u.searchParams.get('alt')==='media'?new Response(o.body):json(gm(o))):missing();}
   if(method==='POST'){const meta=JSON.parse(init.body),sessionId=`${meta.id}-session-${++creates}`;sessions.set(sessionId,{id:meta.id,name:meta.name,parts:[],committed:0,total:Number(init.headers['X-Upload-Content-Length'])});return new Response(null,{headers:{location:`https://www.googleapis.com/upload/drive/v3/files?upload_id=${sessionId}`}});}
  }else{
   if(u.pathname===`/v1.0/me/drive/items/${folderId}`)return json({id:folderId,folder:{}});
   if(api){const name=u.pathname.split(':/')[1].split(':')[0];if(method==='GET'){const found=[...objects.values()].find(o=>o.name===name);return found?json(om(found)):missing();}assert.equal(JSON.parse(init.body).item['@microsoft.graph.conflictBehavior'],'fail');const id=`o-${++serial}`;creates++;sessions.set(id,{id,name,parts:[],committed:0});return json({uploadUrl:`https://fixture.1drv.com/upload/${id}`});}
   if(u.pathname.startsWith('/download/'))return new Response(objects.get(u.pathname.split('/').at(-1)).body);
  }
  const id=google?u.searchParams.get('upload_id'):u.pathname.split('/').at(-1),session=sessions.get(id);assert(session);
  const probe=method==='GET'||init.headers?.['Content-Range']?.startsWith('bytes */');
  if(probe){if(probeHook){const fn=probeHook;probeHook=null;fn(session);}if(probeStatus)return new Response(null,{status:probeStatus});if(expired)return missing();return google?new Response(null,{status:308,headers:{Range:`bytes=0-${session.committed-1}`}}):json({nextExpectedRanges:[`${session.committed}-`]});}
  const [,a,b,total]=init.headers['Content-Range'].match(/^bytes (\d+)-(\d+)\/(\d+)$/).map(Number);assert.equal(a,session.committed);if(session.total)assert.equal(total,session.total);session.total=total;
  if(stop){const ac=stop;stop=null;session.parts.push(init.body.slice(0,offset));session.committed+=offset;ac.abort();throw new DOMException('fixture browser closed','AbortError');}
  session.parts.push(init.body);session.committed=b+1;
  if(session.committed<total)return google?new Response(null,{status:308,headers:{Range:`bytes=0-${session.committed-1}`}}):json({nextExpectedRanges:[`${session.committed}-`]},202);
  const body=new Blob(session.parts);assert.equal(body.size,total);objects.set(session.id,{id:session.id,name:session.name,body});return json({id:session.id,name:session.name,size:body.size},201);
 }};
}
if(!recovery){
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

}else{
 // Actual journal, checkpoint and provider adapter; the providers and IDB
 // transaction implementation are fixtures, not live accounts.
 for(const provider of ['google','onedrive']){
  const cloud=fixture(provider),first=fresh(),target=JSON.stringify(['v2',provider,folderId,'fixture-account']);
  const session=()=>createSplitTransfer({directory,origin,passphrase,transfer:createCloudSplitAdapter({provider,folderId,token},cloud.fetch)});
  const args={target,encrypted:true,persistSession:true};
  await first.prepare();const job=await first.status(),ac=new AbortController();cloud.interrupt(ac);
  await assert.rejects(first.resume(session(),{...args,signal:ac.signal}),{name:'AbortError'});
  const old=data.job.get('upload'),decode=async row=>JSON.parse(await(await decryptBackup(row.sealed,passphrase,{maxBytes:32768})).text()),meta=await decode(old);
  let approvals=0;const approve=()=>{approvals++;return true;};
  const sends=()=>cloud.calls.filter(c=>/^bytes \d+-/.test(c.range||'')).length;
  const before=sends();cloud.probeStatus(403);
  await assert.rejects(fresh().resume(session(),{...args,confirmExpired:approve}),/HTTP 403/);assert.equal(approvals,0);assert.equal(cloud.creates,1);
  cloud.probeStatus(provider==='google'?404:410);
  const cancelled=new AbortController();await assert.rejects(fresh().resume(session(),{...args,signal:cancelled.signal,confirmExpired:()=>{cancelled.abort();return true;}}),{name:'AbortError'});assert.equal(cloud.creates,1);assert.equal(data.job.get('upload'),old);
  await assert.rejects(fresh().resume(session(),{...args,confirmExpired:()=>false}),/HTTP (404|410)/);assert.equal(data.job.get('upload'),old);assert.equal(cloud.creates,1);assert.equal(sends(),before);
  // Failure to replace the journal leaves the previous encrypted capability
  // intact and never sends a byte to the newly allocated session.
  failPut=true;await assert.rejects(fresh().resume(session(),{...args,confirmExpired:approve}),/quota/);failPut=false;assert.equal(data.job.get('upload'),old);assert.equal(cloud.creates,2);assert.equal(sends(),before);
  // A second interruption after replacement must persist the NEW session
  // and original ciphertext. The next restart resumes its confirmed offset.
  const interrupted=new AbortController();cloud.interrupt(interrupted);
  await assert.rejects(fresh().resume(session(),{...args,confirmExpired:approve,signal:interrupted.signal}),{name:'AbortError'});
  const replacement=data.job.get('upload'),newMeta=await decode(replacement);assert.notEqual(newMeta.upload,meta.upload);assert.equal(newMeta.id,meta.id);assert.equal(newMeta.wireHash,meta.wireHash);assert.notEqual(replacement.wire,old.wire);assert.equal(await hashBlob(replacement.wire),await hashBlob(old.wire));assert.equal(cloud.creates,3);assert.equal(approvals,2);assert.equal(sends(),before+1);
  assert(cloud.calls.filter(c=>/^bytes \d+-/.test(c.range||'')).at(-1).range.startsWith('bytes 0-'));
  if(provider==='google')assert.equal(cloud.calls.filter(c=>c.url.includes('generateIds')).length,1);
  cloud.probeStatus(0);const done=await fresh().resume(session(),{...args,confirmExpired:()=>{throw Error('Unexpected recovery prompt');}});assert.equal(done.uploaded,2);assert.equal(cloud.objects.size,2);assert.equal(data.job.has('upload'),false);
  assert.equal(await hashBlob([...cloud.objects.values()][0].body),meta.wireHash);
  const read=session();const manifest=await read.manifest(job.set),part=await read.part(job.set,0);await validateSplit([manifest.file,part]);assert.equal(await hashBlob(part),await hashBlob(payload));await first.clear();
  // Lost final response: the object appears only AFTER the session probe.
  // A matching object is verified, not uploaded again, even with an expired URL.
  await first.prepare();const lostJob=await first.status(),lost=new AbortController();cloud.interrupt(lost);
  await assert.rejects(first.resume(session(),{...args,signal:lost.signal}),{name:'AbortError'});const lostRecord=data.job.get('upload'),lostMeta=await decode(lostRecord),creates=cloud.creates;
  cloud.probeStatus(404);cloud.onProbe(s=>cloud.objects.set(s.id,{id:s.id,name:s.name,body:lostRecord.wire}));
  const outcome=await fresh().resume(session(),{...args,confirmExpired:()=>{throw Error('Completed object should not restart');}});assert.equal(outcome.skipped,1);assert.equal(outcome.uploaded,1);assert.equal(cloud.creates,creates+1);assert.equal(data.job.has('upload'),false);
  assert.equal(await hashBlob(await session().part(lostJob.set,0)),lostMeta.rawHash);await first.clear();
  // A conflicting object can also appear during confirmation. The second
  // lookup must detect it, leave the record, and avoid creating a session.
  await first.prepare();const conflict=new AbortController();cloud.interrupt(conflict);
  await assert.rejects(first.resume(session(),{...args,signal:conflict.signal}),{name:'AbortError'});const conflictRecord=data.job.get('upload'),conflictMeta=await decode(conflictRecord),createCount=cloud.creates;
  const bad=await (await import(pathToFileURL(path.join(root,'remote-crypto.mjs')).href)).encryptBackup(new Blob([new Uint8Array(payload.size)]),passphrase,{maxBytes:payload.size+ENCRYPTION_OVERHEAD});
  await assert.rejects(fresh().resume(session(),{...args,confirmExpired:()=>{const s=[...cloud.sessions.values()].at(-1);cloud.objects.set(s.id,{id:s.id,name:conflictMeta.name,body:bad});return true;}}),/conflict/);
  assert.equal(cloud.creates,createCount);assert.equal(data.job.get('upload'),conflictRecord);await first.clear();
  console.log(JSON.stringify({provider,expiredStatus:provider==='google'?404:410,declinedRetained:true,authErrorNotRestarted:true,quotaRollback:true,replacementCiphertextReused:true,reopenedReplacement:true,completedRaceSkipped:true,consentCancellation:true,conflictRaceRejected:true,googleIdReused:provider==='google',actualCloud:false}));
 }
 console.log(JSON.stringify({pass:'standalone-stage50-expired-session-recovery',providers:2,actualCloud:false,actualBrowser:false}));
}

{
// A durable IDB Blob may be invalidated after the backing record changes.
// Confirm the detached ciphertext can still be read, and cancellation before
// copying never returns a partial object.
const {ownUploadWire}=await load('cloud-upload-journal.mjs');
const original=new Blob([new Uint8Array(1024*1024+256).fill(9)]);const originalHash=await hashBlob(original);let removed=false;
class StorageBlob extends Blob{slice(...args){if(removed)throw Error('Blob loading failed');return super.slice(...args);}}
const storageWire=new StorageBlob([original]);const owned=await ownUploadWire(storageWire);removed=true;assert.throws(()=>storageWire.slice(0,1),/Blob loading failed/);assert.equal(await hashBlob(owned),originalHash);assert.notEqual(owned,storageWire);
const ac=new AbortController();ac.abort();await assert.rejects(ownUploadWire(original,ac.signal),{name:'AbortError'});
console.log(JSON.stringify({pass:'standalone-stage63-fix4-owned-upload-wire',originalBytes:original.size,ownedBytes:owned.size,backingRecordInvalidated:true,hashPreserved:true,cancelled:true,realIndexedDB:false}));

}
