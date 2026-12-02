// StorageManager reports origin-wide *estimates*, not an IndexedDB hard limit.
// Some browsers omit StorageManager or persistent-storage support entirely.
export async function localStorageCapacity(){
 const manager=globalThis.navigator?.storage;
 let quota=null,usage=null,persistent=null;
 if(manager?.estimate){try{
  const result=await manager.estimate();
  if(Number.isFinite(result?.usage)&&result.usage>=0)usage=result.usage;
  if(Number.isFinite(result?.quota)&&result.quota>=0)quota=result.quota;
 }catch{}}
 if(manager?.persisted){try{persistent=Boolean(await manager.persisted());}catch{}}
 return{usage,quota,available:quota!==null&&usage!==null?Math.max(0,quota-usage):null,persistent,canRequestPersistence:typeof manager?.persist==='function'};
}
export async function requestLocalPersistence(){
 const manager=globalThis.navigator?.storage;
 if(!manager?.persist) return{supported:false,granted:false};
 try{return{supported:true,granted:Boolean(await manager.persist())};}
 catch{return{supported:true,granted:false};}
}
export function localSaveError(error,stage){
 const tagged=value=>{if(stage&&value&&!value.storageStage){try{Object.defineProperty(value,'storageStage',{value:stage,configurable:true});}catch{}}return value;};
 const name=String(error?.name||'');
 if(name==='QuotaExceededError'||name==='NS_ERROR_DOM_QUOTA_REACHED')
  return tagged(new Error('브라우저 저장 공간이 부족합니다. 기기의 여유 공간을 확인하거나 사용하지 않는 파일을 정리한 후 다시 시도해 주세요. 기존 작품은 삭제되지 않았습니다.',{cause:error}));
 if(name==='UnknownError')
  return tagged(new Error('브라우저 저장소에서 쓰기 오류가 발생했습니다. 기기의 남은 공간과 시크릿 모드 여부를 확인해 주세요. 기존 작품은 유지됩니다.',{cause:error}));
 if(name==='SecurityError'||name==='InvalidStateError')
  return tagged(new Error('브라우저가 현재 사이트의 로컬 저장소 접근을 허용하지 않습니다. 일반 브라우저 창에서 다시 시도해 주세요.',{cause:error}));
 return tagged(error instanceof Error?error:new Error('로컬 TXT 저장에 실패했습니다.',{cause:error}));
}

export function formatLocalStorageBytes(bytes){
 return bytes>=1024**3?(bytes/1024**3).toFixed(2)+' GiB':(bytes/1024**2).toFixed(1)+' MiB';
}

// Origin-wide estimate: never present this as the remaining device capacity.
export function formatLocalStorageCapacity(capacity){
 const {usage,quota,available}=capacity||{};
 if(!Number.isFinite(usage)||!Number.isFinite(quota)||quota<=0||usage<0)return null;
 const bytes=formatLocalStorageBytes;
 return {percent:Math.min(100,usage/quota*100),usage:bytes(usage),quota:bytes(quota),available:bytes(Math.max(0,Number.isFinite(available)?available:quota-usage))};
}
