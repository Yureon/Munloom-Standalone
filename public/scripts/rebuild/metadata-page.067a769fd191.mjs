import { installMetadataGamepadNavigation } from './features/metadata-gamepad.mjs';
import { installStandaloneKeyboardNavigation } from './features/keyboard-modal-input.mjs';
import { toast } from './features/metadata-page-toast.mjs';
import { withMetadataDeadline, waitForMetadataPoll } from './features/metadata-wait-policy.mjs';
import { ApiClient } from './core/api.mjs';
import { createPreferenceState } from './state/preferences.mjs';
import { stableDeviceId } from './core/utils.mjs';
import { saveLocal, loadLocal, setStorageScope } from './core/storage.mjs';
import { METADATA_WORK_ITEM_HEIGHT_FALLBACK, METADATA_WORK_WINDOW_PASS, metadataWorkDomLimit } from './features/metadata-page-list-window.mjs';
import { METADATA_JOB_SIGNATURE_CAP_PASS } from './features/metadata-job-render-cache.mjs';
import { createMetadataPageJobSummaryRuntime, METADATA_JOB_SUMMARY_RUNTIME_PASS } from './features/metadata-page-job-summary-runtime.mjs';
import { compactMetadataWorkSummary, compactMetadataWorkList, METADATA_WORK_SUMMARY_CACHE_PASS } from './features/metadata-work-summary-cache.mjs';
import { METADATA_WORK_DATA_PAGE_SIZE, METADATA_WORK_DATA_WINDOW_PASS, METADATA_WORK_SNAPSHOT_REVISION_PASS, METADATA_WORK_PARTIAL_DUPLICATE_PASS } from './features/metadata-work-data-window.mjs';
import { captureWorkListViewState, restoreWorkListViewState, materializeMetadataWorkState, metadataWorkDataCacheLimitForViewport, metadataWorkListScrollMetrics, metadataWorkSeekOffsetPlan, metadataWorkWindowForList, stageMetadataWorkPage, METADATA_WORK_MOBILE_DOCUMENT_SCROLL_PASS, METADATA_WORK_PAGING_COORDINATOR_PASS } from './features/metadata-work-paging-coordinator.mjs';
import { syncMetadataWorkListSelection, METADATA_WORK_SELECTION_PATCH_PASS } from './features/metadata-work-list-selection.mjs';
import { metadataNode as node, cleanMetadataText as cleanText, metadataCoverVisual, installMetadataHeaderMenu, METADATA_PAGE_VIEW_HELPERS_SPLIT_PASS } from './features/metadata-page-view-helpers.mjs';
import { createMetadataMobileQuery, metadataViewportIsMobile, METADATA_RESPONSIVE_CONTRACT_PASS } from './features/metadata-responsive.mjs';
import { setSiteLanguageText, setSiteLanguageAttribute } from './features/settings/site-language-runtime.mjs';


const METADATA_WORK_AUTO_LOAD_PASS = 'v737-metadata-work-auto-load-pass';
const METADATA_WORK_MOBILE_AUTO_LOAD_PASS = 'v808-metadata-work-mobile-auto-load-pass';
const METADATA_WORK_AUTO_LOAD_COOLDOWN_MS = 650;
let metadataWorkAutoLoadAt = 0;

export const METADATA_PAGE_PASS = 'v643-metadata-locale-collection-pass';
export const METADATA_PAGE_MANUAL_EDIT_PASS = 'v630-metadata-manual-candidate-delete-pass';
export const METADATA_PAGE_BUILD = 'rebuild-v1222';
export const METADATA_PAGE_DRAFT_GUARD_PASS = 'v744-metadata-page-draft-guard-pass';
export const METADATA_PAGE_CANDIDATE_STATE_PASS = 'v744-metadata-page-candidate-state-pass';
export const METADATA_PAGE_JOB_LOCK_PASS = 'v744-metadata-page-job-lock-pass';
export const METADATA_JOBS_HISTORY_PASS = 'v747-metadata-jobs-history-pass';
export { METADATA_JOB_SIGNATURE_CAP_PASS, METADATA_JOB_SUMMARY_RUNTIME_PASS, METADATA_WORK_SUMMARY_CACHE_PASS, METADATA_WORK_DATA_WINDOW_PASS, METADATA_WORK_SNAPSHOT_REVISION_PASS, METADATA_WORK_PARTIAL_DUPLICATE_PASS, METADATA_WORK_PAGING_COORDINATOR_PASS, METADATA_WORK_SELECTION_PATCH_PASS, METADATA_PAGE_VIEW_HELPERS_SPLIT_PASS, METADATA_RESPONSIVE_CONTRACT_PASS };
export const METADATA_PAGE_DETAIL_CONTROLLER_PASS = 'v832-metadata-page-detail-controller-pass';
export const METADATA_DETAIL_LAZY_IMPORT_PASS = 'v863-metadata-detail-lazy-import-pass';
export const METADATA_JOBS_HISTORY_LAZY_IMPORT_PASS = 'v865-metadata-jobs-history-lazy-import-pass';
export const METADATA_USER_THEME_BOOTSTRAP_PASS = 'v680-metadata-user-theme-bootstrap-pass';
export const METADATA_MANUAL_PROVIDER_FILTER_PASS = 'v681-metadata-manual-provider-filter-pass';
const MANUAL_METADATA_PROVIDER_ID = 'manual';
const MANUAL_METADATA_PROVIDER_LABEL = '수동 입력';
const TERMINAL = new Set(['completed','failed','cancelled']);
const FOLDER_DISCLOSURE_STORAGE_KEY = 'txt-reader:metadata-folder-disclosure-open:v1';
let folderFiltersLoaded = false;
let folderOptionsState = null;
const metadataMobileQuery = createMetadataMobileQuery();

let appState = null;
const refreshMetadataGamepad=installMetadataGamepadNavigation({
  getGamepadPrefs:()=>loadLocal('prefs',null)?.gamepad ?? appState?.prefs?.gamepad
});
installStandaloneKeyboardNavigation({
  getShortcuts:()=>appState?.prefs?.shortcuts ?? loadLocal('prefs',null)?.shortcuts
});

const api = new ApiClient({ deviceId:stableDeviceId() });
api.metadataView=true;
const page = {
  api,
  providers:[], jobs:[], jobsNextCursor:'', jobsTotal:0, jobStatusFilter:'', jobProviderFilter:'', jobTypeFilter:'', jobQuery:'', queue:{}, works:[], workById:new Map(), workPages:[], workBaseOffset:0, workSnapshotRevision:'', nextCursor:'', total:0,
  query:'', metadataStatus:'all', metadataProviderId:'', folderPath:'', folders:[], folderQuery:'', folderNextCursor:'', folderTotal:0, folderLoading:false, folderSerial:0, folderController:null, selected:null, selectedPayload:null, loadingWorks:false, workSerial:0, workController:null, detailSerial:0, detailSelectionSerial:0, detailController:null, overviewSerial:0, jobsSerial:0, jobsController:null, jobsHistoryLoaded:false, pollTimer:0, jobPollSerial:0, jobPollTimer:0, jobPollVisibilityCancel:null, jobPollController:null, canEdit:null, browserCapturePairing:null, metadataAvailableForLocale:true, requestedSiteLanguage:'ko',
  mobileDetailOpen:false, mobileHistoryEntry:false, lastFocusedWorkId:'', manualCoverMaxBytes:5 * 1024 * 1024,
  workWindowStart:0, workItemHeight:METADATA_WORK_ITEM_HEIGHT_FALLBACK, workVirtualRaf:0, jobRenderSignatures:new Map(),
  manualBaseline:null, manualDraftFile:null, manualWorkId:'', resetManualDraftOnRender:false, activeDetailJobId:'', skipNextPopDirtyGuard:false, navigationGuardPending:false,
  selectionMode:false, selectedWorkIds:new Set(), scopedCollecting:false
};

const detailCallbacks = {};
let metadataDetailRuntime = null;
let metadataDetailRuntimePromise = null;

async function ensureMetadataDetailRuntime() {
  if (metadataDetailRuntime) return metadataDetailRuntime;
  if (!metadataDetailRuntimePromise) {
    metadataDetailRuntimePromise = withMetadataDeadline(import('./features/metadata-page-detail-controller.mjs'), '상세 화면')
      .then(({ createMetadataPageDetailController }) => {
        metadataDetailRuntime = createMetadataPageDetailController({
          page, api, terminalStatuses:TERMINAL, jobLockPass:METADATA_PAGE_JOB_LOCK_PASS, manualProviderId:MANUAL_METADATA_PROVIDER_ID, manualProviderLabel:MANUAL_METADATA_PROVIDER_LABEL, callbacks:detailCallbacks
        });
        return metadataDetailRuntime;
      })
      .catch(error => {
        metadataDetailRuntimePromise = null;
        throw error;
      });
  }
  return metadataDetailRuntimePromise;
}

function manualCoverLimitBytes(payload) { return metadataDetailRuntime?.manualCoverLimitBytes(payload) ?? page.manualCoverMaxBytes; }
function pageManualDirty(...args) { return metadataDetailRuntime?.pageManualDirty(...args) ?? false; }
function resetPageManualDraftState(...args) { return metadataDetailRuntime?.resetPageManualDraftState(...args); }
function captureCandidateUiState(...args) { return metadataDetailRuntime?.captureCandidateUiState(...args) ?? null; }
function syncDetailCollectionLock(...args) { return metadataDetailRuntime?.syncDetailCollectionLock(...args); }
function setDetailStatus(...args) { return metadataDetailRuntime?.setDetailStatus(...args); }
function renderDetail(...args) { return metadataDetailRuntime?.renderDetail(...args); }
async function confirmPendingManualEdit(...args) { return metadataDetailRuntime ? metadataDetailRuntime.confirmPendingManualEdit(...args) : true; }
async function handleDetailAction(...args) { const runtime = await ensureMetadataDetailRuntime(); return runtime.handleDetailAction(...args); }
async function saveCurrentManualMetadata(...args) { const runtime = await ensureMetadataDetailRuntime(); return runtime.saveCurrentManualMetadata(...args); }
async function installBrowserCapturePairing(...args) { const runtime = await ensureMetadataDetailRuntime(); return runtime.installBrowserCapturePairing(...args); }

let metadataJobsRuntime = null;
let metadataJobsRuntimePromise = null;

