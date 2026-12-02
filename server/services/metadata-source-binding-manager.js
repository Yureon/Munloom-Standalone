'use strict';
const crypto=require('crypto');
const {aliasList}=require('./metadata-store-record-utils');
const {sourceAlias,isSourceAlias,sourceCompatible}=require('./metadata-source-identity');
const conflict=code=>Object.assign(new Error(code),{code,statusCode:409});
function bindingRevision(record){return crypto.createHash('sha256').update(JSON.stringify([record.id,record.novelId,record.aliases,record.updatedAt,record.bindingUpdatedAt])).digest('hex');}
function createMetadataSourceBindingManager(deps){
  const {getAppliedState,getCandidateState,getAppliedRevision,setAppliedRecord,setCandidateRecord,getAppliedForNovel,markDirty,runSerializedDurableMutation,flush,restoreAfterFailedMutation}=deps;
  const contexts=new WeakMap(),observed=new WeakMap();
  function context(library){
    if(!Array.isArray(library))throw new Error('library snapshot required');
    if(contexts.has(library))return contexts.get(library);
    const ids=new Map(),sources=new Map();
    for(const novel of library){ids.set(String(novel.id),novel);const key=sourceAlias(novel);if(key){const list=sources.get(key)||[];list.push(novel);sources.set(key,list);}}
    const value={ids,sources};contexts.set(library,value);return value;
  }
  // Keep only IDs and source keys relevant to the applied records. Preserve
  // every matching novel (including collisions) in original catalog order.
  function reconciliationContext(library,records){
    if(contexts.has(library))return contexts.get(library);
    const wantedIds=new Set(),wantedSources=new Set();
    for(const record of records){
      wantedIds.add(String(record.novelId));
      for(const key of record.aliases||[]){wantedIds.add(String(key));if(isSourceAlias(key))wantedSources.add(key);}
    }
    const ids=new Map(),sources=new Map();
    for(const novel of library){
      const id=String(novel.id);if(wantedIds.has(id))ids.set(id,novel);
      if(wantedSources.size){const key=sourceAlias(novel);if(wantedSources.has(key)){const list=sources.get(key)||[];list.push(novel);sources.set(key,list);}}
    }
    return {ids,sources};
  }
  function live(record,ctx){return ctx.ids.has(String(record.novelId))||(record.aliases||[]).some(key=>(ctx.ids.has(String(key))&&sourceCompatible(record,ctx.ids.get(String(key))))||ctx.sources.has(key));}
  function summary(record){
    const id=String(record.novelId||'');let previousPath='';
    try{const bytes=Buffer.from(id,'base64url');if(bytes.toString('base64url')===id)previousPath=bytes.toString('utf8').slice(0,1000);}catch{}
    return {recordId:record.id,title:String(record.data?.title||''),author:String(record.data?.author||''),previousPath,updatedAt:record.updatedAt,fields:record.fields||[],bindingRevision:bindingRevision(record)};
  }
  function list(library,{query='',offset=0,limit=20}={}){
    const ctx=context(library),needle=String(query||'').normalize('NFKC').toLocaleLowerCase().slice(0,160),rows=[];
    for(const record of Object.values(getAppliedState())){
      if(!record||live(record,ctx))continue;
      const item=summary(record);if(needle&&!`${item.title} ${item.author} ${item.previousPath}`.normalize('NFKC').toLocaleLowerCase().includes(needle))continue;
      rows.push(item);
    }
    rows.sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||''))||String(a.recordId).localeCompare(String(b.recordId)));
    const start=Math.max(0,Math.floor(Number(offset)||0)),size=Math.max(1,Math.min(50,Math.floor(Number(limit)||20)));
    return {items:rows.slice(start,start+size),total:rows.length,nextOffset:start+size<rows.length?start+size:null};
  }
  async function commit(changes){
    if(!changes.length)return 0;
    const applied=getAppliedState(),candidates=getCandidateState(),oldApplied=new Map(),oldCandidates=new Map();
    try{
      for(const {previous,next,novel} of changes){
        oldApplied.set(previous.id,previous);setAppliedRecord(next.id,next);
        for(const id of new Set([previous.candidateId,previous.coverCandidateId].filter(Boolean))){
          const candidate=candidates[id];if(!candidate)continue;
          if(!oldCandidates.has(id))oldCandidates.set(id,candidate);
          const aliases=Array.from(new Set([...aliasList(novel),...(candidate.aliases||[])])).slice(0,512);
          setCandidateRecord({...candidate,aliases});
        }
      }
      markDirty('applied',[],Array.from(oldApplied.keys()));
      if(oldCandidates.size)markDirty('candidates',Array.from(oldCandidates.keys()));
      await flush();return changes.length;
    }catch(error){
      restoreAfterFailedMutation(()=>{for(const [id,record] of oldApplied)applied[id]=record;for(const [id,record] of oldCandidates)candidates[id]=record;return true;},oldCandidates.size?['applied','candidates']:'applied',Array.from(oldCandidates.keys()),Array.from(oldApplied.keys()));
      throw error;
    }
  }
  function reconcile(library){
    if(observed.get(library)===getAppliedRevision())return Promise.resolve({bound:0});
    return runSerializedDurableMutation(async()=>{
      if(observed.get(library)===getAppliedRevision())return {bound:0};
      const records=Object.values(getAppliedState());
      if(!Array.isArray(library))throw new Error('library snapshot required');
      if(!records.length){observed.set(library,getAppliedRevision());return {bound:0};}
      const ctx=reconciliationContext(library,records),changes=[],owners=new Map(),sourceOwners=new Map();
      for(const record of records){owners.set(String(record.novelId),record.id);for(const key of (record.aliases||[]).filter(isSourceAlias)){const ids=sourceOwners.get(key)||new Set();ids.add(record.id);sourceOwners.set(key,ids);}}
      for(const previous of records){
        const matches=new Map();for(const key of (previous.aliases||[]).filter(isSourceAlias)){if(sourceOwners.get(key)?.size!==1)continue;for(const novel of ctx.sources.get(key)||[])matches.set(novel.id,novel);}
        const novel=matches.size===1?matches.values().next().value:ctx.ids.get(String(previous.novelId));
        if(!novel||!sourceAlias(novel))continue;
        // A separate application already owns this destination. Keep both
        // records for explicit review rather than overwriting either one.
        const owned=owners.get(String(novel.id));
        if(owned&&owned!==previous.id)continue;
        const oldAliases=(previous.aliases||[]).filter(key=>key!==previous.novelId||key===novel.id||!ctx.ids.has(String(key)));
        const aliases=Array.from(new Set([...aliasList(novel),...oldAliases])).slice(0,512);
        if(previous.novelId===novel.id&&JSON.stringify(previous.aliases||[])===JSON.stringify(aliases))continue;
        changes.push({previous,novel,next:{...previous,novelId:String(novel.id),aliases,bindingUpdatedAt:new Date().toISOString()}});
        owners.set(String(novel.id),previous.id);
      }
      const bound=await commit(changes);observed.set(library,getAppliedRevision());return {bound};
    });
  }
  function relink(novel,recordId,expectedRevision,library){return runSerializedDurableMutation(async()=>{
    const previous=getAppliedState()[String(recordId||'')];if(!previous)throw conflict('METADATA_RECORD_NOT_FOUND');
    if(bindingRevision(previous)!==String(expectedRevision||''))throw conflict('METADATA_BINDING_CHANGED');
    const ctx=context(library);if(!ctx.ids.has(String(novel?.id)))throw conflict('METADATA_TARGET_CHANGED');
    if(live(previous,ctx))throw conflict('METADATA_RECORD_ALREADY_LINKED');
    const existing=getAppliedForNovel(novel);if(existing&&existing.id!==previous.id)throw conflict('METADATA_TARGET_HAS_METADATA');
    const next={...previous,novelId:String(novel.id),aliases:aliasList(novel),bindingUpdatedAt:new Date().toISOString()};
    await commit([{previous,next,novel}]);return next;
  });}
  return {list,reconcile,relink};
}
module.exports={createMetadataSourceBindingManager,bindingRevision};
