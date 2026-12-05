// Transfer only saved combined-shelf conditions; never credentials, handles,
// navigation history, adult-display policy or ordinary smart-shelf records.
import {loadLocal,saveLocal,removeLocal,getScopedStorageKey} from './scripts/rebuild/core/storage.mjs';
import {normalizeUnifiedConditions,navigationUnifiedConditions} from './unified-navigation.mjs';
export const SMART_SHELF_KEY='librarySmartShelvesStandalone';
export const SMART_LEDGER_KEY='librarySmartShelvesStandalone.v2';
export const SMART_SHELF_CHANGE='munloom-smart-shelves-change';
export const SMART_MAX_BYTES=512*1024;
const NAV_KEY='standaloneShelfNavigation.v1',REMEMBER_KEY='standaloneShelfRemember.v1';
import {originKinds} from './shelf-origin.mjs';
const kinds=new Set(['all','stored','ordinary','linked','opfs','remote-all','remote','remote-index',...originKinds]);
function validateConditions(row){
 if(!row||typeof row!=='object'||!kinds.has(row.kind)||typeof row.folder!=='string'||typeof row.query!=='string'||!['all','favorites','recent'].includes(row.scope)||!['title','recent','random'].includes(row.sort)||!['shelf','files','explorer'].includes(row.view)||!row.details||typeof row.details!=='object'||Array.isArray(row.details))throw Error('Invalid smart shelf conditions');
 const normalized=normalizeUnifiedConditions(row);
 if(row.folder&&!normalized.folder||!navigationUnifiedConditions(normalized))throw Error('Invalid smart shelf folder');
 // Reject malformed filter input rather than accidentally widening the search.
 for(const [key,values] of Object.entries(row.details))if(!Object.hasOwn(normalized.details,key)||!Array.isArray(values)||values.length>64||values.some(v=>typeof v!=='string'||!v.trim()||v.length>512))throw Error('Invalid smart shelf filters');
 if(row.query.length>512)throw Error('Invalid smart shelf query');
 return normalized;
}
export function validateSmartShelves(rows){
 if(!Array.isArray(rows)||rows.length>20)throw Error('Invalid smart shelf collection');
 const ids=new Set(),names=new Set();let pins=0;
 const result=rows.map(row=>{const name=typeof row?.name==='string'?row.name.trim().normalize('NFC'):'';if(!name||name.length>40||typeof row.id!=='string'||!/^[a-f0-9]{32}$/.test(row.id)||ids.has(row.id)||names.has(name.toLowerCase())||typeof row.pinned!=='boolean')throw Error('Invalid smart shelf identity');ids.add(row.id);names.add(name.toLowerCase());if(row.pinned&&++pins>3)throw Error('Too many pinned smart shelves');return {id:row.id,name,pinned:row.pinned,...validateConditions(row)};});
 if(new TextEncoder().encode(JSON.stringify(result)).length>SMART_MAX_BYTES)throw Error('Smart shelf collection exceeds 512 KiB');return result;
}
// Versioned, source-independent saved-view records. Revisions are logical
// counters, not clocks. IDs are immutable and a deletion always wins for
// the same ID; a later creation uses a new ID. No time-based tombstone GC.
const MAX_LEDGER_RECORDS=2048,MAX_REVISION=Number.MAX_SAFE_INTEGER-1;
const compareText=(a,b)=>a<b?-1:a>b?1:0;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const bytes=value=>new TextEncoder().encode(JSON.stringify(value)).length;
const validId=id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id);
const emptyLedger=()=>({schema:1,records:[]});
export function validateSmartShelfLedger(value){
 if(value?.schema!==1||!Array.isArray(value.records)||value.records.length>MAX_LEDGER_RECORDS)throw Error('Invalid smart shelf ledger');
 const seen=new Set(),records=value.records.map(record=>{
  if(!validId(record?.id)||seen.has(record.id)||!Number.isSafeInteger(record.rev)||record.rev<0||record.rev>MAX_REVISION)throw Error('Invalid smart shelf revision');seen.add(record.id);
  if(record.deleted===true){if(record.row!==undefined||record.order!==undefined)throw Error('Invalid smart shelf deletion');return {id:record.id,rev:record.rev,deleted:true};}
  if(record.deleted!==undefined||!Number.isSafeInteger(record.order)||record.order<0||record.order>MAX_REVISION||record.row?.id!==record.id)throw Error('Invalid smart shelf record');
  return {id:record.id,rev:record.rev,order:record.order,row:validateSmartShelves([record.row])[0]};
 }).sort((a,b)=>compareText(a.id,b.id));
 const result={schema:1,records};if(bytes(result)>SMART_MAX_BYTES)throw Error('Smart shelf ledger exceeds 512 KiB');return result;
}
export function legacySmartShelfLedger(rows){return validateSmartShelfLedger({schema:1,records:validateSmartShelves(rows).map((row,order)=>({id:row.id,rev:0,order,row}))});}
export function projectSmartShelfLedger(ledger){
 const live=validateSmartShelfLedger(ledger).records.filter(r=>!r.deleted).sort((a,b)=>a.order-b.order||compareText(a.id,b.id));
 // Concurrent creation may exceed the UI capacity or use the same name.
 // Keep all records, show a deterministic first 20, and disambiguate names
 // without rewriting their underlying saved conditions. Pins beyond 3 remain
 // recorded, not silently turned into user unpin operations.
 const names=new Set(),rows=[];let pins=0;
 for(const record of live.slice(0,20)){
  let name=record.row.name;for(let n=1;names.has(name.toLowerCase());n++){const suffix=` (${n})`;name=record.row.name.slice(0,40-suffix.length)+suffix;}
  names.add(name.toLowerCase());const pinned=record.row.pinned&&pins<3;if(pinned)pins++;rows.push({...record.row,name,pinned});
 }
 return {rows,overflow:Math.max(0,live.length-20),pinOverflow:Math.max(0,live.filter(r=>r.row.pinned).length-3)};
}
export function mergeSmartShelfLedgers(a,b){
 const left=validateSmartShelfLedger(a),right=validateSmartShelfLedger(b),records=new Map(left.records.map(r=>[r.id,r]));
 for(const next of right.records){const old=records.get(next.id);if(!old||(!old.deleted&&next.deleted)||!!old.deleted===!!next.deleted&&(next.rev>old.rev||next.rev===old.rev&&compareText(JSON.stringify(next),JSON.stringify(old))>0))records.set(next.id,next);}
 return validateSmartShelfLedger({schema:1,records:[...records.values()]});
}
// A legacy snapshot has no version or tombstone. It may only introduce a
// previously unseen ID, never overwrite a versioned record or resurrect it.
export function mergeLegacySmartShelfLedger(ledger,rows){
 const current=validateSmartShelfLedger(ledger),peer=legacySmartShelfLedger(rows),known=new Set(current.records.map(r=>r.id));
 const projection=projectSmartShelfLedger(current).rows;const names=new Set(projection.map(r=>r.name.toLowerCase()));let count=projection.length,pins=projection.filter(r=>r.pinned).length,order=Math.max(-1,...current.records.filter(r=>!r.deleted).map(r=>r.order));const additions=[];
 for(const record of peer.records.sort((a,b)=>a.order-b.order)){if(known.has(record.id)||names.has(record.row.name.toLowerCase())||count>=20)continue;const row={...record.row,pinned:record.row.pinned&&pins<3};if(row.pinned)pins++;count++;names.add(row.name.toLowerCase());additions.push({...record,order:++order,row});}
 return validateSmartShelfLedger({schema:1,records:[...current.records,...additions]});
}
// Both fields may be present for compatibility with older additive readers.
// Reject disagreeing projections before any restore writes.
export function readSmartShelfFields(fields){
 const ledger=fields.smartShelfLedger===undefined?null:validateSmartShelfLedger(fields.smartShelfLedger);
 const rows=fields.smartShelves===undefined?null:validateSmartShelves(fields.smartShelves);
 const projected=ledger?projectSmartShelfLedger(ledger).rows:null;
 if(projected&&rows&&!same(projected,rows))throw Error('Smart shelf snapshot projection mismatch');
 return {smartShelves:projected||rows||[],smartShelfLedger:ledger};
}
export function writeSmartShelfFields(rows=null,ledger=null){
 const fields=readSmartShelfFields({...rows===null?{}:{smartShelves:rows},...ledger===null?{}:{smartShelfLedger:ledger}});
 return {...fields.smartShelves.length?{smartShelves:fields.smartShelves}:{},...fields.smartShelfLedger?.records.length?{smartShelfLedger:fields.smartShelfLedger}:{}};
}
export function snapshotSmartShelfLedger(){
 // Test/worker callers without localStorage have no device shelf state.
 if(typeof localStorage==='undefined')return emptyLedger();
 const raw=localStorage.getItem(getScopedStorageKey(SMART_LEDGER_KEY));
 if(raw!==null)return validateSmartShelfLedger(JSON.parse(raw));
 return legacySmartShelfLedger(loadLocal(SMART_SHELF_KEY,[]));
}
export function snapshotSmartShelves(){return projectSmartShelfLedger(snapshotSmartShelfLedger()).rows;}
export function smartShelfOverflow(){return projectSmartShelfLedger(snapshotSmartShelfLedger()).overflow;}
function commitLedger(before,after){
 if(same(before,after))return false;
 if(!saveLocal(SMART_LEDGER_KEY,after))throw Error('Unable to save smart shelf ledger');
 // The ledger is the only authority; a single storage write commits edits
 // and deletions together. No mirrored legacy write can partially succeed.
 if(typeof window!=='undefined')window.dispatchEvent(new Event(SMART_SHELF_CHANGE));return true;
}
export function editSmartShelfLedger(ledger,nextRows){
 const before=validateSmartShelfLedger(ledger),next=validateSmartShelves(nextRows),visible=projectSmartShelfLedger(before).rows,previous=new Map(visible.map(row=>[row.id,row])),target=new Map(next.map(row=>[row.id,row]));
 const records=new Map(before.records.map(r=>[r.id,r]));let revision=Math.max(0,...before.records.map(r=>r.rev)),order=Math.max(-1,...before.records.filter(r=>!r.deleted).map(r=>r.order));
 for(const old of visible)if(!target.has(old.id))records.set(old.id,{id:old.id,rev:++revision,deleted:true});
 for(const row of next){const old=previous.get(row.id),record=records.get(row.id);
  if(old){if(same(old,row))continue;const value={...record.row};for(const key of Object.keys(row))if(!same(old[key],row[key]))value[key]=row[key];records.set(row.id,{...record,rev:++revision,row:value});}
  else{if(record)throw Error('Smart shelf ID already exists or was deleted');records.set(row.id,{id:row.id,rev:++revision,order:++order,row});}
 }
 return validateSmartShelfLedger({schema:1,records:[...records.values()]});
}
export function writeSmartShelves(rows,expected){
 const before=snapshotSmartShelfLedger();if(expected&&!same(projectSmartShelfLedger(before).rows,expected))throw Error('Smart shelves changed; reopen and retry');const after=editSmartShelfLedger(before,rows);commitLedger(before,after);return true;
}
// Manual restore stays additive. Carry tombstones only for previously unseen
// IDs so an imported historical archive cannot delete a current local shelf.
// Do not flatten the complete sync ledger into the bounded visible projection.
export function restoreSmartShelfBackup(rows,ledger=null){
 const before=snapshotSmartShelfLedger();let after=before;
 if(ledger){const incoming=validateSmartShelfLedger(ledger),known=new Set(before.records.map(r=>r.id));after=validateSmartShelfLedger({schema:1,records:[...before.records,...incoming.records.filter(r=>r.deleted&&!known.has(r.id))]});}
 after=mergeLegacySmartShelfLedger(after,rows);const oldIds=new Set(before.records.map(r=>r.id)),added=after.records.filter(r=>!r.deleted&&!oldIds.has(r.id)).length;commitLedger(before,after);return {added,skipped:rows.length-added};
}
export function restoreSmartShelfSync(rows,ledger=null){
 const before=snapshotSmartShelfLedger(),after=ledger?mergeSmartShelfLedgers(before,ledger):mergeLegacySmartShelfLedger(before,rows);const old=new Map(before.records.map(r=>[r.id,r]));let added=0,updated=0,deleted=0,changes=0;
 for(const r of after.records){const prior=old.get(r.id);if(same(prior,r))continue;changes++;if(r.deleted){if(prior&&!prior.deleted)deleted++;}else if(!prior)added++;else updated++;}
 commitLedger(before,after);return {added,updated,deleted,changes,overflow:projectSmartShelfLedger(after).overflow};
}
export function mergeSmartShelves(local,incoming){
 const rows=validateSmartShelves(local),peer=validateSmartShelves(incoming);let added=0,skipped=0,pins=rows.filter(r=>r.pinned).length;
 for(const row of peer){if(rows.some(r=>r.id===row.id||r.name.toLowerCase()===row.name.toLowerCase())||rows.length>=20){skipped++;continue;}const next={...row,pinned:row.pinned&&pins<3};try{validateSmartShelves([...rows,next]);}catch{skipped++;continue;}rows.push(next);if(next.pinned)pins++;added++;}
 return {rows,added,skipped};
}
export function restoreSmartShelves(incoming){return restoreSmartShelfBackup(validateSmartShelves(incoming));}
const bounded=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)?Math.max(min,Math.min(max,Math.round(v))):0;
function anchorId(value){if(typeof value!=='string'||value.length>4096)return '';try{const p=JSON.parse(value);if(Array.isArray(p)&&p.length===2&&['ordinary','linked','opfs','remote','remote-index'].includes(p[0])&&typeof p[1]==='string'&&p[1])return JSON.stringify(p);}catch{}return '';}
export function normalizeNavigation(value){try{if(value?.schema!==1)return null;const conditions=validateConditions(value.conditions);if(conditions.kind==='ordinary')return null;const a=value.anchor;const primary=anchorId(a?.anchorId),fallback=anchorId(a?.fallbackAnchorId);return {schema:1,conditions,anchor:primary||fallback?{anchorId:primary,anchorOffset:bounded(a?.anchorOffset,-100000,100000),fallbackAnchorId:fallback,fallbackAnchorOffset:bounded(a?.fallbackAnchorOffset,-100000,100000),scrollTop:bounded(a?.scrollTop,0,10000000)}:null,randomSeed:typeof value.randomSeed==='string'?value.randomSeed.slice(0,128):''};}catch{return null;}}
export function remembersShelf(){return loadLocal(REMEMBER_KEY,false)===true;}
export function setRememberShelf(enabled){if(!saveLocal(REMEMBER_KEY,enabled===true))return false;if(!enabled)removeLocal(NAV_KEY);return true;}
export function readShelfNavigation(){return remembersShelf()?normalizeNavigation(loadLocal(NAV_KEY,null)):null;}
export function saveShelfNavigation(value){if(!remembersShelf())return false;const state=normalizeNavigation(value);if(!state)return false;if(JSON.stringify(loadLocal(NAV_KEY,null))===JSON.stringify(state))return true;return saveLocal(NAV_KEY,state);}
export function clearShelfNavigation(){removeLocal(NAV_KEY);}