function metadataJobsTabActive() {
  return document.querySelector('[data-metadata-page-tab="jobs"]')?.getAttribute('aria-selected') === 'true';
}

async function ensureMetadataJobsRuntime() {
  if (metadataJobsRuntime) return metadataJobsRuntime;
  if (!metadataJobsRuntimePromise) {
    metadataJobsRuntimePromise = withMetadataDeadline(import('./features/metadata-page-jobs-controller.mjs'), '수집 작업 화면')
      .then(({ createMetadataPageJobsController }) => {
        metadataJobsRuntime = createMetadataPageJobsController({
          page, api, terminalStatuses:TERMINAL, toast, syncDetailCollectionLock, syncWorkFilterControls, manualCoverLimitBytes
        });
        return metadataJobsRuntime;
      })
      .catch(error => {
        metadataJobsRuntimePromise = null;
        throw error;
      });
  }
  return metadataJobsRuntimePromise;
}

const metadataJobSummaryRuntime = createMetadataPageJobSummaryRuntime({
  page, api, terminalStatuses:TERMINAL, toast, syncDetailCollectionLock, syncWorkFilterControls, manualCoverLimitBytes,
  getHistoryRuntime:()=>metadataJobsRuntime,
  onCollectionJobsSettled:()=>{
    if (['failed','review'].includes(page.metadataStatus) && !pageManualDirty()) void loadWorks(true,{ preserveView:true, preserveSelection:true, preserveLoadedCount:true });
  }
});
const { activeBulkJob, activeMetadataOperation, updateSummary, schedulePoll } = metadataJobSummaryRuntime;

async function loadMetadataJobs(options = {}) {
  try {
    const runtime = await ensureMetadataJobsRuntime();
    return await runtime.loadMetadataJobs(options);
  } catch (error) {
    toast(`작업 화면 불러오기 실패: ${error?.message || error}`,true);
    if (!metadataJobsRuntime) {
      const retry = node('button', { type:'button', class:'metadata-page-button', text:'다시 시도' });
      retry.addEventListener('click', () => void loadMetadataJobs(options));
      document.getElementById('metadata-jobs-list')?.replaceChildren(node('p', { text:`작업 화면 불러오기 실패: ${error?.message || error}` }), retry, node('a', { href:location.href, class:'metadata-page-button', text:'페이지 새로고침' }));
    }
    return false;
  }
}
function syncMetadataJobControls(...args) { return metadataJobsRuntime?.syncMetadataJobControls(...args); }
async function refreshOverview() {
  const ok = await metadataJobSummaryRuntime.refreshOverview();
  if (metadataJobsTabActive()) await loadMetadataJobs({ append:false, silent:true });
  return ok;
}

Object.assign(detailCallbacks, {
  clearSelectedWork:(...args)=>clearSelectedWork(...args),
  loadWorks:(...args)=>loadWorks(...args),
  toast:(...args)=>toast(...args),
  loadSelectedDetail:(...args)=>loadSelectedDetail(...args),
  refreshOverview:(...args)=>refreshOverview(...args),
  refreshSelectedWorkSummary:(...args)=>refreshSelectedWorkSummary(...args),
  pollJob:(...args)=>pollJob(...args)
});

function metadataProviderName(providerId) {
  const id = String(providerId || '');
  if (id === MANUAL_METADATA_PROVIDER_ID) return MANUAL_METADATA_PROVIDER_LABEL;
  return page.providers.find(provider => String(provider?.id || '') === id)?.name || id || '적용됨';
}

function currentWorkFilters() {
  return {
    metadataStatuses:page.metadataStatus === 'all' ? [] : [page.metadataStatus],
    metadataProviderIds:page.metadataProviderId ? [page.metadataProviderId] : [],
    folderPaths:page.folderPath ? [page.folderPath] : []
  };
}

function syncScopedCollectionControls() {
  page.moveRuntime?.sync();
  const count = page.selectedWorkIds.size;
  const filtered = document.getElementById('metadata-collect-filtered-btn');
  const toggle = document.getElementById('metadata-work-select-mode');
  const selected = document.getElementById('metadata-collect-selected-btn');
  const clear = document.getElementById('metadata-clear-selected-btn');
  const visible = document.getElementById('metadata-select-visible-btn');
  if(visible){visible.hidden=!page.selectionMode;visible.disabled=page.loadingWorks||page.scopedCollecting||page.movingWorks||!page.works.length;}
  const blocked = page.movingWorks || page.scopedCollecting || page.featurePermissions?.metadataCollect === false || !page.metadataAvailableForLocale || !!activeMetadataOperation();
  if (filtered) filtered.disabled = blocked || !page.total || !(page.query || page.metadataStatus !== 'all' || page.metadataProviderId || page.folderPath);
  if (toggle) {
    toggle.disabled = page.scopedCollecting || page.movingWorks || page.loadingWorks;
    toggle.setAttribute('aria-pressed', page.selectionMode ? 'true' : 'false');
    toggle.textContent = page.selectionMode ? '선택 종료' : '여러 작품 선택';
  }
  if (selected) { selected.hidden = !page.selectionMode; selected.disabled = blocked || !count; selected.textContent = `선택 ${count.toLocaleString()}개 수집`; }
  if (clear) { clear.hidden = !page.selectionMode; clear.disabled = !count || page.scopedCollecting || page.movingWorks; }
}

function clearScopedSelection() {
  if (!page.selectedWorkIds.size) return;
  page.selectedWorkIds.clear();
  syncWorkMarks();
}

async function collectScoped(scope) {
  const {collectMetadataScope}=await import('./features/metadata-page-selection.7808f98f9fd6.mjs');
  return collectMetadataScope({page,api,scope,activeMetadataOperation,filters:currentWorkFilters,toast,sync:syncScopedCollectionControls,refreshOverview,clearScopedSelection,selectTab});
}

function syncWorkFilterUrl() {
  const url = new URL(location.href);
  if (page.metadataStatus === 'all') url.searchParams.delete('metadataStatus');
  else url.searchParams.set('metadataStatus', page.metadataStatus);
  if (page.metadataProviderId) url.searchParams.set('metadataProvider', page.metadataProviderId);
  else url.searchParams.delete('metadataProvider');
  if (page.folderPath) url.searchParams.set('folder', page.folderPath);
  else url.searchParams.delete('folder');
  history.replaceState(history.state, '', url);
}

function initializeFolderDisclosure() {
  const disclosure = document.getElementById('metadata-work-folder-disclosure');
  if (!disclosure) return;
  let storedOpen = false;
  try { storedOpen = sessionStorage.getItem(FOLDER_DISCLOSURE_STORAGE_KEY) === '1'; } catch {}
  disclosure.open = Boolean(page.folderPath || page.folderQuery || storedOpen);
}

function syncFolderDisclosureSummary() {
  const disclosure = document.getElementById('metadata-work-folder-disclosure');
  const summary = document.getElementById('metadata-work-folder-summary');
  if (!disclosure || !summary) return;
  const active = Boolean(page.folderPath || page.folderQuery);
  const label = page.folderPath
    ? page.folderPath
    : (page.folderQuery ? `검색: ${page.folderQuery}` : '전체 폴더');
  setSiteLanguageText(summary,label);
  setSiteLanguageAttribute(summary,'title',label);
  disclosure.classList.toggle('has-active-filter', active);
}

function syncFilterOptions(select, definitions, selected) {
  const existing = new Map(Array.from(select.options, option=>[option.value,option]));
  const values = new Set(definitions.map(definition=>definition.value));
  for (const [value,option] of existing) if (!values.has(value)) option.remove();
  let cursor = select.firstElementChild;
  for (const {value,label,title = ''} of definitions) {
    const option = existing.get(value) || node('option',{value});
    setSiteLanguageText(option,label);
    if (title || option.hasAttribute('title')) setSiteLanguageAttribute(option,'title',title);
    if (option !== cursor) select.insertBefore(option,cursor);
    cursor = option.nextElementSibling;
  }
  if (select.value !== selected) select.value = selected;
}

function syncWorkFilterControls() {
  const status = document.getElementById('metadata-work-status-filter');
  const provider = document.getElementById('metadata-work-provider-filter');
  const folder = document.getElementById('metadata-work-folder-filter');
  const providerField = provider?.closest('label');
  const clear = document.getElementById('metadata-work-filter-clear');
  if (status) status.value = page.metadataStatus;
  const statusHelp = document.getElementById('metadata-work-status-help');
  if (statusHelp) {
    const help = page.metadataStatus === 'failed' ? '최근 수집에서 오류가 났거나 후보를 찾지 못한 작품입니다.' : page.metadataStatus === 'review' ? '수집 후보가 있지만 아직 메타데이터를 적용하지 않은 작품입니다.' : '';
    setSiteLanguageText(statusHelp,help);
    statusHelp.hidden = !help;
  }
  if (!page.metadataAvailableForLocale) page.metadataProviderId = '';
  if (provider) {
    const selectedId = page.metadataProviderId;
    const options = [
      { value:'', label:'전체 Provider' },
      { value:MANUAL_METADATA_PROVIDER_ID, label:`${MANUAL_METADATA_PROVIDER_LABEL} (직접 추가)` }
    ];
    const seen = new Set([MANUAL_METADATA_PROVIDER_ID]);
    for (const item of page.providers) {
      const id = String(item?.id || '');
      if (!id || seen.has(id)) continue;
      seen.add(id);
      options.push({ value:id, label:item.name || id });
    }
    if (selectedId && !seen.has(selectedId)) options.push({ value:selectedId, label:selectedId });
    syncFilterOptions(provider,options,selectedId);
    provider.disabled = ['missing','review'].includes(page.metadataStatus);
  }
  if (providerField) providerField.hidden = false;
  if (folder && (folderOptionsState?.element !== folder || folderOptionsState.items !== page.folders || folderOptionsState.selected !== page.folderPath)) {
    const selectedPath = page.folderPath;
    const options = [{ value:'', label:'전체 폴더' }];
    const seen = new Set();
    for (const item of page.folders) {
      const value = cleanText(item?.value,480);
      if (!value || seen.has(value)) continue;
      seen.add(value);
      const segments = value.split('/');
      const label = `${'　'.repeat(Math.min(segments.length - 1,8))}${segments.at(-1)} (${Math.max(0,Number(item?.count)||0).toLocaleString()})`;
      options.push({ value, label, title:value });
    }
    if (selectedPath && !seen.has(selectedPath)) options.push({ value:selectedPath, label:selectedPath });
    syncFilterOptions(folder,options,selectedPath);
    folderOptionsState = {element:folder,items:page.folders,selected:selectedPath};
  }
  const folderQuery = document.getElementById('metadata-work-folder-query');
  const folderMore = document.getElementById('metadata-work-folder-more');
  if (folderQuery && folderQuery.value !== page.folderQuery) folderQuery.value = page.folderQuery;
  if (folderMore) {
    folderMore.hidden = !page.folderNextCursor;
    folderMore.disabled = page.folderLoading;
    setSiteLanguageText(folderMore,page.folderLoading ? '불러오는 중…' : `폴더 더 보기 (${page.folders.length.toLocaleString()} / ${page.folderTotal.toLocaleString()})`);
  }
  syncFolderDisclosureSummary();
  if (clear) clear.hidden = page.metadataStatus === 'all' && !page.metadataProviderId && !page.folderPath && !page.folderQuery;
}

