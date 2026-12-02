import { persistPrefs } from '../../state/app-state.mjs';
import { status, toast } from '../ui.mjs';
import { showConfirmDialog } from '../ui/dialog-prompts.mjs';
import { CUSTOM_CSS_SCOPE_LABELS, buildCustomCssEditorState, normalizeCustomCss, sanitizeCustomCss } from './custom-css-utils.mjs';

import { putSharedPatch } from '../sync/shared-state-write.mjs';
import { requireSuccessfulSync } from '../sync/sync-result.mjs';
import { refreshSettingSharingStatus } from './sharing-status.mjs';
const CUSTOM_CSS_QUALITY_PASS = 'v594-constructable-user-css-pass';
export const CUSTOM_CSS_DIRTY_GUARD_PASS = 'v737-custom-css-dirty-guard-pass';

function cssPrefs(app) {
  if (!app.state.prefs) app.state.prefs = {};
  if (typeof app.state.prefs.customCssShared !== 'string') app.state.prefs.customCssShared = '';
  if (typeof app.state.prefs.customCssDevice !== 'string') app.state.prefs.customCssDevice = '';
  return app.state.prefs;
}

export { applyCustomCssRules } from './custom-css-runtime.mjs';
import { applyCustomCssRules } from './custom-css-runtime.mjs';

export function bindCustomCss(app, { applyPrefs, on } = {}) {
  const listen = typeof on === 'function'
    ? on
    : (target, type, handler, options) => target?.addEventListener(type, handler, options);
  const scopeButtons = {
    shared: app.els.cssThemeSharedTab,
    device: app.els.cssThemeDeviceTab,
    all: app.els.cssThemeAllTab
  };
  const bindRovingTabs = buttons => {
    const list = buttons.filter(Boolean);
    list.forEach((button, index) => listen(button, 'keydown', event => {
      if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key)) return;
      event.preventDefault();
      const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
      const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? list.length - 1 : (index + delta + list.length) % list.length;
      const next = list[nextIndex];
      next?.focus?.();
      next?.click?.();
    }));
  };

  const open = () => {
    app.state.customCssScope = app.state.customCssScope || 'shared';
    captureCustomCssCleanSnapshots(app);
    renderEditor(app);
    showCustomCssPanel(app, true);
    window.setTimeout(() => app.els.customCssEditor?.focus?.(), 0);
  };
  const close = async (reason = 'close') => {
    if (!await confirmCustomCssDiscard(app, reason)) return false;
    showCustomCssPanel(app, false);
    return true;
  };
  const apply = () => saveCurrentCss(app, { applyPrefs });
  const reset = () => resetCurrentCss(app, { applyPrefs });

  listen(app.els.openCustomCssBtn, 'click', open);
  listen(app.els.openCustomCssAdvancedBtn, 'click', open);
  listen(app.els.closeCustomCssBtn, 'click', () => { void close('button'); });
  listen(app.els.customCssOverlay, 'click', ev => { if (ev.target === app.els.customCssOverlay) void close('overlay'); });
  listen(app.els.applyCustomCssBtn, 'click', apply);
  listen(app.els.resetCustomCssBtn, 'click', reset);
  Object.entries(scopeButtons).forEach(([scope, button]) => {
    listen(button, 'click', async () => {
      if (scope === app.state.customCssScope) return;
      if (!await confirmCustomCssDiscard(app, 'scope-switch')) return;
      app.state.customCssScope = scope;
      renderEditor(app);
      window.setTimeout(() => app.els.customCssEditor?.focus?.(), 0);
    });
  });
  bindRovingTabs(Object.values(scopeButtons));
  listen(app.els.cssViewEditorBtn, 'click', () => setMobileCssView(app, 'editor'));
  listen(app.els.cssViewGuideBtn, 'click', () => setMobileCssView(app, 'guide'));
  bindRovingTabs([app.els.cssViewEditorBtn, app.els.cssViewGuideBtn]);
  listen(app.els.customCssEditor, 'keydown', ev => {
    if ((ev.ctrlKey || ev.metaKey) && String(ev.key).toLowerCase() === 's') {
      ev.preventDefault();
      apply();
      return;
    }
    if (ev.key === 'Escape') {
      ev.preventDefault();
      void close('escape');
      return;
    }
    if (ev.key === 'Tab') {
      if (ev.shiftKey) return;
      ev.preventDefault();
      insertTextAtCursor(ev.currentTarget, '  ');
    }
  });
  listen(app.els.customCssEditor, 'input', () => syncCustomCssDirtyUi(app));
  applyCustomCssRules(app);
}


function captureCustomCssCleanSnapshots(app) {
  const prefs = cssPrefs(app);
  app.state.customCssCleanSnapshots = {
    shared:String(prefs.customCssShared || ''),
    device:String(prefs.customCssDevice || '')
  };
  syncCustomCssDirtyUi(app);
}

