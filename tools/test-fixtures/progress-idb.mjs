export function installProgressIdbFixture(){
class LocalStorageMock {
  constructor() { this.map = new Map(); }
  get length() { return this.map.size; }
  key(i) { return [...this.map.keys()][i] ?? null; }
  getItem(k) { return this.map.get(String(k)) ?? null; }
  setItem(k,v) { this.map.set(String(k), String(v)); }
  removeItem(k) { this.map.delete(String(k)); }
}
globalThis.localStorage = new LocalStorageMock();

globalThis.IDBKeyRange = {
  bound(lower, upper) { return { lower:String(lower), upper:String(upper) }; }
};

const stores = new Map([['progress', new Map()]]);
let writeOps = [];
const reads=[];
function inRange(key, range) {
  if (!range || typeof range !== 'object') return true;
  const value = String(key);
  return value >= String(range.lower) && value <= String(range.upper);
}
function requestSuccess(value) {
  const request = { result:undefined, error:null };
  queueMicrotask(() => { request.result = value; request.onsuccess?.(); });
  return request;
}
function requestFailure(error) {
  const request = { result:undefined, error };
  queueMicrotask(() => request.onerror?.());
  return request;
}
const db = {
  objectStoreNames:{ contains:name => stores.has(String(name)) },
  createObjectStore(name) { const key=String(name); if (!stores.has(key)) stores.set(key,new Map()); return {}; },
  close() {},
  transaction(names, mode) {
    const list = Array.isArray(names) ? names.map(String) : [String(names)];
    const tx = { error:null, _completeScheduled:false };
    const scheduleComplete = () => {
      if (tx._completeScheduled) return;
      tx._completeScheduled = true;
      setTimeout(() => tx.oncomplete?.(), 0);
    };
    tx.objectStore = name => {
      const key = String(name);
      if (!list.includes(key) && list.length) throw new Error(`store not in transaction: ${key}`);
      const map = stores.get(key);
      if (!map) throw new Error(`missing store: ${key}`);
      return {
        put(value, recordKey) {
          map.set(String(recordKey), structuredClone(value));
          writeOps.push({ op:'put', store:key, key:String(recordKey) });
          if (mode === 'readwrite') scheduleComplete();
          return requestSuccess(recordKey);
        },
        delete(recordKeyOrRange) {
          if (recordKeyOrRange && typeof recordKeyOrRange === 'object' && 'lower' in recordKeyOrRange) {
            for (const recordKey of [...map.keys()]) if (inRange(recordKey, recordKeyOrRange)) map.delete(recordKey);
            writeOps.push({ op:'delete-range', store:key });
          } else {
            map.delete(String(recordKeyOrRange));
            writeOps.push({ op:'delete', store:key, key:String(recordKeyOrRange) });
          }
          if (mode === 'readwrite') scheduleComplete();
          return requestSuccess(undefined);
        },
        get(recordKey) { return requestSuccess(map.get(String(recordKey))); },
        getAll(range) { reads.push({store:name,range});
          const values = [...map.entries()].filter(([recordKey]) => inRange(recordKey, range)).map(([,value]) => structuredClone(value));
          return requestSuccess(values);
        }
      };
    };
    return tx;
  }
};
globalThis.indexedDB = {
  open(_name, version) {
    const request = { result:db, error:null };
    queueMicrotask(() => {
      if (Number(version) >= 2) request.onupgradeneeded?.();
      request.onsuccess?.();
    });
    return request;
  }
};


return {stores,db,reads,get ops(){return writeOps;},clearOps(){writeOps=[];}};
}
