import { readPendingRecord, writePendingRecord } from '../../core/pending-storage.mjs';
import { isPreferenceTracked, isRetiredPreference, filterSharedViewerPrefs } from './settings-sync-toggle.mjs';

export const PREFERENCE_SYNC_PENDING_PASS = 'v753-preference-sync-pending-pass';
export const PREFERENCE_SYNC_PENDING_STATUS_PASS = 'v767-preference-sync-pending-status-pass';
export const PREFERENCE_SYNC_PENDING_EVENT = 'txt-reader:preference-sync-pending';
export const PREFERENCE_SYNC_PENDING_STORAGE_KEY = 'preferenceSyncPending.v753';

function plainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function cleanViewerPrefs(value = {}) {
  if (!plainObject(value)) return {};
  const out = {};
  let count = 0;
  for (const [key, item] of Object.entries(value)) {
    if (!key || isRetiredPreference(key) || key === '__proto__' || key === 'prototype' || key === 'constructor') continue;
    out[key] = item;
    count += 1;
    if (count >= 128) break;
  }
  return out;
}


function pendingState(current = {}) {
  const viewerPrefs=cleanViewerPrefs(current.viewerPrefs);
  const eligible=filterSharedViewerPrefs(viewerPrefs);
  return { ...current,viewerPrefs,count:Object.keys(viewerPrefs).length,
    pausedCount:Object.keys(viewerPrefs).length-Object.keys(eligible).length,
    conflictCount:(current.conflicts||[]).length,
    volatile:current.storage==='memory',updatedAt:Number(current.updatedAt)||0,pass:PREFERENCE_SYNC_PENDING_STATUS_PASS };
}
function emitPendingPreferenceSync(current) {
  const detail=pendingState(current);
  try { globalThis.dispatchEvent?.(new CustomEvent(PREFERENCE_SYNC_PENDING_EVENT,{detail})); } catch {}
  return detail;
}
export function getPendingPreferenceSyncStatus() { return pendingState(readPendingPreferenceSync()); }
export function readPendingPreferenceSync() {
  const raw=readPendingRecord(PREFERENCE_SYNC_PENDING_STORAGE_KEY);
  // Reading a paused scope must never rewrite or delete its unsent changes.
  return {...raw,viewerPrefs:cleanViewerPrefs(raw.viewerPrefs),bases:Object.fromEntries(Object.entries(raw.bases||{}).filter(([key])=>!isRetiredPreference(key))),conflicts:Array.isArray(raw.conflicts)?raw.conflicts.filter(key=>!isRetiredPreference(key)):[],pass:PREFERENCE_SYNC_PENDING_PASS};
}
function save(current) {
  const next=writePendingRecord(PREFERENCE_SYNC_PENDING_STORAGE_KEY,current);
  emitPendingPreferenceSync(next);return next;
}
export function reconcilePendingPreferenceConflicts(serverPrefs={},version=0) {
  const current=readPendingPreferenceSync(),conflicts=[];
  for(const [key,value] of Object.entries(current.viewerPrefs)) {
    const base=current.bases[key];
    if(JSON.stringify(serverPrefs[key])===JSON.stringify(value))continue;
    if(base && JSON.stringify(base.value)===JSON.stringify(serverPrefs[key]) && base.exists===Object.hasOwn(serverPrefs,key))continue;
    // Legacy entries without a baseline are held if a newer remote value exists.
    if(base || Object.hasOwn(serverPrefs,key))conflicts.push(key);
  }
  if(JSON.stringify(conflicts)!==JSON.stringify(current.conflicts))return save({...current,conflicts,remoteVersion:version});
  return current;
}
export function resolvePendingPreferenceConflicts(useLocal,serverPrefs={}) {
  const current=readPendingPreferenceSync(),viewerPrefs={...current.viewerPrefs},bases={...current.bases};
  for(const key of current.conflicts) {
    if(useLocal)bases[key]={exists:Object.hasOwn(serverPrefs,key),value:serverPrefs[key]};
    else {delete viewerPrefs[key];delete bases[key];}
  }
  return save({...current,viewerPrefs,bases,conflicts:[]});
}

export function recordPendingViewerPrefs(patch = {}, options={}) {
  const current=readPendingPreferenceSync();
  const delta=Object.fromEntries(Object.entries(cleanViewerPrefs(patch)).filter(([key])=>isPreferenceTracked(key)||Object.hasOwn(current.viewerPrefs,key)));
  if(!Object.keys(delta).length)return current;
  const bases={...current.bases};
  for(const key of Object.keys(delta))if(!Object.hasOwn(bases,key)&&options.basePrefs)bases[key]={exists:Object.hasOwn(options.basePrefs,key),value:options.basePrefs[key]};
  return save({...current,viewerPrefs:{...current.viewerPrefs,...delta},bases});
}
export function clearPendingViewerPrefsIfMatched(sentPatch = {}, { confirmedPrefs } = {}) {
  const current=readPendingPreferenceSync(),viewerPrefs={...current.viewerPrefs},bases={...current.bases};
  const rebased = new Set();
  for(const [key,value] of Object.entries(cleanViewerPrefs(sentPatch))) {
    if(Object.hasOwn(viewerPrefs,key)&&JSON.stringify(viewerPrefs[key])===JSON.stringify(value)){delete viewerPrefs[key];delete bases[key];}
    else if (Object.hasOwn(viewerPrefs,key) && plainObject(confirmedPrefs) && Object.hasOwn(confirmedPrefs,key) && JSON.stringify(confirmedPrefs[key])===JSON.stringify(value)) {
      // The user edited this key again while our own write was in flight. Its
      // accepted value is a new baseline, not a conflicting edit from a device.
      bases[key] = { exists:true, value:confirmedPrefs[key] };
      rebased.add(key);
    }
  }
  return save({...current,viewerPrefs,bases,conflicts:current.conflicts.filter(key=>Object.hasOwn(viewerPrefs,key)&&!rebased.has(key))});
}

export function overlayPendingViewerPrefs(prefs = {}, pending = readPendingPreferenceSync()) {
  const base = plainObject(prefs) ? prefs : {};
  const viewerPrefs = cleanViewerPrefs(pending?.viewerPrefs);
  return Object.keys(viewerPrefs).length ? { ...base, ...viewerPrefs } : base;
}
