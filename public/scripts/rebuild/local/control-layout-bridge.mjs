import {normalizeControlLayout} from '../features/control-layout-model.mjs';
import {mergeLayoutPatch} from '../features/control-layout-patch.mjs';
import {getScopedStorageKey} from '../core/storage.mjs';
export const CONTROL_LAYOUT_BRIDGE_PASS='v1127-local-control-layout-bridge';
export const CONTROL_LAYOUT_BRIDGE_KEY='txt-reader.local-reader.control-layout.v1';
const maxAge=180*86400000,limit=256*1024;
const profiles=['phone','tablet','desktop'];
export const LOCAL_LIBRARY_LAYOUT_KEY=getScopedStorageKey('localLibraryControlLayout.v1','!device-local-library-v1!');
const clone=v=>JSON.parse(JSON.stringify(v));
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function read(storage){try{const raw=storage?.getItem?.(CONTROL_LAYOUT_BRIDGE_KEY);if(!raw||raw.length>limit)return null;const r=JSON.parse(raw);if(r.version!==1||typeof r.layout!=='object'||!r.layout||!Number.isFinite(r.updatedAt)||Date.now()-r.updatedAt>maxAge||r.updatedAt>Date.now()+60000)return null;return r;}catch{return null;}}
function write(storage,record){try{const raw=JSON.stringify(record);if(raw.length>limit)return false;storage.setItem(CONTROL_LAYOUT_BRIDGE_KEY,raw);return true;}catch{return false;}}
// Local shelf profiles are device-local, never account-wide pending edits.
// A missing profile inherits the last server layout until explicitly edited.
function readLocalProfiles(storage){
 try{const raw=storage?.getItem?.(LOCAL_LIBRARY_LAYOUT_KEY);if(!raw||raw.length>limit)return{};const value=JSON.parse(raw),out={};
 for(const profile of profiles)if(value?.[profile]&&typeof value[profile]==='object')out[profile]=normalizeControlLayout({library:{profiles:{[profile]:value[profile]}}}).library.profiles[profile];return out;}catch{return{};}
}
function saveLocalProfiles(storage,value){try{const raw=JSON.stringify(value);if(raw.length>limit)return false;storage.setItem(LOCAL_LIBRARY_LAYOUT_KEY,raw);return true;}catch{return false;}}
function migrateLegacyLibrary(storage,record){
 const overrides=readLocalProfiles(storage),legacy=record?.pending?.library?.profiles||{};let changed=false;
 for(const profile of profiles)if(!Object.hasOwn(overrides,profile)&&legacy[profile]&&typeof legacy[profile]==='object'){
  overrides[profile]=normalizeControlLayout({library:{profiles:{[profile]:legacy[profile]}}}).library.profiles[profile];changed=true;
 }
 return{overrides,persisted:!changed||saveLocalProfiles(storage,overrides)};
}
function sharedPending(pending){const out={};if(pending?.reader&&Object.keys(pending.reader.profiles||{}).length)out.reader=pending.reader;if(pending?.sheet)out.sheet=pending.sheet;return out;}
function remainingPending(record,migrated,shared){return !migrated&&record?.pending?.library?{...shared,library:record.pending.library}:shared;}
export function readBridgedControlLayout(storage=globalThis.localStorage){const r=read(storage);return r?normalizeControlLayout(r.layout):null;}
export function readLocalControlLayout(fallback=null,storage=globalThis.localStorage){
 const r=read(storage),model=normalizeControlLayout(r?.layout||fallback),{overrides}=migrateLegacyLibrary(storage,r);
 return normalizeControlLayout(mergeLayoutPatch(model,{library:{profiles:overrides}}));
}
export function readPendingBridgedControlLayout(accountId,storage=globalThis.localStorage){
 const r=read(storage);if(!accountId||r?.accountId!==String(accountId))return null;
 migrateLegacyLibrary(storage,r);const patch=sharedPending(r.pending);
 return Object.keys(patch).length?{patch:clone(patch),base:clone(r.base||{})}:null;
}
export function clearPendingBridgedControlLayout(accountId,expected,storage=globalThis.localStorage){
 const r=read(storage);if(!r||r.accountId!==String(accountId)||!equal(sharedPending(r.pending),expected))return false;
 const {persisted}=migrateLegacyLibrary(storage,r);r.pending=remainingPending(r,persisted,{});return write(storage,r);
}
export function publishBridgedControlLayout(layout,{accountId='',fromLocal=false,kind='',profile='',storage=globalThis.localStorage}={}){
 const old=read(storage),normalized=normalizeControlLayout(layout);
 if(fromLocal){
   if(kind==='library'&&profiles.includes(profile)){
    const {overrides}=migrateLegacyLibrary(storage,old);overrides[profile]=clone(normalized.library.profiles[profile]);return saveLocalProfiles(storage,overrides);
   }
   if(!old?.accountId)return false;
   const patch=kind==='sheet'?{sheet:clone(normalized.sheet)}:kind==='reader'&&profiles.includes(profile)?{reader:{profiles:{[profile]:clone(normalized.reader.profiles[profile])}}}:{};
   if(!Object.keys(patch).length)return false;
   const {persisted}=migrateLegacyLibrary(storage,old),pending=remainingPending(old,persisted,mergeLayoutPatch(sharedPending(old.pending),patch));
   const next=normalizeControlLayout(mergeLayoutPatch(old.layout,patch));
   if(equal(old.layout,next)&&equal(old.pending,pending))return false;
   return write(storage,{...old,layout:next,pending,updatedAt:Date.now()});
 }
 if(!accountId)return false;
 const same=old?.accountId===String(accountId),{persisted}=migrateLegacyLibrary(storage,old);
 const shared=same?sharedPending(old.pending):{},pending=remainingPending(old,persisted,shared);
 if(same&&equal(old.layout,normalized)&&equal(old.pending,pending))return false;
 return write(storage,{version:1,accountId:String(accountId),updatedAt:Date.now(),layout:normalized,
   base:same&&Object.keys(shared).length?(old.base||normalized):normalized,pending});
}
// Rebase an offline edit at the profile/sheet leaf; refuse conflicting leaves.
export function reconcileOfflineControlLayout({patch,base},remote){
 const server=normalizeControlLayout(remote),original=normalizeControlLayout(base),out={},conflicts=[];
 for(const kind of ['reader'])for(const [profile,value] of Object.entries(patch?.[kind]?.profiles||{})){
   if(!['phone','tablet','desktop'].includes(profile))continue;
   const before=original[kind].profiles[profile],now=server[kind].profiles[profile];
   if(!equal(before,now)&&!equal(now,value)){conflicts.push(`${kind}:${profile}`);continue;}
   if(!out[kind])out[kind]={profiles:{}};
   out[kind].profiles[profile]=clone(value);
 }
 if(patch?.sheet){if(!equal(original.sheet,server.sheet)&&!equal(server.sheet,patch.sheet))conflicts.push('sheet');else out.sheet=clone(patch.sheet);}
 return{patch:out,conflicts};
}
