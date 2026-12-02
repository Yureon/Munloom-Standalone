import {sharedGamepadBindings} from '../features/settings/gamepad-model.mjs';
import {reconcileOfflineGamepadBindings} from './shared-gamepad-reconcile.mjs';
import {reconcileOfflineControlLayout} from './control-layout-bridge.mjs';

export const OFFLINE_CONFLICT_DECISIONS_PASS='v1128-offline-conflict-decisions';
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const clone=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value));
const safeKey=key=>!['__proto__','prototype','constructor'].includes(key);
export function gamepadConflictLabels(outcome){return outcome.conflicts.map(key=>{
 const [section,...rest]=key.split(':');const action=rest.join(':');
 return {key,label:section==='deviceProfiles'?`게임패드 모델 · ${action}`:section==='mappings'?`리더 조작 · ${action}`:`서재 조작 · ${action}`};
});}
export function resolveOfflineGamepadDecisions(base,offline,remote,choices={}){
 const original=sharedGamepadBindings(base),local=sharedGamepadBindings(offline),server=sharedGamepadBindings(remote);
 const analysis=reconcileOfflineGamepadBindings(base,offline,remote);
 const merged=clone(server),unresolved=[],selected=[];
 for(const section of ['mappings','libraryMappings','deviceProfiles']){
  for(const key of new Set([...Object.keys(original[section]||{}),...Object.keys(local[section]||{})])){
   if(!safeKey(key)||eq(original[section]?.[key],local[section]?.[key]))continue;
   const id=`${section}:${key}`,conflict=analysis.conflicts.includes(id);
   if(conflict && !['local','server'].includes(choices[id])){unresolved.push(id);continue;}
   if(conflict && choices[id]==='server')continue;
   if(!Object.hasOwn(local[section],key))delete merged[section][key];
   else merged[section][key]=clone(local[section][key]);
   selected.push(id);
  }
 }
 const validated=sharedGamepadBindings(merged);
 // Cross-action mappings may normalize away each other. Never silently lose a choice.
 for(const id of selected){const [section,...parts]=id.split(':'),key=parts.join(':');
  if(!eq(validated[section]?.[key],merged[section]?.[key]))unresolved.push(id);
 }
 if(['mappings','libraryMappings','deviceProfiles'].some(section=>!eq(validated[section],merged[section])))unresolved.push(...selected);
 return{bindings:validated,unresolved:[...new Set(unresolved)],applied:selected.filter(id=>!unresolved.includes(id))};
}
export function resolveOfflineLayoutDecisions(offline,remote,choices={}){
 const analysis=reconcileOfflineControlLayout(offline,remote),patch=clone(analysis.patch),unresolved=[];
 for(const id of analysis.conflicts){
  if(!['local','server'].includes(choices[id])){unresolved.push(id);continue;}
  if(choices[id]==='server')continue;
  if(id==='sheet')patch.sheet=clone(offline.patch.sheet);
  else {const [kind,profile]=id.split(':');
   if(!['reader','library'].includes(kind)||!['phone','tablet','desktop'].includes(profile)){unresolved.push(id);continue;}
   (patch[kind]??={profiles:{}}).profiles[profile]=clone(offline.patch[kind].profiles[profile]);
  }
 }
 return{patch,unresolved,conflicts:analysis.conflicts};
}
export function countLayoutPatch(patch={}){let n=patch.sheet?1:0;for(const kind of ['reader','library'])n+=Object.keys(patch[kind]?.profiles||{}).length;return n;}
