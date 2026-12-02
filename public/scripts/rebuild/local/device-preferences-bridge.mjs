import { SETTINGS_SHARING_POLICY } from '../features/sync/settings-sharing-policy.mjs';

// A same-origin, device-local bridge between the account reader and the
// completely offline local reader. Do not copy book data, auth or progress.
export const LOCAL_READER_DEVICE_BRIDGE_PASS = 'v1127-local-reader-shared-gamepad-outbox';
export const DEVICE_SETTINGS_BRIDGE_KEY = 'txt-reader.local-reader.device-settings.v1';
const MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000;
const MAX_BYTES = 256 * 1024;
const BLOCKED = new Set(['__proto__','prototype','constructor']);
const KEYS = new Set([
  ...SETTINGS_SHARING_POLICY.deviceOnly,
  ...SETTINGS_SHARING_POLICY.scopes.reading,
  // Keyboard presets may be device-scoped or account-scoped. A local reader
  // cannot ask the server which sharing scope is active while offline.
  'shortcuts','keyboardPresetId','keyboardPresets',
  // Model-specific mappings are shared by account, but a cached offline reader
  // must still be able to use the last successfully loaded account mapping.
  'gamepadBindings'
]);
const NON_READER_KEYS = new Set([
  'libraryVirtualRenderer','readerCache','serverCommNotify','serverCommNotifyInterval',
  'settingsMainTab','viewerSubTab','funcSubTab','searchByFilename','fontFamilyDevice'
]);
const DEVICE_ONLY = new Set(SETTINGS_SHARING_POLICY.deviceOnly);
const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
const copy = value => JSON.parse(JSON.stringify(value));
function project(prefs, includeShared = true) {
  if (!isObject(prefs)) return {};
  const out = {};
  for (const [key,value] of Object.entries(prefs)) {
    if (!KEYS.has(key) || NON_READER_KEYS.has(key) || BLOCKED.has(key) || (!includeShared && !DEVICE_ONLY.has(key))) continue;
    if (value === undefined || typeof value === 'function') continue;
    try { out[key] = copy(value); } catch {}
  }
  return out;
}
function read(storage) {
  try {
    const raw = storage?.getItem?.(DEVICE_SETTINGS_BRIDGE_KEY);
    if (!raw || raw.length > MAX_BYTES) return null;
    const record = JSON.parse(raw);
    if (record?.version !== 1 || !isObject(record.settings) || !isObject(record.pending) ||
      !Number.isFinite(record.updatedAt) || Date.now() - record.updatedAt > MAX_AGE_MS || record.updatedAt > Date.now()+60000) return null;
    return record;
  } catch { return null; }
}
export function readBridgedDeviceSettings(storage=globalThis.localStorage) {
  return project(read(storage)?.settings);
}
export function readPendingLocalDeviceSettings(storage=globalThis.localStorage,accountId='') {
  const r=read(storage);
  if(accountId && r?.accountId!==String(accountId))return {};
  return project(r?.pending, false);
}
export function clearPendingLocalDeviceSettings(storage=globalThis.localStorage,accountId='') {
  const record=read(storage);
  if(accountId && record?.accountId!==String(accountId))return false;
  if (!record || !Object.keys(record.pending).length) return false;
  record.pending={};
  try { storage.setItem(DEVICE_SETTINGS_BRIDGE_KEY,JSON.stringify(record));return true; } catch {return false;}
}
// Shared edits are associated with the last *authenticated* account. The
// offline reader must never replay a shared profile to another account.
export function readPendingLocalSharedSettings(accountId,storage=globalThis.localStorage) {
  const record=read(storage);
  if(!accountId || String(record?.accountId||'')!==String(accountId))return null;
  const bindings=record?.pendingShared?.gamepadBindings;
  return isObject(bindings)?{gamepadBindings:copy(bindings),base:copy(record.sharedBase?.gamepadBindings||{})}:null;
}
export function clearPendingLocalSharedSettings(accountId,expected,storage=globalThis.localStorage) {
  const record=read(storage);
  if(!record || !accountId || record.accountId!==String(accountId) || !isObject(record.pendingShared?.gamepadBindings))return false;
  if(JSON.stringify(record.pendingShared.gamepadBindings)!==JSON.stringify(expected))return false;
  record.pendingShared={};record.sharedBase={};
  try{storage.setItem(DEVICE_SETTINGS_BRIDGE_KEY,JSON.stringify(record));return true;}catch{return false;}
}
export function publishBridgedDeviceSettings(prefs,{fromLocal=false,accountId='',storage=globalThis.localStorage}={}) {
  const previous=read(storage);
  const values=project(prefs);
  const identity=fromLocal?String(previous?.accountId||''):String(accountId||'');
  const sameAccount=!previous?.accountId || previous.accountId===identity;
  const merged={...(sameAccount?previous?.settings:{}),...values};
  const pending={...(sameAccount?previous?.pending:{})};
  const pendingShared={...(sameAccount?previous?.pendingShared:{})};
  const sharedBase={...(sameAccount?previous?.sharedBase:{})};
  if (fromLocal && previous) {
    const before=previous.settings?.gamepadBindings,after=values.gamepadBindings;
    if(identity && isObject(before) && isObject(after) && JSON.stringify(before)!==JSON.stringify(after)) {
      if(!Object.hasOwn(pendingShared,'gamepadBindings'))sharedBase.gamepadBindings=copy(before);
      pendingShared.gamepadBindings=copy(after);
    }
    for (const [key,value] of Object.entries(values)) {
      if (!DEVICE_ONLY.has(key)) continue;
      if (JSON.stringify(previous?.settings?.[key]) !== JSON.stringify(value)) pending[key]=value;
    }
  }
  const settings=JSON.stringify(merged);
  if (settings.length > MAX_BYTES) return false;
  // Never refresh a localStorage entry while idle: serialization and disk IO
  // are reserved for actual setting changes.
  if (previous && JSON.stringify(previous.settings) === settings && JSON.stringify(previous.pending)===JSON.stringify(pending) && JSON.stringify(previous.pendingShared||{})===JSON.stringify(pendingShared) && previous.accountId===identity) return false;
  const record={version:1,updatedAt:Date.now(),settings:merged,pending,pendingShared,sharedBase,accountId:identity};
  try {storage.setItem(DEVICE_SETTINGS_BRIDGE_KEY,JSON.stringify(record));return true;} catch {return false;}
}
