'use strict';
const bitmap=require('./library-shelf-bitmap');
const {performance}=require('node:perf_hooks');
const {shelfIndexDelta}=require('./library-shelf-index-revision');
const MAX_BYTES=16*1024*1024;
const MAX_POSTINGS=1_000_000;
const MAX_KEYS=60_000;
const MAX_ROWS=250_000;
// Sparse postings for rare values, dense bitmaps for frequent ones. A failed
// dimension is never used to reject rows. Memory is bounded per active catalog.
function createShelfFacetIndex(getValues,options={}) {
  const enabled=options.enabled!==false && process.env.LIBRARY_SHELF_BITMAP_INDEX!=='0';
  const sortEnabled=options.enabled!==false && process.env.LIBRARY_SHELF_SORT_INDEX!=='0';
  let active=null;
  const metrics={catalogs:0,dimensionBuilds:0,dimensionFallbacks:0,bytes:0,queries:0,sortBuilds:0,sortHits:0,aliasBuilds:0,aliasFallbacks:0,correctedRows:0,dimensionBuildMsTotal:0,dimensionBuildMsMax:0,revisionReuses:0,dimensionInvalidations:0};
  function getState(items,revision) {
    let state=active?.deref();
    if(state&&state.items===items&&state.size===items.length&&state.revision!==revision){
      const delta=shelfIndexDelta(options.getMetadataChanges,state.revision,revision);
      if(delta){
        for(const name of delta.dimensions){
          if(!state.dimensions.has(name))continue;
          const index=state.dimensions.get(name);
          if(index){state.keys-=index.size;for(const posting of index.values())state.bytes-=(posting.bits||posting.rows).byteLength;}
          state.dimensions.delete(name);metrics.dimensionInvalidations++;
        }
        state.revision=revision;metrics.bytes=state.bytes;metrics.revisionReuses++;
      }
    }
    if(!state || state.items!==items || state.size!==items.length || state.revision!==revision) {
      state={items,size:items.length,revision,dimensions:new Map(),bytes:0,keys:0,positions:null,recent:null,aliases:undefined};
      // WeakMap keeps state alive only as long as the presentation is live.
      // Clear older state when switching ACL/generation to cap total index memory.
      const previous=active?.deref();if(previous){previous.dimensions.clear();previous.positions=null;previous.recent=null;previous.aliases=undefined;previous.bytes=0;previous.keys=0;}
      states.delete(previous?.items);states.set(items,state);active=new WeakRef(state);
      metrics.catalogs++;metrics.bytes=0;
    }
    return state;
  }
  const states=new WeakMap();
  function dimension(state,name) {
    if(state.dimensions.has(name))return state.dimensions.get(name);
    const started=performance.now();
    const rows=new Map();let postings=0;let overflow=false;
    for(let i=0;i<state.size&&!overflow;i++) {
      for(const value of getValues(name,state.items[i])) {
        if(!value)continue;
        let list=rows.get(value);
        if(!list){if(state.keys+rows.size>=MAX_KEYS){overflow=true;break;}rows.set(value,list=[]);}
        list.push(i);if(++postings>MAX_POSTINGS){overflow=true;break;}
      }
    }
    let bytes=0;
    const words=Math.ceil(state.size/32);
    if(!overflow)for(const list of rows.values())bytes+=Math.min(list.length,words)*4;
    if(overflow || state.bytes+bytes>MAX_BYTES || state.bytes+bytes>(options.maxBytes??MAX_BYTES)) {
      state.dimensions.set(name,null);metrics.dimensionFallbacks++;recordBuildTime();return null;
    }
    const index=new Map();
    for(const [value,list] of rows) {
      if(list.length>=words){const bits=bitmap.empty(state.size);for(const i of list)bitmap.set(bits,i);index.set(value,{bits});}
      else index.set(value,{rows:Uint32Array.from(list)});
    }
    state.dimensions.set(name,index);state.bytes+=bytes;state.keys+=rows.size;metrics.bytes=state.bytes;metrics.dimensionBuilds++;recordBuildTime();
    return index;
    function recordBuildTime(){const elapsed=performance.now()-started;metrics.dimensionBuildMsTotal+=elapsed;metrics.dimensionBuildMsMax=Math.max(metrics.dimensionBuildMsMax,elapsed); }
  }
  function union(state,index,values) {
    const mask=bitmap.empty(state.size);
    for(const value of values) {
      const posting=index.get(value);if(!posting)continue;
      if(posting.bits)bitmap.combine(mask,posting.bits,1);
      else for(const row of posting.rows)bitmap.set(mask,row);
    }
    return mask;
  }
  function buildMask(items,revision,clauses) {
    if(!enabled || items.length<128 || items.length>MAX_ROWS || !clauses.length)return null;
    const state=getState(items,revision);
    let mask=null,complete=true;
    for(const clause of clauses) {
      const index=dimension(state,clause.name);
      if(!index){complete=false;continue;}
      if(!mask)mask=bitmap.full(state.size);
      const part=union(state,index,clause.values);
      if(clause.correct)metrics.correctedRows+=clause.correct(part);
      bitmap.combine(mask,part,clause.exclude?2:0);
    }
    if(!mask)return null;
    metrics.queries++;
    return {mask,complete,filter(subset){
      if(subset===items)return Array.from(bitmap.positions(mask,state.size),i=>items[i]);
      return subset.filter(item=>contains(item));
    },contains};
    function contains(item){
      if(!state.positions)state.positions=new Map(items.map((item,i)=>[item,i]));
      const i=state.positions.get(item);return i!==undefined&&bitmap.has(mask,i);
    }
  }
  // Static alias -> presentation row mapping; assignments themselves and
  // corrected masks are request-local. Duplicate aliases must update all rows.
  function assignedRows(items,revision,ids,getAliases) {
    if(!enabled || items.length<128 || items.length>MAX_ROWS || ids.length>8192)return null;
    const state=getState(items,revision);
    if(state.aliases===undefined) {
      const aliases=new Map();let refs=0;let overflow=false;
      for(let i=0;i<items.length&&!overflow;i++)for(const raw of getAliases(items[i])) {
        const id=String(raw||'');if(!id)continue;
        if(++refs>250_000 || aliases.size>=200_000){overflow=true;break;}
        const prior=aliases.get(id);
        if(prior===undefined)aliases.set(id,i);
        else if(Array.isArray(prior))prior.push(i);
        else aliases.set(id,[prior,i]);
      }
      state.aliases=overflow?null:aliases;
      if(overflow)metrics.aliasFallbacks++;else metrics.aliasBuilds++;
    }
    if(!state.aliases)return null;
    const rows=new Set();
    for(const id of ids){const value=state.aliases.get(id);if(Array.isArray(value)){for(const i of value)rows.add(i);}else if(value!==undefined)rows.add(value);if(rows.size>8192)return null;}
    return rows;
  }
  function sortRecent(items,revision,subset,compare) {
    if(!sortEnabled || items.length<128 || items.length>MAX_ROWS || subset.length<128)return null;
    const state=getState(items,revision);
    if(!state.recent){const sorted=items.slice().sort(compare);const ranks=new Map(sorted.map((item,i)=>[item,i]));state.recent={sorted,ranks,unique:ranks.size===items.length};metrics.sortBuilds++;}
    else metrics.sortHits++;
    if(subset===items)return state.recent.sorted.slice();
    // Small result sets are cheaper to sort by precomputed rank; broad results
    // use an ordered traversal. The catalog has one row per presentation item.
    if(!state.recent.unique)return subset.slice().sort(compare);
    if(subset.length<items.length/8)return subset.slice().sort((a,b)=>state.recent.ranks.get(a)-state.recent.ranks.get(b));
    const selected=bitmap.empty(items.length);
    for(const item of subset){const rank=state.recent.ranks.get(item);if(rank===undefined){const fallback=new Set(subset);return state.recent.sorted.filter(row=>fallback.has(row));}bitmap.set(selected,rank);}
    return Array.from(bitmap.positions(selected,items.length),rank=>state.recent.sorted[rank]);
  }
  return {buildMask,assignedRows,sortRecent,getStatus:()=>({...metrics,kernel:bitmap.kernelStatus()})};
}
module.exports={createShelfFacetIndex,MAX_BYTES};
