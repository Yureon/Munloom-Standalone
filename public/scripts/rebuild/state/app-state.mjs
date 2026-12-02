import { DEFAULT_PREFS, mergePrefs } from './preferences.mjs';
import { publishBridgedDeviceSettings } from '../local/device-preferences-bridge.mjs';
import { deviceName, stableDeviceId } from '../core/utils.mjs';
import { loadLocal, removeLocal, saveLocal, saveLocalIfChanged, saveRecentProgressSnapshot, restoreRecentProgressSnapshot } from '../core/storage.mjs';
import { CURRENT_BUILD_ID } from '../version.mjs';
import {sanitizeLibraryId} from '../shared/library-identifiers.mjs';
import { migrateSettingsSharingPolicy } from '../features/sync/settings-sharing-migration.mjs';
import {rememberBookDataBaseline} from '../features/sync/book-changes-pending.mjs';

let progressRuntime;
const loadProgressPersistence=()=>progressRuntime||=import('../core/progress-persistence.mjs').catch(e=>{progressRuntime=null;throw e});

function normalizeLibraryVirtualAutoFallback(input = null) {
  const src = input && typeof input === 'object' ? input : {};
  const at = Math.max(0, Number(src.at) || 0);
  const version = String(src.version || '').slice(0, 80);
  const expired = !at || Date.now() - at > 7 * 24 * 60 * 60 * 1000;
  const buildMismatch = version !== CURRENT_BUILD_ID;
  return {
    active: !!src.active && !expired && !buildMismatch,
    reason: String(expired ? 'expired-fallback-record' : buildMismatch ? 'build-changed' : src.reason || '').slice(0, 160),
    category: String(src.category || '').slice(0, 80),
    source: String(src.source || '').slice(0, 120),
    message: String(src.message || '').slice(0, 240),
    stack: String(src.stack || '').slice(0, 2000),
    at,
    version: version || CURRENT_BUILD_ID,
    mode: String(src.mode || 'auto-full-fallback').slice(0, 80),
    pass: String(src.pass || 'v641-library-virtual-fallback-lifecycle-pass').slice(0, 120),
    expired,
    buildMismatch
  };
}

export function normalizeLibraryShelfFilters(input = {}) {
  const source = input && typeof input === 'object' ? input : {};
  const normalizeList = (value, allowed = null, limit = 24, maxLength = 160) => {
    const list = Array.isArray(value) ? value : value == null || value === '' ? [] : [value];
    const out = [];
    const seen = new Set();
    for (const item of list) {
      const text = String(item || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, Math.max(1, Number(maxLength) || 160));
      if (!text || seen.has(text) || (allowed && !allowed.has(text))) continue;
      seen.add(text);
      out.push(text);
      if (out.length >= limit) break;
    }
    return out;
  };
  const normalized = {
    publicationStatuses: normalizeList(source.publicationStatuses || source.statuses || source.status, new Set(['complete','ongoing','illustrated']), 4),
    authors: [],
    categories: [],
    tags: normalizeList(source.tags || source.tag, null, 40, 100),
    groupKinds: [],
    metadataStatuses: [],
    metadataProviderIds: [],
    folderPaths: normalizeList(source.folderPaths, null, 24, 480).map(value => value.replace(/\\/g, '/').replace(/\s*>\s*/g, '/').replace(/\/{2,}/g, '/').replace(/^\/+|\/+$/g, '')).filter(Boolean),
    excludedPublicationStatuses: normalizeList(source.excludedPublicationStatuses, new Set(['complete','ongoing','illustrated']), 4),
    excludedTags: normalizeList(source.excludedTags, null, 40, 100),
    excludedFolderPaths: normalizeList(source.excludedFolderPaths, null, 24, 480).map(value => value.replace(/\\/g, '/').replace(/\s*>\s*/g, '/').replace(/\/{2,}/g, '/').replace(/^\/+|\/+$/g, '')).filter(Boolean)
  };
  for (const [key, excludedKey] of [['publicationStatuses','excludedPublicationStatuses'], ['tags','excludedTags'], ['folderPaths','excludedFolderPaths']]) {
    normalized[key] = Array.from(new Set(normalized[key])).filter(value => !normalized[excludedKey].includes(value));
    normalized[excludedKey] = Array.from(new Set(normalized[excludedKey]));
  }
  return normalized;
}

export function normalizeLibraryTagFacetMinCount(value = 'auto') {
  const text = String(value == null ? 'auto' : value).trim().toLowerCase();
  if (!text || text === 'auto') return 'auto';
  const number = Math.floor(Number(text));
  if (!Number.isFinite(number)) return 'auto';
  const normalized = String(Math.max(1, Math.min(50, number)));
  return new Set(['1','2','3','4','5','10']).has(normalized) ? normalized : 'auto';
}