async function loadFolderFilters(options = {}) {
  const append = options.append === true;
  if (append && page.folderLoading) return false;
  if (!append) page.folderController?.abort?.();
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const serial = ++page.folderSerial;
  page.folderController = controller;
  page.folderLoading = true;
  syncWorkFilterControls();
  const request = {
    cursor:append ? page.folderNextCursor : '',
    limit:500,
    query:page.folderQuery,
    selected:page.folderPath
  };
  try {
    const payload = await api.novelShelfFilterFolders(request, controller ? { signal:controller.signal } : undefined);
    if (serial !== page.folderSerial) return false;
    const incoming = Array.isArray(payload?.items) ? payload.items : [];
    const byValue = new Map((append ? page.folders : []).map(item => [cleanText(item?.value,480), item]).filter(([value]) => value));
    for (const item of incoming) {
      const value = cleanText(item?.value,480);
      if (value) byValue.set(value, item);
    }
    page.folders = Array.from(byValue.values());
    page.folderNextCursor = cleanText(payload?.nextCursor,2000);
    page.folderTotal = Math.max(page.folders.length, Number(payload?.total) || 0);
    folderFiltersLoaded = true;
    return true;
  } catch (error) {
    if (serial !== page.folderSerial || error?.name === 'AbortError') return false;
    toast(`폴더 필터 불러오기 실패: ${error?.message || error}`,true,{ retry:()=>loadFolderFilters({ append:false }) });
    return false;
  } finally {
    if (serial === page.folderSerial) {
      page.folderLoading = false;
      if (page.folderController === controller) page.folderController = null;
      syncWorkFilterControls();
    }
  }
}

function loadVisibleFolderFilters() {
  if (!folderFiltersLoaded && !page.folderLoading && document.getElementById('metadata-work-folder-disclosure')?.open) {
    return loadFolderFilters();
  }
}

async function hydrateMetadataPageTheme() {
  let payload = null;
  try { payload = await api.themeBootstrap({ noRedirect:true, timeoutMs:5000 }); } catch {}
  const sessionKind = String(payload?.sessionKind || '');
  const rawUserId = String(payload?.userId || '');
  const scope = sessionKind === 'owner' ? 'owner' : rawUserId;
  if (scope) {
    setStorageScope(scope);
    try { localStorage.setItem('txt-reader.rebuild.activeThemeScope', scope); } catch {}
  }
  appState = createPreferenceState();
  const incoming = payload?.prefs && typeof payload.prefs === 'object' ? payload.prefs : null;
  const deviceGamepad = loadLocal('prefs',null)?.gamepad;
  if (incoming) {
    appState.prefs = {
      ...appState.prefs,
      ...incoming,
      preprocess:{ ...appState.prefs.preprocess, ...(incoming.preprocess || {}) }
    };
    // Gamepad shortcuts are device-only: do not replace the physical mappings
    // with theme-bootstrap preferences returned by the server.
    if(deviceGamepad)appState.prefs.gamepad=deviceGamepad;
    if (sessionKind === 'user') saveLocal('prefs', appState.prefs);
  }
  refreshMetadataGamepad.refresh?.();
  document.documentElement.dataset.metadataThemeBootstrap = payload?.pass || METADATA_USER_THEME_BOOTSTRAP_PASS;
  applyPageTheme();
  const {applySiteLanguage,installSiteLanguageRuntime,ensureEnglishMap,fetchServerDefaultLanguage,readCachedServerDefaultLanguage} = await import('./features/settings/site-language-runtime.mjs');
  appState.serverDefaultLanguage=(await fetchServerDefaultLanguage())?.language||readCachedServerDefaultLanguage();
  const languageApp = { state:appState, els:{} };
  applySiteLanguage(languageApp);
  installSiteLanguageRuntime(languageApp);
  if (document.documentElement.dataset.siteLanguage !== 'ko') await ensureEnglishMap(languageApp);
  return payload;
}

function applyPageTheme() {
  const prefs = appState?.prefs || {};
  const boot = globalThis.__TXT_READER_BOOT_THEME__ || {};
  const dark = prefs.themeMode === 'dark' || (prefs.themeMode == null && boot.dark === true);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.body.dataset.theme = dark ? 'dark' : 'light';
  document.body.classList.toggle('light', !dark);
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  document.documentElement.style.setProperty('--ui-fs', `${Math.max(12,Math.min(22,Number(prefs.uiFontSize)||15))}px`);
  const colors = prefs.themeColors || boot.colors || {};
  const set = (name,value) => { if (value) { document.documentElement.style.setProperty(name,value); document.body.style.setProperty(name,value); } };
  const bg=colors.bg, surface=colors.surface, text=colors.text, accent=colors.accent;
  set('--bg',bg); set('--surface',surface); set('--text',text); set('--accent',accent);
  set('--reader-bg',colors.readerBg); set('--reader-text',colors.readerText);
  if (bg && text) {
    set('--bg2',`color-mix(in srgb, ${bg} 90%, ${text} 10%)`);
    set('--bg3',`color-mix(in srgb, ${bg} 80%, ${text} 20%)`);
    set('--text2',`color-mix(in srgb, ${text} 74%, ${bg} 26%)`);
    set('--text3',`color-mix(in srgb, ${text} 50%, ${bg} 50%)`);
    set('--border',`color-mix(in srgb, ${text} 15%, transparent)`);
  }
  if (accent) set('--accent2',`color-mix(in srgb, ${accent} 76%, #fff 24%)`);
  if (surface && accent) set('--cat-bg',`color-mix(in srgb, ${surface} 80%, ${accent} 20%)`);
  if (text && accent) set('--cat-text',`color-mix(in srgb, ${text} 84%, ${accent} 16%)`);
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta && bg) themeMeta.setAttribute('content',bg);
}

function isMobileWorkspace() {
  return metadataMobileQuery.matches;
}

function selectedWorkButton() {
  const id = page.lastFocusedWorkId || page.selected?.id || '';
  if (!id) return null;
  return Array.from(document.querySelectorAll('[data-work-id]')).find(button => button.dataset.workId === id) || null;
}


function captureDetailViewState() {
  const candidate = document.activeElement instanceof Element ? document.activeElement.closest('[data-candidate-id]') : null;
  const body = document.getElementById('metadata-detail-body');
  let bodyTop = 0;
  try { bodyTop = Number(body?.getBoundingClientRect?.().top) || 0; } catch {}
  let anchorId = '';
  let anchorOffset = 0;
  const cards = Array.from(body?.querySelectorAll?.('[data-candidate-id]') || []);
  for (const card of cards) {
    let rect = null;
    try { rect = card.getBoundingClientRect?.(); } catch {}
    if (!rect || Number(rect.bottom) < 0) continue;
    anchorId = String(card.dataset.candidateId || '');
    anchorOffset = Math.round((Number(rect.top) || bodyTop) - bodyTop);
    break;
  }
  return {
    scrollY:Math.max(0,Number(window.scrollY)||0),
    anchorId,
    anchorOffset,
    focusedCandidateId:String(candidate?.dataset?.candidateId || ''),
    focusedAction:String((document.activeElement instanceof Element ? document.activeElement.closest('[data-metadata-action]')?.dataset?.metadataAction : '') || ''),
    candidateUiState:captureCandidateUiState(page.selectedPayload)
  };
}

function restoreDetailViewState(snapshot) {
  if (!snapshot) return;
  requestAnimationFrame(() => {
    const body = document.getElementById('metadata-detail-body');
    const anchor = snapshot.anchorId
      ? Array.from(body?.querySelectorAll?.('[data-candidate-id]') || []).find(item => String(item.dataset.candidateId || '') === snapshot.anchorId)
      : null;
    if (anchor) {
      let bodyTop = 0;
      let anchorTop = 0;
      try {
        bodyTop = Number(body?.getBoundingClientRect?.().top) || 0;
        anchorTop = Number(anchor.getBoundingClientRect?.().top) || bodyTop;
      } catch {}
      const delta = Math.round(anchorTop - bodyTop - (Number(snapshot.anchorOffset) || 0));
      if (Math.abs(delta) > 1) window.scrollBy({ top:delta, left:0, behavior:'auto' });
    } else if (Math.abs((Number(window.scrollY)||0) - (Number(snapshot.scrollY)||0)) > 1) {
      window.scrollTo({ top:Math.max(0,Number(snapshot.scrollY)||0), left:0, behavior:'auto' });
    }
    if (snapshot.focusedCandidateId && snapshot.focusedAction) {
      const card = Array.from(body?.querySelectorAll?.('[data-candidate-id]') || []).find(item => String(item.dataset.candidateId || '') === snapshot.focusedCandidateId);
      const replacement = card?.querySelector?.(`[data-metadata-action="${snapshot.focusedAction}"]`);
      const active = document.activeElement;
      if (replacement && (!active || active === document.body || !document.contains(active))) replacement.focus({ preventScroll:true });
    }
  });
}

function syncMobileWorkspace(options = {}) {
  const panel = document.getElementById('metadata-page-works');
  const browser = panel?.querySelector('.metadata-work-browser');
  const detail = panel?.querySelector('.metadata-work-detail');
  const mobile = isMobileWorkspace();
  const open = mobile && page.mobileDetailOpen;
  panel?.classList.toggle('metadata-mobile-detail-open', open);
  document.body.classList.toggle('metadata-mobile-detail-open', open);
  if (mobile) {
    browser?.setAttribute('aria-hidden', open ? 'true' : 'false');
    detail?.setAttribute('aria-hidden', open ? 'false' : 'true');
  } else {
    browser?.removeAttribute('aria-hidden');
    detail?.removeAttribute('aria-hidden');
  }
  if (open && options.focusDetail) {
    requestAnimationFrame(() => document.getElementById('metadata-detail-mobile-back')?.focus({ preventScroll:true }));
  }
  if (!open && options.restoreFocus) {
    requestAnimationFrame(() => selectedWorkButton()?.focus({ preventScroll:true }));
  }
}

