import { createEl } from '../../core/utils.mjs';
import { bindingControls, cancelBindingRemoval, isBindingRemovalButton } from './binding-controls.mjs';
import { normalizeGamepadPrefs } from './gamepad-model.mjs';
import { persistPrefs } from '../../state/app-state.mjs';
import { actionToast } from '../ui.mjs';
import { showConfirmDialog } from '../ui/dialog-prompts.mjs';

import { KEYBOARD_ACTIONS, shortcutActionContext, defaultShortcuts, normalizeShortcutMap, normalizeShortcutString } from './shortcut-model.mjs';
import { isShortcut, shortcutFromEvent } from './shortcut-match.mjs';
import { bindGamepadSettings } from './gamepad-settings.mjs';
import { setHardwareRecording } from './recording-state.mjs';
import { normalizeKeyboardPresetState,saveActiveKeyboardPreset,selectKeyboardPreset } from './keyboard-presets.mjs';
import { captureSyncContext } from '../sync/sync-context.mjs';
import { createEditorConfirmations } from './editor-confirmations.mjs';
export { SHORTCUT_ACTIONS, defaultShortcuts, normalizeShortcutMap, normalizeShortcutString } from './shortcut-model.mjs';
export { isShortcut, shortcutFromEvent } from './shortcut-match.mjs';

export const SHORTCUT_CONFLICT_CONFIRM_PASS = 'v747-shortcut-conflict-confirm-pass';
export const SHORTCUT_RESET_CONFIRM_PASS = 'v747-shortcut-reset-confirm-pass';

export function formatShortcut(value) {
  const normalized = normalizeShortcutString(value);
  return normalized || '미지정';
}

