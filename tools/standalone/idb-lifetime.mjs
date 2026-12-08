// Standalone database lifetime only: preserve each caller's schema and errors.
// An IDB open request cannot be cancelled while blocked. Reject the caller,
// but fence the eventual upgrade/success so it cannot leave an orphan handle.
export function openStandaloneDatabase(name,upgrade,{blocked,error,closed}={}){
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open(name,1);let abandoned=false;
  request.onupgradeneeded=()=>{if(abandoned){request.transaction.abort();return;}upgrade(request.result);};
  request.onerror=()=>reject(error?Error(error):request.error);
  request.onblocked=()=>{abandoned=true;reject(Error(blocked));};
  request.onsuccess=()=>{const db=request.result;if(abandoned){db.close();return;}db.onclose=()=>closed?.();db.onversionchange=()=>{db.close();closed?.();};resolve(db);};
 });
}
export function cachedStandaloneDatabase(name,upgrade,blocked){
 let opening;
 return ()=>{
  if(!opening){const clear=()=>{if(opening===owner)opening=null;};const owner=openStandaloneDatabase(name,upgrade,{blocked,closed:clear}).catch(error=>{clear();throw error;});opening=owner;}
  return opening;
 };
}
