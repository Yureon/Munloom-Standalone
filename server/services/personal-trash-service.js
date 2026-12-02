'use strict';
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { atomicWriteJsonAsync, loadJsonWithBackupAsync } = require('../repositories/json-file-store');
const { safeUserId } = require('./user-state-service');

// This store contains account presentation choices only. It never touches library files.
function createPersonalTrashService({ userDataDir }) {
  const cache = new Map(), loads = new Map(), queues = new Map(), views = new WeakMap();
  const file = id => path.join(userDataDir, safeUserId(id), 'personal-trash.json');
  const invalid = () => Object.assign(new Error('Personal trash storage is unavailable.'), {statusCode:503});
  function remember(id, value) {
    cache.delete(id); cache.set(id, value);
    while (cache.size > 1 && (cache.size > 64 || [...cache.values()].reduce((sum,record)=>sum+record.hidden.size,0) > 160000)) cache.delete(cache.keys().next().value);
    return value;
  }
  async function read(userId) {
    const id = safeUserId(userId);
    if (cache.has(id)) return remember(id, cache.get(id));
    if (!loads.has(id)) loads.set(id, (async () => {
      const fs = require('node:fs/promises');
      let data;
      let exists=false;
      for(const candidate of [file(id),file(id)+'.bak']) {
        try {const stat=await fs.lstat(candidate);if(!stat.isFile()||stat.size>32*1024*1024)throw invalid();exists=true;}
        catch(error){if(error.code!=='ENOENT')throw error;}
      }
      if(exists){
        const result=await loadJsonWithBackupAsync(file(id),null);
        if(!result.ok||!result.data||!Array.isArray(result.data.items))throw invalid();
        data=result.data;
      }else data={revision:'empty',items:[]};
      if (data.items.length > 100000 || data.items.some(item => !item || typeof item.id !== 'string' || !Array.isArray(item.paths) || item.paths.some(value => typeof value !== 'string') || !Array.isArray(item.novelIds) || item.novelIds.some(value => typeof value !== 'string'))) throw invalid();
      return remember(id, { ...data, hidden:new Set(data.items.flatMap(item => item.novelIds)) });
    })().finally(() => loads.delete(id)));
    return loads.get(id);
  }
  function update(userId, operation, authorize = () => true) {
    const id = safeUserId(userId);
    const task = (queues.get(id) || Promise.resolve()).catch(() => {}).then(async () => {
      const current = await read(id);
      if (!authorize()) throw Object.assign(new Error('Library access denied.'), {statusCode:403});
      const items = operation(current.items);
      if (items.length > 100000) throw Object.assign(new Error('Personal trash limit reached. Restore some items first.'), {statusCode:413});
      if(items === current.items)return current;
      const data = { revision:randomUUID(), items };
      if (Buffer.byteLength(JSON.stringify(data)) > 32 * 1024 * 1024) throw Object.assign(new Error('Personal trash limit reached.'), {statusCode:413});
      await atomicWriteJsonAsync(file(id), data);
      return remember(id, { ...data, hidden:new Set(items.flatMap(item => item.novelIds)) });
    });
    const tail = task.catch(() => {}).finally(() => { if (queues.get(id) === tail) queues.delete(id); });
    queues.set(id, tail); return task;
  }
  async function hide(userId, entries, authorize) {
    return update(userId, current => {
      const known = new Set(current.map(item => item.id));
      const added=entries.filter(item=>!known.has(item.id));
      return added.length ? [...current,...added.map(item=>({...item,deletedAt:Date.now()}))] : current;
    }, authorize);
  }
  async function restore(userId, ids, authorize) {
    const wanted = new Set(ids);
    return update(userId, current => current.some(item=>wanted.has(item.id)) ? current.filter(item => !wanted.has(item.id)) : current, authorize);
  }
  function filter(source, record) {
    if (!record.hidden.size) return source;
    let entries = views.get(source);
    if (!entries) { entries = new Map(); views.set(source, entries); }
    if (entries.has(record)) return entries.get(record);
    const filtered = source.filter(novel => !record.hidden.has(String(novel.id)));
    if (filtered.length <= 160000) {
      entries.set(record, filtered);
      let refs = [...entries.values()].reduce((sum, rows) => sum + rows.length, 0);
      while (entries.size > 1 && (entries.size > 4 || refs > 160000)) { const key = entries.keys().next().value; refs -= entries.get(key).length; entries.delete(key); }
    }
    return filtered;
  }
  return { read, hide, restore, filter };
}
module.exports = { createPersonalTrashService };
