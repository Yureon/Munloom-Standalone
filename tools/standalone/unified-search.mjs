import {installUnifiedBulk,removeUnifiedRow,removalPolicy,UNIFIED_SELECTION_LIMIT} from './unified-bulk.mjs';
import {SMART_LEDGER_KEY,snapshotSmartShelves,writeSmartShelves,smartShelfOverflow,remembersShelf,setRememberShelf,readShelfNavigation,saveShelfNavigation,clearShelfNavigation} from './smart-shelf-state.mjs';
import {filterLocalCatalog,localCatalogQuery} from './scripts/rebuild/local/catalog.mjs';
import {createProfileStore} from './remote-profiles.mjs';
import {createRemoteIndexStore,REMOTE_INDEX_CHANGE} from './remote-index.mjs';
import {readLocalSearchHeaders,mutateLocalBookRecords,getLocalBookRecord,subscribeLocalLibraryChanges,loadLocalStates,readRecentBookRecords,getLocalCover,getLocalManifest,getLocalReaderSnapshot} from './scripts/rebuild/local/library-store.mjs';
import {listSources,getSource,removeSource,supportsRemoteDisk,sourceRevision,sameSourceRevision} from './source-store.mjs';
import {operationError,button,tr,openSaved,copySavedToLibrary,labelText,labelAttr,labelOption} from './source-ui.mjs';
import {buildReaderPageUrl} from './scripts/rebuild/features/library-navigation-actions.mjs';
import {createShelfSnapshot} from './shelf-tools.mjs';
import {localCoverRenderer,showLocalBookInfo} from './scripts/rebuild/local/book-presentation.mjs';
import {novelIsAdult} from './scripts/rebuild/core/adult-content.mjs';
import {EXTERNAL_METADATA_CHANGE,externalMetadataKey,listExternalMetadata,getExternalMetadata,getExternalCover} from './external-metadata.mjs';
import {showExternalBookInfo} from './external-metadata-ui.mjs';
import {openUnifiedActionSheet,closeUnifiedActionSheet} from './unified-actions.mjs';
import {renderUnifiedCard,createUnifiedCardPool} from './unified-card.mjs';
import {unifiedSourceMatches,unifiedFolderMatcher,unifiedDetailParams,installUnifiedFilters,renderUnifiedBatches,renderUnifiedReplacement,buildUnifiedFolders,createUnifiedAggregationTracker,memoOrdinaryFolder} from './unified-filters.mjs';
import {renderUnifiedFileRow,renderUnifiedFolders,visibleUnifiedFolder,unifiedViewMode,normalizeUnifiedConditions,navigationUnifiedConditions,createUnifiedScopeTabs,createUnifiedToolbar} from './unified-navigation.mjs';
import {buildShelfTitleIndex} from './scripts/rebuild/local/title-index.mjs';
import {syncLibraryTitleJump} from './scripts/rebuild/features/library-title-jump.mjs';
import {syncLibraryShelfChromeRuntime} from './scripts/rebuild/features/library-shelf-runtime.mjs';
import {persistLibraryUi} from './scripts/rebuild/state/app-state.mjs';
import {UNIFIED_PAGE_SIZE,installUnifiedWindow,preserveUnifiedScroll,captureUnifiedScroll,restoreUnifiedScroll} from './unified-window.mjs';
import {getProgressRatioForState} from './scripts/rebuild/features/library-model.mjs';
import {rowOrigins,originName,ORIGINS,normalizeRemoteAliases,verifiedCopyResume,registeredFullToken,matchesStoredCopy,storedCopyProof,storedCopyCandidates,storedCopyManifestMatches,storedCopyRevision,normalizeArchiveProofs,verifiedArchiveCopyResume,hasTargetProgress,readStoredIllustrationHash} from './shelf-origin.mjs';
import {showPromptDialog} from './scripts/rebuild/features/ui/dialog-prompts.mjs';
import {folderPath} from './scripts/rebuild/local/catalog.mjs';
import {loadProgressNovelFromIndexedDb} from './scripts/rebuild/core/progress-storage.mjs';
const normalize=value=>String(value??'').normalize('NFKC').toLocaleLowerCase();
const PAGE=100;
// A user must explicitly classify the exact external revision as general.
// Unclassified, adult-tagged and index-only rows remain hidden by default.
export function allowUnifiedRow(row,preference,state={}){
 if(row.kind==='ordinary'||preference?.showAdultWorks===true)return true;
 const metadata=row.externalMetadata;if(!externalMetadataKey(row)||metadata?.rating!=='general'||!Array.isArray(metadata.tags))return false;
 const tags=[...metadata.tags,...(state.novelUserTags?.[unifiedReadingId(row)]||[])];
 return !novelIsAdult({tags})&&filterLocalCatalog([{id:unifiedReadingId(row),title:row.title,tags}],new URLSearchParams(),{}, {...preference,showAdultWorks:false,skipSort:true}).length===1;
}
function annotateExternal(row,metadata){
 const key=externalMetadataKey(row),value=key&&metadata.get(key);if(!value)return row;
 return {...row,originalTitle:row.title,title:value.title||row.title,author:value.author||'',tags:value.tags,externalMetadata:value,hasExternalCover:!!value.hasCover,externalCoverKey:value.coverRevision};
}
const loadExternalMetadata=()=>listExternalMetadata().catch(()=>new Map());
// Reuse a single collator instead of constructing one for each comparison.
const titleOrder=localCatalogQuery(new URLSearchParams(),{}).compare;
const sourceId=token=>typeof token==='string'&&/^[a-f0-9]{64}$/.test(token)?'local-'+token:null;
// Index rows without a verified reading revision never receive a reading ID.
export function unifiedReadingId(row){return row.kind==='ordinary'?row.id:row.kind==='linked'||row.kind==='opfs'?sourceId(row.id):row.kind==='remote'?sourceId(row.remote?.token):null;}
export function unifiedHistory(saved,shelf,state){return {favorites:saved?.shared?.favorites??shelf?.favorites??[...(state?.favorites||[])],progress:[saved?.shared?.progress,state?.progress],recents:[saved?.shared?.recents,state?.recents],shelfRecent:shelf?.recent,novelUserTags:state?.novelUserTags??saved?.shared?.novelUserTags??{}};}
// Prefer a device-held copy over a remote reconnect for the same verified ID
// when the reading timestamp is tied. Never equate different reading IDs.
export function preferReadingRoute(next,previous){
 const rank=row=>row.kind==='ordinary'?4:row.kind==='opfs'?3:row.kind==='linked'?2:row.remote?.registered?1:0;
 return next.at>previous.at||next.at===previous.at&&(rank(next)>rank(previous)||rank(next)===rank(previous)&&Number(next.remote?.at||0)>Number(previous.remote?.at||0));
}
const unifiedOrder=(a,b)=>titleOrder(a,b)||a.kind.localeCompare(b.kind);
// Only the native committed catalog snapshot can establish reuse. A missing
// journal chain, fallback header read or older browser without WeakRef is a
// cold build. Keep one ordinary projection, not a chain of old indexes.
export function createUnifiedOrdinaryProjection(){
 let previous=null;const totals={full:0,delta:0,projected:0,reused:0};
 return {clear(){previous=null;},diagnostics(){return {...totals,retained:previous?.sorted.length||0};},build(books,snapshot,history,project,allow){
  const raw=snapshot?.rows,valid=typeof WeakRef==='function'&&typeof snapshot?.revision==='string'&&!!snapshot.revision&&Array.isArray(raw);
  const old=valid?previous?.raw.deref():null;
  const incremental=!!old&&(old===raw&&previous.revision===snapshot.revision||(snapshot.deltaFrom?.deref()===old&&Array.isArray(snapshot.changedIds)));
  const changed=incremental&&old!==raw?new Set(snapshot.changedIds):null;
  const entries=new WeakMap(),retained=new Set(),updates=[];
  if(incremental)totals.delta++;else totals.full++;
  for(const book of books){
   if(book.localDeletedAt||book.localHiddenAt)continue;
   const id=book.id,tags=history.tags?.[id]||[],at=history.stamps.get(id)||0,favorite=history.favorites.has(id),hasPosition=history.positions.has(id);
   const cached=incremental&&!changed?.has(id)?previous.entries.get(book):null;
   if(cached&&cached.at===at&&cached.favorite===favorite&&cached.hasPosition===hasPosition&&cached.tags.length===tags.length&&cached.tags.every((v,i)=>Object.is(v,tags[i]))){
    // Reapply visibility even to a reused projection. User data may change
    // independently of the catalog journal.
    if(allow(cached.row)){entries.set(book,cached);retained.add(cached.row);totals.reused++;}continue;
   }
   totals.projected++;const row=project(book);if(!row)continue;
   entries.set(book,{row,at,favorite,hasPosition,tags:Array.from(tags)});updates.push(row);
  }
  updates.sort(unifiedOrder);
  const sorted=incremental?mergeUnifiedRows(previous.sorted.filter(row=>retained.has(row)),updates):updates;
  previous=valid?{raw:new WeakRef(raw),revision:snapshot.revision,entries,sorted}:null;
  return sorted;
 }};
}
function mergeUnifiedRows(left,right){
 const rows=[];let i=0,j=0;while(i<left.length&&j<right.length)rows.push(unifiedOrder(left[i],right[j])<=0?left[i++]:right[j++]);
 while(i<left.length)rows.push(left[i++]);while(j<right.length)rows.push(right[j++]);return rows;
}
// Cache only the exact text fed to normalization, never an external row,
// account grant or authorization decision. Re-evaluate metadata and visibility
// on every build. Keep at most 2 MiB of UTF-16 string payload / 4096 entries.
export function createUnifiedExternalTextCache(){
 let previous=new Map(),next=new Map(),units=0;const stats={normalized:0,reused:0};
 return {begin(){next=new Map();units=0;},normalize(text){
  let value=next.get(text)??previous.get(text);if(value!==undefined)stats.reused++;else{value=normalize(text);stats.normalized++;}
  const cost=text.length+value.length;if(!next.has(text)&&next.size<4096&&units+cost<=1024*1024){next.set(text,value);units+=cost;}return value;
 },end(){previous=next;next=new Map();},clear(){previous=new Map();next=new Map();units=0;},diagnostics(){return {...stats,entries:previous.size,units};}};
}
// Exact comparison of detached, plain projection data. No hashes, filenames,
// metadata revision alone or cached authorization decisions establish reuse.
function sameExternalData(a,b,depth=0,skipSearch=false){
 if(a===null||b===null||typeof a!=='object'||typeof b!=='object')return Object.is(a,b);
 if(depth>8||Array.isArray(a)!==Array.isArray(b))return false;
 if(!Array.isArray(a)&&(Object.getPrototypeOf(a)!==Object.prototype||Object.getPrototypeOf(b)!==Object.prototype))return false;
 let count=0;for(const k of Object.keys(a)){if(skipSearch&&k==='searchText')continue;count++;if(!Object.hasOwn(b,k)||!sameExternalData(a[k],b[k],depth+1))return false;}
 return count===Object.keys(b).length&&(!Array.isArray(a)||a.length===b.length);
}
// Clone the small plain DTOs without retaining caller-owned arrays or objects.
// Count logical scalar/key units as we copy, stopping at the remaining budget.
function cloneExternalData(value,budget,depth=0){
 const type=typeof value;
 if(value===null||type==='undefined'||type==='boolean'||type==='number'||type==='string'){
  budget.left-=type==='string'?value.length+2:16;if(budget.left<0)throw Error('Projection budget');return value;
 }
 if(type!=='object'||depth>8||Array.isArray(value)&&value.length>4096||!Array.isArray(value)&&Object.getPrototypeOf(value)!==Object.prototype)throw Error('Unsupported projection');
 const out=Array.isArray(value)?new Array(value.length):{};budget.left-=8+(Array.isArray(value)?value.length:0);
 for(const k of Object.keys(value)){if(k==='__proto__')throw Error('Unsupported projection key');budget.left-=k.length+3;out[k]=cloneExternalData(value[k],budget,depth+1);}
 if(budget.left<0)throw Error('Projection budget');return Object.freeze(out);
}
const EXTERNAL_PROJECTION_LIMIT=256,EXTERNAL_PROJECTION_UNITS=512*1024;
// Keep one bounded generation for actual linked, OPFS and remote references.
// Index-only rows intentionally keep the text-cache path: cloning thousands
// of remote hits regressed cold and mixed-catalog benchmarks. Visibility is
// checked against fresh inputs before reuse, and open/modify still re-resolve.
export function createUnifiedExternalProjection(){
 let previous=new Map(),next=new Map(),units=0;const stats={projected:0,reused:0};
 return {begin(){next=new Map();units=0;},project(row,hay,makeText){
  const key=JSON.stringify([row.kind,row.id]),old=previous.get(key),duplicate=next.has(key);
  if(!duplicate&&old&&next.size<EXTERNAL_PROJECTION_LIMIT&&units+old.cost<=EXTERNAL_PROJECTION_UNITS&&sameExternalData(old.row,row,0,true)&&sameExternalData(old.hay,hay)){
   stats.reused++;next.set(key,old);units+=old.cost;return old.row;
  }
  stats.projected++;const result={...row,searchText:makeText()};
  if(!duplicate&&next.size<EXTERNAL_PROJECTION_LIMIT&&units<EXTERNAL_PROJECTION_UNITS)try{
   const budget={left:EXTERNAL_PROJECTION_UNITS-units-key.length};const copy=cloneExternalData(result,budget),inputs=cloneExternalData(hay,budget);const cost=EXTERNAL_PROJECTION_UNITS-units-budget.left;const entry={row:copy,hay:inputs,cost};next.set(key,entry);units+=cost;return entry.row;
  }catch{/* Unsupported data is rendered without reuse. */}
  return result;
 },end(){previous=next;next=new Map();},clear(){previous=new Map();next=new Map();units=0;},diagnostics(){return {...stats,entries:previous.size,units};}};
}
export function buildUnifiedIndex(books,sources,remote={profiles:[],recent:[],indexes:[]},history={},metadata=new Map(),allowRow=()=>true,{ordinaryProjection,snapshot,aggregationTracker,externalTextCache,externalProjection}={}){
 externalTextCache?.begin();externalProjection?.begin();
 const profiles=new Map(remote.profiles.map(p=>[p.id,p])),rows=[];
 const copies=storedCopyCandidates(books,remote.recent.filter(r=>profiles.has(r.profileId)));
 const {stamps,positions}=recentReadingEvidence(history),favorites=new Set(history.favorites||[]);
 const originLabels=new Map(ORIGINS.map(key=>[key,[originName(key),originName(key,true)]]));
 const searchText=(row,hay,tags,origins)=>{const fields=[...hay,row.title,row.author,...tags];for(const key of origins)fields.push(...originLabels.get(key));const text=fields.join(' ');return externalTextCache&&row.kind!=='ordinary'?externalTextCache.normalize(text):normalize(text);};
 const project=(row,hay)=>{row=annotateExternal(row,metadata);const readingId=unifiedReadingId(row),tags=[...new Set([...(row.tags||[]),...(history.novelUserTags?.[readingId]||[])])],origins=rowOrigins(row);const at=readingId?Math.max(stamps.get(readingId)||0,Number.isFinite(row.remote?.at)?row.remote.at:0):0;
  const projected={...row,tags,origins,readingId,favorite:!!readingId&&favorites.has(readingId),at,hasPosition:!!readingId&&positions.has(readingId)};
  // Do not normalize or sort rows that the current adult-content policy hides.
  if(!allowRow(projected))return;
  if(externalProjection&&(row.kind==='linked'||row.kind==='opfs'||row.kind==='remote'))return externalProjection.project(projected,hay,()=>searchText(row,hay,tags,origins));
  projected.searchText=searchText(row,hay,tags,origins);return projected;
 };
 const add=(row,hay)=>{const value=project(row,hay);if(value)rows.push(value);};
 // Ordinary rows cannot carry external annotations. Construct the final DTO
 // once instead of allocating an intermediate row and a second tag array.
 const projectBook=b=>{
  const readingId=b.id,tags=[...new Set([...(b.tags||[]),...(b.genres||[]),...(history.novelUserTags?.[readingId]||[])])];
  const row={kind:'ordinary',id:b.id,importOrigins:b.importOrigins,title:b.title||b.fileName||b.id,author:b.author||'',folderPath:b.folderPath||'',addedAt:b.addedAt,publicationStatus:b.publicationStatus||'',tags,extent:b.extent,hasIllustrations:b.hasIllustrations,isComic:b.isComic,comicExtension:b.comicExtension,sourceExtension:b.sourceExtension,hasLocalCover:!!b.hasLocalCover,coverKey:b.hasLocalCover?b.localCoverKey||'':'',origins:null,readingId,favorite:!!readingId&&favorites.has(readingId),at:readingId?Math.max(stamps.get(readingId)||0,0):0,hasPosition:!!readingId&&positions.has(readingId)};
  row.origins=rowOrigins(row);if(!allowRow(row))return;
  row.searchText=searchText(row,[b.title,b.fileName,b.path,b.author,b.folderPath,b.localRelativePath],tags,row.origins);return row;
 };
 const ordinary=ordinaryProjection?ordinaryProjection.build(books,snapshot,{tags:history.novelUserTags,stamps,positions,favorites},projectBook,allowRow):null;
 if(!ordinary)for(const b of books)if(!b.localDeletedAt&&!b.localHiddenAt){const row=projectBook(b);if(row)rows.push(row);}
 for(const s of sources)if(s.kind==='linked'||s.kind==='opfs')add({kind:s.kind,id:s.token,title:s.name,addedAt:s.createdAt,sourceRevision:sourceRevision(s)},[s.name]);
 for(const r of remote.recent)if(profiles.has(r.profileId)){const label=profiles.get(r.profileId).label;add({kind:'remote',id:JSON.stringify([r.profileId,r.key,r.mode]),title:r.name,provider:profiles.get(r.profileId).provider,source:label,remote:r,...(copies.get(registeredFullToken(r))?{hasStoredCopy:true}:{})},[r.name,label,r.key]);}
 for(const index of remote.indexes||[]){const p=profiles.get(index.profileId);if(!p)continue;for(const r of index.rows)add({kind:'remote-index',id:JSON.stringify([p.id,r.trail,r.key]),title:r.name,provider:p.provider,source:p.label,folderLabel:r.path,hit:{profileId:p.id,identity:index.identity,key:r.key,trail:r.trail,name:r.name},indexAt:index.at,partial:index.truncated},[r.name,p.label,r.path,r.key]);}
 rows.sort(unifiedOrder);externalTextCache?.end();externalProjection?.end();const index=ordinary?(rows.length?mergeUnifiedRows(ordinary,rows):ordinary.slice()):rows;return aggregationTracker?aggregationTracker.publish(index):index;
}
// Retain a few recent query plans per immutable, policy-filtered snapshot.
// Weak keys release all plans when that snapshot is invalidated. The offset
// budget permits one full index and at most 256 KiB across smaller plans.
export const UNIFIED_QUERY_CACHE_LIMIT=3,UNIFIED_QUERY_CACHE_BYTES=256*1024;
const queryMatches=new WeakMap(),queryPlans=new WeakMap();
function rememberQuery(index,hit){
 let plans=queryPlans.get(index);if(!plans){plans=new Map();queryPlans.set(index,plans);}
 plans.delete(hit.key);plans.set(hit.key,hit);queryMatches.set(index,hit);
 const budget=Math.max(UNIFIED_QUERY_CACHE_BYTES,hit.matches.byteLength);
 let bytes=0;for(const plan of plans.values())bytes+=plan.matches.byteLength;
 while(plans.size>UNIFIED_QUERY_CACHE_LIMIT||bytes>budget){const key=plans.keys().next().value;bytes-=plans.get(key).matches.byteLength;plans.delete(key);}
}
export function unifiedQueryCacheStats(index){const plans=queryPlans.get(index);return {entries:plans?.size||0,bytes:[...(plans?.values()||[])].reduce((n,p)=>n+p.matches.byteLength,0)};}
export function searchUnifiedIndex(index,query,{limit=PAGE,offset=0,kind='all',browse=false,scope='all',folder='',details={},sort=scope==='recent'?'recent':'title',randomSeed='',directFolder=false}={}){
 const terms=normalize(query).trim().split(/\s+/).filter(Boolean);if(!terms.length&&!browse){queryMatches.delete(index);queryPlans.delete(index);return {total:0,rows:[],offset:0};}
 limit=Math.min(PAGE,Math.max(1,Number.isSafeInteger(limit)?limit:PAGE));
 const params=unifiedDetailParams(details);params.set('q',terms.join(' '));params.set('scope',scope);params.set('sort',['title','recent','random'].includes(sort)?sort:'title');if(sort==='random')params.set('randomSeed',String(randomSeed||'local'));const key=JSON.stringify([kind,browse,folder,directFolder,params.toString()]);let hit=queryPlans.get(index)?.get(key);
 if(!hit){
  const matches=new Uint32Array(index.length);let total=0;
  const matcher=localCatalogQuery(params,{}, {standaloneProjection:true,skipSort:true});
  const seen=new Map(),nodes=directFolder?buildUnifiedFolders(index,kind):null;
  // Every ordinary path has a visible node in this exact source view. Only
  // remote paths may fall back to a visible ancestor. Compare the normalized
  // ordinary path directly, avoiding a per-row JSON route serialization.
  const target=nodes?.get(folder)?.parts,ordinaryPath=target?.[0]==='ordinary'?target.slice(1).join('/'):null;
  const matchesFolder=directFolder?memoOrdinaryFolder(row=>row.kind==='ordinary'?ordinaryPath!==null&&folderPath(row.folderPath).toLocaleLowerCase()===ordinaryPath:visibleUnifiedFolder(row,nodes)===folder):unifiedFolderMatcher(folder);
  for(let i=0;i<index.length;i++){const row=index[i];if(!unifiedSourceMatches(row,kind)||!matchesFolder(row)||!matcher.matches(row))continue;
   if(scope!=='all'&&row.readingId){const old=seen.get(row.readingId);if(old!==undefined){const previous=index[matches[old]];if(preferReadingRoute(row,previous))matches[old]=i;continue;}seen.set(row.readingId,total);}
   matches[total++]=i;
  }
  if(sort!=='title')matches.subarray(0,total).sort((a,b)=>matcher.compare(index[a],index[b])||a-b);
  hit={key,matches:total===matches.length?matches:matches.slice(0,total),total};
 }
 rememberQuery(index,hit);
 const {matches,total}=hit;
 const start=Math.min(Math.max(0,Math.floor((total-1)/limit)*limit),Math.max(0,Math.floor((Number.isSafeInteger(offset)?offset:0)/limit)*limit));
 const rows=[];for(let i=start;i<Math.min(total,start+limit);i++)rows.push(index[matches[i]]);
 return {total,offset:start,rows};
}
// The same matcher/sort/policy snapshot as rendering; never select an index
// hit or silently truncate a filtered result beyond the bulk safety cap.
export function selectAllFiltered(index,query,options){
 searchUnifiedIndex(index,query,options);const hit=queryMatches.get(index);if(!hit)return [];
 const rows=[];for(let i=0;i<hit.total;i++){const row=index[hit.matches[i]];if(!removalPolicy(row.kind))continue;if(rows.length>=UNIFIED_SELECTION_LIMIT)return null;rows.push(row);}return rows;
}
// Locate the same source-qualified card in the current filtered, sorted match
// set. A catalog edit must not return a reader hundreds of cards to the top.
export function unifiedTitleGroups(index){const hit=queryMatches.get(index);if(!hit)return [];return hit.titleGroups??=buildShelfTitleIndex(Array.from(hit.matches.subarray(0,hit.total),i=>index[i]));}
export function unifiedAnchorOffset(index,snapshot,pageSize=UNIFIED_PAGE_SIZE){
 const hit=queryMatches.get(index);if(!hit||!snapshot)return null;
 for(const key of [snapshot.anchorId,snapshot.fallbackAnchorId])if(key){for(let i=0;i<hit.total;i++){const row=index[hit.matches[i]];if(JSON.stringify([row.kind,row.id])===key)return Math.floor(i/pageSize)*pageSize;}}
 return null;
}
export function findUnified(books,sources,query,{limit=PAGE,offset=0,remote={profiles:[],recent:[]},kind='all'}={}){
 return searchUnifiedIndex(buildUnifiedIndex(books,sources,remote),query,{limit,offset,kind});
}
const remoteSnapshot=()=>{try{return createProfileStore().load();}catch{return {profiles:[],recent:[]};}};
export function recentRemoteRows(remote,limit=10){
 const profiles=new Map(remote.profiles.map(p=>[p.id,p]));
 return remote.recent.filter(r=>r.at>0&&profiles.has(r.profileId)).slice().sort((a,b)=>b.at-a.at).slice(0,limit).map(r=>({recent:r,label:profiles.get(r.profileId).label}));
}
function sourceLabel(row){if(row.kind==='ordinary'&&row.origins?.length)return row.origins.map(key=>tr(originName(key),originName(key,true))).join(' · ');return row.source||({ordinary:tr('일반 서재','Local library'),linked:tr('연결 파일','Linked file'),opfs:'OPFS',remote:tr('원격 서재','Remote library')}[row.kind]||row.kind);}
// A read-only projection: history never grants access to a removed source.
// Ordinary open history is capped by the common reader; direct IDs are taken
// only from the registered catalog and remote revision records.
export function recentReadingEvidence({progress=[],recents=[],shelfRecent={}}={}){
 const stamps=new Map(),positions=new Map();
 const record=(id,at,position=false)=>{if(typeof id!=='string'||!Number.isFinite(at)||at<=0)return;stamps.set(id,Math.max(stamps.get(id)||0,at));if(position)positions.set(id,Math.max(positions.get(id)||0,at));};
 for(const [id,at] of Object.entries(shelfRecent||{}))record(id,at);
 for(const items of recents)if(Array.isArray(items))for(const r of items)record(r?.novelId,r?.ts);
 for(const state of progress){for(const [id,r] of Object.entries(state?.byNovel||{}))if(r?.novelId===id)record(id,r.ts,true);const last=state?.lastRead;record(last?.novelId,last?.ts,true);}
 return {stamps,positions};
}
export const RECENT_BOOK_LOOKUP_LIMIT=200;
export function recentCandidateIds(history){
 const {stamps}=recentReadingEvidence(history);
 return [...stamps].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,RECENT_BOOK_LOOKUP_LIMIT).map(([id])=>id);
}
export function buildRecentReadingRows(books,sources,remote,history={},limit=20,metadata=new Map(),allow=()=>true){
 const {stamps,positions}=recentReadingEvidence(history);
 const rows=new Map();
 const add=(id,row,at=0)=>{const ts=Math.max(stamps.get(id)||0,at);if(!ts)return;const entry={...annotateExternal(row,metadata),origins:rowOrigins(row),readingId:id,at:ts,hasPosition:positions.has(id)};if(!allow(entry))return;const old=rows.get(id);if(!old||preferReadingRoute(entry,old))rows.set(id,entry);};
 for(const b of books)if(!b.localDeletedAt&&!b.localHiddenAt)add(b.id,{kind:'ordinary',id:b.id,importOrigins:b.importOrigins,title:b.title||b.fileName||b.id});
 for(const s of sources)if((s.kind==='linked'||s.kind==='opfs')&&/^[a-f0-9]{64}$/.test(s.token))add('local-'+s.token,{kind:s.kind,id:s.token,title:s.name,sourceRevision:sourceRevision(s)});
 const profiles=new Map(remote.profiles.map(p=>[p.id,p]));
 // Multiple connection profiles can reference the same revision. Keep the
 // newest route, not duplicate entries for the same reading identity.
 for(const r of [...remote.recent].sort((a,b)=>b.at-a.at))if(profiles.has(r.profileId)&&/^[a-f0-9]{64}$/.test(r.token))add('local-'+r.token,{kind:'remote',id:JSON.stringify([r.profileId,r.key,r.mode]),title:r.name,provider:profiles.get(r.profileId).provider,source:profiles.get(r.profileId).label,remote:r},r.at);
 return [...rows.values()].sort((a,b)=>b.at-a.at||a.readingId.localeCompare(b.readingId)).slice(0,Math.max(1,Math.min(50,Number.isSafeInteger(limit)?limit:20)));
}
// Retain the catalog revision that was actually displayed, not just its token.
// A backup may restore the same token while a selection or dialog is open.
export async function resolveUnifiedSource(row,read=getSource){const current=await read(row.id);if(!current||current.kind!==row.kind||!sameSourceRevision(row.sourceRevision,current))throw Error(tr('연결이 변경되었거나 제거되었습니다.','Source changed or removed.'));return current;}
async function resolveRow(app,row){
 const preference=await app.api.preference();
 const key=externalMetadataKey(row);const actual=key&&preference.showAdultWorks!==true?{...row,externalMetadata:await getExternalMetadata(key)}:row;
 if(!allowUnifiedRow(actual,preference,app.state))throw Error(tr('작품이 제거되었거나 숨겨졌습니다.','Book was removed or hidden.'));
 if(row.kind==='remote-index')return row.hit;
 if(row.kind==='remote'){
  const remote=remoteSnapshot();const current=remote.profiles.some(p=>p.id===row.remote.profileId)&&remote.recent.find(r=>r.profileId===row.remote.profileId&&r.key===row.remote.key&&r.mode===row.remote.mode&&r.token===row.remote.token);
  if(!current)throw Error(tr('최근 원격 작품이 변경되었거나 제거되었습니다.','Recent remote book changed or was removed.'));
  return current;
 }
 if(row.kind==='ordinary'){const current=await getLocalBookRecord(row.id);if(!current||!filterLocalCatalog([current],new URLSearchParams(),app.state,{...preference,skipSort:true}).length)throw Error(tr('작품이 제거되었거나 숨겨졌습니다.','Book was removed or hidden.'));return current;}
 return resolveUnifiedSource(row);
}
export async function mutateUnifiedOrdinary(app,row,action,{resolve=resolveRow,prompt=showPromptDialog}={}){
 if(row.kind!=='ordinary'||!['rename','move'].includes(action))return false;
 const before=await resolve(app,row),rename=action==='rename';
 const original=rename?String(before.title||before.fileName||''):folderPath(before.folderPath);
 const answer=await prompt(rename?{title:'이름 변경',message:'새 이름을 입력하세요.',value:original,allowEmpty:false,confirmLabel:'이름 변경'}:{title:'이동 대상 폴더 직접 입력',message:'예: 장르 > 작품명 루트로 이동하려면 비워두세요.',value:original,confirmLabel:'이동'});
 if(answer==null)return false;
 const next=rename?String(answer).trim():folderPath(answer);if(next===original||rename&&!next)return false;
 const current=await resolve(app,row);if((rename?String(current.title||current.fileName||''):folderPath(current.folderPath))!==original)throw Error(tr('작품이 제거되었거나 숨겨졌습니다.','Book was removed or hidden.'));
 const result=await (rename?app.api.renameNovel(row.id,next):app.api.moveNovel(row.id,next));if(result?.success===false)throw Error(tr('저장 실패'));return true;
}
// Folder keys are lower-cased for presentation. Never send them to a mutation API.
export function planUnifiedFolder(rows,visible,key){
 let parts;try{parts=JSON.parse(key);}catch{return null;}
 if(!Array.isArray(parts)||parts[0]!=='ordinary'||parts.length<2||parts.slice(1).some(p=>typeof p!=='string'||!p||/[\\/>]/.test(p)))return null;
 const lower=parts.slice(1).join('/'),depth=parts.length-1,allowed=new Set(visible.map(b=>b.id)),paths=new Set(),members=[];
 for(const b of rows){if(b.localDeletedAt)continue;const path=folderPath(b.folderPath),prefix=path.split('/').slice(0,depth).join('/');if(prefix.toLocaleLowerCase()!==lower)continue;if(b.localHiddenAt||!allowed.has(b.id))return null;paths.add(prefix);members.push([b.id,path]);}
 if(paths.size!==1||!members.length)return null;return {from:[...paths][0],members:members.sort((a,b)=>a[0].localeCompare(b[0]))};
}
export async function mutateUnifiedFolder(app,key,action,{prompt=showPromptDialog,confirmDelete=()=>false,select=()=>app.api.select(new URLSearchParams()),mutate=mutateLocalBookRecords}={}){
 if(!['rename','move','delete'].includes(action))return false;
 const inspect=async()=>{const s=await select();if(!Array.isArray(s.all)||!Array.isArray(s.books))throw Error('Folder catalog unavailable');return planUnifiedFolder(s.all,s.books,key);};
 const plan=await inspect();if(!plan)throw Error('Folder is unavailable, ambiguous or contains hidden books. Use storage management.');
 const from=plan.from,leaf=from.split('/').at(-1);let to=from;
 if(action==='delete'){if(!await confirmDelete(from,plan.members.length))return false;}
 else {const rename=action==='rename',answer=await prompt(rename?{title:'이름 변경',message:'새 이름을 입력하세요.',value:leaf,allowEmpty:false,confirmLabel:'이름 변경'}:{title:'이동 대상 폴더 직접 입력',message:'예: 장르 > 작품명 루트로 이동하려면 비워두세요.',value:from.split('/').slice(0,-1).join('/'),confirmLabel:'이동'});if(answer==null)return false;
  const raw=String(answer).trim();if(rename&&(!raw||/[\\/>]/.test(raw)||raw==='.'||raw==='..'))throw Error('Invalid folder name');to=rename?[...from.split('/').slice(0,-1),raw].join('/'):[folderPath(raw),leaf].filter(Boolean).join('/');if(to===from)return false;if(to.toLocaleLowerCase().startsWith(from.toLocaleLowerCase()+'/'))throw Error('Cannot move a folder into itself');}
 const current=await inspect();if(JSON.stringify(current)!==JSON.stringify(plan))throw Error('Folder changed; retry');
 const expected=new Map(plan.members),at=Date.now();const changed=await mutate([],b=>{if(!expected.has(b.id)||expected.get(b.id)!==folderPath(b.folderPath)||b.localHiddenAt)throw Error('Folder changed; retry');return action==='delete'?{...b,localDeletedAt:at}:{...b,folderPath:to+folderPath(b.folderPath).slice(from.length)};},{selectFolder:from,expectedCount:plan.members.length});
 if(!changed.length)throw Error('Folder changed; retry');return true;
}
// A badge is a snapshot hint, never authorization or evidence of a live local book.
// Check both references again after the asynchronous metadata/manifest reads.
// CBZ has no persisted text manifest. Validate the committed range source
// and generate its actual page manifest without loading every image.
export async function readStoredCopyManifest(book,{manifest=getLocalManifest,snapshot=getLocalReaderSnapshot,openComic}={}){
 if(!book.isComic)return manifest(book.id);
 const saved=await snapshot(book.id,{rangeComic:true});
 if(!saved?.archive||saved.book?.contentHash!==book.contentHash||saved.book.segmentPrefix!==book.segmentPrefix||saved.book.segmentCount!==book.segmentCount||saved.book.size!==book.size)return null;
 const {openLocalComic,localComicContent}=await import('./scripts/rebuild/local/cbz-import.mjs');
 const comic=await (openComic||openLocalComic)(saved.archive,{imageZip:false});
 return comic.count===book.pageCount?localComicContent(book,comic.count).manifest:null;
}
export async function resolveStoredCopy(app,row,{resolve=resolveRow,scan=readLocalSearchHeaders,manifest=getLocalManifest,snapshot=getLocalReaderSnapshot,openComic,illustrationStorage}={}){
 const current=await resolve(app,row),token=registeredFullToken(current);if(row.kind!=='remote'||!token)return null;
 const preference=await app.api.preference();const {matches}=localCatalogQuery(new URLSearchParams(),app.state,{...preference,skipSort:true});
 const candidates=await scan({filterBatch:books=>books.filter(b=>matchesStoredCopy(b,token)&&matches(b))});
 const ids=[...new Set(candidates.map(b=>b.id))];if(ids.length!==1)return null;
 const localRow={kind:'ordinary',id:ids[0]},book=await resolve(app,localRow),revision=storedCopyRevision(book,token);if(!revision)return null;
 const savedManifest=await readStoredCopyManifest(book,{manifest,snapshot,openComic});
 if(!storedCopyManifestMatches(book,savedManifest))return null;
 const proof=storedCopyProof(book,token);
 if(proof?.illustrationHash){
  try{if(await readStoredIllustrationHash(book,savedManifest,{storage:illustrationStorage})!==proof.illustrationHash)return null;}catch{return null;}
 }
 const latest=await resolve(app,row);if(registeredFullToken(latest)!==token)return null;
 const final=await resolve(app,localRow);if(storedCopyRevision(final,token)!==revision||!storedCopyManifestMatches(final,savedManifest))return null;
 return {row:localRow,token};
}
async function openStoredCopy(app,row,{current=()=>true}={}){
 const copy=await resolveStoredCopy(app,row);if(!current())throw new DOMException('Cancelled','AbortError');if(!copy)throw Error(tr('현재 목록에서 해당 작품을 찾지 못했습니다.','No matching stored copy found.'));
 return openRow(app,copy.row,{remoteRow:row,token:copy.token,current});
}
async function openRow(app,row,copyGuard){
 const current=await resolveRow(app,row);
 if(row.kind==='remote-index'){await app.standaloneLocateIndexedRemote(current);return;}
 if(row.kind==='remote'){if(registeredFullToken(current)&&globalThis.navigator?.onLine===false)return openStoredCopy(app,row);app.standaloneReopenRemote(current,{onStoredCopy:row.hasStoredCopy&&registeredFullToken(current)?guard=>openStoredCopy(app,row,{current:guard}):undefined});return;}
 if(row.kind==='ordinary'){
  let openOptions;const aliases=normalizeRemoteAliases(current.importRemoteAliases),archives=normalizeArchiveProofs(current.importArchiveProofs);
  if(aliases.length||archives.length)try{
   const [saved]=await loadLocalStates(['reader-state']),local=await loadProgressNovelFromIndexedDb(row.id),history=[app.state.progress,saved?.shared?.progress,local];
   if(!hasTargetProgress(row.id,history)){
    for(const token of new Set([...aliases,...archives.map(p=>p.token)]))history.push(await loadProgressNovelFromIndexedDb('local-'+token));
    let manifest=await getLocalManifest(row.id),orderHash,illustrationHash;
    if(current.isComic&&archives.length){const snapshot=await getLocalReaderSnapshot(row.id,{rangeComic:true});if(snapshot?.archive&&snapshot.book.contentHash===current.contentHash){const {openLocalComic,localComicContent}=await import('./scripts/rebuild/local/cbz-import.mjs');const comic=await openLocalComic(snapshot.archive,{imageZip:false});if(comic.count===current.pageCount){manifest=localComicContent(current,comic.count).manifest;orderHash=comic.pageOrderHash;}}}
    if(archives.some(p=>p.illustrationHash))illustrationHash=await readStoredIllustrationHash(current,manifest);
    openOptions=verifiedCopyResume(current,manifest,history)||verifiedArchiveCopyResume(current,manifest,history,{orderHash,illustrationHash})||undefined;
    if(openOptions?.archiveCopyResume){const final=await resolveRow(app,row),[latest]=await loadLocalStates(['reader-state']);if(final.contentHash!==current.contentHash||final.segmentPrefix!==current.segmentPrefix||final.illustrationCount!==current.illustrationCount||final.hasIllustrations!==current.hasIllustrations||JSON.stringify(normalizeArchiveProofs(final.importArchiveProofs))!==JSON.stringify(archives)||hasTargetProgress(row.id,[app.state.progress,latest?.shared?.progress,await loadProgressNovelFromIndexedDb(row.id)]))openOptions=undefined;}
   }
  }catch{openOptions=undefined;/* A failed proof lookup must not block an ordinary book open. */}
  if(copyGuard){const checked=await resolveStoredCopy(app,copyGuard.remoteRow);if(checked?.row.id!==row.id||checked.token!==copyGuard.token)throw Error(tr('작품이 제거되었거나 숨겨졌습니다.','Book was removed or hidden.'));}
  if(copyGuard?.current&&!copyGuard.current())throw new DOMException('Cancelled','AbortError');
  location.assign(buildReaderPageUrl(row.id,'',{local:true,...(openOptions?{openOptions}:{})}));return;}
 await openSaved(current);
}
// Use the existing journal/delta persistence path, not an independent favorite
// database. A stale card cannot write an ID from a removed or changed source.
export async function setUnifiedFavorite(app,row,wanted,{resolve=resolveRow,read=loadLocalStates}={}){
 const id=unifiedReadingId(row);if(!id||typeof app.localBookEdit!=='function')return false;
 await resolve(app,row);
 if(app.localBookDataWrite){const pending=await app.localBookDataWrite;if(pending?.synced===false)return false;}
 const [saved,shelf]=await read(['reader-state','local-shelf.v2']);
 await resolve(app,row);
 const before=new Set(unifiedHistory(saved,shelf,app.state).favorites).has(id);
 if(before===wanted)return true;
 if(wanted)app.state.favorites.add(id);else app.state.favorites.delete(id);
 const result=await app.localBookEdit(app,['favorites'],null,null,{before:before?[id]:[],after:wanted?[id]:[]});
 return result?.synced===true;
}
export function installRecentRemote(panel,app){
 const section=document.createElement('details');section.className='standalone-recent-group';section.dataset.standaloneRecent='true';
 const summary=document.createElement('summary');labelText(summary,'최근 독서 및 이어 읽기','Recent reading & resume');
 const note=document.createElement('p');labelText(note,'등록 작품의 독서 기록과 최근 원격 실행 기록을 표시합니다. 원격 작품은 다시 인증해야 합니다.','Reading history for registered books and recent remote opens. Remote books require reconnecting.');
 const status=document.createElement('p');status.setAttribute('role','status');const list=document.createElement('div');list.className='standalone-recent-list';
 let epoch=0,timer,unsubscribe;
 async function render(){const mine=++epoch;clearTimeout(timer);if(!section.open){list.replaceChildren();status.textContent='';return;}labelText(status,'최근 독서 불러오는 중…','Loading recent reading…');
  try{const [sources,states,preference,metadata]=await Promise.all([listSources(),loadLocalStates(['reader-state','local-shelf.v2']),app.api.preference(),loadExternalMetadata()]);if(mine!==epoch||!section.open)return;
   const [saved,shelf]=states;const history={progress:[saved?.shared?.progress,app.state?.progress],recents:[saved?.shared?.recents,app.state?.recents],shelfRecent:shelf?.recent};
   const books=await readRecentBookRecords(recentCandidateIds(history));if(mine!==epoch||!section.open)return;
   const rows=buildRecentReadingRows(filterLocalCatalog(books,new URLSearchParams(),app.state,{...preference,skipSort:true}),sources,remoteSnapshot(),history,20,metadata,row=>allowUnifiedRow(row,preference,app.state));
   list.replaceChildren();status.textContent=rows.length?'':tr('최근 독서 기록 없음','No recent reading');
   for(const row of rows){const line=document.createElement('div');line.className='standalone-source-row';line.dataset.recentKind=row.kind;line.dataset.recentId=row.readingId;const name=document.createElement('span');name.textContent=`${row.title} · ${sourceLabel(row)}`;name.setAttribute('data-user-content','');const detail=document.createElement('small');if(row.hasPosition)labelText(detail,'저장된 위치 있음','Saved position available');else labelText(detail,'최근 열기 기록','Recently opened');
    const read=button(row.kind==='remote'?'다시 연결하여 읽기':'이어 읽기',row.kind==='remote'?'Reconnect and read':'Resume reading',()=>{read.disabled=true;void openRow(app,row).catch(e=>{status.textContent=operationError(e);}).finally(()=>{read.disabled=false;});});line.append(name,detail,read);list.append(line);}
  }catch(e){if(mine===epoch&&section.open){list.replaceChildren();status.textContent=operationError(e);}}
 }
 function changed(){epoch++;clearTimeout(timer);list.replaceChildren();if(section.open)timer=setTimeout(()=>void render(),150);}
 section.addEventListener('toggle',()=>{if(section.open){unsubscribe??=subscribeLocalLibraryChanges(changed);void render();}else{unsubscribe?.();unsubscribe=undefined;void render();}});
 for(const event of ['munloom-source-change','munloom-profile-change','storage','focus','pageshow','munloom-adult-display-change',EXTERNAL_METADATA_CHANGE])window.addEventListener(event,changed);
 window.addEventListener('pagehide',event=>{epoch++;clearTimeout(timer);if(!event.persisted){unsubscribe?.();unsubscribe=undefined;}});
 const shelfButton=button('서재에서 보기','View in library',()=>app.standaloneShowRecent?.());shelfButton.dataset.standaloneRecentShelf='true';section.append(summary,note,shelfButton,button('최근 목록 새로고침','Refresh recent reading',()=>void render()),status,list);panel.append(section);
}
export async function selectUnifiedOrdinary(app,signal){
 signal?.throwIfAborted();
 if(typeof app.api.select==='function'){
  const selected=await app.api.select(new URLSearchParams(),signal);signal?.throwIfAborted();
  return {books:selected.books,preference:selected.preference,state:selected.state,snapshot:selected.snapshot};
 }
 const preference=await app.api.preference(),state=app.state;signal?.throwIfAborted();
 const books=await readLocalSearchHeaders({signal,filterBatch:rows=>filterLocalCatalog(rows,new URLSearchParams(),state,{...preference,skipSort:true})});
 signal?.throwIfAborted();return {books,preference,state};
}
export async function loadUnifiedInputs({select,sources,metadata,history,remote,indexes,hydrated=false,signal}){
 signal.throwIfAborted();let sourceError=false;const selection=Promise.resolve().then(select),sourceRead=Promise.resolve().then(sources).catch(()=>{signal.throwIfAborted();sourceError=true;return []; }),metadataRead=Promise.resolve().then(metadata);
 // A cold state migration must finish before reading its persisted history.
 const historyRead=hydrated?Promise.resolve().then(history):selection.then(history);
 const remoteRead=selection.then(async ({preference})=>{signal.throwIfAborted();const data=remote();let indexError=false;const rows=preference.showAdultWorks===true?await Promise.resolve().then(()=>indexes(data.profiles)).catch(()=>{signal.throwIfAborted();indexError=true;return [];}):[];return {data,rows,indexError};});
 const [ordinary,linked,annotations,states,remoteResult]=await Promise.all([selection,sourceRead,metadataRead,historyRead,remoteRead]);signal.throwIfAborted();return {ordinary,linked,annotations,states,sourceError,...remoteResult};
}
export function installUnifiedSearch(panel,app){
 const section=document.createElement('details');section.className='standalone-source-panel';section.dataset.standaloneUnified='true';const summary=document.createElement('summary');labelText(summary,'전체 서재 검색','Search all libraries');
 const input=document.createElement('input');input.type='search';input.maxLength=512;labelAttr(input,'placeholder','검색...');labelAttr(input,'aria-label','서재 작품 검색');
 const filter=document.createElement('select');labelAttr(filter,'aria-label','검색 대상','Search source');filter.dataset.unifiedFilter='true';for(const [value,ko,en] of [['all','전체','All'],['stored','기기 저장'],['ordinary','저장 공간 관리','Storage management'],['linked','연결 파일','Linked files'],['opfs','OPFS','OPFS'],['remote-all','원격 서재','Remote library'],['remote','최근 원격 작품','Recent remote books'],['remote-index','저장된 원격 인덱스','Saved remote indexes']])filter.append(labelOption(value,ko,en));for(const key of ORIGINS)filter.append(labelOption('origin:'+key,originName(key),originName(key,true)));
 const scope=document.createElement('select');scope.dataset.unifiedScope='true';labelAttr(scope,'aria-label','범위');for(const [value,ko] of [['all','전체'],['favorites','즐겨찾기'],['recent','최근']])scope.append(labelOption(value,ko));
 const {element:scopeTabs,sync:syncScopeTabs}=createUnifiedScopeTabs(scope);
 const status=document.createElement('p');status.className='library-shelf-summary standalone-unified-status';status.setAttribute('role','status');status.tabIndex=-1;const results=document.createElement('div');results.className='standalone-unified-results library-shelf-grid';results.setAttribute('role','list');const covers=localCoverRenderer({readCover:(id,options)=>id.startsWith('external:')?getExternalCover(id,{coverKey:options?.coverKey?.split('@').pop()}):getLocalCover(id,options)});let favoriteBusy=false,renderedSignature='';const paging=document.createElement('nav');paging.className='standalone-unified-paging';labelAttr(paging,'aria-label','범위');paging.hidden=true;let windowed=null,lastTotal=0,view='shelf',titleGroups=[],jumpTarget=null;const treeState={expanded:new Set(),page:0};const navigation=document.createElement('section');navigation.className='standalone-unified-navigation';navigation.hidden=true;const main=()=>section.closest('[data-standalone-main-shelf]');const activeView=()=>main()?view:'shelf';
 let filteredSelection=null,folderBusy=false;
 let renderedSnapshot=null,renderedQuery=null,renderedContext=null,renderedKind=null,pendingInvalidation=false;const cardPool=createUnifiedCardPool();
 function suspendResults(){filteredSelection=null;results.setAttribute('aria-busy',section.open?'true':'false');closeUnifiedActionSheet(app);renderedSignature='';titleGroups=[];if(main())syncLibraryTitleJump(app);lastTotal=0;results.inert=paging.inert=true;}
 function releaseRendered(keepCovers=false){windowed?.dispose();windowed=null;renderedSnapshot=renderedQuery=renderedContext=renderedKind=null;if(!keepCovers)covers.clear();results.replaceChildren();paging.replaceChildren();paging.hidden=true;results.inert=paging.inert=false;}
 function clearResults(){suspendResults();if(results.parentElement!==section) section.append(results,paging);navigation.replaceChildren();navigation.hidden=true;releaseRendered();}
 // Only a fresh, already-rendered policy snapshot can remain visible while
 // a new query/scope/filter/sort is staged. All data, source, policy and mode changes
 // still synchronously clear the shelf. Old cards/pager are inert and their
 // epoch is revoked; the old window stays laid out until the single commit.
 function canRetainQuery(){return !!(section.open&&main()&&activeView()==='shelf'&&!document.hidden&&typeof HTMLElement!=='undefined'&&'inert' in HTMLElement.prototype&&renderedSnapshot&&snapshot.peek()===renderedSnapshot&&renderedKind===filter.value&&!renderedSnapshot.indexError&&!renderedSnapshot.sourceError&&results.parentElement===section&&results.querySelector('[data-unified-id]'));}
 function unchangedQuery(){return canRetainQuery()&&!results.inert&&renderedContext===queryContextSignature()&&renderedQuery===input.value.trim()&&renderedSignature===navigationSignature();}

 const removeRow=(row,signal)=>removeUnifiedRow(row,{resolve:item=>resolveRow(app,item),trash:id=>app.api.deleteNovel(id),forget:ref=>createProfileStore().forgetExact(ref),remove:removeSource,signal});
 const bulk=installUnifiedBulk({app,results,filter,remove:removeRow,changed:()=>changed(),active:()=>section.open&&!!main()&&!results.inert,allRows:()=>filteredSelection?.()??null});app.standaloneUnifiedBulkBusy=()=>bulk.busy||folderBusy;
 const policyNote=document.createElement('p');policyNote.className='standalone-unified-policy';policyNote.hidden=true;labelText(policyNote,'성인 작품 숨김 시 분류되지 않은 외부 작품도 숨깁니다.','Unclassified external books are also hidden when adult content is hidden.');
 let epoch=0,timer,offset=0,unsubscribe,pendingAnchor=null;const detail=installUnifiedFilters(()=>{jumpTarget=null;pendingAnchor=null;offset=0;clearTimeout(timer);void refresh({retainQuery:true});});
 detail.sourceRow.append(filter);app.standaloneOpenUnifiedFilters=trigger=>{if(!bulk.busy)detail.open(trigger,!section.open);};app.standaloneCloseUnifiedFilters=()=>detail.close();app.standaloneToggleUnifiedSelection=()=>bulk.toggle();app.standaloneOpenUnifiedTrash=()=>bulk.openTrash();
 const ordinaryProjection=createUnifiedOrdinaryProjection(),aggregationTracker=createUnifiedAggregationTracker(),externalTextCache=createUnifiedExternalTextCache(),externalProjection=createUnifiedExternalProjection();
 let remoteIndexStore;
 const clearRemoteIndexCache=()=>remoteIndexStore?.clearListCache();
 const snapshot=createShelfSnapshot(async signal=>{
  const {ordinary:{books,preference,state,snapshot:catalogSnapshot},linked:sources,annotations:metadata,states,data:remote,rows:indexes,indexError,sourceError}=await loadUnifiedInputs({select:()=>selectUnifiedOrdinary(app,signal),sources:listSources,metadata:loadExternalMetadata,history:()=>loadLocalStates(['reader-state','local-shelf.v2']),remote:remoteSnapshot,indexes:profiles=>(remoteIndexStore??=createRemoteIndexStore({cacheLists:true})).listForProfiles(profiles,{signal}),hydrated:app.state.serverStateHydrated===true,signal});
  signal.throwIfAborted();if(preference.showAdultWorks!==true||document.hidden)clearRemoteIndexCache();
  return {index:buildUnifiedIndex(books,sources,{...remote,indexes},unifiedHistory(...states,state),metadata,row=>allowUnifiedRow(row,preference,state),{ordinaryProjection,snapshot:catalogSnapshot,aggregationTracker,externalTextCache,externalProjection}),indexError,sourceError,hideExternal:preference.showAdultWorks!==true};
 });
 async function refresh({pageMove=false,retainQuery=false}={}){if(bulk.busy)return;pendingInvalidation=false;bulk.reset();syncScopeTabs();const mine=++epoch,query=input.value.trim(),kind=filter.value,restore=pendingAnchor;let retain=retainQuery&&canRetainQuery();if(retain)suspendResults();else clearResults();if(!section.open){status.textContent='';return;}try{labelText(status,'검색 중…','Searching…');const loaded=await snapshot.get();if(mine!==epoch||!section.open)return;if(retain&&loaded!==renderedSnapshot){retain=false;clearResults();}const {index,indexError,sourceError,hideExternal}=loaded;let emptyResult=null;policyNote.hidden=!hideExternal;const box=main(),mode=activeView(),fileView=mode!=='shelf',pageSize=box?UNIFIED_PAGE_SIZE:PAGE;detail.update(index,kind,fileView);results.classList.toggle('standalone-unified-file-results',fileView);results.classList.toggle('library-shelf-grid',mode!=='files');results.dataset.unifiedView=mode;if(box)box.dataset.unifiedView=mode;const directFolder=fileView&&!query&&scope.value==='all'&&!Object.values(detail.filters).some(v=>v.length);const options={limit:pageSize,kind,browse:true,scope:scope.value,folder:detail.folder,details:detail.filters,sort:app.state.libraryShelfSort||undefined,randomSeed:app.state.libraryShelfRandomSeed,directFolder};const hasFolders=fileView&&renderUnifiedFolders(navigation,buildUnifiedFolders(index,kind),detail.folder,mode,key=>{jumpTarget=null;if(detail.selectFolder(key)&&box)box.scrollTop=0;},treeState,directFolder&&(kind==='all'||kind==='stored')?async(key,action,b)=>{if(folderBusy||bulk.busy||mine!==epoch)return;folderBusy=true;b.disabled=true;try{if(await mutateUnifiedFolder(app,key,action,{confirmDelete:(name,count)=>confirm(name+' · '+count+'\n'+tr('휴지통으로 이동','Move to trash'))})){detail.resetFolder();changed();}}catch(e){status.textContent=operationError(e);}finally{folderBusy=false;b.disabled=false;}}:null,mode==='files'&&directFolder?{results,paging}:null);const fetchPage=offset=>searchUnifiedIndex(index,query,{...options,offset});let found=fetchPage(offset),restoreView=false;filteredSelection=()=>!results.inert&&!sourceError&&!indexError&&mine===epoch&&section.open&&input.value.trim()===query&&filter.value===kind&&scope.value===options.scope?selectAllFiltered(index,query,options):null;if(box&&!fileView&&options.sort!=='recent'&&options.sort!=='random'){titleGroups=unifiedTitleGroups(index);syncLibraryTitleJump(app);}
 if(box&&restore){const target=unifiedAnchorOffset(index,restore,pageSize);if(target!==null){const start=Math.max(0,target-pageSize),rows=[];for(let at=start;at<Math.min(found.total,target+2*pageSize);at+=pageSize)rows.push(...fetchPage(at).rows);found={total:found.total,offset:start,rows};restoreView=true;}}offset=found.offset;lastTotal=found.total;const rangeStatus=(start,end)=>(found.total?`${found.total} · ${start+1}–${end}`:'0')+(indexError&&(kind==='all'||kind==='remote-all'||kind==='remote-index')?' · '+tr('원격 인덱스를 불러올 수 없습니다.','Remote indexes could not be loaded.'):'')+(sourceError&&['all','stored','linked','opfs'].includes(kind)?' · '+tr('연결 파일','Linked files')+' / OPFS · '+tr('연결 실패','Connection failed'):'');if(!found.total&&!hasFolders){const empty=document.createElement('div');empty.className='library-shelf-empty standalone-unified-empty';const title=document.createElement('strong');labelText(title,'표시할 작품이 없습니다.');empty.append(title);if(detail.active){const clear=button('전체 해제',undefined,()=>{detail.reset();offset=0;void refresh();});clear.className='library-shelf-retry-btn';empty.append(clear);}else if(!query&&scope.value==='all'&&(kind==='all'||kind==='ordinary'||kind==='stored')){const add=button('파일·폴더 가져오기','Import files & folders',()=>{section.closest('dialog[open]')?.close();app.standaloneImportFiles?.(undefined,add);});add.className='library-shelf-retry-btn standalone-empty-primary';empty.append(add);}else if(!query&&scope.value==='all'&&(kind==='linked'||kind==='opfs')){const manage=button('연결 서재 및 저장 공간','Connected library & storage',()=>app.standaloneOpenSources?.(manage));manage.className='library-shelf-retry-btn';empty.append(manage);}else if(!query&&scope.value==='all'&&!hideExternal&&(kind==='remote-all'||kind==='remote'||kind==='remote-index')){const browse=button('원격 서재 탐색','Browse remote library',()=>app.standaloneBrowseRemote?.(browse));browse.className='library-shelf-retry-btn';empty.append(browse);}if(retain)emptyResult=empty;else results.append(empty);}const current=()=>mine===epoch&&section.open;let reuse=retain&&!favoriteBusy?cardPool.stage(results.querySelectorAll('[data-unified-id]')):null;const make=row=>{const progress=row.readingId?Math.round(getProgressRatioForState(app.state,{id:row.readingId})*100):0;
 const adult=row.kind==='ordinary'?novelIsAdult(row):row.externalMetadata?.rating==='adult'||novelIsAdult({tags:row.tags||[]});
 const read=()=>{if(!current())return;checkpointNavigation();return openRow(app,row).catch(e=>{status.textContent=operationError(e,row.kind==='remote'?'remote':'local',row.provider);snapshot.invalidate();});};
 const favorite=row.readingId?async b=>{if(favoriteBusy||!current())return;favoriteBusy=true;b.disabled=true;try{if(await setUnifiedFavorite(app,row,!row.favorite))changed();else labelText(status,'저장 실패');}catch(e){status.textContent=operationError(e);}finally{favoriteBusy=false;b.disabled=false;}}:null;
 const info=row.kind==='ordinary'||externalMetadataKey(row)?async()=>{if(!current())return;try{if(row.kind==='ordinary')await showLocalBookInfo(await resolveRow(app,row));else await showExternalBookInfo(row,{resolve:()=>resolveRow(app,row),changed});}catch(e){status.textContent=operationError(e);}}:null;
 const copy=row.kind==='remote'&&row.remote?.registered===true&&(row.remote.mode==='full'||row.remote.mode==='range'&&['dav-basic','dav-bearer','dropbox','box'].includes(row.provider)&&supportsRemoteDisk())?async b=>{if(!current())return;b.disabled=true;try{const resolved=await resolveRow(app,row);if(resolved.registered!==true)throw Error('Remote entry changed');if(confirm(row.title+'\n'+tr('일반 서재에 복사','Copy to local library')))app.standaloneCopyRemote(resolved);}catch(e){status.textContent=operationError(e);}finally{b.disabled=false;}}:row.kind==='linked'||row.kind==='opfs'?async b=>{if(!current())return;b.disabled=true;try{const resolved=await resolveRow(app,row);await copySavedToLibrary(app,resolved);}catch(e){status.textContent=operationError(e);}finally{b.disabled=false;}}:null;
 const remove=removalPolicy(row.kind)?async()=>{try{if(bulk.busy||!current())return;await resolveRow(app,row);if(!confirm(row.title+'\n'+(row.kind==='ordinary'?tr('휴지통으로 이동','Move to trash'):row.kind==='opfs'?tr('보관본 삭제','Delete stored copy'):tr('연결 기록 제거','Forget connection'))))return;await removeRow(row);changed();}catch(e){status.textContent=operationError(e);}}:null;
 const edit=action=>row.kind==='ordinary'?async()=>{if(bulk.busy||!current())return;try{if(await mutateUnifiedOrdinary(app,row,action))changed();}catch(e){status.textContent=operationError(e);}}:null;
 const storedCopy=row.hasStoredCopy?async()=>{if(bulk.busy||!current())return;try{checkpointNavigation();await openStoredCopy(app,row);}catch(e){status.textContent=operationError(e);snapshot.invalidate();}}:null;
 const actions={source:sourceLabel(row),read,favorite,info,copy,storedCopy,remove,rename:edit('rename'),move:edit('move'),adult,progress};actions.menu=opener=>openUnifiedActionSheet(app,row,actions,opener,current);if(fileView)return bulk.decorate(renderUnifiedFileRow(app,row,{...actions,mode}),row);
 const language=[document.documentElement.lang,document.documentElement.dataset.siteLanguagePref];
 const signature=JSON.stringify([language,actions.source,adult,progress,!!favorite]);
 return reuse?.take(row,signature,actions)||cardPool.create(row,signature,actions,(item,bound)=>bulk.decorate(renderUnifiedCard(item,bound),item));};const completed=retain?await renderUnifiedReplacement(found.rows,{current,make,commit:staged=>{if(snapshot.peek()!==loaded||document.hidden){epoch++;clearResults();if(!document.hidden)void refresh();else results.setAttribute('aria-busy','false');return;}covers.replace(staged,()=>{releaseRendered(true);for(const card of staged){card.removeAttribute('aria-posinset');card.removeAttribute('aria-setsize');}results.append(...(emptyResult?[emptyResult]:staged));reuse?.commit();reuse=null;});}}):await renderUnifiedBatches(found.rows,{current,make,append:batch=>{results.append(...batch);if(!document.hidden)covers.append(batch);}});if(!completed||!current())return;pendingAnchor=null;status.textContent=rangeStatus(offset,offset+found.rows.length);if(box&&found.total>pageSize){windowed=installUnifiedWindow({box,results,paging,status,total:found.total,offset,count:found.rows.length,fetchPage,make,covers,current,onRange:(start,end)=>{status.textContent=rangeStatus(start,end);},onError:e=>{status.textContent=operationError(e);}});}else{if(offset>0)paging.append(button('이전','Previous',()=>{if(!current())return;offset-=pageSize;void refresh({pageMove:true});}));if(offset+pageSize<found.total)paging.append(button('다음','Next',()=>{if(!current())return;offset+=pageSize;void refresh({pageMove:true});}));paging.hidden=!paging.childNodes.length;}if(restoreView){restoreUnifiedScroll(box,restore);windowed?.syncScroll();}app.state.libraryShuffleControl?.sync();if(jumpTarget!==null&&box){const target=[...results.querySelectorAll('[data-unified-id]')].find(el=>JSON.stringify([el.dataset.unifiedKind,el.dataset.unifiedId])===jumpTarget);jumpTarget=null;target?.querySelector('[data-unified-open]')?.focus({preventScroll:true});target?.scrollIntoView({block:'start',inline:'nearest'});windowed?.syncScroll();}else if(pageMove){status.focus({preventScroll:true});status.scrollIntoView({block:'start'});}renderedSnapshot=loaded;renderedQuery=query;renderedContext=queryContextSignature();renderedKind=kind;renderedSignature=navigationSignature();app.librarySmartShelves?.sync();checkpointNavigation();}catch(e){if(mine===epoch){clearResults();status.textContent=e.message;}}finally{if(mine===epoch)results.setAttribute('aria-busy','false');}}
 function changed(){if(bulk.busy)return;bulk.reset();jumpTarget=null;if(section.open&&windowed&&!results.inert&&!pendingAnchor)pendingAnchor=captureUnifiedScroll(section.closest('[data-standalone-main-shelf]'));if(!section.open)pendingAnchor=null;epoch++;snapshot.invalidate();clearTimeout(timer);offset=0;if(!pendingInvalidation){clearResults();detail.invalidate();}policyNote.hidden=true;pendingInvalidation=section.open;if(section.open)timer=setTimeout(()=>void refresh(),150);}
 app.standaloneInvalidateUnified=changed;
 app.standaloneUnifiedViewMode=()=>main()&&section.open?view:null;
 function switchView(next){next=unifiedViewMode(next);if(next===view)return;view=next;pendingAnchor=null;jumpTarget=null;offset=0;clearTimeout(timer);syncLibraryShelfChromeRuntime(app);if(main())main().scrollTop=0;void refresh();}
 app.standaloneSwitchUnifiedView=switchView;
 app.standaloneUnifiedTitleIndex=()=>titleGroups;
 app.standaloneJumpUnifiedTitle=async key=>{if(results.inert||activeView()!=='shelf'||app.state.libraryShelfSort!=='title'||!main())return false;const mine=epoch;const {index}=await snapshot.get();if(mine!==epoch||!main())return false;const group=titleGroups.find(g=>g.key===key),hit=queryMatches.get(index);if(!group||!hit)return false;const row=index[hit.matches[group.index]];if(!row)return false;pendingAnchor=null;jumpTarget=JSON.stringify([row.kind,row.id]);offset=Math.floor(group.index/UNIFIED_PAGE_SIZE)*UNIFIED_PAGE_SIZE;await refresh();return true;};
 app.standaloneReadSmartShelves=snapshotSmartShelves;
 app.standaloneWriteSmartShelves=writeSmartShelves;
 app.standaloneSmartShelfOverflow=smartShelfOverflow;
 app.standaloneSmartShelfStorageKey=SMART_LEDGER_KEY;
 app.standaloneNormalizeSmartShelf=normalizeUnifiedConditions;
 app.standaloneSmartShelfConditions=()=>normalizeUnifiedConditions({kind:filter.value,scope:scope.value,query:input.value,folder:detail.folder,details:detail.filters,sort:app.state.libraryShelfSort,view});
 app.standaloneCanonicalSmartShelf=navigationUnifiedConditions;
 const navigationSignature=()=>JSON.stringify([app.standaloneSmartShelfConditions(),app.state.libraryShelfRandomSeed||'']);
 const queryContextSignature=()=>{const {query,...conditions}=app.standaloneSmartShelfConditions();return JSON.stringify([conditions,app.state.libraryShelfRandomSeed||'']);};
 function checkpointNavigation(){if(!section.open||!main()||!remembersShelf())return;const conditions=app.standaloneSmartShelfConditions(),anchor=renderedSignature===navigationSignature()?captureUnifiedScroll(main()):pendingAnchor;return saveShelfNavigation({schema:1,conditions,anchor,randomSeed:app.state.libraryShelfRandomSeed||''});}
 function restoreNavigation(saved){if(!saved)return;const next=saved.conditions;filter.value=next.kind;app.standaloneSyncSource?.();scope.value=next.scope;input.value=next.query;detail.setConditions(next.folder,next.details);view=next.view;app.state.libraryShelfSort=next.sort;if(next.sort==='random')app.state.libraryShelfRandomSeed=saved.randomSeed;sortState=sortSignature();pendingAnchor=saved.anchor;jumpTarget=null;offset=0;}
 app.standaloneRemembersShelf=remembersShelf;app.standaloneToggleRememberShelf=()=>{const next=!remembersShelf();if(!setRememberShelf(next)){labelText(status,'저장 실패');return;}if(next&&!checkpointNavigation())labelText(status,'저장 실패');};

 app.standaloneApplySmartShelf=async item=>{if(!main()||!section.open)return false;const next=navigationUnifiedConditions(item),mine=epoch;if(!next){labelText(status,'현재 목록에서 해당 작품을 찾지 못했습니다.');return false;}try{const {index}=await snapshot.get();if(mine!==epoch||!main())return false;if(next.folder&&!buildUnifiedFolders(index,next.kind).has(next.folder)){labelText(status,'현재 목록에서 해당 작품을 찾지 못했습니다.');return false;}filter.value=next.kind;app.standaloneSyncSource?.();scope.value=next.scope;input.value=next.query;detail.setConditions(next.folder,next.details);view=next.view;app.state.libraryShelfSort=next.sort;app.state.libraryNavigationPersistedUi=null;persistLibraryUi(app.state);pendingAnchor=null;jumpTarget=null;offset=0;clearTimeout(timer);sortState=sortSignature();syncLibraryShelfChromeRuntime(app);main().scrollTop=0;await refresh();return true;}catch(error){if(mine===epoch)status.textContent=String(error.message||error);return false;}};
 app.standaloneUnifiedTotal=()=>lastTotal;
 app.standalonePreserveUnifiedView=change=>preserveUnifiedScroll(section.closest('[data-standalone-main-shelf]'),change);
 const sortSignature=()=>JSON.stringify([app.state.libraryShelfSort,app.state.libraryShelfRandomSeed]);let sortState=sortSignature();
 app.standaloneSortChanged=()=>{const next=sortSignature();if(next===sortState)return;sortState=next;jumpTarget=null;pendingAnchor=null;offset=0;epoch++;clearTimeout(timer);if(section.open)void refresh({retainQuery:true});};
 // Reconcile after native catalog load, not only the earlier store notification.
 app.standaloneCatalogRefreshed=changed;
 app.standaloneShowRecent=()=>{app.standaloneSelectSource?.('all');section.closest('dialog[open]')?.close();scope.value='recent';input.value='';detail.reset();offset=0;pendingAnchor=null;app.state.libraryShelfSort='recent';sortState=sortSignature();syncLibraryShelfChromeRuntime(app);clearTimeout(timer);void refresh();};
 app.standaloneSetUnifiedQuery=value=>{jumpTarget=null;pendingAnchor=null;input.value=String(value||'');offset=0;epoch++;clearTimeout(timer);if(section.open)void refresh();};
 // Revoke old actions synchronously even when retaining the visual layout.
 input.addEventListener('input',()=>{if(bulk.busy||unchangedQuery())return;pendingInvalidation=false;bulk.reset();jumpTarget=null;pendingAnchor=null;offset=0;epoch++;clearTimeout(timer);if(canRetainQuery())suspendResults();else clearResults();if(!section.open)return;labelText(status,'검색 중…','Searching…');timer=setTimeout(()=>void refresh({retainQuery:true}),150);});function changeSource(){treeState.expanded.clear();treeState.page=0;jumpTarget=null;pendingAnchor=null;detail.resetFolder();offset=0;clearTimeout(timer);void refresh();}
 scope.addEventListener('change',()=>{jumpTarget=null;pendingAnchor=null;offset=0;clearTimeout(timer);void refresh({retainQuery:true});});
 section.addEventListener('toggle',()=>{if(section.open){unsubscribe??=subscribeLocalLibraryChanges(changed);void refresh();}else{unsubscribe?.();unsubscribe=undefined;ordinaryProjection.clear();aggregationTracker.clear();externalTextCache.clear();externalProjection.clear();clearRemoteIndexCache();changed();clearResults();status.textContent='';}});
 window.addEventListener(EXTERNAL_METADATA_CHANGE,changed);window.addEventListener(REMOTE_INDEX_CHANGE,()=>{clearRemoteIndexCache();changed();});window.addEventListener('munloom-adult-display-change',()=>{clearRemoteIndexCache();changed();});window.addEventListener('munloom-source-change',changed);window.addEventListener('munloom-profile-change',()=>{clearRemoteIndexCache();changed();});window.addEventListener('storage',changed);
 // Focus can move from a reader iframe or OAuth popup to a shelf button
 // during pointerdown. Do not tear down the live cards on that focus event.
 // Explicit catalog/profile/metadata changes and actual visibility returns
 // still invalidate the projection; resolveRow revalidates each opened item.
 document.addEventListener('visibilitychange',()=>{if(document.hidden){checkpointNavigation();covers.clear();clearRemoteIndexCache();}else if(section.open)changed();});
 window.addEventListener('pageshow',event=>{if(event.persisted)changed();});
 window.addEventListener('pagehide',event=>{checkpointNavigation();epoch++;clearTimeout(timer);covers.clear();clearRemoteIndexCache();if(!event.persisted){unsubscribe?.();unsubscribe=undefined;ordinaryProjection.clear();aggregationTracker.clear();externalTextCache.clear();externalProjection.clear();snapshot.invalidate();detail.invalidate();clearTimeout(timer);clearResults();}});
 const note=document.createElement('p');labelText(note,'등록 작품과 최근 원격 작품을 검색합니다. 원격 폴더 전체는 검색하지 않습니다.','Search registered books and recent remote books, not all remote folders.');const indexNote=document.createElement('p');labelText(indexNote,'저장된 원격 인덱스도 검색합니다. 작품을 열려면 연결 및 경로 확인이 필요합니다.','Saved remote indexes are also searched. Opening a book requires reconnecting and checking its path.');detail.body.append(note,indexNote);const toolbar=createUnifiedToolbar({scope,scopeTabs,detail:detail.trigger,status,refresh:changed});toolbar.append(detail.chips);section.append(summary,input,toolbar,policyNote,bulk.bar,navigation,results,paging);panel.append(section);syncScopeTabs();
 return {section,input,filter,scope,toolbar,resetDetails:detail.reset,refresh:changed,changeSource,prepareView:mode=>{view=unifiedViewMode(mode);},readNavigation:readShelfNavigation,restoreNavigation,clearNavigation:clearShelfNavigation};
}