function customCssSavedSnapshot(app, scope = app.state.customCssScope || 'shared') {
  const snapshots = app.state.customCssCleanSnapshots || {};
  if (scope === 'shared') return String(snapshots.shared ?? cssPrefs(app).customCssShared ?? '');
  if (scope === 'device') return String(snapshots.device ?? cssPrefs(app).customCssDevice ?? '');
  return '';
}

function isCustomCssDirty(app) {
  const scope = app.state.customCssScope || 'shared';
  if (scope === 'all') return false;
  return String(app.els.customCssEditor?.value || '') !== customCssSavedSnapshot(app, scope);
}

function syncCustomCssDirtyUi(app) {
  const dirty = isCustomCssDirty(app);
  if (app.els.customCssPanel) {
    app.els.customCssPanel.dataset.customCssDirty = dirty ? '1' : '0';
    app.els.customCssPanel.dataset.customCssDirtyGuardPass = CUSTOM_CSS_DIRTY_GUARD_PASS;
  }
  const scope = app.state.customCssScope || 'shared';
  if (app.els.customCssScopeStatus) {
    const base = CUSTOM_CSS_SCOPE_LABELS[scope] || CUSTOM_CSS_SCOPE_LABELS.shared;
    app.els.customCssScopeStatus.textContent = dirty ? `${base} · 저장되지 않은 변경 있음` : base;
  }
  return dirty;
}

async function confirmCustomCssDiscard(app, reason = 'close') {
  if (!isCustomCssDirty(app)) return true;
  const scope = app.state.customCssScope === 'device' ? '기기 CSS' : '공유 CSS';
  const switching = reason === 'scope-switch';
  return showConfirmDialog({
    title:'저장하지 않은 CSS 변경',
    message:`${scope}에 저장하지 않은 변경이 있습니다. ${switching ? '다른 범위로 전환하면' : '편집기를 닫으면'} 이 변경을 잃습니다. 계속할까요?`,
    confirmLabel:switching ? '변경 버리고 전환' : '변경 버리고 닫기',
    cancelLabel:'계속 편집',
    danger:true,
    returnFocus:app.els.customCssEditor
  });
}

function showCustomCssPanel(app, visible) {
  if (app.els.customCssPanel) app.els.customCssPanel.dataset.customCssQualityPass = CUSTOM_CSS_QUALITY_PASS;
  if (visible) {
    if (typeof app.openLayer === 'function') app.openLayer('customCssOverlay', 'customCssPanel');
    else {
      app.els.customCssOverlay?.classList.add('open');
      app.els.customCssPanel?.classList.add('open');
    }
    return;
  }
  if (typeof app.closeLayer === 'function') app.closeLayer('customCssOverlay', 'customCssPanel');
  else {
    app.els.customCssOverlay?.classList.remove('open');
    app.els.customCssPanel?.classList.remove('open');
  }
}

function renderEditor(app) {
  const prefs = cssPrefs(app);
  const scope = app.state.customCssScope || 'shared';
  const editor = app.els.customCssEditor;
  const applyBtn = app.els.applyCustomCssBtn;
  const view = buildCustomCssEditorState({
    scope,
    shared: prefs.customCssShared,
    device: prefs.customCssDevice
  });
  if (editor) {
    editor.value = view.value;
    editor.readOnly = view.readOnly;
    editor.placeholder = view.placeholder;
  }
  if (applyBtn) {
    applyBtn.disabled = view.applyDisabled;
    applyBtn.textContent = view.applyText;
    applyBtn.classList.toggle('is-disabled', view.applyDisabled);
  }
  syncCustomCssScopeUi(app, scope);
  syncCustomCssDirtyUi(app);
}


function syncCustomCssScopeUi(app, scope) {
  refreshSettingSharingStatus(app);
  if (app.els.customCssPanel) app.els.customCssPanel.dataset.customCssScope = scope;
  const activeScopeButton = { shared:app.els.cssThemeSharedTab, device:app.els.cssThemeDeviceTab, all:app.els.cssThemeAllTab }[scope];
  if (app.els.cssBody && activeScopeButton?.id) app.els.cssBody.setAttribute('aria-labelledby', activeScopeButton.id);
  if (app.els.customCssScopeStatus && !isCustomCssDirty(app)) app.els.customCssScopeStatus.textContent = CUSTOM_CSS_SCOPE_LABELS[scope] || CUSTOM_CSS_SCOPE_LABELS.shared;
  Object.entries({ shared: app.els.cssThemeSharedTab, device: app.els.cssThemeDeviceTab, all: app.els.cssThemeAllTab }).forEach(([key, button]) => {
    if (!button) return;
    const active = key === scope;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
    button.tabIndex = active ? 0 : -1;
  });
}