function removeSelectedWorkFromUrl() {
  const url = new URL(location.href);
  url.searchParams.delete('novelId');
  history.replaceState(null, '', url);
}

function cancelJobPoll() {
  page.jobPollSerial += 1;
  page.jobPollController?.abort();
  page.jobPollController = null;
  window.clearTimeout(page.jobPollTimer);
  page.jobPollTimer = 0;
  page.jobPollVisibilityCancel?.();
  page.jobPollVisibilityCancel = null;
}

function waitForJobPollVisible(serial, deadline) {
  return waitForJobPoll(0, serial, deadline);
}

function waitForJobPoll(delay, serial, deadline) {
  if (serial !== page.jobPollSerial) return Promise.resolve(false);
  return waitForMetadataPoll({ delay, deadline, signal:page.jobPollController?.signal })
    .then(ready => ready && serial === page.jobPollSerial);
}

function clearSelectedWork(options = {}) {
  page.detailSelectionSerial += 1;
  cancelJobPoll();
  page.detailController?.abort?.();
  page.detailController = null;
  page.detailSerial += 1;
  page.selected = null;
  syncMetadataWorkListSelection(document.getElementById('metadata-work-list'), { selectedId:'', fallbackIndex:page.workBaseOffset, selectionMode:page.selectionMode });
  page.selectedPayload = null;
  page.browserCapturePairing = null;
  page.activeDetailJobId = '';
  resetPageManualDraftState();
  page.lastFocusedWorkId = '';
  globalThis.__TXT_READER_METADATA_CAPTURE_PAIRING = null;
  document.getElementById('metadata-work-detail-empty')?.removeAttribute('hidden');
  const content = document.getElementById('metadata-work-detail-content');
  if (content) content.hidden = true;
  page.mobileDetailOpen = false;
  page.mobileHistoryEntry = false;
  if (options.updateUrl !== false) removeSelectedWorkFromUrl();
  syncMobileWorkspace({ restoreFocus:false });
}

async function closeMobileDetail(options = {}) {
  if (!page.mobileDetailOpen) return true;
  if (options.skipDirtyGuard !== true && !await confirmPendingManualEdit({ returnFocus:document.getElementById('metadata-detail-mobile-back') || document.activeElement })) return false;
  if (options.useHistory !== false && page.mobileHistoryEntry) {
    page.skipNextPopDirtyGuard = true;
    history.back();
    return true;
  }
  page.mobileDetailOpen = false;
  page.mobileHistoryEntry = false;
  if (options.updateUrl !== false) removeSelectedWorkFromUrl();
  syncMobileWorkspace({ restoreFocus:options.restoreFocus !== false });
  return true;
}

function openMobileDetail(options = {}) {
  if (!isMobileWorkspace()) return;
  page.mobileDetailOpen = true;
  syncMobileWorkspace({ focusDetail:options.focusDetail === true });
}

function installWorkListKeyboard() {
  const list = document.getElementById('metadata-work-list');
  if (!list || list.dataset.keyboardBound === 'true') return;
  list.dataset.keyboardBound = 'true';
  list.addEventListener('keydown', event => {
    const options = Array.from(list.querySelectorAll('[data-work-id]'));
    if (!options.length) return;
    const current = event.target.closest('[data-work-id]');
    const index = Math.max(0, options.indexOf(current));
    let next = -1;
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') next = Math.min(options.length - 1, index + 1);
    else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') next = Math.max(0, index - 1);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = options.length - 1;
    else if (event.key === 'Enter' || event.key === ' ') {
      if (current) { event.preventDefault(); current.click(); }
      return;
    } else return;
    event.preventDefault();
    options[next]?.focus();
  });
}

function installMetadataTabKeyboard() {
  const tabs = Array.from(document.querySelectorAll('[data-metadata-page-tab]'));
  tabs.forEach((tab,index) => {
    const panelName = tab.dataset.metadataPageTab;
    const panel = document.querySelector(`[data-metadata-page-panel="${panelName}"]`);
    if (panel) {
      panel.id ||= `metadata-page-panel-${panelName}`;
      tab.id ||= `metadata-page-tab-${panelName}`;
      tab.setAttribute('aria-controls',panel.id);
      panel.setAttribute('role','tabpanel');
      panel.setAttribute('aria-labelledby',tab.id);
    }
    tab.tabIndex = tab.classList.contains('active') ? 0 : -1;
    tab.addEventListener('keydown',event => {
      const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
      const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : delta ? (index + delta + tabs.length) % tabs.length : -1;
      if (nextIndex < 0) return;
      event.preventDefault();
      tabs[nextIndex].focus();
      tabs[nextIndex].click();
    });
  });
}

function currentMetadataWorkCacheLimit() { return metadataWorkDataCacheLimitForViewport(); }
function rebuildMetadataWorkDataWindow() { return materializeMetadataWorkState(page); }
function workWindowForList(list, viewState = null) { return metadataWorkWindowForList(page,list,viewState); }

function workMarkLabel(work, marked) {
  return `${marked ? '선택됨' : '선택 안 됨'}: ${work?.title || work?.fileName || '제목 없음'}`;
}

function syncWorkMark(row) {
  const id = row.dataset.workId;
  const marked = page.selectedWorkIds.has(id);
  if (row.classList.contains('marked') === marked) return;
  row.classList.toggle('marked', marked);
  row.setAttribute('aria-selected', String(marked));
  row.setAttribute('aria-label', workMarkLabel(page.workById.get(id), marked));
  const check = row.querySelector('.metadata-work-check');
  if (check) check.textContent = marked ? '✓' : '';
}

function syncWorkMarks() {
  const list = document.getElementById('metadata-work-list');
  list?.querySelectorAll('[data-work-id]').forEach(syncWorkMark);
  syncScopedCollectionControls();
}

function createMetadataWorkRow(work, absoluteIndex) {
  const active = page.selected?.id === work.id;
  const cover = metadataCoverVisual('metadata-work-cover', work.coverUrl, work.title, '');
  const marked = page.selectedWorkIds.has(work.id);
  return node('button',{ type:'button', class:`metadata-work-item${active ? ' active' : ''}${marked ? ' marked' : ''}${page.selectionMode ? ' select-mode' : ''}`, role:'option', 'aria-selected':page.selectionMode ? String(marked) : (active ? 'true' : 'false'), 'aria-label':page.selectionMode ? workMarkLabel(work, marked) : undefined, 'aria-posinset':String(absoluteIndex + 1), 'aria-setsize':String(Math.max(page.total,page.works.length)), tabindex:active || (!page.selected && absoluteIndex === page.workBaseOffset) ? '0' : '-1', dataset:{ workId:work.id, workIndex:absoluteIndex } },[
    ...(page.selectionMode ? [node('span',{ class:'metadata-work-check', 'aria-hidden':'true', text:marked ? '✓' : '' })] : []),
    cover,
    node('span',{ class:'metadata-work-copy' },[
      node('strong',{ 'data-user-content':'', text:work.title || work.fileName || '제목 없음' }),
      node('span',{ ...(work.author || work.categoryPath ? { 'data-user-content':'' } : {}), text:[work.author,work.categoryPath].filter(Boolean).join(' · ') || (work.isMultiFile ? `${work.episodeCount || 0}화` : '단일 파일') })
    ]),
    node('span',{ class:`metadata-work-state${work.metadata ? ' applied' : ''}`, title:work.metadata?.providerId ? `적용 Provider: ${metadataProviderName(work.metadata.providerId)}` : '', text:page.metadataStatus === 'failed' ? '수집 실패' : page.metadataStatus === 'review' ? '검토 대기' : work.metadata ? metadataProviderName(work.metadata.providerId) : '미수집' })
  ]);
}

function renderWorkList(options = {}) {
  const list = document.getElementById('metadata-work-list');
  const count = document.getElementById('metadata-work-count');
  const more = document.getElementById('metadata-work-more');
  if (!list) return;
  const viewState = options.viewState === undefined ? captureWorkListViewState() : options.viewState;
  const windowState = workWindowForList(list, viewState);
  page.workWindowStart = windowState.absoluteStart;
  const fragment = document.createDocumentFragment();
  if (windowState.topSpacer > 0) fragment.append(node('div',{ class:'metadata-work-window-spacer', 'aria-hidden':'true', style:`height:${windowState.topSpacer}px`, dataset:{ workWindowSpacer:'top', pass:METADATA_WORK_WINDOW_PASS, dataPass:METADATA_WORK_DATA_WINDOW_PASS } }));
  const visibleWorks = page.works.slice(windowState.start, windowState.end);
  visibleWorks.forEach((work,offset) => fragment.append(createMetadataWorkRow(work,windowState.absoluteStart + offset)));
  if (windowState.bottomSpacer > 0) fragment.append(node('div',{ class:'metadata-work-window-spacer', 'aria-hidden':'true', style:`height:${windowState.bottomSpacer}px`, dataset:{ workWindowSpacer:'bottom', pass:METADATA_WORK_WINDOW_PASS, dataPass:METADATA_WORK_DATA_WINDOW_PASS } }));
  if (!page.works.length && !page.loadingWorks) fragment.append(node('div',{ class:'metadata-page-empty', text:'조건에 맞는 작품이 없습니다.' }));
  list.replaceChildren(fragment);
  list.dataset.metadataWorkWindowPass = METADATA_WORK_WINDOW_PASS;
  list.dataset.metadataWorkDataWindowPass = METADATA_WORK_DATA_WINDOW_PASS;
  list.setAttribute('aria-busy',page.loadingWorks ? 'true' : 'false');
  if (page.selectionMode) list.setAttribute('aria-multiselectable', 'true');
  else list.removeAttribute('aria-multiselectable');
  if (count) {
    const retainedEnd = page.workBaseOffset + page.works.length;
    count.textContent = page.works.length
      ? `${(page.workBaseOffset + 1).toLocaleString()}–${retainedEnd.toLocaleString()} / ${page.total.toLocaleString()} 작품`
      : `0 / ${page.total.toLocaleString()} 작품`;
  }
  if (more) { more.hidden = !page.nextCursor; more.disabled = page.loadingWorks; }
  syncScopedCollectionControls();
  restoreWorkListViewState(viewState,{ restoreFocus:options.restoreFocus !== false });
  requestAnimationFrame(() => {
    const first = list.querySelector('.metadata-work-item');
    const measured = Number(first?.getBoundingClientRect?.().height) || 0;
    if (measured >= 40 && measured <= 180) page.workItemHeight = measured;
  });
}

