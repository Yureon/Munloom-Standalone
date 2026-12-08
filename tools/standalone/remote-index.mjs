import {cachedStandaloneDatabase} from './idb-lifetime.mjs';
import {normalizeChangeMarker} from './cloud-changes.mjs';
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
function route(key,p){if(!clean(key,4096))throw Error('Invalid index route');if(p.provider.startsWith('dav-')){const u=new URL(key),base=new URL(p.endpoint);if(u.origin!==base.origin||u.username||u.password||u.search||u.hash||!u.pathname.startsWith(base.pathname))throw Error('Invalid index route');}else if(p.provider==='s3'){if(!key.startsWith(p.prefix)||key.split('/').some(s=>s==='.'||s==='..'))throw Error('Invalid index route');}else if(p.provider==='box'){if(!/^[0-9]{1,32}$(?![\s\S])/.test(key)||key==='0')throw Error('Invalid Box route');}else if(p.provider==='dropbox'){if(!/^id:[A-Za-z0-9_-]{1,508}$/.test(key))throw Error('Invalid Dropbox route');}else if(!/^[A-Za-z0-9_!.\-]{1,512}$/.test(key)||key==='.'||key==='..')throw Error('Invalid cloud route');return key;}
export function normalizeIndex(value,profile,origin){const p=normalizeProfile(profile,origin),id=indexIdentity(p,origin);if(!value||value.schema!==1||value.identity!==id||!Number.isSafeInteger(value.at)||value.at<0||typeof value.truncated!=='boolean'||!Array.isArray(value.rows)||value.rows.length>MAX_ROWS||!Number.isSafeInteger(value.pages)||value.pages<1||value.pages>INDEX_LIMITS.pages)throw Error('Invalid or outdated remote index');const seen=new Set();const rows=value.rows.map(r=>{if(!r||!clean(r.name,512)||!isDirectSource(r.name)||!Array.isArray(r.trail)||r.trail.length>INDEX_LIMITS.depth||typeof r.path!=='string'||r.path.length>8192||/[\x00-\x1f\x7f]/.test(r.path)||typeof r.readable!=='boolean'||!(r.size===null||Number.isSafeInteger(r.size)&&r.size>=0))throw Error('Invalid index entry');const key=route(r.key,p),trail=r.trail.map(k=>route(k,p)),unique=JSON.stringify([trail,key]);if(seen.has(unique))throw Error('Duplicate index entry');seen.add(unique);return {key,name:r.name,trail,path:r.path,readable:r.readable,size:r.size};});const result={schema:1,identity:id,at:value.at,truncated:value.truncated,pages:value.pages,rows};if(value.folderRefreshAt!==undefined){if(!Number.isSafeInteger(value.folderRefreshAt)||value.folderRefreshAt<value.at)throw Error('Invalid folder refresh time');result.folderRefreshAt=value.folderRefreshAt;}if(value.changeMarker!==undefined&&!result.truncated&&result.folderRefreshAt===undefined&&Number.isSafeInteger(value.changeScanAt)&&value.changeScanAt>=0&&value.changeScanAt<=result.at){try{result.changeMarker=normalizeChangeMarker(value.changeMarker,p.provider);result.changeScanAt=value.changeScanAt;}catch{/* optional malformed cursor cannot invalidate a saved index */}}if(size(result)>MAX_BYTES)throw Error('Remote index exceeds 4 MiB');return result;}
async function captureMarker(session,signal,enabled){if(!enabled||!session.captureChangeMarker)return undefined;try{return await session.captureChangeMarker(signal);}catch{signal?.throwIfAborted();return undefined;}}
export async function buildRemoteIndex(session,profile,{origin,signal,onProgress,cloudChanges=false}={}){const id=indexIdentity(profile,origin),changeMarker=await captureMarker(session,signal,cloudChanges),result=await searchRemote(session,'',{signal,limits:INDEX_LIMITS,onProgress,collectAll:true,maxBytes:MAX_BYTES-16384});signal?.throwIfAborted();const at=Date.now();return normalizeIndex({schema:1,identity:id,at,truncated:result.truncated,pages:result.pages,rows:result.results,...(changeMarker&&!result.truncated?{changeMarker,changeScanAt:at}:{})},profile,origin);}
// Explicit, bounded folder refresh. Saved route strings are never passed as
// request capabilities: each ancestor must be found in a fresh listing.
const sameTrail=(a,b)=>a.length===b.length&&a.every((key,i)=>key===b[i]);
const under=(a,b)=>a.length>=b.length&&b.every((key,i)=>key===a[i]);
export async function refreshRemoteIndexFolder(session,profile,previous,trail,{origin,signal,onProgress=()=>{},now=Date.now,maxPages=INDEX_LIMITS.pages}={}){
 const p=normalizeProfile(profile,origin),old=normalizeIndex(previous,p,origin);
 if(!Array.isArray(trail)||trail.length>INDEX_LIMITS.depth)throw Error('Invalid index folder');
 trail=trail.map(key=>route(key,p));let pages=0,view;const rows=[],children=new Set(),seen=new Set();let bytes=0;
 const list=async args=>{signal?.throwIfAborted();if(pages>=maxPages)throw Error('Folder refresh listing limit; previous index retained');pages++;const v=await session.list({...args,signal});signal?.throwIfAborted();onProgress({pages,folders:1,matches:rows.length});return v;};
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
function matchesRoot(view,old){const direct=new Map(old.rows.filter(r=>!r.trail.length).map(r=>[r.key,r]));const folders=new Set(old.rows.filter(r=>r.trail.length).map(r=>r.trail[0]));for(const item of view.entries){if(item.folder){folders.delete(item.key);continue;}if(!isDirectSource(item.name))continue;const row=direct.get(item.key);if(!row||row.name!==item.name||row.size!==item.size||row.readable!==item.readable)return false;direct.delete(item.key);}return view.hasNext||!direct.size&&!folders.size;}
// Targeted delta refresh is deliberately conservative: all affected parent
// routes must be known from the complete index. Re-list each through fresh
// capabilities and merge only fully enumerated folders. Unknown subtrees,
// aliases and ambiguous feed entries fall back to the normal complete sweep.
async function refreshChangedFiles(session,p,old,batch,{origin,signal,onProgress,now}){
 const trails=new Map([[batch.root,[]]]),files=new Map(),ambiguous=new Set();
 for(const row of old.rows){
  if(files.has(row.key))ambiguous.add(row.key);files.set(row.key,row);
  for(let i=0;i<row.trail.length;i++){const id=row.trail[i],trail=row.trail.slice(0,i+1);if(trails.has(id)&&!sameTrail(trails.get(id),trail))ambiguous.add(id);trails.set(id,trail);}
 }
 const affected=new Map();const add=trail=>affected.set(JSON.stringify(trail),trail);
 for(const h of batch.changes){
  if(trails.has(h.id)||ambiguous.has(h.id))return null;const prior=files.get(h.id);
  if(prior)add(prior.trail);
  if(h.removed){if(!prior)return null;continue;}
  if(!trails.has(h.parent)||ambiguous.has(h.parent))return null;add(trails.get(h.parent));
 }
 if(!affected.size||affected.size>16)return null;
 let index=old,pages=0,folders=0;
 for(const trail of affected.values()){
  const result=await refreshRemoteIndexFolder(session,p,index,trail,{origin,signal,now,maxPages:INDEX_LIMITS.pages-pages-1,onProgress:e=>onProgress({...e,pages:pages+e.pages,folders:folders+1})});
  pages+=result.pages;folders++;index=result.index;if(index.truncated)return null;
 }
 // A disappeared indexed file must be absent; a changed visible file must
 // be in its reported parent (or no longer be a supported/readable entry).
 for(const h of batch.changes){const matches=index.rows.filter(r=>r.key===h.id);if(h.removed?matches.length:matches.some(r=>!sameTrail(r.trail,trails.get(h.parent)))||matches.length>1)return null;}
 const view=await session.list({root:true,signal});pages++;signal?.throwIfAborted();if(view.complete===false||!Array.isArray(view.trail)||view.trail.length||!Array.isArray(view.entries)||typeof view.hasNext!=='boolean'||!matchesRoot(view,index))return null;
 const rowId=r=>JSON.stringify([r.trail,r.key]),fresh=new Map(index.rows.map(r=>[rowId(r),r]));let added=0,changed=0,removed=0;const merged=[];
 for(const prior of old.rows){const id=rowId(prior),next=fresh.get(id);if(!next){removed++;continue;}if(JSON.stringify(prior)!==JSON.stringify(next))changed++;merged.push(next);fresh.delete(id);}
 added=fresh.size;merged.push(...fresh.values());
 // Preserve the previous full-sweep timestamp. A successful targeted update
 // does not postpone the periodic full reconciliation.
 const next=normalizeIndex({schema:1,identity:old.identity,at:Math.max(old.at,now()),truncated:false,pages,rows:merged,changeMarker:batch.marker,changeScanAt:old.changeScanAt},p,origin);
 onProgress({pages,folders,matches:next.rows.length});return {index:next,view,pages,folders,added,changed,removed,usedChangeFeed:true,targeted:true};
}
// Resolve the final folder graph before reading any changed subtree. Hints
// only choose which authenticated capabilities to revisit. No saved ID is
// used as a request capability, and no incomplete plan advances the cursor.
async function refreshChangedFolders(session,p,old,batch,{origin,signal,onProgress,now}){
 if(!session.beginTraversal||!Array.isArray(batch.changes)||!batch.changes.length||batch.changes.length>16)return null;
 const root=batch.root,oldTrails=new Map([[root,[]]]),oldFiles=new Map(),oldNames=new Map(),hints=new Map();
 for(const row of old.rows){
  if(oldFiles.has(row.key)||oldTrails.has(row.key))return null;oldFiles.set(row.key,row);
  for(let i=0;i<row.trail.length;i++){
   const id=row.trail[i],trail=row.trail.slice(0,i+1);
   if(id===root||oldFiles.has(id)||trail.indexOf(id)!==i||oldTrails.has(id)&&!sameTrail(oldTrails.get(id),trail))return null;
   oldTrails.set(id,trail);const name=row.path.split('/')[i+1];if(!name||oldNames.has(id)&&oldNames.get(id)!==name)return null;oldNames.set(id,name);
  }
 }
 for(const h of batch.changes){
  if(h.id===root||hints.has(h.id)||h.removed&&!oldFiles.has(h.id)&&!oldTrails.has(h.id)||h.folder&&oldFiles.has(h.id)||!h.folder&&!h.removed&&oldTrails.has(h.id))return null;
  hints.set(h.id,h);
 }
 const folderIDs=new Set([...oldTrails.keys(),...batch.changes.filter(h=>h.folder).map(h=>h.id)]),finalTrails=new Map([[root,[]]]),visiting=new Set();
 function resolve(id){
  if(finalTrails.has(id))return finalTrails.get(id);
  if(!folderIDs.has(id)||visiting.has(id)||visiting.size>=INDEX_LIMITS.depth)throw Error('Ambiguous cloud folder graph');
  visiting.add(id);const h=hints.get(id),before=oldTrails.get(id);let result=null;
  if(!h?.removed){const parent=h?.folder?h.parent:before?.at(-2)||root;const base=resolve(parent);if(base){result=[...base,id];if(result.length>INDEX_LIMITS.depth)throw Error('Targeted folder depth limit');}}
  visiting.delete(id);finalTrails.set(id,result);return result;
 }
 for(const id of folderIDs)resolve(id);
 const recursive=new Set(),direct=new Set([root]);
 for(const h of batch.changes){
  if(folderIDs.has(h.id)){
   const before=oldTrails.get(h.id),after=resolve(h.id);
   if(!h.removed&&!after)return null;
   if(before){const parent=before.at(-2)||root;if(resolve(parent))direct.add(parent);}
   if(after){recursive.add(h.id);direct.add(after.at(-2)||root);}
  }else{
   const before=oldFiles.get(h.id);if(before){const parent=before.trail.at(-1)||root;if(resolve(parent))direct.add(parent);}
   if(!h.removed){if(!resolve(h.parent))return null;direct.add(h.parent);}
  }
 }
 const recursiveTrails=[...recursive].map(resolve),inRecursive=trail=>recursiveTrails.some(t=>under(trail,t));
 // Only rows whose final folder path is unchanged and whose parent is not
 // being re-listed can survive. A moved subtree is always scanned afresh.
 const fresh=new Map(),retainedIDs=new Set(),seenIDs=new Set(),rowId=r=>JSON.stringify([r.trail,r.key]);let bytes=0,pages=0,folders=0;
 function insert(row){const id=rowId(row);bytes+=size(row)+1;if(fresh.has(id)||fresh.size>=MAX_ROWS||bytes>MAX_BYTES-16384)throw Error('Targeted subtree size limit');fresh.set(id,row);}
 for(const row of old.rows){const parent=row.trail.at(-1)||root,after=resolve(parent);if(!after||!sameTrail(after,row.trail)||inRecursive(after)||direct.has(parent)||hints.has(row.key))continue;insert(row);retainedIDs.add(row.key);}
 // Include the ancestors required to obtain fresh folder capabilities.
 const required=new Set([root]);for(const id of [...direct,...recursive]){const t=resolve(id);if(t)for(const ancestor of t)required.add(ancestor);}
 const expectedChildren=new Map();for(const [id,trail] of finalTrails){if(id===root||!trail)continue;const parent=trail.at(-2)||root;let set=expectedChildren.get(parent);if(!set)expectedChildren.set(parent,set=new Set());set.add(id);}
 const traversal=session.beginTraversal(),queue=[{id:root,trail:[],cap:null,deep:false}],visited=new Set();let initialRoot;
 const signature=v=>JSON.stringify([v.path,v.hasNext,v.entries.map(e=>JSON.stringify([e.key,e.name,e.folder,e.size,e.readable])).sort()]);
 async function list(reader,args,trail){signal?.throwIfAborted();if(pages>=64)throw Error('Targeted folder listing limit');pages++;const v=await reader.list({...args,signal});signal?.throwIfAborted();if(v?.complete===false||!Array.isArray(v?.trail)||!sameTrail(v.trail,trail)||!Array.isArray(v.entries)||typeof v.hasNext!=='boolean'||typeof v.path!=='string')throw Error('Incomplete targeted folder listing');onProgress({pages,folders,matches:fresh.size});return v;}
 try{
  for(let i=0;i<queue.length;i++){
   const node=queue[i],{id,trail}=node;if(visited.has(id)||++folders>INDEX_LIMITS.folders)throw Error('Repeated targeted folder');visited.add(id);
   const deep=node.deep||recursive.has(id),replace=deep||direct.has(id);let view=await list(traversal,node.cap?{folder:node.cap}:{root:true},trail);if(id===root)initialRoot=signature(view);
   const found=new Set(),children=new Set(),path=view.path;
   // A changed ancestor not identified by the plan must not leave retained
   // descendant paths stale. Confirm path parity wherever rows are kept.
   if(!deep&&old.rows.some(r=>under(r.trail,trail)&&!inRecursive(resolve(r.trail.at(-1)||root)||[])&&sameTrail(resolve(r.trail.at(-1)||root)||[],r.trail)&&r.path.split('/').slice(0,trail.length+1).join('/')!==(trail.length?path:'')))return null;
   for(;;){if(view.path!==path)throw Error('Targeted folder renamed during listing');
    for(const item of view.entries){
     signal?.throwIfAborted();const key=route(item.key,p);if(found.has(key)||key===root||seenIDs.has(key))throw Error('Ambiguous targeted entry');found.add(key);seenIDs.add(key);
     const h=hints.get(key);if(h?.removed)return null;
     if(item.folder){
      children.add(key);const child=[...trail,key];if(trail.includes(key)||child.length>INDEX_LIMITS.depth||oldFiles.has(key)||h&&!h.folder)return null;
      if(folderIDs.has(key)){const expected=resolve(key);if(!expected||!sameTrail(expected,child)||!inRecursive(child)&&oldNames.has(key)&&oldNames.get(key)!==item.name)return null;}
      // The metadata-only index cannot distinguish an empty old folder from
      // a newly observed folder. Enumerate it within the same budget.
      const unknown=!folderIDs.has(key);if(deep||required.has(key)||unknown){if(queue.length>=INDEX_LIMITS.folders+1)return null;queue.push({id:key,trail:child,cap:item,deep:deep||unknown});}continue;
     }
     if(folderIDs.has(key)||h&&(h.folder||h.parent!==id))return null;
     if(!isDirectSource(item.name))continue;
     const row={key,name:item.name,trail:[...trail],path,readable:item.readable,size:item.size};
     if(replace){if(retainedIDs.has(key))return null;insert(row);}
     else {const prior=oldFiles.get(key);if(!prior||JSON.stringify(prior)!==JSON.stringify(row))return null;}
    }
    if(!view.hasNext)break;view=await list(traversal,{next:true},trail);
   }
   for(const child of expectedChildren.get(id)||[])if(!children.has(child))return null;
   if(!replace&&old.rows.some(r=>sameTrail(r.trail,trail)&&!found.has(r.key)))return null;
  }
 }finally{traversal.close();}
 for(const id of required)if(!visited.has(id))return null;
 for(const h of batch.changes){
  if(folderIDs.has(h.id)){if(!h.removed&&!visited.has(h.id))return null;continue;}
  const matches=[...fresh.values()].filter(r=>r.key===h.id);if(h.removed?matches.length:matches.length>1||matches.some(r=>!sameTrail(r.trail,resolve(h.parent))))return null;
 }
 const view=await list(session,{root:true},[]);if(signature(view)!==initialRoot||!matchesRoot(view,{rows:[...fresh.values()]}))return null;
 let added=0,changed=0,removed=0;const merged=[];
 for(const prior of old.rows){const id=rowId(prior),next=fresh.get(id);if(!next){removed++;continue;}if(JSON.stringify(prior)!==JSON.stringify(next))changed++;merged.push(next);fresh.delete(id);}added=fresh.size;merged.push(...fresh.values());
 const index=normalizeIndex({schema:1,identity:old.identity,at:Math.max(old.at,now()),truncated:false,pages,rows:merged,changeMarker:batch.marker,changeScanAt:old.changeScanAt},p,origin);
 onProgress({pages,folders,matches:index.rows.length});return {index,view,pages,folders,added,changed,removed,usedChangeFeed:true,targeted:true,folderTargeted:true};
}
export async function detectRemoteIndexChanges(session,profile,previous,{origin,signal,onProgress=()=>{},now=Date.now,cloudChanges=false}={}){
 const p=normalizeProfile(profile,origin),old=normalizeIndex(previous,p,origin);let attemptedPages=0;
 // Reuse a complete index for an empty feed, or refresh known affected
 // folders for a complete classified feed. Any ambiguity triggers a sweep.
 if(cloudChanges&&old.changeMarker&&session.checkChangeMarker&&now()>=old.changeScanAt&&now()-old.changeScanAt<24*60*60*1000){let marker;try{marker=await session.checkChangeMarker(old.changeMarker,signal);}catch{signal?.throwIfAborted();}
  if(marker?.changes){try{const count=()=>{if(attemptedPages>=64)throw Error('Targeted refresh listing limit');attemptedPages++;};const bounded={list(args){count();return session.list(args);},...(session.beginTraversal?{beginTraversal(){const walk=session.beginTraversal();return {list(args){count();return walk.list(args);},close(){walk.close();}};}}:{})};const folderBatch=marker.changes.some(h=>h.folder||h.removed&&old.rows.some(r=>r.trail.includes(h.id)));const updated=await (folderBatch?refreshChangedFolders:refreshChangedFiles)(bounded,p,old,marker,{origin,signal,onProgress,now});if(updated)return updated;}catch{signal?.throwIfAborted();}}
  else if(marker){const view=await session.list({root:true,signal});signal?.throwIfAborted();if(view.complete!==false&&Array.isArray(view.trail)&&!view.trail.length&&Array.isArray(view.entries)&&typeof view.hasNext==='boolean'&&matchesRoot(view,old)){const index=normalizeIndex({...old,at:Math.max(old.at,now()),pages:1,changeMarker:marker},p,origin);onProgress({pages:1,folders:1,matches:index.rows.length});return {index,view,pages:1,folders:1,added:0,changed:0,removed:0,usedChangeFeed:true};}}
 }
 const changeMarker=await captureMarker(session,signal,cloudChanges);
 const traversal=session.beginTraversal?.();const queue=[{trail:[],folder:null}],queued=new Set(['[]']),rows=new Map();let pages=attemptedPages,folders=0,bytes=0,initialRoot;
 const rowId=row=>JSON.stringify([row.trail,row.key]);
 const verify=(v,trail)=>{if(!Array.isArray(v?.trail)||!sameTrail(v.trail,trail)||!Array.isArray(v.entries)||typeof v.hasNext!=='boolean'||typeof v.path!=='string'||v.complete===false)throw Error('Incomplete remote listing; previous index retained');};
 const list=async(args,trail,reader=traversal||session)=>{signal?.throwIfAborted();if(pages>=INDEX_LIMITS.pages)throw Error('Change check listing limit; previous index retained');pages++;const view=await reader.list({...args,signal});signal?.throwIfAborted();verify(view,trail);onProgress({pages,folders,matches:rows.size});return view;};
 // No ETag/revision or credentials are persisted. The signature is just
 // a transient first-page drift check, not a snapshot guarantee.
 const rootSignature=v=>JSON.stringify([v.path,v.hasNext,v.entries.map(e=>JSON.stringify([e.key,e.name,e.folder,e.size,e.readable])).sort()]);
 try{for(let i=0;i<queue.length;i++){
  const {trail,folder:cap}=queue[i];let view=await list(traversal&&cap?{folder:cap}:{root:true},traversal?trail:[]);
  if(initialRoot===undefined)initialRoot=rootSignature(view);else if(!traversal&&rootSignature(view)!==initialRoot)throw Error('Remote root changed during check; previous index retained');
  if(!traversal)for(let depth=0;depth<trail.length;depth++){
   const parent=trail.slice(0,depth);let folder;const seenParent=new Set();
   for(;;){for(const item of view.entries){const k=route(item.key,p);if(seenParent.has(k))throw Error('Repeated remote entry; previous index retained');seenParent.add(k);if(item.folder&&k===trail[depth])folder=item;}
    if(folder)break;if(!view.hasNext)throw Error('Remote folder changed during check; previous index retained');view=await list({next:true},parent);
   }
   view=await list({folder},trail.slice(0,depth+1));
  }
  const seen=new Set();folders++;
  for(;;){for(const item of view.entries){signal?.throwIfAborted();const key=route(item.key,p);if(seen.has(key))throw Error('Repeated remote entry; previous index retained');seen.add(key);
   if(item.folder){const child=[...trail,key],id=JSON.stringify(child);if(trail.includes(key)||queued.has(id))throw Error('Repeated remote folder; previous index retained');if(child.length>INDEX_LIMITS.depth||queued.size-1>=INDEX_LIMITS.folders)throw Error('Change check folder limit; previous index retained');queued.add(id);queue.push({trail:child,folder:item});continue;}
   if(!isDirectSource(item.name))continue;
   const row={key,name:item.name,trail:[...trail],path:view.path,readable:item.readable,size:item.size};bytes+=size(row)+1;
   if(rows.size>=MAX_ROWS||bytes>MAX_BYTES-16384)throw Error('Change check size limit; previous index retained');rows.set(rowId(row),row);
  }if(!view.hasNext)break;view=await list({next:true},trail);}
 }}finally{traversal?.close();}
 // Return a fresh root capability set, not any cached browse entry.
 const view=await list({root:true},[],session);if(rootSignature(view)!==initialRoot)throw Error('Remote root changed during check; previous index retained');
 let added=0,changed=0,removed=0;const merged=[];
 for(const prior of old.rows){const id=rowId(prior),next=rows.get(id);if(!next){removed++;continue;}if(JSON.stringify(prior)!==JSON.stringify(next)){changed++;merged.push(next);}else merged.push(prior);rows.delete(id);}
 added=rows.size;merged.push(...rows.values());
 const at=Math.max(old.at,old.folderRefreshAt||0,now());const index=normalizeIndex({schema:1,identity:old.identity,at,truncated:false,pages,rows:merged,...(changeMarker?{changeMarker,changeScanAt:at}:{})},p,origin);
 signal?.throwIfAborted();return {index,view,pages,folders,added,changed,removed};
}
export function createIndexSearch(index,query){if(typeof query!=='string'||query.length>256)throw Error('Enter a search term (1–256 characters)');const terms=norm(query).trim().split(/\s+/).filter(Boolean);if(!terms.length)throw Error('Enter a search term (1–256 characters)');const matches=index.rows.filter(r=>{const name=norm(r.name);return terms.every(t=>name.includes(t));});return (offset=0)=>{if(!Number.isSafeInteger(offset)||offset<0)throw Error('Invalid search offset');return {results:matches.slice(offset,offset+100),total:matches.length,truncated:index.truncated,offset,hasNext:offset+100<matches.length};};}
export function searchIndex(index,query){return createIndexSearch(index,query)();}
const db=cachedStandaloneDatabase(DB,db=>db.createObjectStore('indexes',{keyPath:'key'}),'Remote index database blocked');
async function tx(mode,fn,signal){signal?.throwIfAborted();const database=await db();signal?.throwIfAborted();return new Promise((resolve,reject)=>{const t=database.transaction('indexes',mode),s=t.objectStore('indexes');let result,error;const cleanup=()=>signal?.removeEventListener('abort',cancel);const cancel=()=>{error=signal.reason;try{t.abort();}catch{}};t.oncomplete=()=>{cleanup();resolve(result);};t.onabort=t.onerror=()=>{cleanup();reject(error||t.error||Error('Remote index transaction failed'));};const fail=e=>{error=e;try{t.abort();}catch{cleanup();reject(e);}};signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted){cancel();return;}try{fn(s,v=>result=v,fail);}catch(e){fail(e);}});}
// Key uses deployment path + profile ID. Profile changes invalidate identity.
const REVISION_KEY=JSON.stringify(['__munloom_index_revision__']),META_KEY=JSON.stringify(['__munloom_index_metadata__']);
const isIndexKey=k=>k!==REVISION_KEY&&k!==META_KEY;
function readMetadata(s,done,fail){const keys=s.getAllKeys(),rev=s.get(REVISION_KEY),meta=s.get(META_KEY);meta.onsuccess=()=>{try{const known=new Map((meta.result?.revision===revisionOf(rev.result)&&Array.isArray(meta.result?.rows)?meta.result.rows:[]).filter(r=>r&&typeof r.key==='string'&&Number.isSafeInteger(r.at)).map(r=>[r.key,r.at])),rows=[],missing=[];for(const key of keys.result.filter(isIndexKey)){if(known.has(key))rows.push({key,at:known.get(key)});else missing.push(key);}function step(){if(!missing.length){try{done(rows);}catch(e){fail(e);}return;}const key=missing.shift(),r=s.get(key);r.onsuccess=()=>{try{if(r.result)rows.push({key,at:Number.isSafeInteger(r.result.at)?r.result.at:0});step();}catch(e){fail(e);}};}step();}catch(e){fail(e);}};}

