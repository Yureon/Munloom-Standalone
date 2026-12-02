// Opt-in bounded LWW operation ledger, including explicit tombstones. Device
// clock (Lamport) is persisted in the same transaction as canonical reading data.
// Book/file deletion is NOT part of this ledger.
const ID=/^local-[a-f0-9]{64}$/,DEVICE=/^[a-f0-9-]{36}$/i,MAX_ROWS=4096,MAX_BYTES=512*1024,MAX_CLOCK=Number.MAX_SAFE_INTEGER-10000;
const error=()=>Error('Invalid or oversized reading sync ledger');
const json=v=>JSON.stringify(v,(_k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const same=(a,b)=>json(a)===json(b);
const key=r=>JSON.stringify([r.field,r.novelId,r.id]);
function validateRow(r){if(!r||!['bookmarks','favorites'].includes(r.field)||!ID.test(r.novelId)||typeof r.id!=='string'||!r.id.length||r.id.length>256||!DEVICE.test(r.device)||!Number.isSafeInteger(r.clock)||r.clock<=0||r.clock>MAX_CLOCK)throw error();
 if(r.field==='favorites'){if(r.id!==r.novelId||!(r.value===null||r.value===r.novelId))throw error();}
 else if(r.value!==null&&(!r.value||typeof r.value!=='object'||Array.isArray(r.value)||r.value.id!==r.id||r.value.novelId!==r.novelId||json(r.value).length>8192))throw error();return r;}
export function validateReadingLedger(ledger){if(!ledger||ledger.schema!==1||!Array.isArray(ledger.rows)||ledger.rows.length>MAX_ROWS||new TextEncoder().encode(json(ledger)).length>MAX_BYTES)throw error();const seen=new Set();for(const r of ledger.rows){validateRow(r);const k=key(r);if(seen.has(k))throw error();seen.add(k);}return ledger;}
function records(shared){const map=new Map();for(const b of shared.bookmarks||[]){if(ID.test(b?.novelId)&&typeof b.id==='string'&&b.id.length&&b.id.length<=256&&json(b).length<=8192){const r={field:'bookmarks',novelId:b.novelId,id:b.id,value:b};map.set(key(r),r);}}for(const id of shared.favorites||[]){if(ID.test(id)){const r={field:'favorites',novelId:id,id,value:id};map.set(key(r),r);}}return map;}
const newer=(a,b)=>a.clock>b.clock||a.clock===b.clock&&a.device>b.device;
export function reconcileReading(current,{incoming=null,allowedIds=null,deviceId=()=>crypto.randomUUID()}={}){
 const saved=current.standaloneReadingSync,device=saved?.device||deviceId();if(!DEVICE.test(device))throw error();
 const initial=saved?.ledger?validateReadingLedger(saved.ledger):{schema:1,rows:[]};const map=new Map(initial.rows.map(r=>[key(r),r]));const shared=current.shared||{},actual=records(shared);let clock=Math.max(saved?.clock||0,...initial.rows.map(r=>r.clock));if(!Number.isSafeInteger(clock)||clock<0||clock>MAX_CLOCK)throw error();
 const put=(r,value)=>{if(++clock>MAX_CLOCK)throw error();map.set(key(r),{field:r.field,novelId:r.novelId,id:r.id,value,clock,device});};
 // Observe local changes before merging remote data. Deleting a bookmark or
 // favorite creates a tombstone; a later explicit re-add receives a new clock.
 for(const [k,r] of actual)if(!same(map.get(k)?.value,r.value))put(r,r.value);
 for(const [k,r] of map)if(r.value!==null&&!actual.has(k))put(r,null);
 if(incoming){for(const r of validateReadingLedger(incoming).rows){if(allowedIds&&!allowedIds.has(r.novelId))continue;clock=Math.max(clock,r.clock);const old=map.get(key(r));if(old&&old.clock===r.clock&&old.device===r.device&&!same(old.value,r.value))throw error();if(!old||newer(r,old))map.set(key(r),r);}}
 const ledger=validateReadingLedger({schema:1,rows:[...map.values()].sort((a,b)=>key(a)<key(b)?-1:key(a)>key(b)?1:0)});
 // Preserve legacy records which are not eligible for the sync protocol.
 const bookmarks=(shared.bookmarks||[]).filter(b=>!actual.has(key({field:'bookmarks',novelId:b?.novelId,id:b?.id}))),favorites=(shared.favorites||[]).filter(id=>!ID.test(id));
 for(const r of ledger.rows)if(r.value!==null){if(r.field==='bookmarks')bookmarks.push(r.value);else favorites.push(r.value);}
 return {...current,shared:incoming?{...shared,bookmarks,favorites}:shared,standaloneReadingSync:{device,clock,ledger}};
}

// Reuse the same known-ID filter for snapshot merging and lazy per-book hydration.
export function selectReadingProgress(progress={},allowedIds){
 const allowed=new Set(allowedIds),keep=v=>allowed.has(v?.novelId),filtered={lastRead:keep(progress.lastRead)?progress.lastRead:null};
 for(const field of ['byNovel','readMeta','workAnchors'])filtered[field]=Object.fromEntries(Object.entries(progress[field]||{}).filter(([,v])=>keep(v)));
 filtered.positions=Object.fromEntries(Object.entries(progress.positions||{}).filter(([k])=>allowed.has(/^pos-(local-[a-f0-9]{64})(?:-|$)/.exec(k)?.[1])));
 return filtered;
}