async function saveCurrentCss(app, { applyPrefs } = {}) {
  const scope = app.state.customCssScope || 'shared';
  if (scope === 'all') {
    toast(app, 'info', '사용자 CSS', '전체 탭은 합산 미리보기입니다. 공유 또는 기기 탭에서 편집하세요.');
    return;
  }
  const rawCss = app.els.customCssEditor?.value || '';
  const sanitized = sanitizeCustomCss(rawCss);
  const css = sanitized.css;
  const prefs = cssPrefs(app);
  if (scope === 'shared') prefs.customCssShared = css;
  else prefs.customCssDevice = css;
  if (sanitized.changed) {
    toast(app, 'info', 'CSS 보안 정리', '위험한 HTML/스크립트/외부 리소스 구문을 제거한 뒤 적용했습니다.');
    if (app.els.customCssEditor && app.els.customCssEditor.value !== css) app.els.customCssEditor.value = css;
  }
  persistPrefs(app.state);
  if (!app.state.customCssCleanSnapshots) app.state.customCssCleanSnapshots = {};
  app.state.customCssCleanSnapshots[scope] = css;
  syncCustomCssDirtyUi(app);
  if (typeof applyPrefs === 'function') applyPrefs(app);
  else applyCustomCssRules(app);

  try {
    if (scope === 'shared') await syncSharedCustomCss(app, css);
    else requireSuccessfulSync(await app.deviceSync?.push?.({ force:true }), '기기 CSS 동기화');
    status(app, 'sync', scope === 'shared' ? '공유 CSS 저장 완료' : '기기 CSS 저장 완료');
  } catch (e) {
    toast(app, 'info', 'CSS 로컬 적용', '서버 동기화는 보류되었습니다.');
  }
}

async function resetCurrentCss(app, { applyPrefs } = {}) {
  const scope = app.state.customCssScope || 'shared';
  if (scope === 'all') {
    toast(app, 'info', '사용자 CSS', '전체 탭은 미리보기입니다. 공유 또는 기기 탭에서 초기화하세요.');
    return;
  }
  if (!await showConfirmDialog({
    title:'사용자 CSS 초기화',
    message:scope === 'shared' ? '공유 사용자 CSS를 초기화할까요?' : '이 기기 사용자 CSS를 초기화할까요?',
    confirmLabel:'초기화',
    danger:true,
    returnFocus:app.els.resetCustomCssBtn
  })) return;
  const prefs = cssPrefs(app);
  if (scope === 'shared') prefs.customCssShared = '';
  else prefs.customCssDevice = '';
  persistPrefs(app.state);
  if (!app.state.customCssCleanSnapshots) app.state.customCssCleanSnapshots = {};
  app.state.customCssCleanSnapshots[scope] = '';
  if (typeof applyPrefs === 'function') applyPrefs(app);
  else applyCustomCssRules(app);
  renderEditor(app);
  try {
    if (scope === 'shared') await syncSharedCustomCss(app, '');
    else requireSuccessfulSync(await app.deviceSync?.push?.({ force:true }), '기기 CSS 동기화');
    status(app, 'sync', scope === 'shared' ? '공유 CSS 초기화 완료' : '기기 CSS 초기화 완료');
  } catch {
    toast(app, 'info', 'CSS 로컬 초기화', '서버 동기화는 보류되었습니다.');
  }
}

async function syncSharedCustomCss(app, css) {
  return requireSuccessfulSync(await putSharedPatch(app, { viewerPrefs:{ customCssShared:normalizeCustomCss(css) } }), '공유 CSS 동기화');
}

function setMobileCssView(app, mode) {
  const editorActive = mode !== 'guide';
  if (app.els.customCssPanel) app.els.customCssPanel.dataset.customCssView = editorActive ? 'editor' : 'guide';
  if (app.els.cssEditorPane) app.els.cssEditorPane.classList.toggle('is-hidden-mobile-view', !editorActive);
  if (app.els.cssGuidePane) app.els.cssGuidePane.classList.toggle('is-hidden-mobile-view', editorActive);
  if (app.els.cssViewEditorBtn) {
    app.els.cssViewEditorBtn.classList.toggle('is-active', editorActive);
    app.els.cssViewEditorBtn.setAttribute('aria-selected', editorActive ? 'true' : 'false');
    app.els.cssViewEditorBtn.tabIndex = editorActive ? 0 : -1;
  }
  if (app.els.cssViewGuideBtn) {
    app.els.cssViewGuideBtn.classList.toggle('is-active', !editorActive);
    app.els.cssViewGuideBtn.setAttribute('aria-selected', editorActive ? 'false' : 'true');
    app.els.cssViewGuideBtn.tabIndex = editorActive ? -1 : 0;
  }
}

function insertTextAtCursor(textarea, text) {
  if (!textarea) return;
  const start = Number(textarea.selectionStart) || 0;
  const end = Number(textarea.selectionEnd) || start;
  const value = String(textarea.value || '');
  textarea.value = value.slice(0, start) + text + value.slice(end);
  const next = start + text.length;
  textarea.setSelectionRange(next, next);
}