async function loadWorks(reset = false, options = {}) {
  const requestedOffset = Number.isFinite(Number(options.offset)) ? Math.max(0,Math.trunc(Number(options.offset))) : null;
  const seekRequest = !reset && requestedOffset != null;
  if (page.loadingWorks && !reset && !seekRequest) return false;
  const preserveSelection = options.preserveSelection === true;
  if (reset && !preserveSelection && page.selected && options.skipDirtyGuard !== true && !await confirmPendingManualEdit({ returnFocus:document.activeElement })) return false;
  const scopeKey=JSON.stringify([page.query,currentWorkFilters()]);
  if(page.selectionScopeKey!==scopeKey){page.selectedWorkIds.clear();page.selectionScopeKey=scopeKey;}
  if (reset || seekRequest) page.workController?.abort?.();
  const selectionSerial = page.detailSelectionSerial;
  const selectedId = preserveSelection ? String(page.selected?.id || '') : '';
  if (reset && !preserveSelection && page.selected) clearSelectedWork();
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  page.workController = controller;
  page.loadingWorks = true;
  const serial = ++page.workSerial;
  const preserveView = options.preserveView !== false;
  const viewState = preserveView ? captureWorkListViewState() : null;
  const preserveLoadedCount = reset && options.preserveLoadedCount === true;
  const cacheLimit = currentMetadataWorkCacheLimit();
  const previousBaseOffset = page.workBaseOffset;
  const previousLoadedCount = page.works.length;
  const targetCount = preserveLoadedCount ? Math.max(METADATA_WORK_DATA_PAGE_SIZE,Math.min(cacheLimit,previousLoadedCount || METADATA_WORK_DATA_PAGE_SIZE)) : METADATA_WORK_DATA_PAGE_SIZE;
  const explicitFocusNovelId = String(options.focusNovelId || '').trim();
  if (options._summaryRefresh && page.works.length) {
    document.getElementById('metadata-work-list')?.setAttribute('aria-busy','true');
    const more = document.getElementById('metadata-work-more');
    if (more) more.disabled = true;
    syncScopedCollectionControls();
  } else renderWorkList({ viewState, restoreFocus:false });
  try {
    let stagedPages = reset ? [] : page.workPages;
    let payload = null;
    let loadedCount = 0;
    let requestOffset = requestedOffset != null ? requestedOffset : reset && preserveLoadedCount ? previousBaseOffset : reset ? 0 : page.workBaseOffset + page.works.length;
    let useFocus = !!explicitFocusNovelId;
    let retriedShrunkOffset = false;
    do {
      const expectedSnapshotRevision = String((reset && !loadedCount) ? '' : (page.workSnapshotRevision || '')).trim();
      const requestPage = async cacheBust => api.novelShelf({
        scope:'all', sort:'title', query:page.query,
        offset:useFocus ? undefined : requestOffset,
        limit:METADATA_WORK_DATA_PAGE_SIZE,
        focusNovelId:useFocus ? explicitFocusNovelId : '',
        filters:currentWorkFilters(),
        snapshotRevision:expectedSnapshotRevision,
        cacheBust
      }, controller ? { signal:controller.signal } : undefined);
      payload = useFocus && loadedCount === 0 && options.initialPage ? options.initialPage : await requestPage('');
      if (serial !== page.workSerial) return false;
      let responseOffset = Math.max(0,Math.trunc(Number(payload?.offset ?? payload?.focus?.offset ?? requestOffset) || 0));
      if (!useFocus && responseOffset !== requestOffset) {
        payload = await requestPage(`v800-metadata-${requestOffset}-${Date.now()}`);
        if (serial !== page.workSerial) return false;
        responseOffset = Math.max(0,Math.trunc(Number(payload?.offset ?? requestOffset) || 0));
        if (responseOffset !== requestOffset) {
          const mismatch = new Error(`메타데이터 작품 페이지 위치 불일치: 요청 ${requestOffset}, 응답 ${responseOffset}`);
          mismatch.code = 'METADATA_WORK_OFFSET_MISMATCH';
          mismatch.expectedOffset = requestOffset;
          mismatch.actualOffset = responseOffset;
          throw mismatch;
        }
      }
      const incoming = compactMetadataWorkList(Array.isArray(payload?.items) ? payload.items : []);
      const responseTotal = Math.max(0,Number(payload?.total) || 0);
      const responseSnapshotRevision = String(payload?.snapshotRevision || '').trim();
      const activeSnapshotRevision = responseSnapshotRevision || expectedSnapshotRevision;
      if (!incoming.length && reset && preserveLoadedCount && responseTotal > 0 && responseOffset >= responseTotal && !retriedShrunkOffset) {
        retriedShrunkOffset = true;
        requestOffset = Math.max(0,Math.floor(Math.max(0,responseTotal - targetCount) / METADATA_WORK_DATA_PAGE_SIZE) * METADATA_WORK_DATA_PAGE_SIZE);
        useFocus = false;
        continue;
      }
      const incomingPage = {
        offset:responseOffset,
        items:incoming,
        nextCursor:String(payload?.nextCursor || ''),
        snapshotRevision:activeSnapshotRevision
      };
      stagedPages = stageMetadataWorkPage(stagedPages,incomingPage,{ cacheLimit, expectedSnapshotRevision });
      page.workSnapshotRevision = activeSnapshotRevision;
      page.total = responseTotal;
      loadedCount += incoming.length;
      if (!preserveLoadedCount || !incoming.length || responseOffset + incoming.length >= responseTotal) break;
      requestOffset = responseOffset + incoming.length;
      useFocus = false;
    } while (loadedCount < targetCount && serial === page.workSerial);
    if (serial !== page.workSerial) return false;
    page.workPages = stagedPages;
    rebuildMetadataWorkDataWindow();
    if (selectedId && page.detailSelectionSerial === selectionSerial) {
      const selected = page.workById.get(selectedId) || page.works.find(item => (item.progressAliases || []).includes(selectedId));
      if (selected) page.selected = selected;
      else if (!preserveSelection) clearSelectedWork();
    }
    return true;
  } catch (error) {
    if (error?.name === 'AbortError' || serial !== page.workSerial) return false;
    const snapshotChanged = ['library_shelf_snapshot_changed','METADATA_WORK_SNAPSHOT_MISMATCH','METADATA_WORK_PARTIAL_DUPLICATE_PAGE','METADATA_WORK_DUPLICATE_PAGE','METADATA_WORK_OFFSET_MISMATCH'].includes(String(error?.code || ''));
    if (snapshotChanged && !reset && options.snapshotResync !== false && options._snapshotResync !== true) {
      page.workSnapshotRevision = '';
      const anchorId = String(viewState?.anchorId || selectedId || page.selected?.id || '');
      return loadWorks(true,{
        preserveView:true,
        preserveSelection:true,
        preserveLoadedCount:true,
        focusNovelId:anchorId,
        skipDirtyGuard:true,
        _snapshotResync:true
      });
    }
    toast(`작품 목록 불러오기 실패: ${error.message || error}`,true,{ retry:()=>loadWorks(reset,options) });
    return false;
  } finally {
    if (serial === page.workSerial) {
      page.loadingWorks=false;
      if (page.workController === controller) page.workController = null;
      renderWorkList({ viewState, restoreFocus:true });
    }
  }
}

function removeWorkFromCurrentWindow(id) {
  const key = String(id || '');
  const before = page.works.length;
  page.workPages = page.workPages.map(record => ({ ...record, items:record.items.filter(item => String(item?.id || '') !== key) })).filter(record=>record.items.length);
  rebuildMetadataWorkDataWindow();
  page.workById.delete(key);
  if (page.works.length !== before) page.total = Math.max(0,page.total - 1);
  if (!pageManualDirty()) clearSelectedWork();
  else setDetailStatus('현재 필터에서는 제외됐지만 저장하지 않은 직접 입력이 있어 상세 편집 화면을 유지합니다. 저장하거나 변경을 버린 뒤 이동하세요.');
  renderWorkList();
  queueMicrotask(() => void loadWorks(true,{ preserveView:true, preserveSelection:true, preserveLoadedCount:true, skipDirtyGuard:true }));
}

async function refreshSelectedWorkSummary(appliedFallback = undefined) {
  if (!page.selected) return null;
  const id = String(page.selected.id || '');
  const selectionSerial = page.detailSelectionSerial;
  const workSerial = page.workSerial;
  const current = page.workById.get(id) || page.selected;
  let fresh = null;
  let initialPage = null;
  let summaryLoaded = false;
  try {
    const payload = await api.novelShelf({ scope:'all', sort:'title', query:page.query, focusNovelId:id, limit:METADATA_WORK_DATA_PAGE_SIZE, filters:currentWorkFilters() });
    summaryLoaded = true;
    fresh = (Array.isArray(payload.items) ? payload.items : []).find(item => String(item.id || '') === id || (item.progressAliases || []).includes(id)) || null;
    if (fresh) {
      initialPage = payload;
      fresh = compactMetadataWorkSummary(fresh);
    }
  } catch {}
  if (String(page.selected?.id || '') !== id || page.detailSelectionSerial !== selectionSerial || page.workSerial !== workSerial) return null;
  const filterWouldExclude = !fresh && ((summaryLoaded && ['failed','review'].includes(page.metadataStatus)) || (page.metadataStatus === 'missing' && appliedFallback) || (page.metadataStatus === 'applied' && appliedFallback === null) || (page.metadataProviderId && String(appliedFallback?.providerId || '') !== page.metadataProviderId));
  if (filterWouldExclude) {
    removeWorkFromCurrentWindow(id);
    return null;
  }
  if (!fresh) {
    const data = appliedFallback?.data || {};
    fresh = compactMetadataWorkSummary({
      ...current,
      metadata:appliedFallback === undefined ? current.metadata : appliedFallback,
      title:data.title || current.title,
      author:data.author || current.author,
      coverUrl:data.coverUrl || current.coverUrl
    });
  }

  if (initialPage && patchSelectedMetadataWork(current,fresh,initialPage)) return page.selected;
  const focusNovelId = String(fresh?.id || id);
  const resync = loadWorks(true,{
    preserveView:true,
    preserveSelection:true,
    preserveLoadedCount:true,
    focusNovelId,
    skipDirtyGuard:true,
    snapshotResync:true,
    initialPage,
    _summaryRefresh:true
  });
  const resyncSerial = page.workSerial;
  const resynced = await resync;
  if (String(page.selected?.id || '') !== id || page.detailSelectionSerial !== selectionSerial || page.workSerial !== resyncSerial) return null;
  if (resynced) {
    const resolved = page.workById.get(focusNovelId)
      || page.workById.get(id)
      || page.works.find(item => Array.isArray(item?.progressAliases) && item.progressAliases.some(alias => String(alias || '') === id))
      || null;
    if (resolved) {
      const selectionChanged = page.selected?.id !== resolved.id;
      page.selected = resolved;
      if (selectionChanged) renderWorkList();
      return resolved;
    }
    if (!pageManualDirty()) clearSelectedWork();
    else setDetailStatus('현재 필터에서는 제외됐지만 저장하지 않은 직접 입력이 있어 상세 편집 화면을 유지합니다. 저장하거나 변경을 버린 뒤 이동하세요.');
    renderWorkList();
    return null;
  }

  page.selected = fresh;
  renderWorkList();
  return fresh;
}

