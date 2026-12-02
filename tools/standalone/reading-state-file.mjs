// Reading-only snapshot; never accesses book payloads, covers, or source files.
import {reconcileReading,validateReadingLedger,selectReadingProgress} from './reading-sync.mjs';
import {updateLocalReadingData,listLocalBooks,LOCAL_SCOPE} from './scripts/rebuild/local/library-store.mjs';
import {loadProgressStateFromIndexedDb} from './scripts/rebuild/core/progress-storage.mjs';
import {getScopedStorageKey} from './scripts/rebuild/core/storage.mjs';
import {mergeProgressByFreshness} from './scripts/rebuild/features/sync/progress-freshness-merge.mjs';
import {listSources,hashBlob} from './source-store.mjs';
import {registeredRemoteIds} from './remote-profiles.mjs';
export const READING_MAX_BYTES=2*1024**2;
const MAGIC='MUNLOOM-READING/1\n',ID=/^local-[a-f0-9]{64}$/,HEX=/^[a-f0-9]{64}$/;
const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
const invalid=()=>Error('Invalid or oversized reading state');
function safeTree(v,depth=0){if(depth>16)throw invalid();if(typeof v==='string'){if(v.length>8192)throw invalid();}else if(typeof v==='number'){if(!Number.isFinite(v))throw invalid();}else if(v&&typeof v==='object'){for(const [k,x] of Object.entries(v)){if(k.length>1024||['__proto__','constructor','prototype'].includes(k))throw invalid();safeTree(x,depth+1);}}}
const canonical=v=>JSON.stringify(v,(_k,x)=>object(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
function validateProgress(p){if(!object(p)||Object.keys(p).some(k=>!['lastRead','byNovel','readMeta','workAnchors','positions'].includes(k)))throw invalid();
 const snapshot=v=>object(v)&&ID.test(v.novelId)&&Number.isFinite(v.ts)&&v.ts>=0;
 if(p.lastRead!=null&&!snapshot(p.lastRead))throw invalid();
 for(const field of ['byNovel','readMeta','workAnchors','positions']){if(!object(p[field])||Object.keys(p[field]).length>12000)throw invalid();for(const [k,v] of Object.entries(p[field])){if(field==='positions'){if(!/^pos-local-[a-f0-9]{64}-[^\x00-\x1f]{1,512}$/.test(k)||!(object(v)||typeof v==='number'||typeof v==='string'))throw invalid();}else if(!snapshot(v)||field==='byNovel'&&k!==v.novelId||field==='readMeta'&&!k.startsWith(v.novelId+'-'))throw invalid();}}
 return p;
}
export function validateReadingState(v){safeTree(v);if(!object(v)||v.schema!==1||Object.keys(v).sort().join(',')!=='ledger,progress,schema')throw invalid();validateReadingLedger(v.ledger);validateProgress(v.progress);return v;}
export async function packReadingState(value,{signal}={}){validateReadingState(value);signal?.throwIfAborted();const body=new Blob([MAGIC,canonical(value)]);if(body.size+64>READING_MAX_BYTES)throw invalid();return new Blob([body,await hashBlob(body,signal)]);}
export async function unpackReadingState(blob,{signal}={}){if(!(blob instanceof Blob)||blob.size>READING_MAX_BYTES||blob.size<=MAGIC.length+64||await blob.slice(0,MAGIC.length).text()!==MAGIC)throw invalid();const body=blob.slice(0,-64),digest=await blob.slice(-64).text();if(!HEX.test(digest)||await hashBlob(body,signal)!==digest)throw Error('Reading state checksum mismatch');return validateReadingState(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await body.slice(MAGIC.length).arrayBuffer())));}
export async function readingIds(){const [books,sources]=await Promise.all([listLocalBooks(),listSources()]);return new Set([...books.filter(b=>!b.localHiddenAt).map(b=>b.id),...sources.filter(r=>r.kind==='linked'||r.kind==='opfs').map(r=>'local-'+r.token),...registeredRemoteIds()].filter(id=>ID.test(id)));}
async function deviceProgress(){let fallback={};try{fallback=JSON.parse(localStorage.getItem(getScopedStorageKey('progress',LOCAL_SCOPE)))||{};}catch{}return mergeProgressByFreshness(await loadProgressStateFromIndexedDb(LOCAL_SCOPE),fallback);}
// The progress store is separate from canonical reading state; take a fresh
// snapshot before the transaction, then merge again with its current state.
export function captureReading(current,progress,allowed){const next=reconcileReading(current);const combined=mergeProgressByFreshness(current.shared?.progress,progress);return {next,value:{schema:1,ledger:{schema:1,rows:next.standaloneReadingSync.ledger.rows.filter(r=>allowed.has(r.novelId))},progress:selectReadingProgress(combined,allowed)}};}
export function applyReading(current,incoming,progress,allowed){validateReadingState(incoming);const merged=reconcileReading(current,{incoming:incoming.ledger,allowedIds:allowed});const combined=mergeProgressByFreshness(mergeProgressByFreshness(current.shared?.progress,progress),selectReadingProgress(incoming.progress,allowed));return {...merged,shared:{...merged.shared,progress:combined},sharedVersion:(current.sharedVersion||0)+1};}
export async function makeReadingState({signal}={}){const allowed=await readingIds(),progress=await deviceProgress();signal?.throwIfAborted();let blobValue;await updateLocalReadingData(current=>{signal?.throwIfAborted();const {next,value}=captureReading(current,progress,allowed);validateReadingState(value);blobValue=value;return next;},[]);return packReadingState(blobValue,{signal});}
export async function restoreReadingState(blob,{signal}={}){const incoming=await unpackReadingState(blob,{signal}),allowed=await readingIds(),progress=await deviceProgress();signal?.throwIfAborted();await updateLocalReadingData(current=>{signal?.throwIfAborted();return applyReading(current,incoming,progress,allowed);},['favorites','bookmarks']);return {added:0,ordinary:{records:1}};}
