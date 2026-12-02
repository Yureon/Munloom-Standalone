import { getStorageScope, getScopedStorageKey, loadLocal, saveLocal } from './storage.mjs';

// Memory is authoritative after a failed write. Session storage preserves that
// fallback across reloads without mixing another signed-in account's outbox.
const memory = new Map();
export function readPendingRecord(key) {
  const scoped = getScopedStorageKey(key);
  let session = null;
  try { session = JSON.parse(globalThis.sessionStorage?.getItem(scoped) || 'null'); } catch {}
  const local = loadLocal(key, null);
  const candidates = [local, session, memory.get(scoped)].filter(v=>v && typeof v==='object');
  return candidates.reduce((latest,v)=>!latest || (Number(v.updatedAt)||0)>=(Number(latest.updatedAt)||0) ? v : latest,null) || {};
}
export function writePendingRecord(key, value) {
  const scoped = getScopedStorageKey(key);
  const next = { ...value, updatedAt:Math.max(Date.now(),Number(readPendingRecord(key).updatedAt || 0)+1) };
  if (saveLocal(key,next)) {
    try { globalThis.sessionStorage?.removeItem(scoped); } catch {}
    next.storage='local';
  } else {
    next.storage='memory';
    try { if(globalThis.sessionStorage){globalThis.sessionStorage.setItem(scoped,JSON.stringify({...next,storage:'session'}));next.storage='session';} } catch {}
  }
  memory.set(scoped,next);
  return next;
}
export function pendingStorageScope() { return getStorageScope(); }

export function listPendingRecordKeys(prefix){
  const scoped=getScopedStorageKey(prefix),keys=new Set();
  for(const storage of [globalThis.localStorage,globalThis.sessionStorage])try{for(let i=0;i<storage?.length;i++){const key=storage.key(i);if(key?.startsWith(scoped))keys.add(key.slice(scoped.length-prefix.length));}}catch{}
  for(const key of memory.keys())if(key.startsWith(scoped))keys.add(key.slice(scoped.length-prefix.length));
  return [...keys];
}
export function removePendingRecord(key){
  const scoped=getScopedStorageKey(key);memory.delete(scoped);
  for(const storage of [globalThis.localStorage,globalThis.sessionStorage])try{storage?.removeItem(scoped);}catch{}
}
