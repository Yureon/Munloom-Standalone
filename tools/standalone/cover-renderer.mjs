// Injected into the standalone book-presentation module only. The original
// getLocalCover import supplies the default reader. Reads already started in
// IndexedDB may finish, but queued work and DOM subscriptions are removable.
export function localCoverRenderer({readCover=getLocalCover}={}){
 let observer=null,generation=0,active=0;
 const tracked=new Map(),resources=new Map(),jobs=new Map(),queue=new Set();
 const identity=image=>{const id=image.dataset.localCoverId,coverKey=image.dataset.localCoverKey||undefined;return {id,coverKey,key:coverKey?JSON.stringify(['shared',coverKey]):JSON.stringify(['book',id])};};
 function dropResource(resource,ref){resource.refs.delete(ref);if(!resource.refs.size){if(resources.get(resource.key)===resource)resources.delete(resource.key);URL.revokeObjectURL(resource.url);}}
 function release(entry){
  const {image,resource,onError}=entry;
  if(resource){image.removeEventListener('error',onError);entry.resource=null;entry.onError=null;dropResource(resource,entry);}
  image.hidden=true;image.removeAttribute('src');image.parentElement?.classList.remove('has-local-cover');
 }
 function unsubscribe(entry){
  const job=entry.job;if(!job)return;entry.job=null;job.waiters.delete(entry);
  if(!job.waiters.size&&!job.started){queue.delete(job);if(jobs.get(job.key)===job)jobs.delete(job.key);}
 }
 function valid(entry,key){return tracked.get(entry.image)===entry&&entry.visible&&entry.image.isConnected&&!entry.image.ownerDocument?.hidden&&identity(entry.image).key===key;}
 function attach(entry,key,blob){
  if(!valid(entry,key)||entry.resource)return;
  let resource=resources.get(key);
  if(!resource){if(!blob)return;resource={key,url:URL.createObjectURL(blob),refs:new Set()};resources.set(key,resource);}
  const onError=()=>{if(entry.resource===resource)release(entry);};
  resource.refs.add(entry);entry.resource=resource;entry.onError=onError;entry.image.addEventListener('error',onError,{once:true});
  entry.image.src=resource.url;entry.image.hidden=false;entry.image.parentElement?.classList.add('has-local-cover');
 }
 function clear(){
  generation++;observer?.disconnect();observer=null;
  for(const entry of tracked.values()){unsubscribe(entry);if(entry.resource)release(entry);}
  tracked.clear();queue.clear();jobs.clear();
 }
 function pump(){
  if(globalThis.document?.hidden)return;
  while(active<2&&queue.size){
   const job=queue.values().next().value;queue.delete(job);
   for(const entry of job.waiters){if(!valid(entry,job.key))unsubscribe(entry);}
   if(!job.waiters.size){if(jobs.get(job.key)===job)jobs.delete(job.key);continue;}
   if(resources.has(job.key)){
    for(const entry of job.waiters){entry.job=null;attach(entry,job.key,null);}job.waiters.clear();jobs.delete(job.key);continue;
   }
   job.started=true;active++;
   // The scheduled callback retains only the identity and live subscribers,
   // not the original card. An abandoned job need not start a database read.
   Promise.resolve().then(()=>job.generation===generation&&job.waiters.size&&!globalThis.document?.hidden?readCover(job.id,{coverKey:job.coverKey}):null).then(blob=>{
    if(job.generation!==generation||!blob)return;
    for(const entry of job.waiters)if(entry.job===job)attach(entry,job.key,blob);
   }).catch(()=>{}).finally(()=>{
    active--;if(jobs.get(job.key)===job)jobs.delete(job.key);
    for(const entry of job.waiters)if(entry.job===job)entry.job=null;
    job.waiters.clear();pump();
   });
  }
 }
 function enqueue(entry){
  entry.visible=true;const info=identity(entry.image);
  if(entry.resource&&entry.resource.key!==info.key)release(entry);
  if(entry.job&&entry.job.key!==info.key)unsubscribe(entry);
  if(!valid(entry,info.key)||entry.resource||entry.job)return;
  if(resources.has(info.key)){attach(entry,info.key,null);return;}
  let job=jobs.get(info.key);
  if(!job){job={...info,generation,waiters:new Set(),started:false};jobs.set(info.key,job);queue.add(job);}
  job.waiters.add(entry);entry.job=job;
 }
 function append(roots){
  const images=new Set(roots.flatMap(root=>[...root.querySelectorAll('img[data-local-cover-id]')]));
  for(const image of images)if(!tracked.has(image))tracked.set(image,{image,visible:false,job:null,resource:null,onError:null});
  if(!images.size)return;
  if(globalThis.IntersectionObserver){
   if(!observer){const token=generation;observer=new IntersectionObserver(entries=>{
    if(token!==generation)return;
    for(const item of entries){const image=item.target.querySelector('img[data-local-cover-id]'),entry=tracked.get(image);if(!entry)continue;
     if(item.isIntersecting)enqueue(entry);else{entry.visible=false;unsubscribe(entry);if(entry.resource)release(entry);}
    }pump();
   },{rootMargin:'200px'});}
   for(const image of images)observer.observe(image.parentElement);
  }else{for(const image of images)enqueue(tracked.get(image));pump();}
 }
 function remove(roots){
  const images=new Set(roots.flatMap(root=>[...root.querySelectorAll('img[data-local-cover-id]')]));
  for(const image of images){const entry=tracked.get(image);if(!entry)continue;observer?.unobserve(image.parentElement);tracked.delete(image);unsubscribe(entry);if(entry.resource)release(entry);}
  pump();
 }
 // The caller must establish an identical, fresh policy snapshot. Transfer
 // only already-loaded keyed resources in this synchronous DOM commit. No
 // unmounted cache, no legacy unkeyed reuse, and no old asynchronous jobs.
 function replace(roots,commit){
  const pin={},pinned=new Set(),images=new Set(roots.flatMap(root=>[...root.querySelectorAll('img[data-local-cover-id]')]));
  if(!globalThis.document?.hidden)for(const image of images){const info=identity(image),resource=info.coverKey&&resources.get(info.key);if(resource){resource.refs.add(pin);pinned.add(resource);}}
  try{clear();commit();if(globalThis.document?.hidden)return;append(roots);for(const image of images){const entry=tracked.get(image),info=identity(image),resource=resources.get(info.key);if(entry&&pinned.has(resource)){entry.visible=true;attach(entry,info.key,null);}}}
  catch(error){clear();throw error;}
  finally{for(const resource of pinned)dropResource(resource,pin);}
 }
 return {mount(root){clear();append([root]);},append,remove,clear,replace};
}