export function normalizeUserTagName(value) {
  return String(value == null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^#+/, '')
    .trim()
    .slice(0, 40);
}

export function normalizeUserTagList(input = []) {
  const out = [];
  const seen = new Set();
  for (const value of (Array.isArray(input) ? input : [])) {
    const tag = normalizeUserTagName(value);
    const key = tag.toLocaleLowerCase('ko-KR');
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= 100) break;
  }
  return out;
}

export function isSafeStateRecordKey(value = '') {
  const key = String(value || '').trim();
  return !!key && key !== '__proto__' && key !== 'prototype' && key !== 'constructor';
}

export function copySafeStateRecord(input = {}) {
  const out = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  for (const [key, value] of Object.entries(input)) {
    if (isSafeStateRecordKey(key)) out[key] = value;
  }
  return out;
}

export function mergeSafeStateRecord(target = {}, input = {}) {
  const out = target && typeof target === 'object' && !Array.isArray(target) ? target : {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  for (const [key, value] of Object.entries(input)) {
    if (isSafeStateRecordKey(key)) out[key] = value;
  }
  return out;
}

export function normalizeNovelUserTags(input = {}, allowedTags = null) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const allowed = allowedTags ? new Map(normalizeUserTagList(allowedTags).map(tag => [tag.toLocaleLowerCase('ko-KR'), tag])) : null;
  const out = {};
  let count = 0;
  for (const [rawNovelId, rawTags] of Object.entries(source)) {
    const novelId = sanitizeLibraryId(rawNovelId);
    if (!isSafeStateRecordKey(novelId) || !Array.isArray(rawTags)) continue;
    const tags = [];
    const seen = new Set();
    for (const value of rawTags) {
      const normalized = normalizeUserTagName(value);
      const key = normalized.toLocaleLowerCase('ko-KR');
      const tag = allowed ? allowed.get(key) : normalized;
      if (!tag || seen.has(key)) continue;
      seen.add(key);
      tags.push(tag);
      if (tags.length >= 20) break;
    }
    if (!tags.length) continue;
    out[novelId] = tags;
    count += 1;
    if (count >= 5000) break;
  }
  return out;
}

export function hydrateLibraryUiState(state) {
  if (!state || state.libraryUiStateHydrated) return false;
  const viewMode = loadLocal('libraryViewMode', 'shelf');
  const shelfScope = loadLocal('libraryShelfScope', 'all');
  const shelfSort = loadLocal('libraryShelfSort', 'title');
  const shelfDensity = loadLocal('libraryShelfDensity', 'default');
  const focusedPath = String(loadLocal('libraryFocusedPath', '') || '');
  const explorerPath = String(loadLocal('libraryExplorerPath', '') || '');
  state.libraryViewMode = ['shelf','files','explorer'].includes(viewMode) ? viewMode : 'shelf';
  state.libraryShelfScope = ['all','favorites','recent'].includes(shelfScope) ? shelfScope : 'all';
  state.libraryShelfSort = ['title','recent','random'].includes(shelfSort) ? shelfSort : 'title';
  state.libraryTitleJumpVisible = loadLocal('libraryTitleJumpVisible', true) !== false;
  state.libraryShelfRandomSeed = String(loadLocal('libraryShelfRandomSeed', '') || '') || String(Date.now());
  state.libraryShelfDensity = ['compact','default','large'].includes(shelfDensity) ? shelfDensity : 'default';
  state.libraryShelfFilters = normalizeLibraryShelfFilters(loadLocal('libraryShelfFilters', {}));
  // Search applies only to this visit; retire previously persisted queries.
  state.libraryFilter = '';
  removeLocal('libraryFilter');
  state.libraryTagFacetMinCount = normalizeLibraryTagFacetMinCount(loadLocal('libraryTagFacetMinCount', 'auto'));
  state.libraryFocusedPath = focusedPath || explorerPath;
  state.libraryTreeFocusPath = focusedPath;
  state.libraryExplorerPath = explorerPath || focusedPath;
  state.libraryExplorerCollapsedFolders = new Set((value => Array.isArray(value) ? value : [])(loadLocal('libraryExplorerCollapsedFolders', [])));
  state.expandedEpisodeNovels = new Set((value => Array.isArray(value) ? value : [])(loadLocal('expandedEpisodeNovels', [])));
  state.collapsedFolders = new Set((value => Array.isArray(value) ? value : [])(loadLocal('collapsedFolders', [])));
  state.libraryVirtualAutoFallback = normalizeLibraryVirtualAutoFallback(loadLocal('libraryVirtualRendererAutoFallback', null));
  state.libraryUiStateHydrated = true;
  return true;
}

