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
