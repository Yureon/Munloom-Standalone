import {updateLocalReadingData} from './library-store.mjs';
import {actionToast} from '../features/ui/notifications.mjs';
import {persistBookData,normalizeUserTagList,normalizeNovelUserTags} from '../state/app-state.mjs';
const copy=value=>JSON.parse(JSON.stringify(value??null));
export function localBookSnapshot(state){return{favorites:[...state.favorites],bookmarks:copy(state.bookmarks),recents:copy(state.recents),userTags:copy(state.userTags),novelUserTags:copy(state.novelUserTags)};}
export function mergeLocalBookEdit(current={},before={},after={},fields=[],recentChanges){
 const next={...current};
 for(const field of fields){
  const old=before[field],value=after[field];
  if(field==='favorites'||field==='userTags'){const previous=new Set(old||[]),desired=new Set(value||[]),merged=new Set(current[field]||[]);for(const id of previous)if(!desired.has(id))merged.delete(id);for(const id of desired)if(!previous.has(id))merged.add(id);next[field]=[...merged];}
  else if(field==='bookmarks'){const previous=new Map((old||[]).map(item=>[item.id,item])),desired=new Map((value||[]).map(item=>[item.id,item])),merged=new Map((current[field]||[]).map(item=>[item.id,item]));for(const id of previous.keys())if(!desired.has(id))merged.delete(id);for(const[id,item]of desired)if(JSON.stringify(previous.get(id))!==JSON.stringify(item))merged.set(id,item);next[field]=[...merged.values()];}
  else if(field==='novelUserTags'){
   const merged={...current[field]};
   for(const id of new Set([...Object.keys(old||{}),...Object.keys(value||{})])){
    if(['__proto__','prototype','constructor'].includes(id)||JSON.stringify(old?.[id])===JSON.stringify(value?.[id]))continue;
    const previous=new Set(old?.[id]||[]),desired=new Set(value?.[id]||[]),tags=new Set(merged[id]||[]);
    for(const tag of previous)if(!desired.has(tag))tags.delete(tag);
    for(const tag of desired)if(!previous.has(tag))tags.add(tag);
    if(tags.size)merged[id]=[...tags];else delete merged[id];
   }next[field]=merged;
  }
  else if(field==='recents'&&!recentChanges){
   const key=item=>JSON.stringify([item.novelId,item.episodeId||'']),previous=new Map((old||[]).map(item=>[key(item),item])),desired=new Map((value||[]).map(item=>[key(item),item])),merged=new Map((current.recents||[]).map(item=>[key(item),item]));
   for(const id of previous.keys())if(!desired.has(id))merged.delete(id);
   for(const[id,item]of desired)if(JSON.stringify(previous.get(id))!==JSON.stringify(item)&&(!merged.has(id)||Number(item.ts)>=Number(merged.get(id).ts)))merged.set(id,item);
   next.recents=[...merged.values()].sort((a,b)=>Number(b.ts)-Number(a.ts)).slice(0,200);
  }
 }
 if(recentChanges){
  const removed=new Set(recentChanges.removeNovelIds||[]),key=item=>JSON.stringify([item.novelId,item.episodeId||'']),items=new Set((recentChanges.removeItems||[]).map(key));
  let recent=(current.recents||[]).filter(item=>!removed.has(item.novelId)&&!items.has(key(item)));
  for(const item of recentChanges.upsert||[]){const matches=saved=>saved.novelId===item.novelId&&(!item.episodeId||saved.episodeId===item.episodeId);if(recent.some(saved=>matches(saved)&&Number(saved.ts)>Number(item.ts)))continue;recent=[item,...recent.filter(saved=>!matches(saved))];}
  next.recents=recent.sort((a,b)=>Number(b.ts)-Number(a.ts)).slice(0,200);
 }
 return next;
}
const JOURNAL_PREFIX='txt-reader.local-book-edit.v1:';
let lastEditTime=0;
const fieldNames=['favorites','bookmarks','recents','userTags','novelUserTags'];
// Recent operations are an explicit delta even when callers pass fields: [].
// Also normalize old journals during replay, so their projection is repaired.
function editFields(fields,recentChanges){return [...new Set([...fields,...(recentChanges?['recents']:[])])].filter(field=>fieldNames.includes(field));}
function snapshotFields(state,fields){return Object.fromEntries(fields.map(field=>[field,field==='favorites'?[...state.favorites]:copy(state[field])]));}
// Keep journal entries proportional to the changed items, not the full field.
// The merge routine already treats before/after as a delta; old full-snapshot
// journals remain readable and use exactly the same merge semantics.
export function compactLocalBookEdit(before,snapshot,fields,recentChanges){
 const old={},next={};
 for(const field of fields){
  const a=before[field],b=snapshot[field];
  if(field==='favorites'||field==='userTags'){
   const previous=new Set(a||[]),desired=new Set(b||[]);
   old[field]=[...previous].filter(id=>!desired.has(id));next[field]=[...desired].filter(id=>!previous.has(id));
  }else if(field==='novelUserTags'){
   old[field]={};next[field]={};
   for(const id of new Set([...Object.keys(a||{}),...Object.keys(b||{})])){
    if(['__proto__','prototype','constructor'].includes(id)||JSON.stringify(a?.[id])===JSON.stringify(b?.[id]))continue;
    if(a?.[id]!==undefined)old[field][id]=a[id];if(b?.[id]!==undefined)next[field][id]=b[id];
   }
  }else if(field==='recents'&&recentChanges){old[field]=[];next[field]=[];}
  else{
   const key=field==='bookmarks'?item=>item.id:item=>JSON.stringify([item.novelId,item.episodeId||'']);
   const previous=new Map((a||[]).map(item=>[key(item),item])),desired=new Map((b||[]).map(item=>[key(item),item]));
   old[field]=[];next[field]=[];
   for(const [id,item] of previous)if(!desired.has(id)||JSON.stringify(item)!==JSON.stringify(desired.get(id)))old[field].push(item);
   for(const [id,item] of desired)if(!previous.has(id)||JSON.stringify(item)!==JSON.stringify(previous.get(id)))next[field].push(item);
  }
 }
 return {before:old,snapshot:next};
}
function writeJournal(edit){try{localStorage.setItem(JOURNAL_PREFIX+edit.id,JSON.stringify(edit));return true;}catch{return false;}}
function clearJournal(id){try{localStorage.removeItem(JOURNAL_PREFIX+id);}catch{}}
export function readLocalBookEditJournal(storage=globalThis.localStorage){
 const edits=[];try{for(let i=0;i<storage.length;i++){
  const key=storage.key(i);if(!key?.startsWith(JOURNAL_PREFIX))continue;
  try{const edit=JSON.parse(storage.getItem(key));if(edit?.id===key.slice(JOURNAL_PREFIX.length)&&Array.isArray(edit.fields)&&edit.fields.every(field=>fieldNames.includes(field))&&edit.before&&edit.snapshot)edits.push(edit);}catch{}
 }}catch{}
 return edits.sort((a,b)=>a.createdAt-b.createdAt||a.id.localeCompare(b.id));
}
export async function recoverLocalBookEdits(app){
 const edits=readLocalBookEditJournal();if(!edits.length)return;
 const pending=app.localPendingBookEdits??=[];
 for(const edit of edits)if(!pending.some(item=>item.id===edit.id))pending.push({...edit,recovered:true});
 return flushLocalBookEdits(app);
}
export function persistLocalBookEdit(app,fields,recentChanges,bookmarkDelta=null,favoriteDelta=null){
 fields=editFields(fields,recentChanges);
 const directBookmark=fields.length===1&&fields[0]==='bookmarks'&&bookmarkDelta&&Array.isArray(bookmarkDelta.before)&&Array.isArray(bookmarkDelta.after);
 const directFavorite=fields.length===1&&fields[0]==='favorites'&&favoriteDelta&&Array.isArray(favoriteDelta.before)&&Array.isArray(favoriteDelta.after);
 const snapshotFieldsOnly=fields.filter(field=>(field!=='recents'||!recentChanges)&&(field!=='bookmarks'||!directBookmark)&&(field!=='favorites'||!directFavorite));
 const snapshot=snapshotFields(app.state,snapshotFieldsOnly),baseline=app.state.localBookDataBaseline||localBookSnapshot(app.state),before=Object.fromEntries(snapshotFieldsOnly.map(field=>[field,baseline[field]]));
 // Direct recent changes need no complete pre/post list in the journal.
 // Advance the baseline via the same operation, not a copy of the UI list.
 const delta=recentChanges?copy(recentChanges):null;
 app.state.localBookDataBaseline={...baseline,...snapshot,...(delta?{recents:mergeLocalBookEdit(baseline,{},{},[],delta).recents}:{})};
 const compact=directBookmark?{before:{bookmarks:copy(bookmarkDelta.before)},snapshot:{bookmarks:copy(bookmarkDelta.after)}}:directFavorite?{before:{favorites:copy(favoriteDelta.before)},snapshot:{favorites:copy(favoriteDelta.after)}}:compactLocalBookEdit(before,snapshot,fields,delta);
 if(directBookmark)app.state.localBookDataBaseline.bookmarks=mergeLocalBookEdit(baseline,compact.before,compact.snapshot,['bookmarks']).bookmarks;
 if(directFavorite)app.state.localBookDataBaseline.favorites=mergeLocalBookEdit(baseline,compact.before,compact.snapshot,['favorites']).favorites;
 const edit={id:globalThis.crypto.randomUUID(),createdAt:lastEditTime=Math.max(Date.now(),lastEditTime+1),...compact,fields,recentChanges:delta};
 edit.journalSaved=writeJournal(edit);
 // Preserve the old compatibility cache only as a best-effort fallback
 // when the durable journal cannot be written. Normally commit writes it once.
 if(!edit.journalSaved){try{persistBookData(app.state,fields);}catch{}}
 (app.localPendingBookEdits??=[]).push(edit);
 return flushLocalBookEdits(app);
}

