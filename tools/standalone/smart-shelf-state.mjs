// Transfer only saved combined-shelf conditions; never credentials, handles,
// navigation history, adult-display policy or ordinary smart-shelf records.
import {loadLocal,saveLocal,removeLocal} from './scripts/rebuild/core/storage.mjs';
import {normalizeUnifiedConditions,navigationUnifiedConditions} from './unified-navigation.mjs';
export const SMART_SHELF_KEY='librarySmartShelvesStandalone';
export const SMART_SHELF_CHANGE='munloom-smart-shelves-change';
export const SMART_MAX_BYTES=512*1024;
const NAV_KEY='standaloneShelfNavigation.v1',REMEMBER_KEY='standaloneShelfRemember.v1';
const kinds=new Set(['all','ordinary','linked','opfs','remote-all','remote','remote-index']);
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
export function snapshotSmartShelves(){return validateSmartShelves(loadLocal(SMART_SHELF_KEY,[]));}
export function mergeSmartShelves(local,incoming){
 const rows=validateSmartShelves(local),peer=validateSmartShelves(incoming);let added=0,skipped=0,pins=rows.filter(r=>r.pinned).length;
 for(const row of peer){if(rows.some(r=>r.id===row.id||r.name.toLowerCase()===row.name.toLowerCase())||rows.length>=20){skipped++;continue;}const next={...row,pinned:row.pinned&&pins<3};try{validateSmartShelves([...rows,next]);}catch{skipped++;continue;}rows.push(next);if(next.pinned)pins++;added++;}
 return {rows,added,skipped};
}
export function restoreSmartShelves(incoming){const result=mergeSmartShelves(snapshotSmartShelves(),incoming);if(result.added){if(!saveLocal(SMART_SHELF_KEY,result.rows))throw Error('Unable to save smart shelves');if(typeof window!=='undefined')window.dispatchEvent(new Event(SMART_SHELF_CHANGE));}return {added:result.added,skipped:result.skipped};}
const bounded=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)?Math.max(min,Math.min(max,Math.round(v))):0;
function anchorId(value){if(typeof value!=='string'||value.length>4096)return '';try{const p=JSON.parse(value);if(Array.isArray(p)&&p.length===2&&['ordinary','linked','opfs','remote','remote-index'].includes(p[0])&&typeof p[1]==='string'&&p[1])return JSON.stringify(p);}catch{}return '';}
export function normalizeNavigation(value){try{if(value?.schema!==1)return null;const conditions=validateConditions(value.conditions);if(conditions.kind==='ordinary')return null;const a=value.anchor;const primary=anchorId(a?.anchorId),fallback=anchorId(a?.fallbackAnchorId);return {schema:1,conditions,anchor:primary||fallback?{anchorId:primary,anchorOffset:bounded(a?.anchorOffset,-100000,100000),fallbackAnchorId:fallback,fallbackAnchorOffset:bounded(a?.fallbackAnchorOffset,-100000,100000),scrollTop:bounded(a?.scrollTop,0,10000000)}:null,randomSeed:typeof value.randomSeed==='string'?value.randomSeed.slice(0,128):''};}catch{return null;}}
export function remembersShelf(){return loadLocal(REMEMBER_KEY,false)===true;}
export function setRememberShelf(enabled){if(!saveLocal(REMEMBER_KEY,enabled===true))return false;if(!enabled)removeLocal(NAV_KEY);return true;}
export function readShelfNavigation(){return remembersShelf()?normalizeNavigation(loadLocal(NAV_KEY,null)):null;}
export function saveShelfNavigation(value){if(!remembersShelf())return false;const state=normalizeNavigation(value);if(!state)return false;if(JSON.stringify(loadLocal(NAV_KEY,null))===JSON.stringify(state))return true;return saveLocal(NAV_KEY,state);}
export function clearShelfNavigation(){removeLocal(NAV_KEY);}