export function createState(options = {}) {
  const rawProfile = String(options.profile || 'site').toLowerCase();
  const profile = rawProfile === 'mobile' ? 'mobile' : rawProfile === 'library' ? 'library' : 'site';
  const deviceId = stableDeviceId();
  const localPrefs = migrateSettingsSharingPolicy(loadLocal('prefs', {}),deviceId);
  const localProgress = restoreRecentProgressSnapshot(loadLocal('progress', { lastRead: null, byNovel: {}, positions: {}, readMeta: {} }));
  const state = {
    version: 'rebuild-v1222',
    profile,
    deviceId,
    deviceName: deviceName(),
    serverStateHydrated: false,
    prefs: mergePrefs(DEFAULT_PREFS, localPrefs),
    defaults: DEFAULT_PREFS,
    readerEpisodeBoundaryOpening: false,
    readerEpisodeBoundaryCooldownUntil: 0,
    siteLanguages: [],
    siteLanguagesLoaded: false,
    novels: [],
    novelById: new Map(),
    libraryUiStateHydrated: false,
    libraryViewMode: 'shelf',
    libraryViewGeneration: 0,
    libraryShelfScope: 'all',
    libraryShelfSort: 'title',
    libraryTitleJumpVisible: true,
    libraryShelfItems: [],
    libraryShelfAppendFrom: -1,
    libraryShelfLoadedCount: 0,
    libraryShelfDroppedCount: 0,
    libraryShelfPrunedLastCount: 0,
    libraryShelfPrunedNovelMapCount: 0,
    libraryShelfDomLimit: 480,
    libraryShelfDensity: 'default',
    libraryShelfNextCursor: '',
    libraryShelfSnapshotRevision: '',
    libraryShelfPagingScope: '',
    libraryShelfTotal: 0,
    libraryShelfLoading: false,
    libraryShelfAbortController: null,
    libraryShelfCounts: {},
    libraryShelfRequestSerial: 0,
    libraryShelfRequestKey: '',
    libraryShelfRequestPromise: null,
    libraryShelfAutoLoadNotBefore: 0,
    libraryShelfAutoLoadTimer: 0,
    libraryShelfAutoLoadActivitySerial: 0,
    libraryShelfAutoLoadLastRequestActivitySerial: 0,
    libraryShelfAutoLoadLastPreviousActivitySerial: 0,
    libraryShelfAutoLoadChainSerial: 0,
    libraryShelfAutoLoadChainCount: 0,
    libraryShelfLoadedKey: '',
    libraryShelfError: '',
    libraryShelfFilters: normalizeLibraryShelfFilters({}),
    libraryShelfFilterDraft: null,
    libraryShelfFilterApplyTimer: 0,
    libraryTagFacetMinCount: normalizeLibraryTagFacetMinCount('auto'),
    libraryShelfFacets: { authors:[], categories:[], tags:[], publicationStatuses:[], groupKinds:[], metadataStatuses:[], metadataProviderIds:[], folderPaths:[] },
    libraryTagFilterQuery: '',
    libraryTagRenderOffset: 0,
    libraryShelfTagSearch: { query:'', items:[], total:0, hasMore:false, loading:false, error:'' },
    libraryShelfTagPage: { nextCursor:'', hasMore:false, total:0, minCount:1, loading:false },
    libraryShelfFacetNovelTotal: 0,
    libraryShelfFacetUserTags: [],
    libraryShelfFacetsLoaded: false,
    libraryShelfFacetsLoading: false,
    libraryShelfFacetsError: '',
    libraryShelfFacetsRequest: null,
    libraryNavigationTarget: null,
    libraryNavigationPersistedUi: null,
    libraryViewSnapshots: {},
    libraryFullCatalogRequest: null,
    libraryFullCatalogAbortController: null,
    libraryFullCatalogGeneration: 0,
    libraryTreeModelCache: null,
    libraryFolderIndexItems: [],
    libraryFolderIndexLoaded: false,
    libraryFolderIndexLoading: false,
    libraryFolderIndexRequest: null,
    libraryFolderIndexAbortController: null,
    libraryFolderIndexGeneration: 0,
    libraryFolderIndexMetrics: { requests:0, pages:0, aborts:0, failures:0, staleIgnored:0 },
    libraryFolderIndexTotal: 0,
    libraryFocusedFolderCache: new Map(),
    libraryFocusedFolderCacheLru: [],
    libraryFocusedFolderCacheLimit: 12,
    libraryFocusedFolderCacheItemLimit: 24000,
    libraryFocusedFolderCacheByteLimit: 24 * 1024 * 1024,
    libraryFocusedFolderCacheMetrics: { hits:0, misses:0, deduped:0, evictions:0, partialDiscards:0, pages:0, pageItems:0, aborted:0, failures:0, staleIgnored:0, publishes:0, publishSkips:0, cachedItems:0, estimatedBytes:0, overBudget:false },
    libraryFocusedFolderLoaded: new Set(),
    libraryFocusedFolderLoading: new Set(),
    libraryFocusedFolderLoadingGeneration: new Map(),
    libraryFocusedFolderRequest: null,
    libraryFocusedFolderRequestPromise: null,
    libraryFocusedFolderAbortController: null,
    libraryFocusedFolderGeneration: 0,
    libraryFocusedFolderLastPublishAt: 0,
    libraryFocusedPath: '',
    libraryTreeFocusPath: '',
    libraryExplorerPath: '',
    libraryExplorerCollapsedFolders: new Set(),
    libraryFullCatalogLoaded: false,
    libraryTreeNextCursor: '',
    libraryTreeTotal: 0,
    libraryTreeLoadedCount: 0,
    libraryTreeLoadingMore: false,
    libraryTreePageSize: 1000,
    libraryCatalogMode: 'shelf',
    libraryEpisodeCacheLru: [],
    libraryEpisodeCacheLimit: 12,
    expandedEpisodeNovels: new Set(),
    collapsedFolders: new Set(),
    libraryFilter: '',
    activeLibraryKey: '',
    libraryDragSource: null,
    libraryDragElement: null,
    libraryDropTargetElement: null,
    libraryDragHoverTimer: 0,
    libraryDragHoverKey: '',
    libraryLongPressTimer: 0,
    libraryLongPressPoint: null,
    librarySuppressClick: false,
    libraryBulkSelectionMode: false,
    libraryBulkSelectedNovelIds: new Set(),
    libraryBulkSelectionAnchorNovelId: '',
    libraryBulkSelectionBusy: false,
    libraryBulkOperationProgress: null,
    libraryVirtualRenderRaf: 0,
    libraryVirtualLastRender: null,
    libraryVirtualLastFallback: null,
    libraryVirtualRenderHistory: [],
    libraryVirtualFallbackHistory: [],
    libraryVirtualTrial: null,
    libraryVirtualTrialResult: null,
    libraryVirtualTrialHistory: [],
    libraryVirtualTrialHistoryFilter: 'all',
    libraryVirtualTrialTimer: 0,
    libraryVirtualSessionOptIn: null,
    libraryVirtualSessionOptInHistory: [],
    libraryVirtualAutoFallback: normalizeLibraryVirtualAutoFallback(null),
    libraryFilteredNovelsCache: null,
    libraryVirtualRowsCache: null,
    libraryVirtualWindowRenderCache: null,
    libraryVirtualLastRenderSkip: null,
    libraryVirtualGateCache: null,
    libraryRowHeightMeasurementLast: null,
    libraryVirtualChecklistHistory: [],
    libraryVirtualChecklistLastSnapshot: null,
    libraryVirtualChecklistLastDiff: null,
    libraryVirtualChecklistDiffFilter: 'all',
    libraryVirtualSettingsReadinessSummary: null,
    libraryVirtualLimitedOptInReadinessLast: null,
    libraryVirtualDiagnosticsLightweightLastTest: null,
    libraryVirtualFinalOptInAuditLast: null,
    libraryVirtualEvidenceFreshnessLast: null,
    libraryVirtualFinalOptInAuditFilter: 'all',
    libraryVirtualManualReviewLastBundleRef: null,
    current: null,
    loadedChunks: new Map(),
    loadingChunks: new Set(),
    chunkTextCache: new Map(),
    chunkFetchAbort: null,
    readerSessionId: 0,
    readerCoordinates: null,
    readerManifestRequest: null,
    readerCacheLastPrune: 0,
    offlineCacheCoverage: null,
    offlineDownloadStatus: null,
    offlineDownloadAbort: null,
    preprocessPreviewAbort: null,
    search: {
      query: '',
      results: [],
      activeIndex: -1,
      highlights: null,
      running: false,
      abortController: null,
      runId: 0,
      resultWindowStart: 0,
      resultScrollRaf: 0,
      resultCallbacks: null,
      remoteDismissed: false,
      remotePosition: loadLocal('searchRemotePosition', null),
      remoteClampRaf: 0,
      lastJumpAt: 0,
      stats: null,
      coveragePreview: null,
      sourceFilter: 'all',
      cacheOnly: true,
      chunkDetailExpanded: false,
      resultFilterSnapshotCache: null,
      resultFilterSnapshotSerial: 0,
      visibleIndexesCache: null,
      resultRenderSignature: '',
      lastStatsEventAt: 0,
      searchPerformancePass: 'v145-search-performance-pass',
      mobileInteractionStabilityPass: 'v146-mobile-interaction-stability-pass',
      fullSearchDiagnosticsPass: 'v150-search-full-scan-diagnostics-pass',
      resultFieldValidationPass: 'v151-search-result-field-validation-pass',
      searchResultJumpValidationPass: 'v151-search-result-jump-validation-pass',
      searchJumpUxPass: 'v152-search-jump-ux-pass',
      searchJumpFailureRecoveryPass: 'v152-search-jump-failure-recovery-pass',
      searchLiveFieldValidationPass: 'v153-search-live-field-validation-pass',
      searchSessionCleanupPass: 'v154-search-session-cleanup-pass',
      searchContextResetPass: 'v155-search-context-reset-pass',
      lastJumpValidation: null,
      lastJumpStatus: null,
      lastJumpFailure: null,
      lastJumpLiveFieldValidation: null,
      lastJumpRetryValidation: null,
      lastJumpSessionCleanup: null,
      lastSearchContextReset: null
    },
    bookmarks: loadLocal('bookmarks', []),
    favorites: new Set(loadLocal('favorites', [])),
    recents: loadLocal('recents', []),
    userTags: normalizeUserTagList(loadLocal('userTags', [])),
    novelUserTags: normalizeNovelUserTags(loadLocal('novelUserTags', {}), loadLocal('userTags', [])),
    readDataImportPreview: null,
    progress: localProgress,
    shared: null,
    device: null,
    syncPolicySummary: null,
    knownDeviceSeenAt: loadLocal('knownDeviceSeenAt', {}),
    knownDeviceToastAt: loadLocal('knownDeviceToastAt', {}),
    serverCommLastToastAt: 0,
    readingStats: { lastRatio: null, lastTs: 0, ratioPerMs: 0 },
    sharedVersion: 0,
    deviceVersion: 0,
    refactorSafetyNetPass: 'v161-refactor-safety-net-pass',
    extractionReadinessPass: 'v161-extraction-readiness-pass',
    recoverySearchDiagnosticsExtractionPass: 'v157-recovery-search-diagnostics-extraction-pass',
    recoveryCacheDiagnosticsExtractionPass: 'v158-recovery-cache-diagnostics-extraction-pass',
    recoveryLibraryDiagnosticsExtractionPass: 'v159-recovery-library-diagnostics-extraction-pass',
    recoveryManualReviewBundleExtractionPass: 'v160-recovery-manual-review-bundle-extraction-pass',
    recoveryExportUtilsExtractionPass: 'v161-recovery-export-utils-extraction-pass',
    recoveryButtonWiringRefactorPass: 'v163-recovery-button-wiring-helper-pass',
    recoveryRuntimeRefactorPass: 'v164-recovery-runtime-context-lazy-panel-pass',
    recoverySummaryRendererRefactorPass: 'v165-recovery-summary-renderer-pass',
    recoveryPolicyChecklistRendererRefactorPass: 'v166-recovery-policy-checklist-renderer-pass',
    recoveryImportScopeRendererRefactorPass: 'v167-recovery-import-scope-renderer-pass',
    recoveryNavigationRefactorPass: 'v168-recovery-navigation-helper-pass',
    recoveryActionUiRefactorPass: 'v168-recovery-action-ui-helper-pass',
    recoveryDomSmokePanelRefactorPass: 'v168-recovery-dom-smoke-panel-pass',
    recoveryDiagnosticsPanelRefactorPass: 'v169-recovery-diagnostics-panel-renderer-pass',
    recoveryLibraryFormattersRefactorPass: 'v170-recovery-library-formatters-pass',
    recoveryLibraryVirtualReportsRefactorPass: 'v171-recovery-library-virtual-reports-pass',
    recoveryCacheManagementPanelRefactorPass: 'v172-recovery-cache-management-panel-pass',
    recoverySearchPanelRefactorPass: 'v172-recovery-search-panel-pass',
    recoveryLibraryDiagnosticsPanelRefactorPass: 'v173-recovery-library-diagnostics-panel-pass',
    recoveryModalLayerPass: 'v175-recovery-modal-layer-helper-pass',
    recoveryCacheActionsRefactorPass: 'v175-recovery-cache-actions-pass',
    recoverySearchActionsRefactorPass: 'v175-recovery-search-actions-pass',
    recoverySnapshotExportRefactorPass: 'v176-recovery-snapshot-export-pass',
    recoveryLocalMaintenanceRefactorPass: 'v176-recovery-local-maintenance-actions-pass',
    syncDeviceManagementRefactorPass: 'v177-sync-device-management-pass',
    syncFormattersRefactorPass: 'v177-sync-formatters-pass',
    periodicDeviceSyncRefactorPass: 'v178-periodic-device-sync-pass',
    devtoolsReportControlsRefactorPass: 'v178-devtools-report-controls-pass',
    serverStateHydrationRefactorPass: 'v179-server-state-hydration-pass',
    recoveryImportActionsRefactorPass: 'v180-recovery-import-actions-pass',
    recoveryImportWritebackRefactorPass: 'v181-recovery-import-writeback-pass',
    frontendCheckSplitRefactorPass: 'v182-frontend-check-split-pass',
    frontendCheckRecoveryCenterGuardsPass: 'v183-frontend-check-recovery-center-guards-pass',
    frontendCheckExpandedSplitPass: 'v184-frontend-check-expanded-split-pass',
    libraryVirtualReportsModularPass: 'v185-library-virtual-reports-modular-pass',
    libraryVirtualReportsDiagnosticsSplitPass: 'v186-library-virtual-reports-diagnostics-split-pass',
    libraryVirtualReportsAggregatorSplitPass: 'v187-library-virtual-reports-aggregator-split-pass',
    frontendCheckLibraryVirtualGuardSplitPass: 'v188-library-virtual-guard-split-pass',
    frontendCheckReaderSearchGuardSplitPass: 'v189-reader-search-guard-split-pass',
    frontendCheckSettingsShellQualityGuardSplitPass: 'v190-settings-shell-quality-guard-split-pass',
    readDataModalRuntimeSplitPass: 'v191-read-data-modal-runtime-split-pass',
    settingsControlsRuntimeSplitPass: 'v191-settings-controls-runtime-split-pass',
    frontendCheckSplitHistoryGuardSplitPass: 'v191-frontend-check-split-history-pass',
    readDataImportSplitPass: 'v192-read-data-import-split-pass',
    safeAreaControlsSplitPass: 'v192-safe-area-controls-split-pass',
    readDataImportMergeSplitPass: 'v193-read-data-import-merge-split-pass',
    readDataPreviewSafeProfileSplitPass: 'v194-read-data-preview-safe-profile-split-pass',
    readDataPreviewFilterSplitPass: 'v195-read-data-preview-filter-split-pass',
    readDataGuardSplitPass: 'v195-read-data-guard-split-pass',
    passiveDiagnosticsSplitPass: 'v195-passive-diagnostics-split-pass',
    libraryVirtualFallbackPolicySplitPass: 'v196-library-virtual-fallback-policy-split-pass',
    cssOwnershipIndexPass: 'v196-css-ownership-index-pass',
    recoveryVirtualPassiveReportSplitPass: 'v196-recovery-virtual-passive-report-split-pass',
    libraryVirtualTrialDiagnosticsSplitPass: 'v197-library-virtual-trial-diagnostics-split-pass',
    libraryRowDiagnosticsSplitPass: 'v197-library-row-diagnostics-split-pass',
    libraryActionAuditSummarySplitPass: 'v197-library-action-audit-summary-split-pass',
    searchStatusPanelSplitPass: 'v197-search-status-panel-split-pass',
    readinessPassiveReportsSplitPass: 'v197-library-virtual-readiness-passive-reports-split-pass',
    cssOwnershipGuardPass: 'v197-css-ownership-guard-pass',
    readerCacheLayoutGuardPass: 'v197-reader-cache-layout-guard-pass',
    libraryVirtualRowInspectionSplitPass: 'v198-library-virtual-row-inspection-split-pass',
    searchRemoconUiSplitPass: 'v198-search-remocon-ui-split-pass',
    readerCacheDiagnosticsSplitPass: 'v198-reader-cache-diagnostics-split-pass',
    recoveryLibraryDiagnosticsPanelRenderersSplitPass: 'v198-recovery-library-diagnostics-panel-renderers-split-pass',
    cssOwnershipHardeningPass: 'v198-css-ownership-hardening-pass',
    libraryActionAuditDiagnosticsSplitPass: 'v199-library-action-audit-diagnostics-split-pass',
    searchStatusDetailRowsSplitPass: 'v199-search-status-detail-rows-split-pass',
    readerCachePrunePlanSplitPass: 'v199-reader-cache-prune-plan-split-pass',
    recoveryLibraryDiagnosticsSamplesSplitPass: 'v200-recovery-library-diagnostics-samples-split-pass',
    searchFilterControlsSplitPass: 'v200-search-filter-controls-split-pass',
    cssDuplicateSelectorAuditPass: 'v200-css-duplicate-selector-audit-pass',
    serverStateNormalizerSmokePass: 'v200-server-state-normalizer-smoke-pass',
    recoveryDiagnosticsCopyActionsSplitPass: 'v201-recovery-library-diagnostics-copy-actions-split-pass',
    serverStateNormalizerPureSplitPass: 'v201-server-state-normalizer-pure-split-pass',
    libraryVirtualGateDiagnosticsSplitPass: 'v201-library-virtual-gate-diagnostics-split-pass',
    searchRetryStatusSplitPass: 'v201-search-retry-status-split-pass',
    cssDuplicateSelectorGuardHardeningPass: 'v201-css-duplicate-selector-guard-hardening-pass',
    libraryPrototypeDiagnosticsSplitPass: 'v202-library-prototype-diagnostics-split-pass',
    libraryActionAuditPayloadSplitPass: 'v202-library-action-audit-payload-split-pass',
    recoveryLibraryDiagnosticsStatusRowsSplitPass: 'v202-recovery-library-diagnostics-status-rows-split-pass',
    searchStatusFormattersSplitPass: 'v202-search-status-formatters-split-pass',
    serverStateNormalizerListsSplitPass: 'v202-server-state-normalizer-lists-split-pass',
    serverStateNormalizerHelperSmokePass: 'v202-server-state-normalizer-helper-smoke-pass',
    cssDuplicateSelectorReportPass: 'v202-css-duplicate-selector-report-pass',
    libraryVirtualSessionDiagnosticsSplitPass: 'v203-library-virtual-session-diagnostics-split-pass',
    recoveryLibraryDiagnosticsPanelShellSplitPass: 'v203-recovery-library-diagnostics-panel-shell-split-pass',
    searchAnnouncementFormattersSplitPass: 'v203-search-announcement-formatters-split-pass',
    serverStateNormalizerValidationSplitPass: 'v203-server-state-normalizer-validation-split-pass',
    continuityPromptCadenceRulePass: 'v203-continuity-prompt-cadence-rule-pass',
    libraryVirtualHistoryRecordSplitPass: 'v204-library-virtual-history-record-split-pass',
    searchNavigationUiSplitPass: 'v204-search-navigation-ui-split-pass',
    serverStateNormalizerSyncMetaSplitPass: 'v204-server-state-normalizer-sync-meta-split-pass',
    recoveryLibraryDiagnosticsControlButtonsSplitPass: 'v204-recovery-library-diagnostics-control-buttons-split-pass',
    cssDuplicateSelectorAuditDocPass: 'v204-css-duplicate-selector-audit-doc-pass',
    libraryVirtualRenderCacheSplitPass: 'v205-library-virtual-render-cache-split-pass',
    searchSessionResetHelpersSplitPass: 'v205-search-session-reset-helpers-split-pass',
    recoveryLibraryDiagnosticsExportPayloadSplitPass: 'v205-recovery-library-diagnostics-export-payload-split-pass',
    serverStateNormalizerMergeSplitPass: 'v205-server-state-normalizer-merge-split-pass',
    cssAuditOwnershipDocExtensionPass: 'v205-css-audit-ownership-doc-extension-pass',
    libraryVirtualRenderReportingSplitPass: 'v206-library-virtual-render-reporting-split-pass',
    searchJumpInfoSplitPass: 'v206-search-jump-info-split-pass',
    recoveryLibraryDiagnosticsSectionAssemblySplitPass: 'v206-recovery-library-diagnostics-section-assembly-split-pass',
    serverStateNormalizerMergeDirectSmokePass: 'v206-server-state-normalizer-merge-direct-smoke-pass',
    cssDuplicateSelectorAuditTablePass: 'v206-css-duplicate-selector-audit-table-pass',
    libraryVirtualGateAuditPass: 'v207-library-virtual-gate-audit-pass',
    recoveryLibraryDiagnosticsSectionGroupsPass: 'v207-recovery-library-diagnostics-section-groups-pass',
    serverStateNormalizerDirectHelperSmokePass: 'v207-server-state-normalizer-direct-helper-smoke-pass',
    cssAuditGuardRationalePass: 'v207-css-audit-guard-rationale-pass',
    continuityPromptV207FinalPass: 'v207-continuity-prompt-final-pass',
    libraryVirtualSessionPayloadSplitPass: 'v208-library-virtual-session-payload-pass',
    libraryVirtualPrototypeWindowDiagnosticsPass: 'v208-library-virtual-prototype-window-diagnostics-pass',
    searchResultLabelsSplitPass: 'v208-search-result-labels-pass',
    libraryVirtualGateDetailPass: 'v209-library-virtual-gate-detail-pass',
    recoveryLibraryDiagnosticsCopyGroupsPass: 'v209-recovery-library-diagnostics-copy-groups-pass',
    searchFilterSummarySplitPass: 'v209-search-filter-summary-pass',
    serverStateNormalizerValidationEdgeSmokePass: 'v209-server-state-normalizer-validation-edge-smoke-pass',
    siteSidebarCloseBindingPass: 'v209-site-sidebar-close-binding-pass',
    cssAuditGuardMaintenancePass: 'v209-css-audit-guard-maintenance-pass',
    readerCacheRecordFormattersPass: 'v211-reader-cache-record-formatters-pass',
    appShellInteractionSmokePass: 'v211-app-shell-interaction-smoke-pass',
    preprocessSummaryHelperPass: 'v211-preprocess-summary-helper-pass',
    serverServiceBoundarySmokePass: 'v211-server-service-boundary-smoke-pass',
    cssServiceBoundaryAuditPass: 'v211-css-service-boundary-audit-pass',
    readerCacheUnavailableHelperPass: 'v212-reader-cache-unavailable-helper-pass',
    settingsFontChoiceCardHelperPass: 'v212-settings-font-choice-card-helper-pass',
    recoveryActionBoundarySmokePass: 'v212-recovery-action-boundary-smoke-pass',
    manualReviewBundleConstantsPass: 'v212-manual-review-bundle-constants-pass',
    serverContentPreprocessSmokePass: 'v212-server-content-preprocess-smoke-pass',
    docsLatestIndexPass: 'v212-docs-latest-index-pass',
    cssMaintenanceExpandedAuditPass: 'v212-css-maintenance-expanded-audit-pass',
    readerCacheNovelStatsHelperPass: 'v213-reader-cache-novel-stats-helper-pass',
    settingsThemeColorUtilsPass: 'v213-settings-theme-color-utils-pass',
    manualReviewReviewerSummarySectionsPass: 'v213-manual-review-reviewer-summary-sections-pass',
    serverLibraryServiceDirectSmokePass: 'v213-server-library-service-direct-smoke-pass',
    docsLatestIndexRefreshPass: 'v213-docs-latest-index-refresh-pass',
    cssOwnershipMarkerRefreshPass: 'v213-css-ownership-marker-refresh-pass',
    readerPrefetchSnapshotHelperPass: 'v213-reader-prefetch-snapshot-helper-pass',
    readerPrefetchScheduleHelperPass: 'v214-reader-prefetch-schedule-helper-pass',
    settingsThemeFileUtilsPass: 'v214-settings-theme-file-utils-pass',
    recoveryEvidencePanelRenderersPass: 'v214-library-virtual-evidence-panel-renderers-pass',
    serverFontServiceDirectSmokePass: 'v214-server-font-service-direct-smoke-pass',
    sourceLoaderGroupingHelperPass: 'v214-source-loader-grouping-helper-pass',
    cssOwnershipGuardRefreshPass: 'v214-css-ownership-guard-refresh-pass',
    docsLatestIndexV214Pass: 'v214-docs-latest-index-pass',
    themeDevtoolsStabilizationPass: 'v162-theme-devtools-stabilization-pass',
    errors: [],
    toasts: []
  };
  if (profile === 'library') hydrateLibraryUiState(state);
  rememberBookDataBaseline(state);
  return state;
}

