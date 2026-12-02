// A fixed, revocable prefix view for the EXISTING reader engine. Its ID and
// prefix digest are never used as a canonical book identity or a saved position.
import {SHA256Stream} from './scripts/rebuild/local/sha256-stream.mjs';
import {splitContentBlocks} from './scripts/rebuild/features/reader/text-blocks.mjs';
import {createLocalChapterParser,normalizeChapterPattern} from './scripts/rebuild/local/chapter-parser.mjs';
import {previewAddress} from './preview-resume.mjs';
const HEX=/^[a-f0-9]{64}$/;
const MAX=32*1024**2;
const ownedSnapshots=new WeakMap();
export function provisionalReaderLocation(loc=globalThis.location){
 try{const url=new URL(loc.href);return url.pathname.endsWith('/local-reader.html')&&url.searchParams.get('standaloneSource')==='provisional';}catch{return false;}
}
// Defense in depth within the dedicated reader iframe realm. The normal shelf
// and canonical reader retain their native storage methods. This is not an
// origin/XSS security boundary; application write entry points are also gated.
export function installProvisionalWriteBarrier(env=globalThis){
 if(!provisionalReaderLocation(env.location)||env.parent===env.window)throw Error('Invalid provisional reader context');
 const storage=env.Storage?.prototype,db=env.IDBDatabase?.prototype,factory=env.IDBFactory?.prototype;
 if(!storage||!db||!factory)throw Error('Read-only storage guard unavailable');
 const nativeGet=storage.getItem,nativeTransaction=db.transaction,nativeOpen=factory.open,overlays=new WeakMap();
 const mem=self=>{let m=overlays.get(self);if(!m){m=new Map();overlays.set(self,m);}return m;};
 const replace=(target,key,value)=>{Object.defineProperty(target,key,{...Object.getOwnPropertyDescriptor(target,key),value});if(target[key]!==value)throw Error('Read-only storage guard failed');};
 const deny=()=>{throw new DOMException('Provisional reader is read-only','ReadOnlyError');};
 replace(storage,'getItem',function(key){key=String(key);return mem(this).has(key)?mem(this).get(key):nativeGet.call(this,key);});
 replace(storage,'setItem',function(key,value){mem(this).set(String(key),String(value));});
 replace(storage,'removeItem',function(key){mem(this).set(String(key),null);});
 replace(storage,'clear',deny);
 replace(db,'transaction',function(stores,mode,...args){if(mode!==undefined&&mode!=='readonly')return deny();return nativeTransaction.call(this,stores,mode,...args);});
 replace(factory,'deleteDatabase',deny);
 replace(factory,'open',function(...args){const request=nativeOpen.apply(this,args);request.addEventListener('upgradeneeded',event=>{if(event.oldVersion>0)request.transaction?.abort();});return request;});
}
function checkedChunk(reader,n,previousEnd,previousBlocks){
 const c=reader.get(n);
 if(c.chunk!==n||c.charStart!==previousEnd||c.blockStart!==previousBlocks||c.charEnd<=c.charStart||c.charEnd>MAX||c.text.length!==c.charEnd-c.charStart||c.text.length>24002)throw Error('Invalid provisional chunk continuity');
 return c;
}
function chunkMetadata(c){
 const blocks=splitContentBlocks(c.text).map(b=>Object.freeze({index:b.index,localCharStart:b.start,localCharEnd:b.end,charStart:c.charStart+b.start,charEnd:c.charStart+b.end}));
 if(blocks.length!==c.blockCount)throw Error('Invalid provisional block count');
 return Object.freeze({chunk:c.chunk,charStart:c.charStart,charEnd:c.charEnd,blockStart:c.blockStart,blockCount:c.blockCount,blocks:Object.freeze(blocks)});
}
export async function createProvisionalSnapshot(reader,{token,name,encoding,active=()=>true,at=0,previous=null}={}){
 if(!HEX.test(token||'')||typeof name!=='string'||!/\.te?xt$/i.test(name)||!Number.isSafeInteger(reader?.count)||reader.count<1||reader.count>4096||!Number.isSafeInteger(at)||at<0)throw Error('Invalid provisional snapshot');
 const check=()=>{if(!active())throw Error('Provisional snapshot expired');};
 const count=reader.count,oldCount=previous?.manifest?.totalChunks||0;
 check();if(previous&&count<oldCount)throw Error('Provisional prefix shrank');
 const prior=ownedSnapshots.get(previous);
 // A scanner-owned capability proves that the earlier committed string
 // segments are unchanged. Never trust a proof supplied by the new reader.
 const reuse=!!(prior&&previous.book.encoding===encoding&&previous.reader.extendsPrefix?.(reader)===true);
 const chunks=reuse?previous.manifest.chunks.slice():[],digest=reuse?prior.digest.fork():new SHA256Stream(),encoder=new TextEncoder();
 let chars=reuse?previous.manifest.totalChars:0,totalBlocks=reuse?previous.manifest.totalBlocks:0;
 for(let n=reuse?oldCount+1:1;n<=count;n++){
  check();const page=checkedChunk(reader,n,chars,totalBlocks),text=page.text;
  const old=previous&&n<=previous.manifest.totalChunks?previous.manifest.chunks[n-1]:null;
  if(old&&(['chunk','charStart','charEnd','blockStart','blockCount'].some(k=>old[k]!==page[k])||previous.readTextRange(old.charStart,old.charEnd)!==text))throw Error('Provisional prefix changed');
  // Unrelated capabilities are checked by text and the previously recorded
  // digest, even if an old reader now exposes the same mutated backing data.
  const c=old&&ownedSnapshots.has(previous)?old:chunkMetadata(page);
  digest.update(encoder.encode(text));chunks.push(c);chars=c.charEnd;totalBlocks+=c.blockCount;
  if(!reuse&&previous&&n===oldCount&&digest.fork().digestHex()!==previous.book.contentHash)throw Error('Provisional prefix changed');
  if(n%16===0)await new Promise(r=>setTimeout(r,0));
 }
 check();
 const id='local-'+token,hash=digest.fork().digestHex();
 const manifest=Object.freeze({version:1,novelId:id,sourceType:'single',totalChunks:count,totalChars:chars,totalBlocks,contentHash:hash,chunks:Object.freeze(chunks)});
 const book=Object.freeze({id,title:name.replace(/\.[^.]+$/i,''),fileName:name,size:chars,isLocal:true,isMultiFile:false,singlePath:id,path:id,mtime:0,addedAt:0,metadataVersion:0,storageMode:'standalone-provisional',contentHash:hash,encoding,chars,illustrationCount:0});
 function readTextRange(start,end){
  check();if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||end>chars||end-start>64*1024)throw Error('Invalid provisional snapshot range');
  if(start===end)return '';
  let n=reader.locate(start),out='';if(!n||n>count)throw Error('Provisional range unavailable');
  for(let pos=start;pos<end;n++){
   check();const c=chunks[n-1],page=reader.get(n);if(!c||['chunk','charStart','charEnd','blockStart','blockCount'].some(k=>c[k]!==page[k]))throw Error('Provisional range changed');
   const stop=Math.min(end,c.charEnd);out+=page.text.slice(pos-c.charStart,stop-c.charStart);pos=stop;
  }return out;
 }
 // Carry at most two pattern checkpoints across verified prefix extensions.
 // Copy the map, not the previous snapshot or its lease, so old frames can die.
 const chapterCheckpoints=new Map(reuse?prior.chapters:[]);
 async function chapterIndex(pattern='',{rebuild=false,check:callerCheck=()=>{}}={}){
  pattern=normalizeChapterPattern(pattern);
  const guard=()=>{check();callerCheck();if(reader.locate(0)!==1)throw Error('Provisional index expired');};
  guard();const saved=!rebuild&&chapterCheckpoints.get(pattern);
  const parser=saved?saved.parser.fork():createLocalChapterParser(pattern);
  let start=saved?.chars||0,batches=0;
  const STEP=64*1024;
  for(;start<chars;start+=STEP){
   guard();const end=Math.min(chars,start+STEP),part=readTextRange(start,end);
   if(part.length!==end-start)throw Error('Provisional chapter range changed');
   parser.append(part);
   if(++batches%8===0)await new Promise(resolve=>setTimeout(resolve,0));
  }
  guard();const result=parser.fork().finish();
  if(result.totalChars!==chars)throw Error('Provisional chapter index mismatch');
  guard();chapterCheckpoints.delete(pattern);chapterCheckpoints.set(pattern,{parser,chars});
  while(chapterCheckpoints.size>2)chapterCheckpoints.delete(chapterCheckpoints.keys().next().value);
  return result;
 }
 const snap={book,manifest,readTextRange,chapterIndex};
 const page=at<chars?reader.get(reader.locate(at)):null;
 const entry=page&&previewAddress(snap,id,hash,page.text,at-page.charStart,page.charStart,page);
 if(!entry)throw Error('Provisional entry unavailable');
 const result=Object.freeze({...snap,entry:Object.freeze(entry),reader});ownedSnapshots.set(result,{digest,chapters:chapterCheckpoints});return result;
}
// Read the actual common reader viewport, never a percentage of the prefix.
export function captureProvisionalAnchor(app,snapshot){
 const current=app?.state?.current;
 if(!current||app.state.standaloneProvisional!==true||app.state.standaloneDirectBootPending||current.novel?.id!==snapshot?.book?.id||current.contentHash!==snapshot.book.contentHash)return null;
 const a=app.reader?.getViewportAddress?.(),at=a?.fileCharIndex;
 if(!Number.isSafeInteger(at)||at<0||at>=snapshot.manifest.totalChars)return null;
 const n=snapshot.reader.locate(at);if(!n||n>snapshot.manifest.totalChunks)return null;
 const page=snapshot.reader.get(n),verified=previewAddress(snapshot,snapshot.book.id,snapshot.book.contentHash,page.text,at-page.charStart,page.charStart,page);
 if(!verified)return null;
 return Object.freeze({at:verified.fileCharIndex,page,offset:verified.fileCharIndex-page.charStart});
}