function patchSelectedMetadataWork(current,fresh,payload) {
  // A changed snapshot can alter filter membership or positions elsewhere
  // in the retained window. Rebuild that window from the same response.
  if (!page.workSnapshotRevision || payload.snapshotRevision !== page.workSnapshotRevision || Number(payload.total) !== page.total || fresh.id !== current.id) return false;
  const offset = Number(payload.offset ?? payload.focus?.offset);
  const pageIndex = payload.items.findIndex(item=>String(item?.id || '')===fresh.id);
  const localIndex = offset + pageIndex - page.workBaseOffset;
  if (pageIndex < 0 || page.works[localIndex]?.id !== fresh.id) return false;
  const cachedPage = page.workPages.find(entry=>entry.items[offset + pageIndex - entry.offset]?.id === fresh.id);
  if (!cachedPage) return false;
  if (JSON.stringify(current) === JSON.stringify(fresh)) return true;
  cachedPage.items[offset + pageIndex - cachedPage.offset] = fresh;
  page.works[localIndex] = fresh;
  page.workById.set(fresh.id,fresh);
  page.selected = fresh;
  const row = document.querySelector(`#metadata-work-list [data-work-index="${offset + pageIndex}"]`);
  if (row?.dataset.workId === fresh.id) {
    const focused = row === document.activeElement;
    const replacement = createMetadataWorkRow(fresh,offset + pageIndex);
    row.replaceWith(replacement);
    if (focused) replacement.focus({preventScroll:true});
  }
  return true;
}

async function loadSelectedDetail(quiet = false, options = {}) {
  if (!page.selected) return false;
  const selectedId = String(page.selected.id || '');
  if (!quiet) { const button = document.getElementById('metadata-detail-delete-file'); if (button) button.hidden = true; }
  page.detailController?.abort?.();
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  page.detailController = controller;
  const serial = ++page.detailSerial;
  const viewState = options.preserveView === false ? null : captureDetailViewState();
  if (!quiet) setDetailStatus('메타데이터를 불러오는 중…');
  try {
    await ensureMetadataDetailRuntime();
    if (serial !== page.detailSerial || String(page.selected?.id || '') !== selectedId) return false;
    const payload = await api.novelMetadata(selectedId, controller ? { signal:controller.signal } : undefined);
    if (serial !== page.detailSerial || String(page.selected?.id || '') !== selectedId) return false;
    page.selectedPayload = payload;
    page.manualCoverMaxBytes = manualCoverLimitBytes(payload);
    page.canEdit = !!payload.canEdit; page.featurePermissions=payload.featurePermissions;
    page.metadataAvailableForLocale = payload.metadataAvailableForLocale !== false;
    page.requestedSiteLanguage = cleanText(payload.requestedSiteLanguage || page.requestedSiteLanguage || 'ko',40);
    if (Array.isArray(payload.providers)) { page.providers = payload.providers; syncWorkFilterControls(); }
    const invalidatedCandidateState = renderDetail(payload, { candidateUiState:viewState?.candidateUiState });
    restoreDetailViewState(viewState);
    if (invalidatedCandidateState) setDetailStatus(`후보 ${invalidatedCandidateState}건이 사라지거나 내용이 바뀌어 해당 선택·비교 펼침 상태를 초기화했습니다.`);
    else if (!quiet) setDetailStatus('메타데이터를 불러왔습니다.');
    return true;
  } catch (error) {
    if (error?.name === 'AbortError' || serial !== page.detailSerial || String(page.selected?.id || '') !== selectedId) return false;
    setDetailStatus(`불러오기 실패: ${error.message || error}`,true);
    if (!page.selectedPayload) {
      const retry = node('button', { type:'button', class:'metadata-page-button', text:'다시 시도' });
      retry.addEventListener('click', () => void loadSelectedDetail());
      const reload = node('a', { href:location.href, class:'metadata-page-button', text:'페이지 새로고침' });
      document.getElementById('metadata-detail-body')?.replaceChildren(node('p', { text:`불러오기 실패: ${error.message || error}` }), retry, reload);
    }
    return false;
  } finally {
    if (serial === page.detailSerial && page.detailController === controller) page.detailController = null;
  }
}

async function selectWork(id, options = {}) {
  const work = page.workById.get(String(id||''));
  if (!work) return false;
  const sameWork = String(page.selected?.id || '') === String(work.id);
  if (sameWork && (page.selectedPayload || page.detailController) && (!isMobileWorkspace() || page.mobileDetailOpen)) return true;
  const changingWork = !!page.selected && !sameWork;
  if (changingWork && options.skipDirtyGuard !== true && !await confirmPendingManualEdit({ returnFocus:selectedWorkButton() || document.activeElement })) return false;
  cancelJobPoll();
  const wasMobileOpen = page.mobileDetailOpen;
  if (changingWork) resetPageManualDraftState();
  page.activeDetailJobId = '';
  const selection = ++page.detailSelectionSerial;
  page.selected = work;
  page.lastFocusedWorkId = work.id;
  page.selectedPayload = null;
  page.browserCapturePairing = null;
  globalThis.__TXT_READER_METADATA_CAPTURE_PAIRING = null;
  syncMetadataWorkListSelection(document.getElementById('metadata-work-list'), { selectedId:work.id, fallbackIndex:page.workBaseOffset, selectionMode:page.selectionMode });
  document.getElementById('metadata-work-detail-empty').hidden = true;
  document.getElementById('metadata-work-detail-content').hidden = false;
  document.getElementById('metadata-detail-body').replaceChildren(node('div',{ class:'metadata-page-empty', text:'메타데이터를 불러오는 중…' }));
  const url = new URL(location.href);
  url.searchParams.set('novelId',work.id);
  if (isMobileWorkspace() && options.historyMode !== 'replace' && options.historyMode !== 'none' && !wasMobileOpen) {
    history.pushState({ metadataDetail:true, novelId:work.id },'',url);
    page.mobileHistoryEntry = true;
  } else if (options.historyMode !== 'none') {
    history.replaceState(isMobileWorkspace() ? { metadataDetail:true, novelId:work.id } : null,'',url);
  }
  openMobileDetail();
  await loadSelectedDetail();
  if (selection !== page.detailSelectionSerial || page.selected?.id !== work.id) return false;
  if (isMobileWorkspace()) syncMobileWorkspace({ focusDetail:options.focusDetail !== false });
  return true;
}

async function pollJob(jobId) {
  const selectedId = String(page.selected?.id || '');
  cancelJobPoll();
  const serial = page.jobPollSerial;
  const controller = new AbortController();
  page.jobPollController = controller;
  const deadline = Date.now() + 240000;
  window.clearTimeout(page.jobPollTimer);
  page.jobPollTimer = 0;
  page.jobPollVisibilityCancel?.();
  page.jobPollVisibilityCancel = null;
  let consecutiveErrors = 0;
  const stillCurrent = () => serial === page.jobPollSerial && String(page.selected?.id || '') === selectedId;
  try {
  for (let count=0; count<240; count+=1) {
    if (!stillCurrent()) return;
    if (!await waitForJobPollVisible(serial, deadline)) break;
    if (!stillCurrent()) return;
    try {
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      const payload = await api.metadataJob(jobId, { signal:controller.signal, timeoutMs:Math.min(10000, remaining) });
      if (!stillCurrent()) return;
      const job = payload.job;
      if (!job) {
        setDetailStatus('수집 작업을 찾지 못했습니다. 작업 목록을 새로고침해 확인하십시오.',true);
        await refreshOverview();
        return;
      }
      consecutiveErrors = 0;
      const jobMessage = `${job.message || job.status} · ${Math.round((Number(job.progress)||0)*100)}%${job.lastError ? ` · ${job.lastError}` : ''}`;
      setDetailStatus(jobMessage,job.status==='failed');
      if (TERMINAL.has(job.status)) {
        page.activeDetailJobId = '';
        await Promise.all([loadSelectedDetail(true),refreshOverview()]);
        if (!stillCurrent()) return;
        await refreshSelectedWorkSummary(page.selectedPayload?.applied);
        if (!stillCurrent()) return;
        setDetailStatus(jobMessage,job.status==='failed');
        return;
      }
    } catch (error) {
      if (!stillCurrent()) return;
      consecutiveErrors += 1;
      if (Number(error?.status) === 404) {
        setDetailStatus('수집 작업을 찾지 못했습니다. 작업 목록을 새로고침해 확인하십시오.',true);
        await refreshOverview();
        return;
      }
      setDetailStatus(`수집 작업은 등록됐지만 상태 확인이 지연되고 있습니다. ${cleanText(error?.message || error,240)}`,false);
      if (consecutiveErrors >= 8) {
        await refreshOverview();
        if (!stillCurrent()) return;
        setDetailStatus('수집 작업은 계속 실행될 수 있습니다. “수집 작업” 탭에서 상태를 확인하십시오.');
        return;
      }
    }
    if (!await waitForJobPoll(Math.min(5000,1000 * Math.max(1,consecutiveErrors)),serial,deadline)) break;
  }
  if (!stillCurrent()) return;
  void refreshOverview();
  setDetailStatus('수집 작업이 4분 이상 진행 중입니다. “수집 작업” 탭에서 계속 확인할 수 있습니다.');
  } finally {
    if (page.jobPollController === controller) page.jobPollController = null;
  }
}

