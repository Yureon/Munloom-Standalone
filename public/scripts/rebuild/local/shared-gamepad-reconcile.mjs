import {sharedGamepadBindings} from '../features/settings/gamepad-model.mjs';
export const OFFLINE_GAMEPAD_RECONCILE_PASS='v1127-three-way-gamepad-merge';
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const copy=v=>v===undefined?undefined:JSON.parse(JSON.stringify(v));
export function reconcileOfflineGamepadBindings(base,offline,remote){
  const baseline=sharedGamepadBindings(base),edited=sharedGamepadBindings(offline),server=sharedGamepadBindings(remote);
  const merged=copy(server),conflicts=[],changes=[];
  // Never write the enable switch: the Gamepad API toggle remains device-local.
  for(const section of ['mappings','libraryMappings','deviceProfiles']) {
    const original=baseline[section]||{},local=edited[section]||{},current=server[section]||{};
    for(const key of new Set([...Object.keys(original),...Object.keys(local)])) {
      if(equal(original[key],local[key]))continue;
      if(!equal(original[key],current[key]) && !equal(local[key],current[key])){
        conflicts.push(`${section}:${key}`);continue;
      }
      if(!Object.hasOwn(local,key))delete merged[section][key];
      else merged[section][key]=copy(local[key]);
      changes.push(`${section}:${key}`);
    }
  }
  const normalized=sharedGamepadBindings(merged);
  // A binding allocated by another device to a different action can collide
  // even if its own action key did not change locally. The normalizer would
  // otherwise silently erase the local key: report it instead.
  for(const entry of changes){
    const [section,...rest]=entry.split(':'),key=rest.join(':');
    if(!equal(normalized[section]?.[key],merged[section]?.[key]))conflicts.push(entry);
  }
  // A locally edited action can also win normalization and erase a *remote*
  // action that appears later in the catalog. Validate the whole proposal.
  if(['mappings','libraryMappings','deviceProfiles'].some(section=>!equal(normalized[section],merged[section])))conflicts.push(...changes);
  return{bindings:normalized,conflicts:[...new Set(conflicts)],changes};
}