function flushLocalBookEdits(app){
 const revision=app.localBookDataRevision=(app.localBookDataRevision||0)+1;
 const lastEdit=app.localPendingBookEdits.at(-1);
 const work=(app.localBookDataWrite||Promise.resolve()).catch(()=>{}).then(async()=>{
  const pending=app.localPendingBookEdits;
  const batch=pending.slice(0,pending.indexOf(lastEdit)+1);
  if(!batch.length)return {synced:true,localOnly:true};
  let saved;
  const fields=[...new Set(batch.flatMap(edit=>editFields(edit.fields,edit.recentChanges)))];if(fields.includes('userTags')&&!fields.includes('novelUserTags'))fields.push('novelUserTags');const uiBefore=snapshotFields(app.state,fields);
  try{
   saved=await updateLocalReadingData(current=>{
    let shared=current.shared||{};
    const applied=new Set(Array.isArray(current.localBookEditApplied)?current.localBookEditApplied:[]);
    for(const {id,before,snapshot,fields,recentChanges,recovered} of batch){
     if(id&&applied.has(id))continue;
     if(recovered){try{if(localStorage.getItem(JOURNAL_PREFIX+id)===null)continue;}catch{}}
     if(id)applied.add(id);
     shared=mergeLocalBookEdit(shared,before,snapshot,fields,recentChanges);
     if(fields.includes('userTags')||fields.includes('novelUserTags')){
      shared.userTags=normalizeUserTagList(shared.userTags);
      shared.novelUserTags=normalizeNovelUserTags(shared.novelUserTags,shared.userTags);
     }
    }
    const ids=[...applied];
    const keep=ids.filter((id,index)=>{if(index>=ids.length-4096)return true;try{return localStorage.getItem(JOURNAL_PREFIX+id)!==null;}catch{return true;}});
    return {...current,shared,localBookEditApplied:keep};
   },fields);
  }catch(error){
   if(!app.localBookSaveNotice&&globalThis.document){
    app.localBookSaveNotice=actionToast(app,'error','로컬 읽기 기록 저장 실패',
     batch.every(edit=>edit.journalSaved||edit.recovered)?'변경 사항을 임시 저장했습니다. 다시 저장하거나 재접속하면 복구를 시도합니다.':'일부 변경을 임시 저장하지 못했습니다. 탭을 닫지 말고 다시 저장하세요.',{
      timeout:0,
      actions:[{label:'다시 저장',closeOnSuccess:false,onAction:()=>flushLocalBookEdits(app)}]
     });
   }
   return {synced:false,localOnly:true,reason:'local-write-pending',error};
  }
  for(const edit of batch)if(edit.id)clearJournal(edit.id);
  pending.splice(0,batch.length);
  if(!pending.length){app.localBookSaveNotice?.close();app.localBookSaveNotice=null;}
  if(revision===app.localBookDataRevision&&!pending.length){
   const updated=[];
   // Ignore newer changes made in the UI while the transaction was in flight.
   for(const field of fields){
    if(saved.shared[field]===undefined||JSON.stringify(field==='favorites'?[...app.state.favorites]:app.state[field])!==JSON.stringify(uiBefore[field]))continue;
    const value=copy(saved.shared[field]);
    app.state[field]=field==='favorites'?new Set(value||[]):value;
    app.state.localBookDataBaseline[field]=copy(value);updated.push(field);
   }
   if(updated.length)persistBookData(app.state,updated);
  }
  // The canonical edit has committed. Updating the old shelf projection or
  // refreshing the view must not replay edits already applied to IndexedDB.
  const shelfChanged=fields.some(field=>field!=='bookmarks');
  if(app.isLibraryProfile&&shelfChanged&&!pending.length&&!batch.every(edit=>edit.recovered)){app.state.libraryShelfFacetsLoaded=false;await app.library?.load?.({source:'local-book-data',preserveScroll:true,resetScroll:false}).catch(()=>{});}
  return {synced:true,localOnly:true};
 });
 app.localBookDataWrite=work;
 return work.finally(()=>{if(app.localBookDataWrite===work)app.localBookDataWrite=null;});
}