let metadataBulkActionsPromise = null;
function loadMetadataBulkActions() {
  return metadataBulkActionsPromise ||= import('./features/metadata-page-bulk-actions.mjs')
    .then(({createMetadataBulkActions}) => createMetadataBulkActions({page,api,toast,activeMetadataOperation,refreshOverview,selectTab,updateSummary}))
    .catch(error => { metadataBulkActionsPromise = null; throw error; });
}
async function collectMissing() {
  try { return await (await loadMetadataBulkActions()).collectMissing(); }
  catch(error) { toast(`작업 화면을 불러오지 못했습니다: ${error?.message || error}`,true); }
}
async function refreshAllMetadata() {
  try { return await (await loadMetadataBulkActions()).refreshAllMetadata(); }
  catch(error) { toast(`작업 화면을 불러오지 못했습니다: ${error?.message || error}`,true); }
}
async function applyPendingCandidates() {
  try { return await (await loadMetadataBulkActions()).applyPendingCandidates(); }
  catch(error) { toast(`작업 화면을 불러오지 못했습니다: ${error?.message || error}`,true); }
}

function selectTab(name) {
  document.querySelectorAll('[data-metadata-page-tab]').forEach(button => {
    const active = button.dataset.metadataPageTab === name;
    button.classList.toggle('active',active); button.setAttribute('aria-selected',active?'true':'false'); button.tabIndex = active ? 0 : -1;
  });
  document.querySelectorAll('[data-metadata-page-panel]').forEach(panel => {
    const active = panel.dataset.metadataPagePanel === name;
    panel.classList.toggle('active',active); panel.hidden = !active;
  });
  if (name === 'jobs' && page.jobsHistoryLoaded !== true) void loadMetadataJobs({ append:false, silent:true });
}

function installEvents() {
  document.addEventListener('click',event => {
    const tab = event.target.closest('[data-metadata-page-tab]');
    if (tab) return selectTab(tab.dataset.metadataPageTab);
    const work = event.target.closest('[data-work-id]');
    if (work) {
      if (page.selectionMode) {
        if(page.scopedCollecting||page.movingWorks)return;
        const id = work.dataset.workId;
        if (page.selectedWorkIds.has(id)) page.selectedWorkIds.delete(id);
        else if (page.selectedWorkIds.size < 5000) page.selectedWorkIds.add(id);
        else return toast('한 번에 선택할 수 있는 작품은 최대 5000개입니다.', true);
        syncWorkMark(work);
        syncScopedCollectionControls();
        return;
      }
      return void selectWork(work.dataset.workId);
    }
    const action = event.target.closest('[data-metadata-action]');
    if (action) {
      if (action.disabled || action.dataset.metadataPending === '1') return;
      action.dataset.metadataPending = '1';
      action.disabled = true;
      action.setAttribute('aria-busy','true');
      return void Promise.resolve(handleDetailAction(action.dataset.metadataAction,action)).catch(error => toast(`작업 실행 실패: ${error?.message || error}`, true)).finally(() => {
        if (!action.isConnected) return;
        delete action.dataset.metadataPending;
        action.removeAttribute('aria-busy');
        action.disabled = false;
      });
    }
    const retry = event.target.closest('[data-retry-failed-job-id]');
    if (retry) {
      retry.disabled = true;
      return void api.retryMetadataJobFailures(retry.dataset.retryFailedJobId).then(async result => {
        toast(result.count ? `실패 작품 ${result.count}건을 재시도합니다.` : '다시 수집할 작품이 없습니다.');
        await refreshOverview();
      }).catch(error=>toast(error.message||error,true)).finally(()=>{retry.disabled=false;});
    }
    const cancel = event.target.closest('[data-cancel-job-id]');
    if (cancel) return void api.cancelMetadataJob(cancel.dataset.cancelJobId).then(refreshOverview).catch(error=>toast(error.message||error,true));
  });
  document.addEventListener('change', event => {
    const file = event.target instanceof Element ? event.target.closest('[data-manual-cover-file]') : null;
    if (file) page.manualDraftFile = file.files?.[0] || null;
  });
  document.addEventListener('click', event => {
    const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (!link || link.target === '_blank' || link.hasAttribute('download') || !pageManualDirty()) return;
    const destination = new URL(link.href, location.href);
    if (destination.origin === location.origin && destination.pathname === location.pathname && destination.search === location.search && destination.hash !== location.hash) return;
    event.preventDefault();
    void (async () => {
      if (!await confirmPendingManualEdit({ returnFocus:link })) return;
      if (link.target && link.target !== '_self') window.open(destination.href, link.target, 'noopener');
      else location.assign(destination.href);
    })();
  }, true);
  let lastPermissionRefresh = 0;
  const refreshFilePermission = () => {
    if (document.hidden || !page.selected || page.fileDeleting || Date.now()-lastPermissionRefresh < 1000) return;
    lastPermissionRefresh = Date.now();
    void withMetadataDeadline(import('./features/metadata-page-file-delete.mjs'), '파일 권한 화면')
      .then(({ refreshMetadataPageFilePermission }) => refreshMetadataPageFilePermission({ page,api,trigger:document.getElementById('metadata-detail-delete-file') }))
      .catch(() => {});
  };
  window.addEventListener('focus', refreshFilePermission);
  document.addEventListener('visibilitychange', refreshFilePermission);
  window.addEventListener('beforeunload', event => {
    if (!pageManualDirty()) return;
    event.preventDefault();
    event.returnValue = '';
  });
  installMetadataHeaderMenu();
  document.getElementById('metadata-page-logout')?.addEventListener('click', async event => {
    const button = event.currentTarget;
    if (button?.disabled) return;
    if (!await confirmPendingManualEdit({ returnFocus:button })) return;
    button.disabled = true;
    button.textContent = '로그아웃 중…';
    try {
      await api.logout();
      try { localStorage.removeItem('csrf_token'); } catch {}
      location.replace('/login.html');
    } catch (error) {
      button.disabled = false;
      button.textContent = '로그아웃';
      toast(`로그아웃 실패: ${error.message || error}`, true);
    }
  });
  document.getElementById('metadata-detail-mobile-back')?.addEventListener('click',()=>void closeMobileDetail({ useHistory:true }));
  document.addEventListener('keydown',event=>{ if (event.key === 'Escape' && page.mobileDetailOpen && isMobileWorkspace()) { event.preventDefault(); void closeMobileDetail({ useHistory:true }); } });
  window.addEventListener('popstate',event=>{
    if (!isMobileWorkspace()) return;
    void (async () => {
      if (page.skipNextPopDirtyGuard) page.skipNextPopDirtyGuard = false;
      else if (!await confirmPendingManualEdit({ returnFocus:document.getElementById('metadata-detail-mobile-back') || document.activeElement })) {
        const currentId = String(page.selected?.id || '');
        if (currentId) {
          const restoreUrl = new URL(location.href);
          restoreUrl.searchParams.set('novelId',currentId);
          history.pushState({ metadataDetail:true, novelId:currentId },'',restoreUrl);
          page.mobileHistoryEntry = true;
          page.mobileDetailOpen = true;
          syncMobileWorkspace({ focusDetail:true });
        }
        return;
      }
      if (event.state?.metadataDetail && event.state?.novelId) {
        page.mobileHistoryEntry = true;
        if (String(page.selected?.id || '') !== String(event.state.novelId)) await selectWork(event.state.novelId,{ historyMode:'none', focusDetail:true, skipDirtyGuard:true });
        else { page.mobileDetailOpen = true; syncMobileWorkspace({ focusDetail:true }); }
        return;
      }
      page.mobileDetailOpen = false;
      page.mobileHistoryEntry = false;
      syncMobileWorkspace({ restoreFocus:true });
    })();
  });
  metadataMobileQuery.addEventListener?.('change',()=>syncMobileWorkspace({ restoreFocus:false }));
  let metadataPageRefreshing = false;
  async function refreshMetadataPage() {
    if (metadataPageRefreshing) return;
    const button = document.getElementById('metadata-page-refresh');
    metadataPageRefreshing = true;
    if (button) { button.disabled = true; button.setAttribute('aria-busy','true'); button.textContent = '새로고침 중…'; }
    try {
      const tasks = [refreshOverview(), loadWorks(true,{ preserveView:true, preserveSelection:true, preserveLoadedCount:true })];
      if (page.selected) tasks.push(loadSelectedDetail(true));
      const results = await Promise.allSettled(tasks);
      const failed = results.filter(result => result.status === 'rejected');
      if (failed.length) throw failed[0].reason;
      toast('메타데이터 관리 화면을 새로고침했습니다.');
    } catch (error) {
      toast(`새로고침 실패: ${error?.message || error}`, true);
    } finally {
      metadataPageRefreshing = false;
      if (button) { button.disabled = false; button.removeAttribute('aria-busy'); button.textContent = '새로고침'; }
    }
  }
  document.getElementById('metadata-page-refresh')?.addEventListener('click',()=>void refreshMetadataPage());
  document.getElementById('metadata-apply-pending-btn')?.addEventListener('click',()=>void applyPendingCandidates());
  document.getElementById('metadata-jobs-refresh')?.addEventListener('click',()=>void loadMetadataJobs({ append:false }));
  const applyJobFilters = () => {
    page.jobStatusFilter = cleanText(document.getElementById('metadata-jobs-status')?.value,40).toLowerCase();
    page.jobProviderFilter = cleanText(document.getElementById('metadata-jobs-provider')?.value,120);
    page.jobTypeFilter = cleanText(document.getElementById('metadata-jobs-type')?.value,80).toLowerCase();
    page.jobQuery = cleanText(document.getElementById('metadata-jobs-query')?.value,120);
    void loadMetadataJobs({ append:false });
  };
  document.getElementById('metadata-jobs-search')?.addEventListener('click',applyJobFilters);
  document.getElementById('metadata-jobs-query')?.addEventListener('keydown',event=>{ if (event.key === 'Enter') { event.preventDefault(); applyJobFilters(); } });
  document.getElementById('metadata-jobs-status')?.addEventListener('change',applyJobFilters);
  document.getElementById('metadata-jobs-provider')?.addEventListener('change',applyJobFilters);
  document.getElementById('metadata-jobs-type')?.addEventListener('change',applyJobFilters);
  document.getElementById('metadata-jobs-clear')?.addEventListener('click',()=>{
    page.jobStatusFilter=''; page.jobProviderFilter=''; page.jobTypeFilter=''; page.jobQuery=''; syncMetadataJobControls(); void loadMetadataJobs({ append:false });
  });
  document.getElementById('metadata-jobs-more')?.addEventListener('click',()=>void loadMetadataJobs({ append:true }));
  document.getElementById('metadata-collect-missing-btn')?.addEventListener('click',()=>void collectMissing());
  document.getElementById('metadata-collect-filtered-btn')?.addEventListener('click',()=>void collectScoped('filtered'));
  document.getElementById('metadata-collect-selected-btn')?.addEventListener('click',()=>void collectScoped('selected'));
  document.getElementById('metadata-work-select-mode')?.addEventListener('click',()=>{
    page.selectionMode = !page.selectionMode;
    if (!page.selectionMode) page.selectedWorkIds.clear();
    renderWorkList({ restoreFocus:false });
  });
  document.getElementById('metadata-select-visible-btn')?.addEventListener('click',()=>{
    const ids=page.works.map(work=>String(work.id));const all=ids.length&&ids.every(id=>page.selectedWorkIds.has(id));
    if(!all&&new Set([...page.selectedWorkIds,...ids]).size>5000)return toast('한 번에 선택할 수 있는 작품은 최대 5000개입니다.',true);
    ids.forEach(id=>all?page.selectedWorkIds.delete(id):page.selectedWorkIds.add(id));
    syncWorkMarks();
  });
  document.getElementById('metadata-clear-selected-btn')?.addEventListener('click',()=>{
    clearScopedSelection();
  });
  document.getElementById('metadata-collect-all-btn')?.addEventListener('click',()=>void refreshAllMetadata());
  document.getElementById('metadata-rediscover-all-toggle')?.addEventListener('change',event => {
    const button = document.getElementById('metadata-collect-all-btn');
    if (button) button.textContent = event.currentTarget.checked ? '전체 재탐색 시작' : '전체 메타데이터 갱신';
  });
  document.getElementById('metadata-work-more')?.addEventListener('click',()=>void loadWorks(false,{ offset:page.workBaseOffset + page.works.length }));
  const metadataWorkList = document.getElementById('metadata-work-list');
  const handleMetadataWorkScroll = () => {
    if (!metadataWorkList) return;
    const mobile = metadataViewportIsMobile();
    const metrics = metadataWorkListScrollMetrics(metadataWorkList);
    if (page.works.length > metadataWorkDomLimit({ mobile })) {
      const nextWindow = workWindowForList(metadataWorkList);
      if (nextWindow.absoluteStart !== page.workWindowStart && !page.workVirtualRaf) {
        page.workVirtualRaf = requestAnimationFrame(() => {
          page.workVirtualRaf = 0;
          renderWorkList({ viewState:captureWorkListViewState(), restoreFocus:false });
        });
      }
    }
    if (!page.total || !page.works.length || page.loadingWorks) return;
    const now = Date.now();
    if (now - metadataWorkAutoLoadAt < METADATA_WORK_AUTO_LOAD_COOLDOWN_MS) return;
    const itemHeight = Number(page.workItemHeight) || METADATA_WORK_ITEM_HEIGHT_FALLBACK;
    const retainedStart = page.workBaseOffset;
    const retainedEnd = retainedStart + page.works.length;
    const requestOffset = metadataWorkSeekOffsetPlan({
      scrollTop:metrics.scrollTop,
      clientHeight:metrics.clientHeight,
      itemHeight,
      total:page.total,
      retainedStart,
      retainedCount:page.works.length
    });
    if (requestOffset == null || requestOffset === retainedStart || requestOffset === retainedEnd && retainedEnd >= page.total) return;
    metadataWorkAutoLoadAt = now;
    metadataWorkList.dataset.metadataWorkAutoLoadPass = METADATA_WORK_AUTO_LOAD_PASS;
    if (metrics.documentScroll) {
      metadataWorkList.dataset.metadataWorkMobileAutoLoadPass = METADATA_WORK_MOBILE_AUTO_LOAD_PASS;
      metadataWorkList.dataset.metadataWorkMobileDocumentScrollPass = METADATA_WORK_MOBILE_DOCUMENT_SCROLL_PASS;
    }
    void loadWorks(false,{ offset:requestOffset, preserveView:true, preserveSelection:true });
  };
  metadataWorkList?.addEventListener('scroll',handleMetadataWorkScroll,{ passive:true });
  window.addEventListener('scroll',()=>{
    if (metadataViewportIsMobile()) handleMetadataWorkScroll();
  },{ passive:true });
  const search = () => { clearScopedSelection(); page.query=cleanText(document.getElementById('metadata-work-query')?.value,240); void loadWorks(true,{ preserveView:false, preserveSelection:false }); };
  const applyFilters = () => {
    clearScopedSelection();
    const status = String(document.getElementById('metadata-work-status-filter')?.value || 'all');
    page.metadataStatus = ['all','applied','missing','failed','review'].includes(status) ? status : 'all';
    page.metadataProviderId = ['missing','review'].includes(page.metadataStatus) ? '' : cleanText(document.getElementById('metadata-work-provider-filter')?.value,120);
    page.folderPath = cleanText(document.getElementById('metadata-work-folder-filter')?.value,480);
    syncWorkFilterControls();
    syncWorkFilterUrl();
    void loadWorks(true,{ preserveView:false, preserveSelection:false });
  };
  document.getElementById('metadata-work-search-btn')?.addEventListener('click',search);
  document.getElementById('metadata-work-query')?.addEventListener('keydown',event=>{ if(event.key==='Enter') search(); });
  document.getElementById('metadata-work-status-filter')?.addEventListener('change',applyFilters);
  document.getElementById('metadata-work-provider-filter')?.addEventListener('change',applyFilters);
  document.getElementById('metadata-work-folder-filter')?.addEventListener('change',applyFilters);
  const searchFolders = () => {
    page.folderQuery = cleanText(document.getElementById('metadata-work-folder-query')?.value,160);
    page.folderNextCursor = '';
    void loadFolderFilters({ append:false });
  };
  document.getElementById('metadata-work-folder-search')?.addEventListener('click',searchFolders);
  document.getElementById('metadata-work-folder-query')?.addEventListener('keydown',event=>{ if(event.key==='Enter'){ event.preventDefault(); searchFolders(); } });
  document.getElementById('metadata-work-folder-more')?.addEventListener('click',()=>void loadFolderFilters({ append:true }));
  document.getElementById('metadata-work-folder-disclosure')?.addEventListener('toggle',event=>{
    try { sessionStorage.setItem(FOLDER_DISCLOSURE_STORAGE_KEY, event.currentTarget.open ? '1' : '0'); } catch {}
    void loadVisibleFolderFilters();
  });
  document.getElementById('metadata-work-filter-clear')?.addEventListener('click',()=>{
    clearScopedSelection();
    page.metadataStatus='all'; page.metadataProviderId=''; page.folderPath=''; page.folderQuery=''; page.folderNextCursor='';
    syncWorkFilterControls(); syncWorkFilterUrl();
    void Promise.all([
      loadFolderFilters({ append:false }),
      loadWorks(true,{ preserveView:false, preserveSelection:false })
    ]);
  });
}

