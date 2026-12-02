import { defaultShortcuts, normalizeShortcutMap } from './shortcut-model.mjs';
export const KEYBOARD_PRESET_IDS=Object.freeze(['1','2','3']);
export function normalizeKeyboardPresetState(prefs={}){
  const selected=KEYBOARD_PRESET_IDS.includes(String(prefs.keyboardPresetId))?String(prefs.keyboardPresetId):'1';
  const raw=prefs.keyboardPresets && typeof prefs.keyboardPresets==='object' && !Array.isArray(prefs.keyboardPresets)?prefs.keyboardPresets:{};
  // A pre-preset installation's live map becomes profile 1 without being reset.
  const presets=Object.fromEntries(KEYBOARD_PRESET_IDS.map(id=>[id,normalizeShortcutMap(Object.hasOwn(raw,id)?raw[id]:(id==='1'?prefs.shortcuts:defaultShortcuts()))]));
  return {keyboardPresetId:selected,keyboardPresets:presets,shortcuts:normalizeShortcutMap(presets[selected])};
}
export function saveActiveKeyboardPreset(prefs){
  const state=normalizeKeyboardPresetState(prefs);
  state.keyboardPresets[state.keyboardPresetId]=normalizeShortcutMap(prefs.shortcuts);
  state.shortcuts=normalizeShortcutMap(state.keyboardPresets[state.keyboardPresetId]);
  Object.assign(prefs,state);
  return prefs;
}
export function selectKeyboardPreset(prefs,id){
  if(!KEYBOARD_PRESET_IDS.includes(String(id)))return prefs;
  saveActiveKeyboardPreset(prefs);
  prefs.keyboardPresetId=String(id);
  prefs.shortcuts=normalizeShortcutMap(prefs.keyboardPresets[id]);
  return prefs;
}
