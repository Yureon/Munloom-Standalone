export const SETTINGS_TAB_SWITCHING_HELPER_PASS = 'v233-settings-tab-switching-helper-pass';
export const SETTINGS_TAB_ACCESSIBILITY_PASS = 'v653-settings-tab-visibility-pass';
export const SETTINGS_MOBILE_PAGE_STATE_PASS = 'v656-settings-mobile-detail-state-pass';
const SETTINGS_TAB_STORAGE_KEY = 'txt-reader.settings.active-tab';
const SETTINGS_TAB_SCROLL_STORAGE_KEY = 'txt-reader.settings.tab-scroll.v735';
const pendingScrollRestores = new WeakMap();
export const SETTINGS_TAB_SCROLL_MEMORY_PASS = 'v735-settings-tab-scroll-memory-pass';
export const SETTINGS_TAB_SCROLL_OWNER_PASS = 'v736-settings-tab-scroll-owner-pass';

function readSettingsTabScrollMap() {
  try {
    const raw = window.sessionStorage?.getItem?.(SETTINGS_TAB_SCROLL_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}

function writeSettingsTabScroll(panelId = '', value = 0) {
  if (!panelId) return;
  try {
    const map = readSettingsTabScrollMap();
    map[panelId] = Math.max(0, Number(value) || 0);
    window.sessionStorage?.setItem?.(SETTINGS_TAB_SCROLL_STORAGE_KEY, JSON.stringify(map));
  } catch {}
}

function readSettingsTabScroll(panelId = '') {
  const map = readSettingsTabScrollMap();
  return Math.max(0, Number(map[panelId]) || 0);
}

function canOwnSettingsScroll(node = null) {
  if (!node) return false;
  try {
    const style = window.getComputedStyle?.(node);
    const overflowY = String(style?.overflowY || '');
    if (!/(auto|scroll|overlay)/.test(overflowY)) return false;
    return Number(node.scrollHeight) > Number(node.clientHeight) + 1 || Number(node.scrollTop) > 0;
  } catch { return false; }
}

function scrollOwnerForPanel(panel = null) {
  if (!panel) return null;
  const body = panel.closest?.('.sp-body') || null;
  if (canOwnSettingsScroll(panel)) return panel;
  if (canOwnSettingsScroll(body)) return body;
  const context = panel.closest?.('.settings-panel')?.dataset?.settingsContext || '';
  if (context === 'reader' && panel.classList?.contains?.('sp-tab-panel')) return panel;
  return body || panel;
}

export function applySettingsMobilePageState(layout = null, view = 'index', options = {}) {
  if (!layout) return { applied:false, view:'index', mobile:false };
  const normalized = view === 'detail' ? 'detail' : 'index';
  const mobile = options?.mobile !== false;
  const nav = layout.querySelector?.('.settings-workspace-nav') || null;
  const main = layout.querySelector?.('.settings-workspace-main') || null;
  layout.dataset.mobileView = normalized;
  layout.classList?.toggle?.('is-mobile-detail', mobile && normalized === 'detail');
  layout.classList?.toggle?.('is-mobile-index', mobile && normalized !== 'detail');
  const setRegionState = (node, visible) => {
    if (!node) return;
    node.classList?.toggle?.('settings-mobile-hidden', mobile && !visible);
    node.setAttribute?.('aria-hidden', mobile && !visible ? 'true' : 'false');
    if (mobile && !visible) node.setAttribute?.('inert', '');
    else node.removeAttribute?.('inert');
  };
  if (mobile) {
    setRegionState(nav, normalized !== 'detail');
    setRegionState(main, normalized === 'detail');
  } else {
    setRegionState(nav, true);
    setRegionState(main, true);
  }
  return { applied:true, view:normalized, mobile, navVisible:!mobile || normalized !== 'detail', detailVisible:!mobile || normalized === 'detail' };
}

export function getSettingsTabPanelId(tab = null) {
  return String(tab?.dataset?.tab || '');
}

function rememberSettingsTab(panelId = '') {
  try {
    if (panelId) window.sessionStorage?.setItem?.(SETTINGS_TAB_STORAGE_KEY, panelId);
  } catch {}
}

export function activateSettingsTab(targetTab = null, tabs = [], panels = [], options = {}) {
  const panelId = getSettingsTabPanelId(targetTab);
  if (!targetTab || !panelId) return false;
  const tabList = Array.from(tabs || []).filter(Boolean);
  const panelList = Array.from(panels || []).filter(Boolean);
  const panelExists = panelList.some(panel => panel.id === panelId);
  if (!panelExists) return false;
  const previousPanel = panelList.find(panel => panel.classList?.contains?.('active')) || null;
  if (previousPanel && previousPanel.id && previousPanel.id !== panelId) {
    const owner = scrollOwnerForPanel(previousPanel);
    writeSettingsTabScroll(previousPanel.id, owner?.scrollTop || previousPanel.scrollTop || 0);
  }
  // One restoration per tab group: a later selection supersedes queued work.
  const scrollGroup = targetTab.closest?.('[role="tablist"]') || panelList[0];
  const pending = pendingScrollRestores.get(scrollGroup);
  if (pending) {
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(pending.frame);
    pendingScrollRestores.delete(scrollGroup);
  }
  tabList.forEach(tab => {
    const active = tab === targetTab;
    tab.classList?.toggle?.('active', active);
    tab.setAttribute?.('aria-selected', active ? 'true' : 'false');
    tab.setAttribute?.('tabindex', active ? '0' : '-1');
  });
  panelList.forEach(panel => {
    const active = panel.id === panelId;
    panel.classList?.toggle?.('active', active);
    panel.setAttribute?.('aria-hidden', active ? 'false' : 'true');
    if (active) {
      panel.removeAttribute?.('hidden');
      try { panel.hidden = false; } catch {}
    } else if (options?.hideInactive !== false) {
      panel.setAttribute?.('hidden', '');
      try { panel.hidden = true; } catch {}
    }
    if (active) {
      const scrollOwner = scrollOwnerForPanel(panel);
      const targetScroll = options?.resetScroll === true ? 0 : readSettingsTabScroll(panelId);
      const task = { frame:0 };
      pendingScrollRestores.set(scrollGroup, task);
      const apply = () => {
        if (pendingScrollRestores.get(scrollGroup) !== task) return;
        pendingScrollRestores.delete(scrollGroup);
        if (panel.isConnected === false || panel.hidden || !panel.classList?.contains?.('active')) return;
        if (scrollOwner && scrollOwner.scrollTop !== targetScroll) scrollOwner.scrollTop = targetScroll;
        if (scrollOwner !== panel && panel.scrollTop !== 0) panel.scrollTop = 0;
      };
      if (typeof requestAnimationFrame === 'function') task.frame = requestAnimationFrame(apply);
      else apply();
    }
  });
  if (options?.remember !== false) rememberSettingsTab(panelId);
  return true;
}

export function activateSettingsTabById(panelId = '', tabs = [], panels = [], options = {}) {
  const id = String(panelId || '');
  const tab = Array.from(tabs || []).find(item => getSettingsTabPanelId(item) === id) || null;
  return activateSettingsTab(tab, tabs, panels, options);
}

export function restoreRememberedSettingsTab(tabs = [], panels = []) {
  let panelId = '';
  try { panelId = String(window.sessionStorage?.getItem?.(SETTINGS_TAB_STORAGE_KEY) || ''); } catch {}
  if (!panelId) return false;
  return activateSettingsTabById(panelId, tabs, panels, { remember: false, resetScroll: false });
}

export function handleSettingsTabKeydown(event, targetTab = null, tabs = [], panels = []) {
  const tabList = Array.from(tabs || []).filter(Boolean);
  const currentIndex = tabList.indexOf(targetTab);
  if (currentIndex < 0) return false;
  let nextIndex = currentIndex;
  if (event?.key === 'ArrowRight' || event?.key === 'ArrowDown') nextIndex = (currentIndex + 1) % tabList.length;
  else if (event?.key === 'ArrowLeft' || event?.key === 'ArrowUp') nextIndex = (currentIndex - 1 + tabList.length) % tabList.length;
  else if (event?.key === 'Home') nextIndex = 0;
  else if (event?.key === 'End') nextIndex = tabList.length - 1;
  else return false;
  event.preventDefault?.();
  const nextTab = tabList[nextIndex];
  activateSettingsTab(nextTab, tabList, panels);
  nextTab?.focus?.({ preventScroll: true });
  return true;
}
