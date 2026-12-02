import {createFontUploadResults} from './font-upload-results.mjs';
import { createEl, formatBytes, setButtonBusy } from '../../core/utils.mjs';
import { BUILTIN_FONT_CHOICES, displayFontName, ensureFontStylesheetForFamily, fontCssFamily, makeCustomFontFamilyValue, normalizeFontFamilyValue, normalizeUiFontFamily, resolveDeviceFontFamily, resolveSharedFontFamily } from './font-resources.mjs';
import { showConfirmDialog, showPromptDialog } from '../ui/dialog-prompts.mjs';
import { toast } from '../ui.mjs';
import { t, setSiteLanguageAttribute } from './site-language-runtime.mjs';
import { setActive, setPressed, setText } from './control-dom-utils.mjs';
import { captureSyncContext } from '../sync/sync-context.mjs';

export function isReaderFontInUse(prefs, rawValue) {
  const value = normalizeFontFamilyValue(rawValue);
  return !!value && (resolveSharedFontFamily(prefs) === value || resolveDeviceFontFamily(prefs) === value);
}

export function bindUiFontModal(app, { on, loadFonts, applyChoice }) {
  const e = app.els;
  if (app.isLocalLibrary) {
    setText(e.uiFontCustomTitle, '이 브라우저의 사용자 글꼴');
    setText(e.uiFontModalEmpty, '이 브라우저에 추가한 글꼴이 없습니다.');
    setText(e.uiFontAdd, '+ 기기 글꼴 추가 (.ttf · .otf · .woff · .woff2)');
    setSiteLanguageAttribute(e.uiFontFile, 'aria-label', '글꼴 선택');
  }
  let loading = 0, mutating = false, uploadResults=null;
  const close = () => {uploadResults?.cancelSelection();app.closeLayer('uiFontModalOverlay', 'uiFontModal');};
  const syncSelection = () => {
    uploadResults?.setBusy(mutating);
    const active = normalizeUiFontFamily(app.state.prefs.uiFontFamily);
    const name = displayFontName(active);
    // Font names are user data; this label is marked data-i18n-skip.
    if (e.uiFontActiveName && e.uiFontActiveName.textContent !== name) e.uiFontActiveName.textContent = name;
    for (const card of e.uiFontModal?.querySelectorAll('[data-ui-font-value]') || []) {
      const selected = normalizeUiFontFamily(card.dataset.uiFontValue) === active;
      setActive(card, selected);
      const button = card.querySelector('[data-ui-font-apply]');
      setText(button, selected ? 'UI 적용됨' : 'UI에 적용');
      setPressed(button, selected);
      const deletion = card.querySelector('[data-ui-font-delete]');
      if (deletion) {
        const disabled = isReaderFontInUse(app.state.prefs, card.dataset.uiFontValue) || mutating;
        if (deletion.disabled !== disabled) deletion.disabled = disabled;
        setSiteLanguageAttribute(deletion, 'title', disabled ? '본문에서 사용 중인 글꼴은 여기서 삭제할 수 없습니다.' : '');
      }
    }
  };
  app.uiFontModal = { syncSelection };

  function card(name, value, item = null) {
    ensureFontStylesheetForFamily(value);
    const apply = createEl('button', { class:'font-choice-action primary', type:'button', dataset:{ uiFontApply:'' }, text:t('UI에 적용') });
    apply.addEventListener('click', async () => {
      try { await applyChoice(value);syncSelection(); }
      catch (error) { toast(app, 'error', 'UI 글꼴', error.message || String(error)); }
    });
    const actions = createEl('div', { class:'ui-font-choice-actions' }, [apply]);
    if (item) {
      const deletion = createEl('button', { class:'font-choice-action danger', type:'button', dataset:{ uiFontDelete:'' }, text:t('삭제') });
      deletion.addEventListener('click', () => { void deleteFont(item, value); });
      actions.append(deletion);
    }
    const title = createEl('strong', { class:'font-choice-title', text:name });
    title.setAttribute('data-i18n-skip', '');
    const sample = createEl('div', { class:'font-choice-sample', text:'Aa 123 · UI' });
    sample.style.fontFamily = fontCssFamily(value);
    return createEl('article', { class:'font-choice-card ui-font-choice', dataset:{ uiFontValue:value } }, [
      title,
      item ? createEl('div', { class:'font-choice-meta', text:formatBytes(item.size || 0) }) : null,
      sample, actions
    ]);
  }

  async function refresh(options = {}) {
    const context = captureSyncContext(app);
    const token = ++loading;
    e.uiFontModalBuiltin.replaceChildren(...BUILTIN_FONT_CHOICES.map(([name,value]) => card(name,value)));
    syncSelection();
    e.uiFontModalStatus.textContent = '';
    try {
      const data = await loadFonts(options);
      if (!data || !context.isCurrent() || token !== loading) return;
      const items = Array.isArray(data.items) ? data.items : [];
      e.uiFontModalCustom.replaceChildren(...items.map(item => card(String((item.localFontId?item.name:item.family) || item.name || 'Custom Font'), makeCustomFontFamilyValue(item.family || item.name), item)));
      e.uiFontModalEmpty.hidden = items.length > 0;
      const total = Number(data.usage?.totalBytes) || 0;
      e.uiFontModalStatus.textContent = formatBytes(total);
      syncSelection();
    } catch (error) {
      if (context.isCurrent() && token === loading) e.uiFontModalStatus.textContent = t('사용자 글꼴 목록을 불러오지 못했습니다.');
    }
  }

  async function deleteFont(item, value) {
    const context = captureSyncContext(app);
    if (!context.isCurrent() || mutating || isReaderFontInUse(app.state.prefs, value)) return;
    if (!await showConfirmDialog({ title:t('사용자 글꼴 삭제'), message:t("사용자 글꼴 '{v0}'을(를) 삭제할까요?").replace('{v0}', item.family || item.name), confirmLabel:t('삭제'), danger:true })) return;
    // Recheck after the confirmation: a setting may have changed meanwhile.
    if (!context.isCurrent() || mutating || isReaderFontInUse(app.state.prefs, value)) return;
    mutating = true;syncSelection();
    try {
      await app.api.deleteFont(item.filename);
      if (!context.isCurrent()) return;
      if (normalizeUiFontFamily(app.state.prefs.uiFontFamily) === normalizeUiFontFamily(value)) await applyChoice('var(--font-ui)');
      await refresh({ refresh:true });
    } catch (error) { if (context.isCurrent()) toast(app, 'error', '폰트 삭제 실패', error.message || String(error)); }
    finally { mutating = false;if (context.isCurrent()) syncSelection(); }
  }

  on(e.uiFontManageBtn, 'click', () => {
    uploadResults.cancelSelection();
    app.openLayer('uiFontModalOverlay', 'uiFontModal');
    void refresh();
  });
  on(e.uiFontModalClose, 'click', close);
  on(e.uiFontModalRefresh, 'click', () => { void refresh(); });
  on(e.uiFontReset, 'click', () => { void applyChoice('var(--font-ui)'); });
  on(e.uiFontAdd, 'click', () => e.uiFontFile.click());
  uploadResults=createFontUploadResults(e.uiFontAdd,{captureRetryGuard:()=>captureSyncContext(app).isCurrent,isActive:()=>!mutating&&e.uiFontModal?.isConnected&&e.uiFontModal.classList.contains('open'),onRetry:(file,entry)=>processFiles([file],entry)});
  async function processFiles(files,retryEntry=null){
    if(!files.length||mutating)return;
    const context=captureSyncContext(app);
    mutating=true;if(!retryEntry)uploadResults.reset();setButtonBusy(e.uiFontAdd,true,t('업로드 중…'));syncSelection();
    try {
      for(const file of files){
        if(!context.isCurrent())return;
        let family='';
        try {
          const fallback=retryEntry?.family||file.name.replace(/\.[^.]+$/,'');
          const name=await showPromptDialog({title:t('글꼴 이름'),message:t('표시할 글꼴 이름을 입력하세요.'),value:fallback,confirmLabel:t('업로드')});
          if(!context.isCurrent())return;
          if(name===null){if(!retryEntry)uploadResults.add(file.name,'canceled');continue;}
          family=String(name||'').trim()||fallback;
          await app.api.uploadFont(file,family);
          if(!context.isCurrent())return;
          if(retryEntry)uploadResults.update(retryEntry,file.name,{state:'added',family});
          else uploadResults.add(file.name,'added','',family);
        }catch(error){
          if(!context.isCurrent())return;
          if(retryEntry)uploadResults.update(retryEntry,file.name,{state:'failed',error:error.message||String(error),family});
          else uploadResults.add(file.name,'failed',error.message||String(error),family);
        }
      }
      await refresh({refresh:true});
    }catch(error){if(context.isCurrent())toast(app,'error','폰트 업로드 실패',error.message||String(error));}
    finally{mutating=false;if(context.isCurrent()){setButtonBusy(e.uiFontAdd,false);syncSelection();}}
  }
  on(e.uiFontFile,'change',event=>{const files=Array.from(event.target.files||[]);event.target.value='';void processFiles(files);});
}
