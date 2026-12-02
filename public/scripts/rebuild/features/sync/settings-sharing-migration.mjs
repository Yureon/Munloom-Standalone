import { loadLocal, saveLocal } from '../../core/storage.mjs';
import { readPendingRecord, writePendingRecord } from '../../core/pending-storage.mjs';
import { filterDeviceViewerPrefs, DEVICE_ONLY_PREF_KEYS, getSettingsSyncScopes, isPreferenceShared } from './settings-sync-toggle.mjs';

const MARKER='settingsSharingPolicy.v1024',SHARED='preferenceSyncPending.v753',DEVICE='pendingDevicePrefs.v1009';
// Seed only preferences that actually existed in this browser, never another
// device's old shared geometry or a fresh browser's manufactured defaults.
export function migrateSettingsSharingPolicy(localPrefs={},deviceId='') {
  if(loadLocal(MARKER,0)>=2 || !deviceId)return localPrefs;
  const shared=readPendingRecord(SHARED),device=readPendingRecord(DEVICE);
  const moved=Object.fromEntries(Object.entries(shared.viewerPrefs||{}).filter(([key])=>DEVICE_ONLY_PREF_KEYS.has(key)||(['shortcuts','keyboardPresetId','keyboardPresets'].includes(key)&&!isPreferenceShared('shortcuts'))));
  const existing=device.deviceId===deviceId?device.prefs||{}:{};
  const devicePrefs={...filterDeviceViewerPrefs(localPrefs),...moved,...existing};
  const next={...localPrefs,...moved,...existing};
  // Never drop the old outbox until both replacement records are durable.
  if(!saveLocal('prefs',next))return next;
  const saved=Object.keys(devicePrefs).length?writePendingRecord(DEVICE,{deviceId,prefs:devicePrefs}):{storage:'local'};
  if(saved.storage!=='local')return next;
  if(Object.keys(moved).length){
    const keep=([key])=>!Object.hasOwn(moved,key);
    const result=writePendingRecord(SHARED,{...shared,viewerPrefs:Object.fromEntries(Object.entries(shared.viewerPrefs||{}).filter(keep)),bases:Object.fromEntries(Object.entries(shared.bases||{}).filter(keep)),conflicts:(shared.conflicts||[]).filter(key=>!Object.hasOwn(moved,key))});
    if(result.storage!=='local')return next;
  }
  if(saveLocal('settingsSyncScopes.v1024',getSettingsSyncScopes()))saveLocal(MARKER,2);
  return next;
}
