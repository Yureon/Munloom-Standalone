// Opt-in metadata-only persistent index. Stored routes are hints, never read capabilities.
import {normalizeProfile} from './remote-profiles.mjs';
import {searchRemote} from './remote-search.mjs';
import {isDirectSource} from './source-store.mjs';
const DB='munloom-remote-search-index-v1',MAX_ROWS=5000,MAX_BYTES=4*1024**2,MAX_INDEXES=8;
export const INDEX_LIMITS=Object.freeze({pages:256,depth:12,folders:512,results:MAX_ROWS});
const clean=(v,max)=>typeof v==='string'&&v.length>0&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v);
const norm=v=>String(v||'').normalize('NFKC').toLocaleLowerCase();
const size=v=>new TextEncoder().encode(JSON.stringify(v)).length;
const identity=p=>JSON.stringify([p.id,p.provider,p.endpoint,p.prefix,p.region,p.scope]);
export function indexIdentity(profile,origin){const p=normalizeProfile(profile,origin);if(!p.scope.trim())throw Error('Set a distinct reading profile before saving an index');return identity(p);}
function route(key,p){if(!clean(key,4096))throw Error('Invalid index route');if(p.provider.startsWith('dav-')){const u=new URL(key),base=new URL(p.endpoint);if(u.origin!==base.origin||u.username||u.password||u.search||u.hash||!u.pathname.startsWith(base.pathname))throw Error('Invalid index route');}else if(p.provider==='s3'){if(!key.startsWith(p.prefix)||key.split('/').some(s=>s==='.'||s==='..'))throw Error('Invalid index route');}else if(!/^[A-Za-z0-9_!.\-]{1,512}$/.test(key)||key==='.'||key==='..')throw Error('Invalid cloud route');return key;}
export function normalizeIndex(value,profile,origin){const p=normalizeProfile(profile,origin),id=indexIdentity(p,origin);if(!value||value.schema!==1||value.identity!==id||!Number.isSafeInteger(value.at)||value.at<0||typeof value.truncated!=='boolean'||!Array.isArray(value.rows)||value.rows.length>MAX_ROWS||!Number.isSafeInteger(value.pages)||value.pages<1||value.pages>INDEX_LIMITS.pages)throw Error('Invalid or outdated remote index');const seen=new Set();const rows=value.rows.map(r=>{if(!r||!clean(r.name,512)||!isDirectSource(r.name)||!Array.isArray(r.trail)||r.trail.length>INDEX_LIMITS.depth||typeof r.path!=='string'||r.path.length>8192||/[\x00-\x1f\x7f]/.test(r.path)||typeof r.readable!=='boolean'||!(r.size===null||Number.isSafeInteger(r.size)&&r.size>=0))throw Error('Invalid index entry');const key=route(r.key,p),trail=r.trail.map(k=>route(k,p)),unique=JSON.stringify([trail,key]);if(seen.has(unique))throw Error('Duplicate index entry');seen.add(unique);return {key,name:r.name,trail,path:r.path,readable:r.readable,size:r.size};});const result={schema:1,identity:id,at:value.at,truncated:value.truncated,pages:value.pages,rows};if(value.folderRefreshAt!==undefined){if(!Number.isSafeInteger(value.folderRefreshAt)||value.folderRefreshAt<value.at)throw Error('Invalid folder refresh time');result.folderRefreshAt=value.folderRefreshAt;}if(size(result)>MAX_BYTES)throw Error('Remote index exceeds 4 MiB');return result;}
export async function buildRemoteIndex(session,profile,{origin,signal,onProgress}={}){const id=indexIdentity(profile,origin),result=await searchRemote(session,'',{signal,limits:INDEX_LIMITS,onProgress,collectAll:true,maxBytes:MAX_BYTES-16384});signal?.throwIfAborted();return normalizeIndex({schema:1,identity:id,at:Date.now(),truncated:result.truncated,pages:result.pages,rows:result.results},profile,origin);}
// Explicit, bounded folder refresh. Saved route strings are never passed as
// request capabilities: each ancestor must be found in a fresh listing.
const sameTrail=(a,b)=>a.length===b.length&&a.every((key,i)=>key===b[i]);
const under=(a,b)=>a.length>=b.length&&b.every((key,i)=>key===a[i]);
export async function refreshRemoteIndexFolder(session,profile,previous,trail,{origin,signal,onProgress=()=>{},now=Date.now}={}){
 const p=normalizeProfile(profile,origin),old=normalizeIndex(previous,p,origin);
 if(!Array.isArray(trail)||trail.length>INDEX_LIMITS.depth)throw Error('Invalid index folder');
 trail=trail.map(key=>route(key,p));let pages=0,view;const rows=[],children=new Set(),seen=new Set();let bytes=0;
 const list=async args=>{signal?.throwIfAborted();if(pages>=INDEX_LIMITS.pages)throw Error('Folder refresh listing limit; previous index retained');pages++;const v=await session.list({...args,signal});signal?.throwIfAborted();onProgress({pages,folders:1,matches:rows.length});return v;};
 function verify(v,expected){if(!Array.isArray(v?.trail)||!sameTrail(v.trail,expected)||!Array.isArray(v.entries)||typeof v.hasNext!=='boolean'||v.complete===false)throw Error('Remote folder changed during refresh');}
 view=await list({root:true});
 for(let i=0;i<trail.length;i++){
  const parent=trail.slice(0,i);let folder;
  for(;;){verify(view,parent);folder=view.entries.find(entry=>entry.folder&&entry.key===trail[i]);if(folder)break;if(!view.hasNext)throw Error('Remote folder not found; previous index retained');view=await list({next:true});}
  view=await list({folder});
 }
 for(;;){
  verify(view,trail);
  for(const item of view.entries){
   signal?.throwIfAborted();const key=route(item.key,p);if(seen.has(key))throw Error('Repeated remote entry; previous index retained');seen.add(key);
   if(item.folder){if(children.size>=INDEX_LIMITS.folders)throw Error('Folder refresh child limit; previous index retained');children.add(key);continue;}
   if(!isDirectSource(item.name))continue;
   const row={key,name:item.name,trail:[...trail],path:view.path,readable:item.readable,size:item.size};
   bytes+=size(row)+1;if(rows.length>=MAX_ROWS||bytes>MAX_BYTES-16384)throw Error('Folder refresh size limit; previous index retained');rows.push(row);
  }
  if(!view.hasNext)break;view=await list({next:true});
 }
 // Only a fully enumerated folder may replace its immediate rows. If a
 // child is no longer listed, its cached descendants are removed too. Other
 // subtrees (including surviving children) keep their old freshness.
 const retained=old.rows.filter(row=>!under(row.trail,trail)||row.trail.length>trail.length&&children.has(row.trail[trail.length]));
 const oldDirect=new Map(old.rows.filter(row=>sameTrail(row.trail,trail)).map(row=>[row.key,row]));
 const replacements=new Map(rows.map(row=>[row.key,row]));
 let added=0,changed=0;for(const row of rows){const prior=oldDirect.get(row.key);if(!prior)added++;else if(JSON.stringify(prior)!==JSON.stringify(row))changed++;oldDirect.delete(row.key);}
 const removed=old.rows.length-retained.length-rows.length+added;
 // An unseen child may be empty or newly created. Never claim that its
 // descendants are indexed; a subsequent full build can clear the flag.
 const covered=new Set(retained.filter(row=>under(row.trail,trail)&&row.trail.length>trail.length).map(row=>row.trail[trail.length]));
 const unknownChildren=[...children].filter(key=>!covered.has(key)).length;
 // Preserve result order for existing rows; append newly indexed files.
 const retainedSet=new Set(retained),merged=[];
 for(const row of old.rows){if(retainedSet.has(row))merged.push(row);else if(sameTrail(row.trail,trail)&&replacements.has(row.key)){merged.push(replacements.get(row.key));replacements.delete(row.key);}}
 merged.push(...replacements.values());
 const index=normalizeIndex({...old,folderRefreshAt:Math.max(old.at,old.folderRefreshAt||0,now()),truncated:old.truncated||unknownChildren>0,rows:merged},p,origin);
 signal?.throwIfAborted();return {index,view,pages,added,changed,removed,unknownChildren};
}
// Foreground, provider-neutral change discovery. This is a complete bounded
// metadata sweep, NOT a provider delta feed. Never publish a partial sweep.
// Re-resolve each queued route using fresh capabilities from the active session.
export async function detectRemoteIndexChanges(session,profile,previous,{origin,signal,onProgress=()=>{},now=Date.now}={}){
 const p=normalizeProfile(profile,origin),old=normalizeIndex(previous,p,origin);
 const queue=[[]],queued=new Set(['[]']),rows=new Map();let pages=0,folders=0,bytes=0,initialRoot;
 const rowId=row=>JSON.stringify([row.trail,row.key]);
 const verify=(v,trail)=>{if(!Array.isArray(v?.trail)||!sameTrail(v.trail,trail)||!Array.isArray(v.entries)||typeof v.hasNext!=='boolean'||typeof v.path!=='string'||v.complete===false)throw Error('Incomplete remote listing; previous index retained');};
 const list=async(args,trail)=>{signal?.throwIfAborted();if(pages>=INDEX_LIMITS.pages)throw Error('Change check listing limit; previous index retained');pages++;const view=await session.list({...args,signal});signal?.throwIfAborted();verify(view,trail);onProgress({pages,folders,matches:rows.size});return view;};
 // No ETag/revision or credentials are persisted. The signature is just
 // a transient first-page drift check, not a snapshot guarantee.
 const rootSignature=v=>JSON.stringify([v.path,v.hasNext,v.entries.map(e=>JSON.stringify([e.key,e.name,e.folder,e.size,e.readable])).sort()]);
 for(let i=0;i<queue.length;i++){
  const trail=queue[i];let view=await list({root:true},[]);
  if(initialRoot===undefined)initialRoot=rootSignature(view);else if(rootSignature(view)!==initialRoot)throw Error('Remote root changed during check; previous index retained');
  for(let depth=0;depth<trail.length;depth++){
   const parent=trail.slice(0,depth);let folder;const seenParent=new Set();
   for(;;){for(const item of view.entries){const k=route(item.key,p);if(seenParent.has(k))throw Error('Repeated remote entry; previous index retained');seenParent.add(k);if(item.folder&&k===trail[depth])folder=item;}
    if(folder)break;if(!view.hasNext)throw Error('Remote folder changed during check; previous index retained');view=await list({next:true},parent);
   }
   view=await list({folder},trail.slice(0,depth+1));
  }
  const seen=new Set();folders++;
  for(;;){for(const item of view.entries){signal?.throwIfAborted();const key=route(item.key,p);if(seen.has(key))throw Error('Repeated remote entry; previous index retained');seen.add(key);
   if(item.folder){const child=[...trail,key],id=JSON.stringify(child);if(trail.includes(key)||queued.has(id))throw Error('Repeated remote folder; previous index retained');if(child.length>INDEX_LIMITS.depth||queued.size-1>=INDEX_LIMITS.folders)throw Error('Change check folder limit; previous index retained');queued.add(id);queue.push(child);continue;}
   if(!isDirectSource(item.name))continue;
   const row={key,name:item.name,trail:[...trail],path:view.path,readable:item.readable,size:item.size};bytes+=size(row)+1;
   if(rows.size>=MAX_ROWS||bytes>MAX_BYTES-16384)throw Error('Change check size limit; previous index retained');rows.set(rowId(row),row);
  }if(!view.hasNext)break;view=await list({next:true},trail);}
 }
 // Return a fresh root capability set, not any cached browse entry.
 const view=await list({root:true},[]);if(rootSignature(view)!==initialRoot)throw Error('Remote root changed during check; previous index retained');
 let added=0,changed=0,removed=0;const merged=[];
 for(const prior of old.rows){const id=rowId(prior),next=rows.get(id);if(!next){removed++;continue;}if(JSON.stringify(prior)!==JSON.stringify(next)){changed++;merged.push(next);}else merged.push(prior);rows.delete(id);}
 added=rows.size;merged.push(...rows.values());
 const index=normalizeIndex({schema:1,identity:old.identity,at:Math.max(old.at,old.folderRefreshAt||0,now()),truncated:false,pages,rows:merged},p,origin);
 signal?.throwIfAborted();return {index,view,pages,folders,added,changed,removed};
}
export function searchIndex(index,query){if(typeof query!=='string'||query.length>256)throw Error('Enter a search term (1–256 characters)');const terms=norm(query).trim().split(/\s+/).filter(Boolean);if(!terms.length)throw Error('Enter a search term (1–256 characters)');const matches=index.rows.filter(r=>terms.every(t=>norm(r.name).includes(t)));return {results:matches.slice(0,100),total:matches.length,truncated:index.truncated||matches.length>100};}
let opening;
function db(){if(!opening)opening=new Promise((resolve,reject)=>{const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>r.result.createObjectStore('indexes',{keyPath:'key'});r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('Remote index database blocked'));r.onsuccess=()=>{r.result.onversionchange=()=>{r.result.close();opening=null;};resolve(r.result);};}).catch(e=>{opening=null;throw e;});return opening;}
async function tx(mode,fn,signal){signal?.throwIfAborted();const database=await db();signal?.throwIfAborted();return new Promise((resolve,reject)=>{const t=database.transaction('indexes',mode),s=t.objectStore('indexes');let result,error;const cleanup=()=>signal?.removeEventListener('abort',cancel);const cancel=()=>{error=signal.reason;try{t.abort();}catch{}};t.oncomplete=()=>{cleanup();resolve(result);};t.onabort=t.onerror=()=>{cleanup();reject(error||t.error||Error('Remote index transaction failed'));};const fail=e=>{error=e;try{t.abort();}catch{cleanup();reject(e);}};signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted){cancel();return;}try{fn(s,v=>result=v,fail);}catch(e){fail(e);}});}
// Key uses deployment path + profile ID. Profile changes invalidate identity.
export function createRemoteIndexStore({origin=location.origin,base=new URL('.',location.href).pathname}={}){const key=p=>JSON.stringify([base,p.id]);return {async get(p){const row=await tx('readonly',(s,set)=>{const r=s.get(key(p));r.onsuccess=()=>set(r.result);});if(!row)return null;try{return normalizeIndex(row.index,p,origin);}catch{return null;}},async put(p,index){const clean=normalizeIndex(index,p,origin),k=key(p);return tx('readwrite',(s,_set,fail)=>{const r=s.getAll();r.onsuccess=()=>{try{const rows=r.result.filter(v=>v.key!==k).sort((a,b)=>b.at-a.at);for(const old of rows.slice(MAX_INDEXES-1))s.delete(old.key);s.put({key:k,base,at:clean.at,index:clean});}catch(e){fail(e);}};});},async replace(p,previous,index,{signal}={}){const expected=JSON.stringify(normalizeIndex(previous,p,origin)),updated=normalizeIndex(index,p,origin),k=key(p);return tx('readwrite',(s,set,fail)=>{const r=s.get(k);r.onsuccess=()=>{try{signal?.throwIfAborted();if(!r.result||JSON.stringify(normalizeIndex(r.result.index,p,origin))!==expected)throw Error('Search index changed; reload before refreshing');s.put({key:k,base,at:updated.folderRefreshAt??updated.at,index:updated});set(updated);}catch(e){fail(e);}};},signal);},async remove(p){return tx('readwrite',s=>{s.delete(key(p));});},async clear(){return tx('readwrite',(s,_set,fail)=>{const r=s.getAllKeys();r.onsuccess=()=>{try{for(const k of r.result){if(JSON.parse(k)[0]===base)s.delete(k);}}catch(e){fail(e);}};});}};}
