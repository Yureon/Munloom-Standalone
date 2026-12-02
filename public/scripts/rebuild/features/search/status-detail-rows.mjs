import { MAX_RESULTS, SEARCH_FULL_SCAN_DIAGNOSTICS_PASS, buildSearchCompletionSummary, getSearchProcessedCount } from './matcher.mjs';
import { setSiteLanguageText as setUiText, setSiteLanguageAttribute as setUiAttribute } from '../settings/site-language-runtime.mjs';
export const SEARCH_STATUS_DETAIL_ROWS_SPLIT_PASS = 'v199-search-status-detail-rows-split-pass';
export const SEARCH_COMPACT_STATUS_PASS = 'v366-search-compact-status-pass';

const SEARCH_JUMP_FAILURE_RECOVERY_PASS = 'v152-search-jump-failure-recovery-pass';
const SEARCH_LIVE_FIELD_VALIDATION_PASS = 'v153-search-live-field-validation-pass';
const detailRows = new WeakMap();

function setData(el, key, value) { if (el.dataset[key] !== value) el.dataset[key] = value; }

// Inserting/removing other rows must leave an unchanged focused button attached.
function reconcileChildren(parent, wanted) {
  for (let i = 0; i < wanted.length; i++) {
    if (parent.children[i] !== wanted[i]) parent.insertBefore(wanted[i], parent.children[i] || null);
  }
  while (parent.children.length > wanted.length) parent.lastElementChild.remove();
}

function updateDetailRow(record, model) {
  if (!record) {
    const node = document.createElement('div'), summary = document.createElement('span');
    summary.className = 'nsearch-chunk-detail-text';
    node.append(summary);
    record = { node, summary, buttons:new Map(), actions:null };
  }
  const { node, summary } = record;
  const className = 'nsearch-chunk-detail-row' + (model.className ? ' ' + model.className : '');
  if (node.className !== className) node.className = className;
  setData(node, 'fullText', model.fullText);
  for (const [key, value] of Object.entries(model.markers || {})) setData(node, key, value);
  setUiText(summary, model.text);
  const buttons = [];
  for (const spec of model.buttons || []) {
    let button = record.buttons.get(spec.key);
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'nsearch-chunk-retry-btn' + (spec.kind === 'jump' ? ' nsearch-jump-retry-btn' : '');
      button.dataset.retryKind = spec.kind;
      if (spec.kind === 'jump') button.dataset.index = spec.index;
      else if (spec.target) button.dataset.retryTarget = JSON.stringify(spec.target);
      else button.dataset.chunk = spec.chunk;
      record.buttons.set(spec.key, button);
    }
    setUiText(button, spec.text);
    setUiAttribute(button, 'title', spec.title);
    buttons.push(button);
  }
  const keep = new Set((model.buttons || []).map(spec => spec.key));
  for (const [key, button] of record.buttons) if (!keep.has(key)) { button.remove(); record.buttons.delete(key); }
  if (model.actions) {
    if (!record.actions) { record.actions = document.createElement('span'); record.actions.className = 'nsearch-chunk-detail-actions'; }
    reconcileChildren(record.actions, buttons);
    reconcileChildren(node, [summary, record.actions]);
  } else reconcileChildren(node, [summary, ...buttons]);
  return record;
}

export function updateSearchChunkDetails(app, info = {}) {
  const el = app.els.nsearchChunkDetails;
  if (!el) return;
  const missing = info.missing || [], failed = info.failed || [], cacheOnlySkipped = info.cacheOnlySkipped || [];
  const stats = info.stats || null, jumpFailure = info.jumpFailure || null, jumpStatus = info.jumpStatus || null;
  const models = [];
  if (jumpFailure) models.push(['jump-failure', jumpFailureModel(jumpFailure)]);
  else if (jumpStatus) models.push(['jump-live', jumpStatusModel(jumpStatus, info.jumpLiveValidation)]);
  const hasActionableIssue = missing.length || failed.length || cacheOnlySkipped.length;
  if (stats?.done && hasActionableIssue && (stats.mode === 'all' || stats.mode === 'cache-only')) models.push(['summary', summaryModel(stats)]);
  if (missing.length) models.push(['missing', chunkModel('오프라인 누락', missing, 'missing')]);
  if (failed.length) models.push(['failed', chunkModel(`실패${stats && stats.lastError ? ` · 최근 오류: ${stats.lastError}` : ''}`, failed, 'failed')]);
  if (cacheOnlySkipped.length) models.push(['cache-only', chunkModel('캐시 외 제외', cacheOnlySkipped, 'cache-only')]);
  let records = detailRows.get(el);
  if (!records) { records = new Map(); detailRows.set(el, records); }
  const keys = new Set(models.map(([key]) => key));
  for (const [key, record] of records) if (!keys.has(key)) { record.node.remove(); records.delete(key); }
  const rows = models.map(([key, model]) => {
    const record = updateDetailRow(records.get(key), model);
    records.set(key, record);
    return record.node;
  });
  if (el.hidden !== !rows.length) el.hidden = !rows.length;
  reconcileChildren(el, rows);
  setUiAttribute(el, 'title', models.map(([, model]) => model.fullText).filter(Boolean).join('\n'));
}

