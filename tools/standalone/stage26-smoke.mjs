import assert from 'node:assert/strict';
import path from 'node:path';import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {createCloudSplitAdapter,CLOUD_SPLIT_DIRECTORY:directory}=await load('cloud-split.mjs');
const {createSplitTransfer}=await load('remote-split.mjs');const {prepareSplit,validateSplit}=await load('split-backup.mjs');const {hashBlob}=await load('source-store.mjs');
const folderId='folder-fixture',token='fixture-token',origin='https://app.invalid';
const text=new Blob(['TXT-READER-LOCAL-BACKUP/1\nfixture']),payload=new Blob([text,await hashBlob(text)]);
async function fixture(){const stage={count:1,bytes:payload.size,stream(){return payload.stream();},isComplete(){return true;},async cleanup(){}};const p=await prepareSplit({metadata:async()=>null,prepare:async()=>stage,sources:async()=>[]});try{return [await p.nextPart(),await p.nextPart()];}finally{await p.cleanup();}}
const files=await fixture(),name=files[0].name,manifestName=files[1].name;
const response=(data,status=200)=>new Response(JSON.stringify(data),{status});
function storage(provider){const objects=new Map(),sessions=new Map(),calls=[];let next=0,lose=false,hide=false,duplicate=false,badEndpoint=false,invalidFolder=false;
 const gm=o=>({id:o.id,name:o.name,size:String(o.body.size),mimeType:'application/octet-stream',parents:[folderId],trashed:false});
 const om=o=>({id:o.id,name:o.name,size:o.body.size,file:{},parentReference:{id:folderId},'@microsoft.graph.downloadUrl':`https://fixture.1drv.com/${o.id}`});
 const missing=()=>new Response(null,{status:404});
 const api={objects,calls,set lose(v){lose=v;},set hide(v){hide=v;},set duplicate(v){duplicate=v;},set badEndpoint(v){badEndpoint=v;},set invalidFolder(v){invalidFolder=v;},async fetch(url,init){
  init.signal?.throwIfAborted();const u=new URL(url),method=init.method;calls.push({url,method,headers:init.headers});assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');assert.notEqual(u.origin,new URL(directory).origin);
  const isApi=['https://www.googleapis.com','https://graph.microsoft.com'].includes(u.origin);if(isApi)assert.equal(init.headers.Authorization,'Bearer '+token);else assert(!init.headers?.Authorization);
  if(provider==='google'){
   if(u.pathname===`/drive/v3/files/${folderId}`)return response({id:folderId,mimeType:invalidFolder?'text/plain':'application/vnd.google-apps.folder',trashed:false});
   if(u.pathname==='/drive/v3/files/generateIds')return response({ids:[`g-${++next}`]});
   if(u.pathname==='/drive/v3/files'){const query=u.searchParams.get('q');assert(query.includes(`'${folderId}' in parents`));const n=query.match(/name = '([^']+)'/)[1];const found=[...objects.values()].filter(o=>o.name===n);if(duplicate&&found.length)return response({files:[gm(found[0]),gm({...found[0],id:'different'})]});return response({files:hide?[]:found.map(gm)});}
   if(u.pathname.startsWith('/drive/v3/files/')){const o=objects.get(u.pathname.split('/').at(-1));return o?(u.searchParams.get('alt')==='media'?new Response(o.body):response(gm(o))):missing();}
   if(method==='POST'){const meta=JSON.parse(init.body);assert.deepEqual(meta.parents,[folderId]);assert(meta.id);if(objects.has(meta.id))return new Response(null,{status:409});sessions.set(meta.id,meta);return new Response(null,{headers:{location:badEndpoint?'https://attacker.invalid/session':`https://www.googleapis.com/upload/drive/v3/files?upload_id=${meta.id}`}});}
   if(method==='PUT'){const id=u.searchParams.get('upload_id'),meta=sessions.get(id);assert(meta);objects.set(id,{id,name:meta.name,body:init.body});if(lose){lose=false;hide=true;throw new TypeError('fixture lost response');}return response({id},201);}
  }else{
   if(u.pathname===`/v1.0/me/drive/items/${folderId}`)return response({id:folderId,...(invalidFolder?{}:{folder:{}})});
   if(u.origin==='https://graph.microsoft.com'){
    const prefix=`/v1.0/me/drive/items/${folderId}:/`;assert(u.pathname.startsWith(prefix));const n=u.pathname.slice(prefix.length).split(':')[0];const row=[...objects.values()].find(o=>o.name===n);
    if(method==='GET')return row?response(om(row)):missing();
    const meta=JSON.parse(init.body);assert.equal(meta.item['@microsoft.graph.conflictBehavior'],'fail');assert.equal(meta.item.name,n);if(row)return new Response(null,{status:409});const id=`o-${++next}`;sessions.set(id,{name:n,parts:[]});return response({uploadUrl:badEndpoint?'https://attacker.invalid/session':`https://fixture.up.1drv.com/${id}`});
   }
   const id=u.pathname.slice(1);if(method==='GET')return new Response(objects.get(id).body);
   const session=sessions.get(id),range=init.headers['Content-Range'].match(/^bytes (\d+)-(\d+)\/(\d+)$/);assert(session&&range);const [,start,end,total]=range.map(Number);assert.equal(start,session.parts.reduce((n,b)=>n+b.size,0));session.parts.push(init.body);
   if(end+1<total)return response({nextExpectedRanges:[`${end+1}-`]},202);const body=new Blob(session.parts);objects.set(id,{id,name:session.name,body});if(lose){lose=false;throw new TypeError('fixture lost response');}return response({id,name:session.name,size:body.size},201);
  }throw Error('Unexpected mock request');
 }};return api;}