export function bindShortcuts(app, { applyPrefs, on, bindGlobal = true } = {}) {
  const listen = typeof on === 'function'
    ? on
    : (target, type, handler, options) => target?.addEventListener(type, handler, options);
  const recordingOwner={kind:'keyboard'};
  Object.assign(app.state.prefs,normalizeKeyboardPresetState(app.state.prefs));
  let recordingActionId = '';
  let recordingIndex = -1;
  let recordingContext=null;
  let selectedTab='keyboard',editorRevision=0,writeRevision=0,disposed=false,undoToast=null;
  let keyboardScope=app.isLibraryProfile?'library':'reader';
  let clearPending=null;
  const confirmations=createEditorConfirmations(app);
  const clearButtons=Array.from(app.els.shortcutPanel?.querySelectorAll('[data-clear-bindings]') || []);
  const cancelRecording=()=>{confirmations.cancel();clearPending?.abort();cancelBindingRemoval(app.els.shortcutPanel);editorRevision++;recordingActionId='';recordingContext=null;setHardwareRecording(app,recordingOwner,false);gamepad.close();};
  const isKeyboardOpen=()=>!disposed && selectedTab==='keyboard' && app.els.shortcutPanel?.classList.contains('open');
  const mapSignature=()=>JSON.stringify(normalizeShortcutMap(app.state.prefs.shortcuts));
  const captureContext=()=>({revision:editorRevision,sync:captureSyncContext(app),signature:mapSignature()});
  const currentContext=token=>isKeyboardOpen() && token.revision===editorRevision && token.sync.isCurrent() && token.signature===mapSignature();
  const beginWrite=()=>{writeRevision++;undoToast?.close();undoToast=null;};
  const keyboardPresetSelect=app.els.shortcutPanel?.querySelector('#keyboard-preset-select');
  const keyboardPresetCopy=app.els.shortcutPanel?.querySelector('#keyboard-preset-copy');
  const keyboardCopyTarget=app.els.shortcutPanel?.querySelector('#keyboard-copy-target');
  const scopeTabs=Array.from(app.els.shortcutPanel?.querySelectorAll('[data-keyboard-scope]')||[]);
  const saveKeyboard=()=>{saveActiveKeyboardPreset(app.state.prefs);persistPrefs(app.state);applyPrefs?.(app);};
  const gamepad=bindGamepadSettings(app,{on:listen,applyPrefs,onBegin:()=>{editorRevision++;recordingActionId='';recordingContext=null;rerenderShortcutList();}});
  const capturedKeys = new Set();
  const rerenderShortcutList = () => {
    if(selectedTab!=='keyboard')return;
    if(keyboardPresetSelect)keyboardPresetSelect.value=app.state.prefs.keyboardPresetId||'1';
    for(const tab of scopeTabs){
      const selected=tab.dataset.keyboardScope===keyboardScope;
      tab.setAttribute('aria-selected',String(selected));tab.tabIndex=selected?0:-1;
      if(selected)app.els.shortcutList?.setAttribute('aria-labelledby',tab.id);
    }
    renderShortcutList(app,{scope:keyboardScope,getRecording:()=>({id:recordingActionId,index:recordingIndex}),setRecording,removeBinding});
  };
  const removeBinding=(id,index,value,context)=>{
    if(!isKeyboardOpen())return;
    cancelRecording();ensureShortcutPrefs(app);
    if(context && (!context.isCurrent() || app.state.prefs.shortcuts[id]?.[index]!==value)){rerenderShortcutList();focusShortcut(id);return;}
    if(!app.state.prefs.shortcuts[id]?.[index])return;
    beginWrite();app.state.prefs.shortcuts[id].splice(index,1);
    saveKeyboard();rerenderShortcutList();focusShortcut(id);
  };
  const setRecording = (id,index=-1) => {
    if(!isKeyboardOpen() || app.els.shortcutPanel.closest('[inert]'))return;
    editorRevision++;
    recordingActionId = String(id || '');
    recordingContext=recordingActionId?captureContext():null;
    setHardwareRecording(app,recordingOwner,!!recordingActionId);
    gamepad.close();
    recordingIndex=index;
    rerenderShortcutList();
    focusShortcut(recordingActionId,index);
  };
  const focusShortcut = (id,index=null) => app.els.shortcutList?.querySelector?.(index===-1?`[data-shortcut-add="${CSS.escape(id)}"]`:index!==null?`[data-shortcut-action="${CSS.escape(id)}"][data-shortcut-index="${index}"]`:`[data-shortcut-action="${CSS.escape(id)}"],[data-shortcut-add="${CSS.escape(id)}"]`)?.focus({ preventScroll:true });
  const tabs=Array.from(app.els.shortcutPanel?.querySelectorAll('[data-hardware-tab]') || []);
  const selectTab=(id,force=false)=>{
    if(id===selectedTab && !force && !recordingActionId && !app.state.hardwareRecording)return;
    cancelRecording();selectedTab=id;
    for(const tab of tabs){
      const selected=tab.dataset.hardwareTab===id;
      tab.setAttribute('aria-selected',String(selected));tab.tabIndex=selected?0:-1;
      const panel=app.els.shortcutPanel.querySelector('#'+tab.getAttribute('aria-controls'));
      if(panel)panel.hidden=!selected;
    }
    if(selectedTab==='keyboard')rerenderShortcutList();else gamepad.render(true);
    const body=app.els.shortcutPanel?.querySelector('.shortcut-panel-body');if(body)body.scrollTop=0;
  };
  tabs.forEach((tab,index)=>{
    listen(tab,'click',()=>selectTab(tab.dataset.hardwareTab));
    listen(tab,'keydown',event=>{
      const key=event.key;if(!['ArrowLeft','ArrowRight','Home','End'].includes(key))return;
      event.preventDefault();event.stopPropagation();
      const next=key==='Home'?0:key==='End'?tabs.length-1:(index+(key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
      selectTab(tabs[next].dataset.hardwareTab);tabs[next].focus();
    });
  });
  function selectScope(tab){
    const scope=tab.dataset.keyboardScope;
    if(!isKeyboardOpen()||keyboardScope===scope)return;
    cancelRecording();keyboardScope=scope;
    rerenderShortcutList();
  }
  scopeTabs.forEach((tab,index)=>{
    listen(tab,'click',()=>selectScope(tab));
    listen(tab,'keydown',event=>{
      const key=event.key;if(!['ArrowLeft','ArrowRight','Home','End'].includes(key))return;
      event.preventDefault();event.stopPropagation();
      const next=key==='Home'?0:key==='End'?scopeTabs.length-1:(index+(key==='ArrowRight'?1:-1)+scopeTabs.length)%scopeTabs.length;
      selectScope(scopeTabs[next]);scopeTabs[next].focus();
    });
  });

  const open = (tab='keyboard') => {
    // This entry can open directly from the toolbar while Settings stays closed.
    // Lift both layers out of a cached/nested settings fragment before focusing.
    for(const node of [app.els.shortcutOverlay,app.els.shortcutPanel])if(node&&node.parentElement!==document.body)document.body.append(node);
    Object.assign(app.state.prefs,normalizeKeyboardPresetState(app.state.prefs));
    keyboardScope=app.isLibraryProfile?'library':'reader';
    if(tabs.length)selectTab(tab==='gamepad'?'gamepad':'keyboard',true);else rerenderShortcutList();
    app.openLayer?.('shortcutOverlay', 'shortcutPanel');
  };
  const close = () => {
    cancelRecording();
    app.closeLayer?.('shortcutOverlay', 'shortcutPanel');
  };
  const reset = async event => {
    if(!isKeyboardOpen() || confirmations.pending || app.els.shortcutPanel.closest('[inert]'))return;
    const wasRecording=!!recordingActionId;
    cancelRecording();if(wasRecording)rerenderShortcutList();const context=captureContext();
    const before = cloneShortcutMap(app.state.prefs.shortcuts);
    const confirmed = await confirmations.show({
      title:'단축키 초기화',
      message:'현재 사용자 단축키를 기본값으로 되돌릴까요? 다른 설정은 변경하지 않습니다.',
      confirmLabel:'기본값으로 초기화',
      danger:true,
      returnFocus:event?.currentTarget || app.els.resetShortcutBtn
    });
    if (!confirmed || !currentContext(context)) return;
    beginWrite();
    app.state.prefs.shortcuts = defaultShortcuts();
    saveKeyboard();
    rerenderShortcutList();
    const undoContext=captureSyncContext(app),undoRevision=writeRevision,undoSignature=mapSignature();
    undoToast=actionToast(app, 'success', '단축키 초기화', '기본 단축키로 복원했습니다.', {
      label:'실행 취소',
      timeout:7000,
      onAction:async () => {
        if(disposed || !undoContext.isCurrent() || undoRevision!==writeRevision || undoSignature!==mapSignature())return;
        beginWrite();
        app.state.prefs.shortcuts = cloneShortcutMap(before);
        saveKeyboard();
        rerenderShortcutList();
      }
    });
  };

  const clearAll = async (kind,clearButton) => {
    const panel=app.els.shortcutPanel;
    if(disposed || clearPending || selectedTab!==kind || !panel?.classList.contains('open') || panel.closest('[inert]'))return;
    cancelRecording();
    if(selectedTab==='keyboard')rerenderShortcutList();else gamepad.render();
    const context=captureSyncContext(app),revision=editorRevision;
    const signature=()=>JSON.stringify(kind==='keyboard'?normalizeShortcutMap(app.state.prefs.shortcuts):normalizeGamepadPrefs(app.state.prefs.gamepad));
    const before=signature(),controller=new AbortController();clearPending=controller;if(clearButton)clearButton.disabled=true;
    const valid=()=>!disposed && !controller.signal.aborted && context.isCurrent() && revision===editorRevision && before===signature() && panel.classList.contains('open');
    try{
      const yes=await showConfirmDialog({title:kind==='keyboard'?'키보드 단축키 전체 삭제':'게임패드 할당 전체 삭제',message:kind==='keyboard'?'키보드 단축키를 모두 삭제할까요?':'선택한 게임패드 프로필의 버튼 할당을 모두 삭제할까요?',confirmLabel:'전체 삭제',danger:true,returnFocus:clearButton,signal:controller.signal});
      if(!yes || !valid())return;
      beginWrite();
      const empty=()=>Object.fromEntries(KEYBOARD_ACTIONS.map(action=>[action.id,[]]));
      if(kind==='keyboard')app.state.prefs.shortcuts=empty();
      else gamepad.clearSelected();
      if(kind==='keyboard')saveKeyboard();else{persistPrefs(app.state);applyPrefs?.(app);}
      if(selectedTab==='keyboard')rerenderShortcutList();else gamepad.render();
    }finally{if(clearPending===controller){clearPending=null;if(clearButton)clearButton.disabled=false;}}
  };

  listen(keyboardPresetSelect,'change',()=>{
    if(!isKeyboardOpen())return;
    cancelRecording();beginWrite();selectKeyboardPreset(app.state.prefs,keyboardPresetSelect.value);
    persistPrefs(app.state);applyPrefs?.(app);rerenderShortcutList();
  });
  listen(keyboardPresetCopy,'click',async()=>{
    if(!isKeyboardOpen() || confirmations.pending)return;
    cancelRecording();const from=String(app.state.prefs.keyboardPresetId||'1');
    const target=keyboardCopyTarget?.value;
    if(!['1','2','3'].includes(String(target))||target===from)return;
    const ctx=captureSyncContext(app),sig=mapSignature();
    const yes=await confirmations.show({title:'키보드 프리셋 복사',message:`${from}번의 키 설정으로 ${target}번을 덮어쓸까요?`,confirmLabel:'복사',returnFocus:keyboardPresetCopy});
    if(!yes || !ctx.isCurrent() || sig!==mapSignature() || from!==app.state.prefs.keyboardPresetId || !isKeyboardOpen())return;
    beginWrite();saveActiveKeyboardPreset(app.state.prefs);
    app.state.prefs.keyboardPresets[target]=normalizeShortcutMap(app.state.prefs.shortcuts);
    persistPrefs(app.state);applyPrefs?.(app);rerenderShortcutList();
  });
  app.openHardwareSettings=open;
  listen(app.els.openShortcutBtn, 'click', () => open());
  listen(app.els.closeShortcutBtn, 'click', close);
  listen(app.els.resetShortcutBtn, 'click', event => void reset(event));
  for(const button of clearButtons)listen(button,'click',()=>void clearAll(button.dataset.clearBindings,button));
  listen(document,'pointerdown',event=>{if(!isBindingRemovalButton(app.els.shortcutPanel,event.target))cancelBindingRemoval(app.els.shortcutPanel);},{capture:true});
  listen(app.els.shortcutPanel,'focusout',event=>{if(!isBindingRemovalButton(app.els.shortcutPanel,event.relatedTarget))cancelBindingRemoval(app.els.shortcutPanel);});
  listen(document,'txt-reader:user-access-updated',()=>{
    if(confirmations.pending){cancelRecording();if(isKeyboardOpen())rerenderShortcutList();}
    else{clearPending?.abort();gamepad.cancelConfirmation?.();cancelBindingRemoval(app.els.shortcutPanel);}
  });
  listen(app.els.shortcutOverlay, 'click', ev => { if (ev.target === app.els.shortcutOverlay) close(); });
  // Capture before modal Escape/Tab traps and global reader/app shortcuts.
  listen(window, 'keydown', async ev => {
    if (capturedKeys.has(ev.code || ev.key)) {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      return;
    }
    if (!app.els.shortcutPanel?.classList.contains('open')) {
      recordingActionId = '';
      return;
    }
    if (app.els.shortcutPanel.closest('[inert]')) return;
    if(!recordingActionId && ev.key==='Escape'){
      if(cancelBindingRemoval(app.els.shortcutPanel,{restoreFocus:true})){ev.preventDefault();ev.stopImmediatePropagation();return;}
    }
    if (recordingActionId) {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      if(!currentContext(recordingContext)){const cancelledId=recordingActionId;cancelRecording();rerenderShortcutList();focusShortcut(cancelledId);return;}
      if (ev.isComposing || ev.keyCode === 229 || ev.repeat || ['Control','Alt','Shift','Meta'].includes(ev.key)) return;
      capturedKeys.add(ev.code || ev.key);
      if (ev.key === 'Escape') {
        const cancelledId = recordingActionId;
        recordingActionId = '';
        recordingContext=null;setHardwareRecording(app,recordingOwner,false);
        rerenderShortcutList();
        focusShortcut(cancelledId);
        return;
      }
      const targetActionId = recordingActionId;
      const targetIndex=recordingIndex;
      const context=recordingContext;
      const proposed = (ev.key === 'Backspace' || ev.key === 'Delete') ? '' : shortcutFromEvent(ev);
      if (!proposed && ev.key !== 'Backspace' && ev.key !== 'Delete') return;
      recordingActionId = '';
      recordingContext=null;setHardwareRecording(app,recordingOwner,false);
      if(proposed && app.state.prefs.shortcuts[targetActionId].includes(proposed)){
        rerenderShortcutList();focusShortcut(targetActionId);return;
      }
      let conflictToClear='';
      if (proposed) {
        const conflictId = shortcutConflictAction(app, targetActionId, proposed);
        if (conflictId) {
          const conflict = KEYBOARD_ACTIONS.find(action => action.id === conflictId);
          const target = KEYBOARD_ACTIONS.find(action => action.id === targetActionId);
          const confirmed = await confirmations.show({
            title:'단축키 재할당',
            message:`${formatShortcut(proposed)}은(는) 현재 “${conflict?.label || conflictId}”에서 사용 중입니다.\n“${target?.label || targetActionId}”에 재할당하고 기존 단축키를 해제할까요?`,
            confirmLabel:'재할당',
            cancelLabel:'취소',
            returnFocus:app.els.shortcutPanel?.querySelector?.(`[data-shortcut-action="${CSS.escape(targetActionId)}"]`) || app.els.shortcutPanel
          });
          // Let the nested modal restore its focus before replacing the row.
          await new Promise(resolve => requestAnimationFrame(resolve));
          if (!currentContext(context)) return;
          if (!confirmed) {
            setRecording(targetActionId,targetIndex);
            return;
          }
          conflictToClear=conflictId;
        }
      }
      if(!currentContext(context))return;
      if(!proposed && targetIndex<0){rerenderShortcutList();focusShortcut(targetActionId);return;}
      beginWrite();if(conflictToClear){
        for(const [id,keys] of Object.entries(app.state.prefs.shortcuts)){
          if(id!==targetActionId&&shortcutActionContext(id)===shortcutActionContext(targetActionId))app.state.prefs.shortcuts[id]=keys.filter(key=>key!==proposed);
        }
      }
      setShortcut(app, targetActionId, proposed, targetIndex);
      recordingActionId = '';
      saveKeyboard();
      rerenderShortcutList();
      focusShortcut(targetActionId);
      return;
    }
  }, { capture:true });
  listen(window, 'keyup', ev => {
    if (!capturedKeys.delete(ev.code || ev.key)) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
  }, { capture:true });
  listen(window, 'blur', () => {capturedKeys.clear();if(recordingActionId){cancelRecording();rerenderShortcutList();}});
  listen(document,'visibilitychange',()=>{if(document.hidden){capturedKeys.clear();if(recordingActionId){cancelRecording();rerenderShortcutList();}}});
  listen(app.els.shortcutPanel, 'keydown', ev => {
    if (ev.key === 'Escape') close();
  });

  if (bindGlobal) listen(window, 'keydown', ev => {
    if(ev.defaultPrevented || ev.isComposing || ev.repeat || document.body?.classList?.contains('modal-layer-open'))return;
    if (recordingActionId) return;
    if (isShortcut(app, app.isLibraryProfile?'librarySettingsOpen':'settingsOpen', ev) && !isEditableTarget(ev.target)) {
      ev.preventDefault();
      app.openLayer?.('settingsOverlay', 'settingsPanel');
      return;
    }
    if (isShortcut(app, app.isLibraryProfile?'libraryBookmarksOpen':'bookmarksOpen', ev) && !isEditableTarget(ev.target)) {
      ev.preventDefault();
      app.bookmarks?.render?.();
      app.openLayer?.('bookmarkOverlay');
      return;
    }
    if (isShortcut(app, app.isLibraryProfile?'libraryThemeToggle':'themeToggle', ev) && !isEditableTarget(ev.target)) {
      ev.preventDefault();
      app.state.prefs.themeMode = app.state.prefs.themeMode === 'dark' ? 'light' : 'dark';
      applyPrefs?.(app);
    }
  });
  const observer=globalThis.MutationObserver?new MutationObserver(()=>{if(!app.els.shortcutPanel.classList.contains('open'))cancelRecording();}):null;
  observer?.observe(app.els.shortcutPanel,{attributes:true,attributeFilter:['class']});
  return ()=>{disposed=true;if(app.openHardwareSettings===open)delete app.openHardwareSettings;observer?.disconnect();cancelRecording();undoToast?.close();gamepad.dispose?.();};
}

function ensureShortcutPrefs(app) {
  app.state.prefs.shortcuts = normalizeShortcutMap(app.state.prefs.shortcuts);
}

function renderShortcutList(app, options = {}) {
  const list = app.els.shortcutList;
  if (!list) return;
  const recording = typeof options.getRecording === 'function' ? options.getRecording() : {};
  const context=captureSyncContext(app);
  cancelBindingRemoval(app.els.shortcutPanel);
  const scrollRoot = list.closest('.shortcut-panel-body');
  const scrollTop = scrollRoot?.scrollTop || 0;
  list.innerHTML = '';
  const groups = new Map();
  KEYBOARD_ACTIONS.forEach(action => {
    if(shortcutActionContext(action.id)!==options.scope)return;
    if (!groups.has(action.category)) groups.set(action.category, []);
    groups.get(action.category).push(action);
  });
  groups.forEach((actions, category) => {
    list.append(createEl('div', { class: 'sc-category', text: category }));
    actions.forEach(action => {
      const controls=bindingControls({id:action.id,kind:'shortcut',values:app.state.prefs.shortcuts[action.id],format:formatShortcut,recordingIndex:recording.id===action.id?recording.index:null,waiting:'입력 중…',onEdit:index=>options.setRecording?.(action.id,index),onRemove:(index,value)=>options.removeBinding?.(action.id,index,value,context)});
      list.append(createEl('div', { class: 'sc-row hardware-action-row', role:'group', 'aria-label':action.label }, [
        createEl('div', { class: 'sc-meta' }, [
          createEl('div', { class: 'sc-label', text: action.label }),
          action.desc?createEl('div', { class: 'sc-desc', text: action.desc }):null
        ]),
        controls
      ]));
    });
  });
  if (scrollRoot) scrollRoot.scrollTop = scrollTop;
}

function shortcutConflictAction(app, actionId, shortcut) {
  ensureShortcutPrefs(app);
  const normalized = normalizeShortcutString(shortcut);
  if (!normalized) return '';
  const context=shortcutActionContext(actionId);
  return Object.keys(app.state.prefs.shortcuts).find(key => key !== actionId && shortcutActionContext(key)===context && app.state.prefs.shortcuts[key].includes(normalized)) || '';
}

function setShortcut(app, actionId, shortcut, index) {
  ensureShortcutPrefs(app);
  const keys=app.state.prefs.shortcuts[actionId],key=normalizeShortcutString(shortcut);
  if(index>=0){if(key)keys[index]=key;else keys.splice(index,1);}
  else if(key)keys.push(key);
}

function cloneShortcutMap(value) {
  return { ...normalizeShortcutMap(value) };
}

function isEditableTarget(target) {
  if (!target) return false;
  const tag = String(target.tagName || '').toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
}