function summaryModel(stats) {
  return { className:'nsearch-scan-summary-row', markers:{searchFullScanDiagnosticsPass:SEARCH_FULL_SCAN_DIAGNOSTICS_PASS}, fullText:buildSearchCompletionSummary(stats, Number(stats?.resultCount) || 0), text:buildSearchCompactSummary(stats) };
}
function jumpStatusModel(statusInfo = {}, validation = {}) {
  const text = formatSearchJumpLiveStatus(statusInfo, validation);
  return { className:'nsearch-jump-live-row', markers:{searchLiveFieldValidationPass:SEARCH_LIVE_FIELD_VALIDATION_PASS}, fullText:text, text };
}
function jumpFailureModel(failure = {}) {
  const index = String(Math.max(0, Math.round(Number(failure.index) || 0)));
  return {
    className:'nsearch-jump-failure-row', markers:{searchJumpFailureRecoveryPass:SEARCH_JUMP_FAILURE_RECOVERY_PASS},
    fullText:'검색 결과 이동 실패: chunk ' + (failure.chunk || '-') + ' / ' + (failure.totalChunks || '-') + ' · ' + (failure.error || '원인 미상'),
    text:'이동 실패 · chunk ' + (failure.chunk || '-') + ' · ' + (failure.error || '원인 미상'),
    buttons:[{ key:'jump:' + index, kind:'jump', index, text:'이동 재시도', title:'마지막 검색 결과 이동을 다시 시도합니다.' }]
  };
}
function chunkModel(label, chunks, kind) {
  if (typeof chunks[0] === 'object') {
    const name = target => [target.episodeLabel, target.chunk].filter(Boolean).join(' · ');
    const first = chunks.slice(0,12).map(name).join(', ');
    const text = `${label}: ${first}${chunks.length > 12 ? ` 외 ${chunks.length - 12}개` : ''}`;
    return { fullText:text, text, actions:true, buttons:chunks.slice(0,12).map(target => ({
      key:JSON.stringify([kind,target.novelId,target.episodeId,target.chunk]), kind, target, text:name(target), title:`${name(target)} 재시도`
    })) };
  }
  const list = normalizeRetryChunks(chunks);
  return {
    fullText:`${label}: ${list.join(', ')}`, text:`${label}: ${formatChunkList(list)}`, actions:kind !== 'cache-only',
    buttons:kind === 'cache-only' ? [] : list.slice(0, 12).map(chunk => ({ key:kind + ':' + chunk, kind, chunk:String(chunk), text:String(chunk), title:`chunk ${chunk}만 재시도` }))
  };
}

export function renderSearchSummaryDetailRow(stats) { return updateDetailRow(null, summaryModel(stats)).node; }
export function renderSearchJumpLiveStatusRow(statusInfo = {}, validation = {}) { return updateDetailRow(null, jumpStatusModel(statusInfo, validation)).node; }
export function renderSearchJumpFailureRow(failure = {}) { return updateDetailRow(null, jumpFailureModel(failure)).node; }
export function renderChunkDetailRow(label, chunks, kind) { return updateDetailRow(null, chunkModel(label, chunks, kind)).node; }

export function formatSearchJumpLiveStatus(statusInfo = {}, validation = {}) {
  const stage = statusInfo.stage === 'done' ? '완료' : statusInfo.stage === 'failed' ? '실패' : statusInfo.stage === 'loading' ? '진행 중' : '기록됨';
  const chunk = Math.max(1, Number(statusInfo.chunk) || 1);
  const total = Math.max(1, Number(statusInfo.totalChunks) || 1);
  const valid = validation && validation.ok === false ? ' · 현재 검색과 불일치' : '';
  return '마지막 검색 이동 ' + stage + ' · chunk ' + chunk + '/' + total + valid;
}

export function formatChunkList(chunks) {
  const list = normalizeRetryChunks(chunks);
  if (!list.length) return '없음';
  const head = list.slice(0, 20).join(', ');
  return list.length > 20 ? `${head} 외 ${list.length - 20}개` : head;
}

export function buildSearchCompactSummary(stats = {}) {
  const total = Math.max(0, Number(stats.totalChunks) || 0);
  const processed = getSearchProcessedCount(stats);
  const failed = Math.max(0, Number(stats.failedChunks) || 0);
  const skipped = Math.max(0, Number(stats.skippedOfflineChunks) || 0) + Math.max(0, Number(stats.skippedCacheOnlyChunks) || 0);
  const state = stats.completeScanDone || stats.mode === 'cache-only' ? '완료' : '미완료';
  const limit = stats.resultLimitReached ? ` · 결과 상한 ${MAX_RESULTS}` : '';
  const issues = failed || skipped ? ` · 문제 ${failed + skipped}` : '';
  return `전체 검색 ${state} · 처리 ${processed}/${total}${issues}${limit}`;
}

export function normalizeRetryChunks(value) {
  const out = [], seen = new Set();
  (Array.isArray(value) ? value : []).forEach(item => {
    const chunk = Math.max(1, Math.round(Number(item) || 0));
    if (!chunk || seen.has(chunk)) return;
    seen.add(chunk); out.push(chunk);
  });
  return out.sort((a, b) => a - b);
}