export function persistPrefs(state) {
  saveLocal('prefs', state.prefs);
  // Full snapshots are written only when values differ; device-local and
  // account reader share their visual/interaction settings, never progress.
  if (!state.isLocalReader || state.localReaderDevicePrefsHydrated === true)
    publishBridgedDeviceSettings(state.prefs,{fromLocal:state.isLocalReader===true,accountId:state.isLocalReader?'':state.userId});
}

export function persistBookData(state, fields=null) {
  const has=field=>!fields||fields.includes(field);
  if(has('bookmarks'))saveLocalIfChanged('bookmarks', state.bookmarks);
  if(has('favorites'))saveLocalIfChanged('favorites', Array.from(state.favorites));
  if(has('recents'))saveLocalIfChanged('recents', state.recents);
  if(has('userTags'))saveLocalIfChanged('userTags', normalizeUserTagList(state.userTags));
  if(has('novelUserTags')||has('userTags'))saveLocalIfChanged('novelUserTags', normalizeNovelUserTags(state.novelUserTags, state.userTags));
}

export function persistLibraryUi(state) {
  // Reader boot has not hydrated library UI; its defaults must never overwrite it.
  if (!state || state.libraryUiStateHydrated === false) return false;
  const retained = state.libraryNavigationPersistedUi && typeof state.libraryNavigationPersistedUi === 'object'
    ? state.libraryNavigationPersistedUi
    : null;
  const shelfScope = retained?.scope ?? state.libraryShelfScope;
  const shelfSort = retained?.sort ?? state.libraryShelfSort;
  const shelfFilters = retained?.filters ?? state.libraryShelfFilters;
  saveLocalIfChanged('expandedEpisodeNovels', Array.from(state.expandedEpisodeNovels));
  saveLocalIfChanged('collapsedFolders', Array.from(state.collapsedFolders));
  saveLocalIfChanged('libraryViewMode', ['shelf','files','explorer'].includes(state.libraryViewMode) ? state.libraryViewMode : 'shelf');
  saveLocalIfChanged('libraryFocusedPath', String(state.libraryFocusedPath || state.libraryExplorerPath || state.libraryTreeFocusPath || ''));
  saveLocalIfChanged('libraryExplorerPath', String(state.libraryExplorerPath || ''));
  saveLocalIfChanged('libraryExplorerCollapsedFolders', Array.from(state.libraryExplorerCollapsedFolders || []));
  saveLocalIfChanged('libraryShelfScope', ['all', 'favorites', 'recent'].includes(shelfScope) ? shelfScope : 'all');
  saveLocalIfChanged('libraryShelfSort', ['title', 'recent', 'random'].includes(shelfSort) ? shelfSort : 'title');
  saveLocalIfChanged('libraryShelfRandomSeed', String(state.libraryShelfRandomSeed || ''));
  saveLocalIfChanged('libraryShelfFilters', normalizeLibraryShelfFilters(shelfFilters));
  saveLocalIfChanged('libraryTagFacetMinCount', normalizeLibraryTagFacetMinCount(state.libraryTagFacetMinCount));
  saveLocalIfChanged('libraryShelfDensity', ['compact','default','large'].includes(state.libraryShelfDensity) ? state.libraryShelfDensity : 'default');
}

export function persistProgress(state, options = {}) {
  const recentSaved = saveRecentProgressSnapshot(options.recentSnapshot || state.progress?.lastRead);
  state.progressPersistence = { pass:'v612-progress-persistence-status-pass', localSaved:recentSaved, indexedDbPending:true, updatedAt:Date.now() };
  const persistencePromise = loadProgressPersistence().then(({ persistProgressState }) => persistProgressState(state, options)).catch(error => {
    state.progressPersistence = { ...state.progressPersistence, localSaved:recentSaved, indexedDbPending:false, indexedDbSaved:false, indexedDbError:error?.message || String(error), updatedAt:Date.now() };
    return { localSaved:recentSaved, localCompacted:true, localBytes:0, idbError:error };
  });
  return { pending:true, localSaved:recentSaved, persistencePromise };
}
