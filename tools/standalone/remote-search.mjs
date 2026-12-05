// Bounded metadata-only traversal of an already authenticated connection.
// Results contain routes, not capabilities; reopen from a fresh listing.
export const SEARCH_LIMITS=Object.freeze({pages:128,depth:12,folders:256,results:100});
const normalized=value=>String(value||'').normalize('NFKC').toLocaleLowerCase();
class SearchLimit extends Error{}
export async function searchRemote(session,query,{signal,limits=SEARCH_LIMITS,onProgress=()=>{},collectAll=false,maxBytes=Infinity}={}){
 const terms=normalized(query).trim().split(/\s+/).filter(Boolean);if((!collectAll&&!terms.length)||query.length>256)throw Error('Enter a search term (1–256 characters)');
 const matchesName=name=>{const text=normalized(name);return terms.every(t=>text.includes(t));};
 const traversal=session.beginTraversal?.();const queue=[{trail:[],folder:null}],seenFolders=new Set(),seenFiles=new Set(),results=[];let pages=0,folders=0,truncated=false,bytes=0,head=0;const encoder=Number.isFinite(maxBytes)?new TextEncoder():null;
 const list=async args=>{signal?.throwIfAborted();if(pages>=limits.pages)throw new SearchLimit();pages++;const view=await (traversal||session).list({...args,signal});signal?.throwIfAborted();if(view.complete===false)throw Error('Incomplete remote listing');onProgress({pages,folders,matches:results.length});return view;};
 try{while(head<queue.length){const {trail,folder:cap}=queue[head++];let view=await list(traversal&&cap?{folder:cap}:{root:true});if(!traversal)for(const key of trail){let folder;for(;;){folder=view.entries.find(e=>e.folder&&e.key===key);if(folder)break;if(!view.hasNext)throw Error('Remote folder changed during search; retry');view=await list({next:true});}view=await list({folder});}if(traversal&&JSON.stringify(view.trail)!==JSON.stringify(trail))throw Error('Remote folder changed during search; retry');folders++;
  for(;;){for(const item of view.entries){signal?.throwIfAborted();if(item.folder){const key=JSON.stringify([...trail,item.key]);if(trail.includes(item.key)||seenFolders.has(key)){truncated=true;continue;}if(trail.length>=limits.depth||seenFolders.size>=limits.folders){truncated=true;continue;}seenFolders.add(key);queue.push({trail:[...trail,item.key],folder:item});continue;}
   if(collectAll||matchesName(item.name)){const key=JSON.stringify([trail,item.key]);if(seenFiles.has(key)){truncated=true;continue;}const row={key:item.key,name:item.name,trail:[...trail],path:view.path,readable:item.readable,size:item.size};if(encoder){bytes+=encoder.encode(JSON.stringify(row)).length+1;if(bytes>maxBytes)throw new SearchLimit();}seenFiles.add(key);results.push(row);if(results.length>=limits.results)throw new SearchLimit();}}
   if(!view.hasNext)break;view=await list({next:true});if(traversal&&JSON.stringify(view.trail)!==JSON.stringify(trail))throw Error('Remote folder changed during search; retry');}
 }}catch(e){if(!(e instanceof SearchLimit))throw e;truncated=true;}finally{traversal?.close();}
 return {results,pages,folders,truncated};
}
