import {novelIsAdult} from '../core/adult-content.mjs';
const collator=new Intl.Collator('ko',{numeric:true,sensitivity:'base'});
export const folderPath=value=>String(value||'').split(/\s*>\s*|[\\/]/).map(v=>v.trim()).filter(v=>v&&v!=='.'&&v!=='..').join('/');
const values=(p,name)=>p.getAll(name).map(v=>v.toLocaleLowerCase());
const inside=(path,parent)=>!parent||path===parent||path.startsWith(parent+'/');
const adultKey=value=>novelIsAdult({tags:[value]})?'19세':String(value).normalize('NFKC').replace(/^#+/,'').trim().replace(/\s+/g,' ').toLocaleLowerCase('ko-KR');
export function localCatalogBook(book){return {...book,categoryPath:folderPath(book.folderPath).split('/').join(' > '),episodeCount:1,episodesLoaded:true,episodes:[],progressAliases:[book.id],variantMemberIds:[book.id],coverUrl:'',metadata:book.hasLocalMetadata?book.metadata||{}:null,publicationStatus:book.publicationStatus||'',hasIllustrations:Number(book.illustrationCount)>0};}
const normalizedHeaders=new WeakMap();
function normalizedHeader(book){
 const fields=[book.title,book.fileName,book.author,book.folderPath,book.publicationStatus,...(book.tags||[]),...(book.genres||[])];
 const tagCount=(book.tags||[]).length;
 const cached=normalizedHeaders.get(book);if(cached?.tagCount===tagCount&&cached.fields.length===fields.length&&fields.every((value,i)=>Object.is(value,cached.fields[i])))return cached;
 const value={fields,tagCount,tags:[...(book.tags||[]),...(book.genres||[])].map(v=>String(v).toLocaleLowerCase()),search:fields.slice(0,4).join(' ').toLocaleLowerCase(),folder:folderPath(book.folderPath).toLocaleLowerCase(),status:String(book.publicationStatus||'').toLocaleLowerCase(),author:String(book.author||'').toLocaleLowerCase()};
 normalizedHeaders.set(book,value);return value;
}
function localCatalogQuery(params,state,{showAdultWorks=true,adultTags=['19세'],skipSort=false}={}){
 const q=String(params.get('q')||'').trim().toLocaleLowerCase(),scope=params.get('scope')||'all';
 const sort=params.get('sort')||(scope==='recent'?'recent':'title');
 const favorites=scope==='favorites'?(state.favorites instanceof Set?state.favorites:new Set(state.favorites||[])):null,recent=new Map();
 for(const item of (scope==='recent'||sort==='recent')?state.recents||[]:[])recent.set(item.novelId,Math.max(recent.get(item.novelId)||0,Number(item.ts||item.updatedAt)||0));
 const adultSet=showAdultWorks?null:new Set(adultTags.map(adultKey));
 const filters=Object.fromEntries(['tag','status','author','category','metadataStatus','excludeTag','excludeStatus','folder','excludeFolder'].map(name=>[name,values(params,name)]));
 filters.folder=filters.folder.map(folderPath);filters.excludeFolder=filters.excludeFolder.map(folderPath);
 const matches=book=>{
  if(book.localDeletedAt||book.localHiddenAt)return false;
  if(scope==='favorites'&&!favorites.has(book.id)||scope==='recent'&&!recent.has(book.id))return false;
  const header=normalizedHeader(book),tags=[...header.tags,...(state.novelUserTags?.[book.id]||[]).map(v=>String(v).toLocaleLowerCase())];
  if(adultSet&&tags.some(tag=>adultSet.has(adultKey(tag))))return false;
  if(q&&!(header.search+(tags.length?' '+tags.join(' '):'')).includes(q))return false;
  const {folder,status}=header;
  for(const[name,list]of [['tag',tags],['status',[status]],['author',[header.author]],['category',[folder.split('/').at(-1)||'']],['metadataStatus',[book.hasLocalMetadata?'applied':'missing']]]){const choices=filters[name];if(choices.length&&!choices.some(v=>list.includes(v)))return false;}
  if(filters.excludeTag.some(v=>tags.includes(v))||filters.excludeStatus.includes(status))return false;
  if(filters.folder.length&&!filters.folder.some(v=>inside(folder,v)))return false;
  if(filters.excludeFolder.some(v=>inside(folder,v)))return false;
  return true;
 };
 const seed=params.get('randomSeed')||'local';
 // Reuse a book's seeded hash only within this sort. A new query/seed gets a
 // fresh cache, so edits and shuffle requests cannot reuse stale ordering.
 const hashes=sort==='random'?new Map():null;
 const hash=id=>{if(hashes.has(id))return hashes.get(id);let n=2166136261;for(const c of seed+id)n=Math.imul(n^c.charCodeAt(0),16777619);const value=n>>>0;hashes.set(id,value);return value;};
 const compare=(a,b)=>(sort==='recent'?Number(recent.get(b.id)||b.addedAt)-Number(recent.get(a.id)||a.addedAt):sort==='random'?hash(a.id)-hash(b.id):0)||collator.compare(a.title,b.title)||a.id.localeCompare(b.id);
 return {matches,compare,skipSort};
}
export function filterLocalCatalog(books,params,state,options){
 const query=localCatalogQuery(params,state,options),result=books.filter(query.matches);
 if(!query.skipSort)result.sort(query.compare);
 return result;
}
// A single bounded selection per consumer. Only committed header snapshots may
// use identity reuse. Query/state keys include mutable user-data contents, not
// their object identity. Paging parameters do not affect selection.
const selectionParams=['q','scope','tag','status','author','category','metadataStatus','excludeTag','excludeStatus','folder','excludeFolder','sort','randomSeed'];
const catalogIdSets=new WeakMap();
function scopedTags(rows,state,enabled){
 const result=new Map();if(!enabled)return result;
 let ids=catalogIdSets.get(rows);
 if(!ids){ids=new Set(rows.filter(book=>!book.localDeletedAt&&!book.localHiddenAt).map(book=>book.id));catalogIdSets.set(rows,ids);}
 // Inputs may be mutated in place or come from another tab. Copy the values
 // and compare them exactly; never trust object identity as a revision.
 for(const [id,tags] of Object.entries(state.novelUserTags||{}))if(ids.has(id)&&tags?.length)result.set(id,Array.from(tags));
 return result;
}
function changedTags(previous,next){
 const changed=new Set();
 for(const [id,tags] of previous||[]){const now=next.get(id);if(!now||tags.length!==now.length||tags.some((v,i)=>!Object.is(v,now[i])))changed.add(id);}
 for(const id of next.keys())if(!previous?.has(id))changed.add(id);
 return changed;
}
function queryTags(rows,params,state,options){return scopedTags(rows,state,options.includeFacetTags||options.showAdultWorks===false||!!params.get('q')||params.has('tag')||params.has('excludeTag'));}
function selectionKey(rows,params,state,options,selectionOnly=false){
 const scope=params.get('scope')||'all',sort=params.get('sort')||(scope==='recent'?'recent':'title');
 return JSON.stringify([selectionParams.map(key=>params.getAll(key)),(!selectionOnly||scope==='favorites')?[...(state.favorites||[])]:null,(!selectionOnly||scope==='recent'||sort==='recent')?(state.recents||[]).map(item=>[item.novelId,item.ts,item.updatedAt]):null,options.showAdultWorks??true,options.adultTags??['19세'],!!options.skipSort,!!options.includeFacetTags]);
}
export function createLocalCatalogSelection(){
 let cached=null,delta=null;
 const diagnostics={hits:0,full:0,delta:0,tested:0};
 function select(snapshot,params,state,options={}){
  const rows=snapshot.rows,key=selectionKey(rows,params,state,options,true),tags=queryTags(rows,params,state,options),tagChanges=changedTags(cached?.tags,tags);
  if(cached?.rows===rows&&cached.key===key&&!tagChanges.size){diagnostics.hits++;return cached.result;}
  const query=localCatalogQuery(params,state,options);
  let result;delta=null;
  // Delta provenance uses weak identity, never a guessed revision or timestamp.
  if(!query.skipSort&&cached?.key===key&&(cached.rows===rows||(snapshot.deltaFrom?.deref()===cached.rows&&Array.isArray(snapshot.changedIds)))){
   const changed=new Set([...tagChanges,...(cached.rows===rows?[]:snapshot.changedIds)]),updates=[];
   for(const book of rows)if(changed.has(book.id)){diagnostics.tested++;if(query.matches(book))updates.push(book);}
   updates.sort(query.compare);
   result=[];let i=0;const removed=[];
   for(const book of cached.result){if(changed.has(book.id)){removed.push(book);continue;}while(i<updates.length&&query.compare(updates[i],book)<0)result.push(updates[i++]);result.push(book);}
   while(i<updates.length)result.push(updates[i++]);
   delta={previous:new WeakRef(cached.result),removed,added:updates,previousTags:cached.tags};
   diagnostics.delta++;
  }else{
   diagnostics.full++;diagnostics.tested+=rows.length;result=rows.filter(query.matches);if(!query.skipSort)result.sort(query.compare);
  }
  cached={rows,key,result,tags};return result;
 }
 return {select,deltaFor(result){return cached?.result===result?delta:null;},clear(){cached=null;delta=null;},diagnostics(){return {...diagnostics};}};
}
// Scope totals retain only numbers and a weak predecessor; no duplicate
// per-book index. Evaluate the changed contributions only on a proven delta.
export function createLocalScopeCounts(){
 let cached=null;
 const params=new URLSearchParams(),diagnostics={full:0,delta:0,hits:0,tested:0};
 return {clear(){cached=null;},diagnostics(){return {...diagnostics};},get(rows,state,options={},snapshot=null){
  const key=selectionKey(rows,params,state,options),old=cached?.rows?.deref(),tags=queryTags(rows,params,state,options),tagChanges=changedTags(cached?.tags,tags);
  if(old===rows&&cached.key===key&&!tagChanges.size){diagnostics.hits++;return {...cached.counts};}
  const favorites=new Set(state.favorites||[]),recent=new Set((state.recents||[]).map(item=>item.novelId));
  const {matches}=localCatalogQuery(params,state,{...options,skipSort:true});
  const counts={all:0,favorites:0,recent:0};
  const apply=(book,sign,test=matches)=>{diagnostics.tested++;if(test(book)){counts.all+=sign;if(favorites.has(book.id))counts.favorites+=sign;if(recent.has(book.id))counts.recent+=sign;}};
  if(old&&cached.key===key&&(old===rows||(snapshot?.rows===rows&&snapshot.deltaFrom?.deref()===old&&Array.isArray(snapshot.changedIds)))){
   Object.assign(counts,cached.counts);const ids=new Set([...tagChanges,...(old===rows?[]:snapshot.changedIds)]);
   const oldMatches=localCatalogQuery(params,{...state,novelUserTags:Object.fromEntries(cached.tags)},{...options,skipSort:true}).matches;
   for(const book of old)if(ids.has(book.id))apply(book,-1,oldMatches);
   for(const book of rows)if(ids.has(book.id))apply(book,1);
   diagnostics.delta++;
  }else{for(const book of rows)apply(book,1);diagnostics.full++;}
  cached=typeof WeakRef==='function'?{rows:new WeakRef(rows),key,counts,tags}:null;return {...counts};
 }};
}
const facetSources={publicationStatuses:b=>[b.publicationStatus],authors:b=>[b.author],categories:b=>[folderPath(b.folderPath).split('/').at(-1)],tags:(b,s)=>[...(b.tags||[]),...(b.genres||[]),...(s.novelUserTags?.[b.id]||[])],folders:b=>{const p=folderPath(b.folderPath).split('/').filter(Boolean);return p.map((_,i)=>p.slice(0,i+1).join('/'));},metadataStatuses:b=>[b.hasLocalMetadata?'applied':'missing']};
const newFacetMaps=()=>Object.fromEntries(Object.keys(facetSources).map(key=>[key,new Map()]));
function addFacetBook(maps,book,state,sign){
 for(const [key,source] of Object.entries(facetSources))for(const value of new Set(source(book,state).filter(Boolean))){const map=maps[key],count=(map.get(value)||0)+sign;if(count)map.set(value,count);else map.delete(value);}
}
function materializeFacets(maps,total){return {...Object.fromEntries(Object.entries(maps).map(([key,map])=>[key,[...map].sort((a,b)=>collator.compare(a[0],b[0])).map(([value,count])=>({value,count}))])),groupKinds:[{value:'single',count:total}],metadataProviderIds:[]};}
// Preserve tie ordering of collator-equal distinct labels, as in the original
// stable sort. A changed result with such labels uses the full rebuild path.
function ambiguousFacetOrder(maps){for(const map of Object.values(maps)){const keys=[...map.keys()].sort(collator.compare);for(let i=1;i<keys.length;i++)if(collator.compare(keys[i-1],keys[i])===0)return true;}return false;}
export function localFacets(books,state){const maps=newFacetMaps();for(const book of books)addFacetBook(maps,book,state,1);return materializeFacets(maps,books.length);}
export function createLocalFacetSelection(){
 const selection=createLocalCatalogSelection(),diagnostics={full:0,delta:0,hits:0,contributions:0};let cached=null;
 return {clear(){selection.clear();cached=null;},diagnostics(){return {...diagnostics};},get(snapshot,params,state,options={}){
  const books=selection.select(snapshot,params,state,{...options,includeFacetTags:true});
  if(cached?.books===books){diagnostics.hits++;return {books,facets:cached.facets};}
  const delta=selection.deltaFor(books);let maps;
  if(cached&&delta?.previous.deref()===cached.books&&!cached.ambiguous){
   maps=cached.maps;
   const oldState={...state,novelUserTags:Object.fromEntries(delta.previousTags)};
   for(const book of delta.removed){addFacetBook(maps,book,oldState,-1);diagnostics.contributions++;}
   for(const book of delta.added){addFacetBook(maps,book,state,1);diagnostics.contributions++;}
   if(ambiguousFacetOrder(maps))maps=null;else diagnostics.delta++;
  }
  if(!maps){maps=newFacetMaps();for(const book of books)addFacetBook(maps,book,state,1);diagnostics.full++;diagnostics.contributions+=books.length;}
  const facets=materializeFacets(maps,books.length);cached={books,maps,facets,ambiguous:ambiguousFacetOrder(maps)};return {books,facets};
 }};
}
