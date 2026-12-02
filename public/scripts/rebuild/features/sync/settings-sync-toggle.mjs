import { loadLocal, saveLocal } from '../../core/storage.mjs';
import { SETTINGS_SHARING_POLICY as policy } from './settings-sharing-policy.mjs';

const KEY='settingsSyncEnabled.v900',SCOPE_KEY='settingsSyncScopes.v1024';
export const DEVICE_ONLY_PREF_KEYS=new Set(policy.deviceOnly);
export const READER_LAYOUT_PREF_KEYS=new Set(policy.deviceOnly.filter(key=>!['gamepad','settingsMainTab','viewerSubTab','funcSubTab','searchByFilename','customCssDevice','fontFamilyDevice'].includes(key)));
export const FONT_PREF_KEYS=new Set(policy.scopes.font);
const retired=new Set(policy.retired),common=new Set(policy.common);
const categories=new Map(Object.entries(policy.scopes).flatMap(([scope,keys])=>keys.map(key=>[key,scope])));
const known=new Set([...common,...categories.keys(),...DEVICE_ONLY_PREF_KEYS]);
export function isSettingsSyncEnabled(){return loadLocal(KEY,true)!==false;}
export function setSettingsSyncEnabled(enabled){return saveLocal(KEY,!!enabled);}
export function getSettingsSyncScopes(){
  const saved=loadLocal(SCOPE_KEY,null);
  const legacy=saved?null:loadLocal('settingsSyncScopes.v901',{});
  const source=saved&&typeof saved==='object'?saved:{font:legacy?.font!==false,reading:legacy?.layout===true};
  return Object.fromEntries(Object.entries(policy.defaultScopes).map(([key,fallback])=>[key,typeof source[key]==='boolean'?source[key]:fallback]));
}
export function setSettingsSyncScope(scope,enabled){
  if(scope==='layout')scope='reading';
  if(!Object.hasOwn(policy.scopes,scope))return false;
  return saveLocal(SCOPE_KEY,{...getSettingsSyncScopes(),[scope]:!!enabled});
}
export const isRetiredPreference=key=>retired.has(key);
export const isKnownPreference=key=>known.has(key);
const tracked=(key,scopes)=>known.has(key)&&!DEVICE_ONLY_PREF_KEYS.has(key)&&(common.has(key)||scopes[categories.get(key)]===true);
export function isPreferenceTracked(key){
  if(!known.has(key)||DEVICE_ONLY_PREF_KEYS.has(key))return false;
  return common.has(key)||getSettingsSyncScopes()[categories.get(key)]===true;
}
export function isPreferenceShared(key){return isSettingsSyncEnabled()&&isPreferenceTracked(key);}
export const isDeviceScopedPreference=key=>known.has(key);
export function filterTrackedViewerPrefs(prefs={}){const scopes=getSettingsSyncScopes();return Object.fromEntries(Object.entries(prefs||{}).filter(([key])=>tracked(key,scopes)));}
export function filterSharedViewerPrefs(prefs={}){return isSettingsSyncEnabled()?filterTrackedViewerPrefs(prefs):{};}
export function filterDeviceViewerPrefs(prefs={}){const enabled=isSettingsSyncEnabled(),scopes=getSettingsSyncScopes();return Object.fromEntries(Object.entries(prefs||{}).filter(([key])=>known.has(key)&&!(enabled&&tracked(key,scopes))).map(([key,value])=>[key,key==='gamepad'?{enabled:value?.enabled===true}:value]));}
