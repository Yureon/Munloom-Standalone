import {getStorageScope,loadLocal} from '../../core/storage.mjs';
import {readPendingRecord,writePendingRecord,listPendingRecordKeys,removePendingRecord} from '../../core/pending-storage.mjs';
import {captureSyncContext,abortedSyncResult} from './sync-context.mjs';
const PREFIX='bookChangesPending.v1136.',baselines=new WeakMap(),flushes=new WeakMap();
const copy=value=>JSON.parse(JSON.stringify(value));
const key=item=>JSON.stringify([item.novelId,item.id]);
function snapshot(state){return{favorites:Array.from(state.favorites||[]),bookmarks:copy(state.bookmarks||[])};}
export function rememberBookDataBaseline(state){baselines.set(state,{scope:getStorageScope(),...snapshot(state)});}
export function pendingBookBatches(){return listPendingRecordKeys(PREFIX).map(name=>({name,...readPendingRecord(name)})).filter(row=>row.batch?.operations?.length).sort((a,b)=>(a.batch.order||a.updatedAt*1000)-(b.batch.order||b.updatedAt*1000)||a.name.localeCompare(b.name));}
export function nextPendingBookChanges(){return pendingBookBatches()[0]?.batch||null;}
export function stageBookDataChanges(state,fields=['bookmarks'],values={}, { removeFavoriteIds = [] } = {}){
  let before=baselines.get(state);
  if(!before||before.scope!==getStorageScope())before={favorites:copy(state.shared?.favorites||loadLocal('favorites',[])),bookmarks:copy(state.shared?.bookmarks||loadLocal('bookmarks',[]))};
  const after=snapshot(state),operations=[];
  for(const field of ['favorites','bookmarks']){
    if(!fields.includes(field))continue;
    if(Array.isArray(values[field]))after[field]=copy(values[field]);
    if(field==='favorites'){
      const old=new Set(before.favorites),now=new Set(after.favorites);
      for(const id of new Set([...old,...removeFavoriteIds]))if(!now.has(id))operations.push({kind:'favorite',novelId:id,value:false});
      for(const id of now)if(!old.has(id))operations.push({kind:'favorite',novelId:id,value:true});
    }else{
      const old=new Map(before.bookmarks.map(item=>[key(item),item])),now=new Map(after.bookmarks.map(item=>[key(item),item]));
      for(const [k,item]of old)if(!now.has(k))operations.push({kind:'bookmark',novelId:item.novelId,bookmarkId:item.id,value:null});
      for(const [k,item]of now)if(JSON.stringify(old.get(k))!==JSON.stringify(item))operations.push({kind:'bookmark',novelId:item.novelId,bookmarkId:item.id,value:item});
    }
  }
  // Immutable batches have independent keys: simultaneous tabs cannot replace
  // each other's outbox. Each fits comfortably below the API's 256 KiB limit.
  let batch=[];const groups=[];
  for(const op of operations){if(batch.length&&(batch.length>=100||JSON.stringify([...batch,op]).length>24000)){groups.push(batch);batch=[];}batch.push(op);}if(batch.length)groups.push(batch);
  const pending=pendingBookBatches();if(pending.length+groups.length>256)throw new Error('저장 대기 항목이 많습니다. 서버 연결 후 다시 시도하세요.');
  let order=Math.max(Date.now()*1000,...pending.map(row=>(row.batch.order||row.updatedAt*1000)+1));
  for(const operations of groups){const id=globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`;writePendingRecord(PREFIX+id,{batch:{id,order:order++,operations}});}
  const next={...before,scope:getStorageScope()};for(const field of fields)if(field in after)next[field]=after[field];baselines.set(state,next);
  return nextPendingBookChanges();
}
export function acknowledgeBookChanges(batch){if(batch?.id)removePendingRecord(PREFIX+batch.id);}
export function overlayPendingBookData(shared={}){
  const favorites=new Set(shared.favorites||[]),bookmarks=new Map((shared.bookmarks||[]).map(item=>[key(item),item]));
  for(const row of pendingBookBatches())for(const op of row.batch.operations){
    if(op.kind==='favorite'){if(op.value)favorites.add(op.novelId);else favorites.delete(op.novelId);}
    else{const k=JSON.stringify([op.novelId,op.bookmarkId]);if(op.value===null)bookmarks.delete(k);else bookmarks.set(k,op.value);}
  }
  return{...shared,favorites:[...favorites],bookmarks:[...bookmarks.values()]};
}
export function applyConfirmedBookData(app,shared){
  const next=overlayPendingBookData(shared);app.state.favorites=new Set(next.favorites);app.state.bookmarks=next.bookmarks;rememberBookDataBaseline(app.state);
}
export function flushPendingBookChanges(app){
  if(app.isLocalLibrary||globalThis.navigator?.onLine===false)return Promise.resolve({synced:false,skipped:true});
  const existing=flushes.get(app);if(existing?.context.isCurrent())return existing.request;
  const context=captureSyncContext(app);
  const request=(async()=>{const {putSharedPatch}=await import('./shared-state-write.mjs');let result={synced:true,skipped:true};
    for(let count=0;count<256;count++){if(!context.isCurrent())return abortedSyncResult();const batch=nextPendingBookChanges();if(!batch)return result;
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6000);
      try{result=await putSharedPatch(app,{bookChanges:batch},{isCurrent:()=>!controller.signal.aborted,requestOptions:{signal:controller.signal,timeoutMs:6000}});}finally{clearTimeout(timer);}
      if(result.synced!==true)return result;
    }return{synced:false,reason:'pending-book-data'};
  })().finally(()=>{if(flushes.get(app)?.request===request)flushes.delete(app);});
  flushes.set(app,{context,request});return request;
}
