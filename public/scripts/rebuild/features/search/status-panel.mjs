import { normalizeRetryChunks, updateSearchChunkDetails } from './status-detail-rows.mjs';
import { buildSearchCoverageSummaryPayload } from './coverage-summary.mjs';
import { setSiteLanguageText as setUiText } from '../settings/site-language-runtime.mjs';
export { buildSearchCompactSummary, renderSearchSummaryDetailRow } from './status-detail-rows.mjs';

export const SEARCH_STATUS_PANEL_SPLIT_PASS = 'v197-search-status-panel-split-pass';
export const SEARCH_COMPACT_STATUS_PASS = 'v366-search-compact-status-pass';

const SEARCH_FULL_SCAN_UX_PASS = 'v150-search-full-scan-ux-pass';
const SEARCH_JUMP_FAILURE_RECOVERY_PASS = 'v152-search-jump-failure-recovery-pass';
const SEARCH_LIVE_FIELD_VALIDATION_PASS = 'v153-search-live-field-validation-pass';
export const SEARCH_COMPACT_COVERAGE_DISCLOSURE_PASS = 'v890-search-compact-coverage-disclosure-pass';

function setProperty(el, key, value) { if (el && el[key] !== value) el[key] = value; }
function setData(el, key, value) { if (el?.dataset && el.dataset[key] !== value) el.dataset[key] = value; }

export function buildSearchCoverageToggleLabel({ missing = 0, failed = 0, cacheOnlySkipped = 0, jumpFailure = false, previewError = false, previewBusy = false } = {}) {
  if (jumpFailure) return '검색 이동 오류 · 자세히';
  const issues = [missing && `누락 ${missing}`, failed && `실패 ${failed}`, cacheOnlySkipped && `캐시 외 ${cacheOnlySkipped}`].filter(Boolean);
  if (issues.length) return `검색 범위 · ${issues.join(' · ')}`;
  if (previewError) return '검색 범위 확인 오류';
  return previewBusy ? '검색 범위 확인 중…' : '검색 범위 · 자세히';
}

export function updateSearchRetryBar(app, options = {}) {
  const bar = app.els.nsearchRetrybar;
  if (!bar) return;
  const stats = app.state.search.stats || null;
  const preview = app.state.search.coveragePreview || null;
  const allChunks = !!app.els.nsearchAllchunks?.checked;
  const missing = stats?.offlineTargets?.length ? stats.offlineTargets : normalizeRetryChunks(stats?.skippedOfflineChunkList || []);
  const failed = stats?.failedTargets?.length ? stats.failedTargets : normalizeRetryChunks(stats?.failedChunkList || []);
  const cacheOnlySkipped = normalizeRetryChunks(stats?.skippedCacheOnlyChunkList || []);
  const jumpFailure = app.state.search.lastJumpFailure || null;
  const jumpStatus = app.state.search.lastJumpStatus || null;
  const jumpLiveValidation = app.state.search.lastJumpLiveFieldValidation || null;
  const hasActionableIssue = missing.length || failed.length || cacheOnlySkipped.length;
  const shouldShow = hasActionableIssue || !!jumpFailure || (!!jumpStatus && !allChunks) || !!options.previewBusy || !!preview?.error || (!allChunks && !!preview?.totalChunks);
  setProperty(bar, 'hidden', !shouldShow);
  setData(bar, 'searchCompactStatusPass', SEARCH_COMPACT_STATUS_PASS);
  if (!shouldShow) { setProperty(bar, 'open', false); return; }
  if (app.els.nsearchCoverageToggle) {
    setUiText(app.els.nsearchCoverageToggle, buildSearchCoverageToggleLabel({
      missing:missing.length, failed:failed.length, cacheOnlySkipped:stats?.skippedCacheOnlyChunks || cacheOnlySkipped.length,
      jumpFailure:!!jumpFailure, previewError:!!preview?.error, previewBusy:!!options.previewBusy
    }));
    setData(app.els.nsearchCoverageToggle, 'searchCompactCoverageDisclosurePass', SEARCH_COMPACT_COVERAGE_DISCLOSURE_PASS);
  }
  if (app.els.nsearchRetryMissing) {
    setProperty(app.els.nsearchRetryMissing, 'hidden', !missing.length);
    setProperty(app.els.nsearchRetryMissing, 'disabled', !!app.state.search.running || !missing.length);
    setUiText(app.els.nsearchRetryMissing, missing.length ? `누락 ${missing.length}개 재검색` : '누락 재검색');
  }
  if (app.els.nsearchRetryFailed) {
    setProperty(app.els.nsearchRetryFailed, 'hidden', !failed.length);
    setProperty(app.els.nsearchRetryFailed, 'disabled', !!app.state.search.running || !failed.length);
    setUiText(app.els.nsearchRetryFailed, failed.length ? `실패 ${failed.length}개 재시도` : '실패 재시도');
  }
  if (app.els.nsearchCoverageRefresh) {
    setProperty(app.els.nsearchCoverageRefresh, 'disabled', !!app.state.search.running || !app.state.current);
    setUiText(app.els.nsearchCoverageRefresh, options.previewBusy ? '범위 확인…' : '범위 확인');
  }
  if (app.els.nsearchCoverageSummary) {
    const coverageSummary = buildSearchCoverageSummaryPayload(app, { allChunks, stats, preview, previewBusy:options.previewBusy, jumpFailure, jumpStatus, jumpLiveValidation });
    if (coverageSummary.markers.jumpFailureRecovery) setData(app.els.nsearchCoverageSummary, 'searchJumpFailureRecoveryPass', SEARCH_JUMP_FAILURE_RECOVERY_PASS);
    if (coverageSummary.markers.liveFieldValidation) setData(app.els.nsearchCoverageSummary, 'searchLiveFieldValidationPass', SEARCH_LIVE_FIELD_VALIDATION_PASS);
    if (coverageSummary.markers.fullScanUx) setData(app.els.nsearchCoverageSummary, 'searchFullScanUxPass', SEARCH_FULL_SCAN_UX_PASS);
    setData(app.els.nsearchCoverageSummary, 'searchCoverageSummaryHelperPass', 'v234');
    setUiText(app.els.nsearchCoverageSummary, coverageSummary.text);
  }
  if (bar.open) updateSearchChunkDetails(app, { missing, failed, cacheOnlySkipped, stats, jumpFailure, jumpStatus, jumpLiveValidation });
}

export { normalizeRetryChunks };
export { buildSearchStatusSuffix, describeCoveragePreview } from './status-formatters.mjs';
