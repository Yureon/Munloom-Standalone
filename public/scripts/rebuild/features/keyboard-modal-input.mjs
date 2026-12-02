import { UI_ACTION_IDS, dispatchUiAction, hasGamepadModalContext, hardwareNavigationBlocked } from './hardware-navigation.mjs';
import { shortcutFromEvent } from './settings/shortcut-match.mjs';
import { normalizeShortcutMap } from './settings/shortcut-model.mjs';
import { getScopedStorageKey } from '../core/storage.mjs';

// Keyboard shortcuts and gamepad buttons share UI action IDs, not physical
// key bindings. The browser still owns ordinary text entry and native keys.
export const KEYBOARD_MODAL_INPUT_PASS = 'v1118-keyboard-modal-shortcuts-pass';

export function readOfflineKeyboardPrefs(storage=globalThis.localStorage){
  try {
    const scope=storage?.getItem('txt-reader.rebuild.activeThemeScope');
    if(scope){
      const saved=JSON.parse(storage.getItem(getScopedStorageKey('prefs',scope))||'null');
      if(saved?.shortcuts)return saved.shortcuts;
    }
  }catch{}
  return null;
}

function editingTarget(target){
  if(target?.matches?.('input[type="checkbox"]'))return false;
  if(target?.isContentEditable)return true;
  return !!target?.closest?.('textarea,select,input,[contenteditable="true"],[role="textbox"],[role="combobox"],[role="searchbox"]');
}

export function mappedKeyboardUiAction(event,shortcuts,doc=globalThis.document){
  if(!event || !doc?.body || doc.hidden || event.defaultPrevented || event.isComposing || event.keyCode===229 || event.isTrusted===false)return '';
  const key=shortcutFromEvent(event);
  if(!key)return '';
  const editing=editingTarget(event.target);
  const range=event.target?.matches?.('input[type="range"]');
  const numeric=event.target?.matches?.('input[type="number"]');
  const pageStep=(key==='PageUp'||key==='PageDown')&&(range||numeric);
  const adjustKey=range||(numeric&&(pageStep||event.ctrlKey||event.altKey||event.metaKey||/^F\d{1,2}$/.test(key)));
  // The overwhelmingly common text-editing path should neither read local
  // preferences nor normalize the keymap for each ordinary typed character.
  if(editing && !adjustKey && key!=='Tab' && key!=='Shift+Tab' && key!=='Escape')return '';
  if(!hasGamepadModalContext(doc))return '';
  const map=normalizeShortcutMap(typeof shortcuts==='function'?shortcuts():shortcuts);
  const nativeAction=pageStep?(key==='PageUp'?'uiIncrease':'uiDecrease')
    :!editing?({ArrowDown:'uiNext',ArrowUp:'uiPrev',ArrowRight:'uiIncrease',ArrowLeft:'uiDecrease',PageDown:'uiScrollDown',PageUp:'uiScrollUp'}[key]||''):'';
  const action=UI_ACTION_IDS.find(id=>map[id]?.includes(key))||nativeAction;
  if(!action)return '';
  if(editing){
    // Tab remains navigable from textboxes; Esc remains available to close.
    // Editing, select menus and caret navigation otherwise stay native.
    if((action==='uiNext' && key==='Tab') || (action==='uiPrev' && key==='Shift+Tab') || (action==='uiBack' && key==='Escape'))return action;
    if((action==='uiIncrease'||action==='uiDecrease'||action==='uiScrollDown'||action==='uiScrollUp') && adjustKey)return action;
    return '';
  }
  return action;
}

export function dispatchKeyboardUiEvent(app,event,shortcuts,doc=globalThis.document){
  if(hardwareNavigationBlocked(app))return false;
  const action=mappedKeyboardUiAction(event,shortcuts,doc);
  if(!action)return false;
  // Do not allow held Enter / Escape to repeatedly activate or dismiss dialogs.
  event.preventDefault?.();
  if(event.repeat && (action==='uiActivate'||action==='uiBack'))return true;
  dispatchUiAction(app,action,{steps:event.key==='PageUp'||event.key==='PageDown'?10:1,sequential:event.key==='Tab'});
  return true;
}

// Only one passive-on-idle keydown listener, no timer or gamepad polling.
// Re-evaluate shortcuts on each modal keypress so cross-tab changes are usable.
export function installStandaloneKeyboardNavigation({getShortcuts=()=>readOfflineKeyboardPrefs(),app={state:{}},onAction=null}={},env=globalThis){
  const doc=env.document,win=env.window||env;
  if(!doc?.body || !win?.addEventListener)return()=>{};
  const handler=event=>{
    if(hardwareNavigationBlocked(app))return;
    const action=mappedKeyboardUiAction(event,getShortcuts,doc);
    if(!action)return;
    event.preventDefault?.();
    if(event.repeat && (action==='uiActivate'||action==='uiBack'))return;
    if(onAction)onAction(action,event);
    else dispatchUiAction(app,action,{steps:event.key==='PageUp'||event.key==='PageDown'?10:1,sequential:event.key==='Tab'});
  };
  win.addEventListener('keydown',handler);
  return ()=>win.removeEventListener('keydown',handler);
}