// Local notifications contain no filenames, credentials or routes.
export const REMOTE_INDEX_CHANGE='munloom-remote-index-change';
async function published(operation){const result=await operation;try{if(typeof window!=='undefined')window.dispatchEvent(new Event(REMOTE_INDEX_CHANGE));}catch{}return result;}
const revisionOf=row=>row?.revision||'';
function bump(s,rows){const revision=crypto.randomUUID();s.put({key:REVISION_KEY,revision});s.put({key:META_KEY,revision,rows});}
export async function resolveIndexedHit(store,profiles,hit){const profile=profiles.find(p=>p.id===hit?.profileId);if(!profile)throw Error('Indexed connection changed or removed');const index=await store.get(profile);if(!index||index.identity!==hit.identity)throw Error('Saved search index changed or removed');const row=index.rows.find(r=>r.key===hit.key&&r.name===hit.name&&sameTrail(r.trail,hit.trail));if(!row)throw Error('Indexed file changed or removed');return {profile,row};}
export function createRemoteIndexStore({origin=location.origin,base=new URL('.',location.href).pathname,cacheLists=false}={}){
 const key=p=>JSON.stringify([base,p.id]);
 // One bounded shelf-only memo. A durable revision is read inside the same
 // transaction as the index records, never inferred from local events or TTL.
 let memo=null,generation=0;
 function clearListCache(){memo=null;generation++;}
 return {clearListCache,
  async revision(){return tx('readonly',(s,set)=>{const r=s.get(REVISION_KEY);r.onsuccess=()=>set(revisionOf(r.result));});},
  async get(p){const row=await tx('readonly',(s,set)=>{const r=s.get(key(p));r.onsuccess=()=>set(r.result);});if(!row)return null;try{return normalizeIndex(row.index,p,origin);}catch{return null;}},
  async listForProfiles(profiles,{signal}={}){signal?.throwIfAborted();const wanted=new Map();for(const p of profiles){try{const normalized=normalizeProfile(p,origin);if(normalized.scope.trim())wanted.set(key(normalized),normalized);}catch{}}
   if(!wanted.size){clearListCache();return [];}
   const signature=cacheLists?JSON.stringify([...wanted].map(([k,p])=>[k,identity(p)]).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0)):null,own=generation;
   const loaded=await tx('readonly',(s,set,fail)=>{
    const read=revision=>{const r=s.getAllKeys();r.onsuccess=()=>{try{const keys=r.result.filter(k=>wanted.has(k)).slice(0,MAX_INDEXES),result=[];let valid=true;function next(){signal?.throwIfAborted();if(!keys.length){set({revision,rows:result,valid});return;}const k=keys.shift(),record=s.get(k);record.onsuccess=()=>{try{signal?.throwIfAborted();const profile=wanted.get(k);let index;try{index=normalizeIndex(record.result?.index,profile,origin);}catch{valid=false;}if(index)result.push({profileId:profile.id,identity:index.identity,at:index.folderRefreshAt??index.at,truncated:index.truncated,rows:index.rows});next();}catch(e){fail(e);}};}next();}catch(e){fail(e);}};};
    if(!cacheLists){read('');return;}
    const rev=s.get(REVISION_KEY);rev.onsuccess=()=>{try{signal?.throwIfAborted();const revision=revisionOf(rev.result);if(typeof revision==='string'&&revision&&memo?.revision===revision&&memo.signature===signature){set({revision,rows:memo.rows,valid:true,hit:true});return;}read(revision);}catch(e){fail(e);}};
   },signal);signal?.throwIfAborted();
   // Bound retained metadata; never retain malformed or legacy unversioned
   // records. Callers can only read a memoized DTO, including nested trails.
   if(cacheLists&&own===generation&&!loaded.hit){memo=null;if(typeof loaded.revision==='string'&&loaded.revision&&loaded.valid&&loaded.rows.length<=2&&loaded.rows.reduce((n,i)=>n+i.rows.length,0)<=MAX_ROWS){for(const i of loaded.rows){for(const r of i.rows){Object.freeze(r.trail);Object.freeze(r);}Object.freeze(i.rows);Object.freeze(i);}Object.freeze(loaded.rows);memo={revision:loaded.revision,signature,rows:loaded.rows};}}
   return loaded.rows;
  },
  async put(p,index,{expectedRevision,signal,validate}={}){const clean=normalizeIndex(index,p,origin),k=key(p);return published(tx('readwrite',(s,set,fail)=>{const rev=s.get(REVISION_KEY);rev.onsuccess=()=>{try{signal?.throwIfAborted();if(expectedRevision!==undefined&&revisionOf(rev.result)!==expectedRevision)throw Error('Search index changed; rebuild again');readMetadata(s,metadata=>{signal?.throwIfAborted();validate?.();const rows=metadata.filter(v=>v.key!==k).sort((a,b)=>b.at-a.at);for(const old of rows.slice(MAX_INDEXES-1))s.delete(old.key);const at=clean.folderRefreshAt??clean.at;s.put({key:k,base,at,index:clean});bump(s,[...rows.slice(0,MAX_INDEXES-1),{key:k,at}]);set(clean);},fail);}catch(e){fail(e);}};},signal));},
  async replace(p,previous,index,{signal,expectedRevision,validate}={}){const expected=JSON.stringify(normalizeIndex(previous,p,origin)),updated=normalizeIndex(index,p,origin),k=key(p);return published(tx('readwrite',(s,set,fail)=>{const r=s.get(k),rev=s.get(REVISION_KEY);rev.onsuccess=()=>{try{signal?.throwIfAborted();if(expectedRevision!==undefined&&revisionOf(rev.result)!==expectedRevision)throw Error('Search index changed; reload before refreshing');if(!r.result||JSON.stringify(normalizeIndex(r.result.index,p,origin))!==expected)throw Error('Search index changed; reload before refreshing');readMetadata(s,metadata=>{signal?.throwIfAborted();validate?.();const at=updated.folderRefreshAt??updated.at;s.put({key:k,base,at,index:updated});bump(s,[...metadata.filter(v=>v.key!==k),{key:k,at}]);set(updated);},fail);}catch(e){fail(e);}};},signal));},
  async remove(p){return published(tx('readwrite',(s,_set,fail)=>{readMetadata(s,rows=>{s.delete(key(p));bump(s,rows.filter(r=>r.key!==key(p)));},fail);}));},
  async clear(){return published(tx('readwrite',(s,_set,fail)=>{readMetadata(s,rows=>{const keep=[];for(const r of rows){if(JSON.parse(r.key)[0]===base)s.delete(r.key);else keep.push(r);}bump(s,keep);},fail);}));}

 };
}