function adapter(p,s){return createCloudSplitAdapter({provider:p,folderId,token},s.fetch);}
function session(p,s,passphrase=''){return createSplitTransfer({directory,origin,transfer:adapter(p,s),passphrase});}
for(const p of ['google','onedrive']){
 const s=storage(p),x=session(p,s,'fixture passphrase 2026');const result=await x.upload(files);assert.equal(result.uploaded,2);assert.equal([...s.objects.values()].at(-1).name,manifestName);assert.equal(s.objects.size,2);
 const retry=session(p,s,'fixture passphrase 2026');assert.equal((await retry.upload(files)).skipped,2);const m=await retry.manifest(result.set),f=await retry.part(result.set,0);await validateSplit([m.file,f]);assert.equal(await f.text(),await payload.text());
 // Wrong passphrase and changed stored bytes cannot publish new files.
 await assert.rejects(session(p,s,'incorrect passphrase').upload(files),/authentication/);assert.equal(s.objects.size,2);
 const lost=storage(p);lost.lose=true;let cleanup=0;const direct=session(p,lost);const stage={count:1,bytes:payload.size,stream(){return payload.stream();},isComplete(){return true;},async cleanup(){cleanup++;}};
 const r=await direct.uploadDirect({prepare:args=>prepareSplit({...args,metadata:async()=>null,prepare:async()=>stage,sources:async()=>[]})});assert.equal(r.retries,1);assert.equal(r.skipped,1);assert.equal(cleanup,1);assert.equal(lost.objects.size,2);assert.equal(lost.calls.filter(c=>c.url.includes('generateIds')).length,p==='google'?2:0);
 const bad=storage(p);bad.badEndpoint=true;await assert.rejects(session(p,bad).upload(files),/Unexpected cloud/);assert(!bad.calls.some(c=>c.url.includes('attacker.invalid')));assert.equal(bad.objects.size,0);
 const folder=storage(p);folder.invalidFolder=true;await assert.rejects(session(p,folder).upload(files),/folder ID/);assert.equal(folder.calls.length,1);
 const a=adapter(p,s);for(const url of ['https://attacker.invalid/'+name,directory+'../'+name,directory+name+'?token=x',directory+'arbitrary'])await assert.rejects(a({url,method:'GET'}));await assert.rejects(a({url:directory+name,method:'DELETE'}));await assert.rejects(a({url:directory+manifestName,method:'PUT',body:new Blob([new Uint8Array(3*1024**2)])}));
 if(p==='google'){s.duplicate=true;await assert.rejects(retry.manifest(result.set),/Duplicate Google/);assert.equal(s.objects.size,2);}
 else{const chunked=storage(p),transfer=adapter(p,chunked),body=new Blob([new Uint8Array(10*1024**2+37)]);assert.equal((await transfer({url:directory+name,method:'PUT',body})).status,201);assert.equal(chunked.calls.filter(c=>c.method==='PUT').length,2);assert.equal((await transfer({url:directory+name,method:'GET'})).status,200);}
}
for(const v of ['..','root','bad\nheader'])assert.throws(()=>createCloudSplitAdapter({provider:'google',folderId:v,token},()=>{}));
console.log(JSON.stringify({pass:'standalone-stage26-cloud-split',providers:2,encryptedRoundtrip:true,savedSetResume:true,directLostResponse:true,googleGeneratedIdReuse:true,googleDuplicateRejected:true,oneDriveChunking:true,folderValidation:true,tokenNotForwarded:true,untrustedEndpointRejected:true,realCloud:false}));
