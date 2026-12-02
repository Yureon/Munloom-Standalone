import {loadLocal,getScopedStorageKey} from '../core/storage.mjs';
import {captureSyncContext} from '../features/sync/sync-context.mjs';
import {applySharedGamepadBindings,sharedGamepadBindings} from '../features/settings/gamepad-model.mjs';
import {normalizeShortcutMap} from '../features/settings/shortcut-model.mjs';
import {DEVICE_SETTINGS_BRIDGE_KEY,readBridgedDeviceSettings} from './device-preferences-bridge.mjs';
function inputValues(source={},fallback={}){
 const next={};source=source||{};
 if(source.gamepad||source.gamepadBindings){
  const gamepad=applySharedGamepadBindings(source.gamepad||fallback.gamepad,source.gamepadBindings);
  if(source.gamepad)next.gamepadEnabled=gamepad.enabled;
  if(source.gamepadBindings||source.gamepad?.mappings||source.gamepad?.libraryMappings||source.gamepad?.deviceProfiles)next.gamepadBindings=sharedGamepadBindings(gamepad);
 }
 if(source.shortcuts)next.shortcuts=normalizeShortcutMap(source.shortcuts);
 for(const field of ['keyboardPresetId','keyboardPresets'])if(source[field]!==undefined)next[field]=source[field];
 return next;
}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
// Keep changed fields from both sources while hidden; an unrelated font/size
// snapshot must not replace a still-pending input change.
export function installLocalInputPreferences(app){
 app.localInputCleanup?.();
 const context=captureSyncContext(app),key=getScopedStorageKey('prefs');let pending={},queued=false,disposed=false;
 const current=()=>!disposed&&context.isCurrent();
 function flush(){
  queued=false;if(!current()||document.hidden)return;
  const values=pending;pending={};let changed=false;const effective=inputValues(app.state.prefs);
  const delta=Object.fromEntries(Object.entries(values).filter(([field,value])=>!same(effective[field],value)));
  if(Object.hasOwn(delta,'gamepadEnabled')||Object.hasOwn(delta,'gamepadBindings')){
   const gamepad=applySharedGamepadBindings({...app.state.prefs.gamepad,enabled:delta.gamepadEnabled??app.state.prefs.gamepad?.enabled},delta.gamepadBindings||sharedGamepadBindings(app.state.prefs.gamepad));
   app.state.prefs.gamepad=gamepad;app.state.prefs.gamepadBindings=sharedGamepadBindings(gamepad);changed=true;
  }
  for(const[field,value]of Object.entries(delta))if(field!=='gamepadEnabled'&&field!=='gamepadBindings'){app.state.prefs[field]=value;changed=true;}
  if(changed)window.dispatchEvent(new Event('txt-reader:hardware-prefs'));
 }
 function storage(event){
  if(!current()||event.key!==key&&event.key!==DEVICE_SETTINGS_BRIDGE_KEY)return;
  const bridged=event.key===DEVICE_SETTINGS_BRIDGE_KEY,source=bridged?readBridgedDeviceSettings():loadLocal('prefs',{}),next=inputValues(source,app.state.prefs),fallback=inputValues(app.state.prefs);let previous=fallback;
  if(event.oldValue!==null){try{const record=JSON.parse(event.oldValue);previous={...fallback,...inputValues(bridged?record?.settings:record,app.state.prefs)};}catch{return;}}
  let changed=false;for(const[field,value]of Object.entries(next))if(!same(previous[field],value)){pending[field]=value;changed=true;}
  if(!changed||queued||document.hidden)return;queued=true;queueMicrotask(flush);
 }
 const visible=()=>{if(!document.hidden&&Object.keys(pending).length)flush();},pagehide=event=>{if(!event.persisted)cleanup();};
 function cleanup(){disposed=true;pending={};window.removeEventListener('storage',storage);document.removeEventListener('visibilitychange',visible);window.removeEventListener('pagehide',pagehide);}
 window.addEventListener('storage',storage);document.addEventListener('visibilitychange',visible);window.addEventListener('pagehide',pagehide);app.localInputCleanup=cleanup;return cleanup;
}