async function start() {
  await hydrateMetadataPageTheme();
  const initialUrl = new URL(location.href);
  const requestedStatus = String(initialUrl.searchParams.get('metadataStatus') || 'all');
  page.metadataStatus = ['all','applied','missing','failed','review'].includes(requestedStatus) ? requestedStatus : 'all';
  page.metadataProviderId = ['missing','review'].includes(page.metadataStatus) ? '' : cleanText(initialUrl.searchParams.get('metadataProvider'),120);
  page.folderPath = cleanText(initialUrl.searchParams.get('folder'),480);
  initializeFolderDisclosure();
  document.documentElement.dataset.metadataPagePass = METADATA_PAGE_PASS;
  document.documentElement.dataset.buildVersion = METADATA_PAGE_BUILD;
  document.body.dataset.buildVersion = METADATA_PAGE_BUILD;
  syncWorkFilterControls();
  installEvents();
  void loadVisibleFolderFilters();
  void import('./features/metadata-page-move.77f9ee235d8e.mjs').then(({ installMetadataMove }) => {
    page.moveRuntime = installMetadataMove({ page,api,filters:currentWorkFilters,toast,confirmPendingManualEdit,syncSelection:syncScopedCollectionControls,
      refresh:async () => { if (!await confirmPendingManualEdit()) return; clearSelectedWork(); clearScopedSelection(); await Promise.all([loadFolderFilters(),loadWorks(true,{ preserveView:true,preserveSelection:false })]); }
    });
  }).catch(() => {});
  installWorkListKeyboard();
  installMetadataTabKeyboard();
  syncMobileWorkspace();
  const requested = String(initialUrl.searchParams.get('novelId') || '').trim();
  await Promise.all([refreshOverview(),loadWorks(true,{ preserveView:false, preserveSelection:false, focusNovelId:requested })]);
  if (requested) {
    const work = page.workById.get(requested) || page.works.find(item=>(item.progressAliases||[]).includes(requested));
    if (work) await selectWork(work.id,{ historyMode:'replace', focusDetail:false });
  }
}

window.addEventListener('pagehide',()=>{
  page.detailSelectionSerial += 1;
  cancelJobPoll();
  window.clearTimeout(page.pollTimer);
  page.pollTimer = 0;
  page.workController?.abort?.();
  page.folderController?.abort?.();
  page.detailController?.abort?.();
  page.jobsController?.abort?.();
});

window.addEventListener('pageshow',event=>{
  if (!event.persisted) return;
  void loadVisibleFolderFilters();
  void Promise.all([
    refreshOverview(),
    loadWorks(true,{ preserveView:true, preserveSelection:true, preserveLoadedCount:true }),
    page.selected ? loadSelectedDetail(true) : null
  ]);
});

const boot = () => void start().then(() => window.__TXT_READER_METADATA_ENTRY_READY__?.()).catch(error => { toast(`화면 초기화 실패: ${error?.message || error}`, true); window.__TXT_READER_METADATA_ENTRY_FAILED__?.(); });
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once:true });
else boot();
