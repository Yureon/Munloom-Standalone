// Standalone shelf-only utilities. No reader state or storage writes here.
export const SOURCE_PAGE_SIZE=50;
const normalize=value=>String(value??'').normalize('NFKC').toLocaleLowerCase();
export function sortSources(rows){
 return [...rows].sort((a,b)=>(Number(b.createdAt)||0)-(Number(a.createdAt)||0)||String(a.token).localeCompare(String(b.token)));
}
export function sourcePage(rows,query,{offset=0}={}){
 const terms=normalize(query).trim().split(/\s+/).filter(Boolean);
 const matched=terms.length?rows.filter(row=>{const text=normalize(row.name);return terms.every(term=>text.includes(term));}):rows;
 const total=matched.length,last=Math.max(0,Math.floor((total-1)/SOURCE_PAGE_SIZE)*SOURCE_PAGE_SIZE);
 const start=Math.min(last,Math.max(0,Math.floor((Number.isSafeInteger(offset)?offset:0)/SOURCE_PAGE_SIZE)*SOURCE_PAGE_SIZE));
 return {total,offset:start,rows:matched.slice(start,start+SOURCE_PAGE_SIZE)};
}
// Load and mount optional shelf controls at most once. A partial mount must
// never be retried in-place (installers may already have registered listeners).
// Recovery is an explicit page reload. Closing a details panel does not stop
// an active backup or synchronization session.
export function deferTools(load,mount,onState=()=>{}){
 let pending,state='idle';
 const update=(next,error)=>{state=next;onState(next,error);};
 return {get state(){return state;},ensure(){
  if(pending)return pending;
  // Defer the load to a microtask so a synchronous/reentrant request observes
  // the same pending promise before the loading callback runs.
  pending=Promise.resolve().then(async()=>{
   try{update('loading');const modules=await load();await mount(modules);update('ready');return true;}
   catch(error){update('failed',error);return false;}
  });return pending;
 }};
}

// Shared in-flight reads; invalidation detaches an old result even if its
// transaction completes after the panel was closed or the catalog changed.
export function createShelfSnapshot(load,{ttl=30000,now=Date.now}={}){
 let value,expires=0,pending,controller,generation=0;
 return {peek(){return value!==undefined&&now()<expires?value:undefined;},invalidate(){generation++;controller?.abort();controller=undefined;value=undefined;expires=0;pending=undefined;},get(){
  if(value!==undefined&&now()<expires)return Promise.resolve(value);
  if(pending)return pending;
  // The expired snapshot cannot be served again; do not keep it while loading
  // a replacement (or after a failed replacement). Renderers may still own it.
  value=undefined;expires=0;
  const own=generation,job=new AbortController();controller=job;
  const task=Promise.resolve().then(()=>load(job.signal)).then(result=>{if(own===generation){value=result;expires=now()+ttl;}return result;});
  pending=task;
  const clear=()=>{if(pending===task){pending=undefined;controller=undefined;}};task.then(clear,clear);return task;
 }};
}
