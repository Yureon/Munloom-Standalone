import { captureSyncContext, abortedSyncResult, snapshotSyncPatch } from './sync-context.mjs';
import { clearPendingViewerPrefsIfMatched, recordPendingViewerPrefs, readPendingPreferenceSync, reconcilePendingPreferenceConflicts } from './preference-sync-pending.mjs';
import { clearPendingSharedContentIfMatched, normalizeSharedSearchHistory, recordPendingSharedContent } from './shared-content-sync-pending.mjs';
import { runSyncWriteWithRetry, SYNC_WRITE_RETRY_POLICY_PASS } from './sync-write-retry-policy.mjs';
import { filterSharedViewerPrefs } from './settings-sync-toggle.mjs';
import {readPendingRecentOpens,activePendingRecentOpens,acknowledgeRecentMutation} from './recent-open-pending.mjs';
import {stageBookDataChanges,nextPendingBookChanges,acknowledgeBookChanges,applyConfirmedBookData,overlayPendingBookData,flushPendingBookChanges} from './book-changes-pending.mjs';

import {mergeLayoutPatch} from '../control-layout-patch.mjs';


export const SHARED_STATE_PARTIAL_WRITE_PASS = 'v602-shared-state-partial-write-pass';
export const SHARED_STATE_SERIAL_WRITE_PASS = 'v602-shared-state-serial-write-pass';
const queues = new WeakMap();

function plainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function mergeSharedPatch(current = {}, patch = {}) {
  const base = plainObject(current) ? current : {};
  const delta = plainObject(patch) ? patch : {};
  const next = { ...base, ...delta };
  delete next.recentChanges;
  delete next.bookChanges;
  if (Object.prototype.hasOwnProperty.call(delta, 'viewerPrefs')) {
    next.viewerPrefs = plainObject(delta.viewerPrefs)
      ? { ...(plainObject(base.viewerPrefs) ? base.viewerPrefs : {}), ...delta.viewerPrefs }
      : delta.viewerPrefs;
  }
  if (Object.prototype.hasOwnProperty.call(delta, 'syncPolicy')) {
    next.syncPolicy = plainObject(delta.syncPolicy)
      ? { ...(plainObject(base.syncPolicy) ? base.syncPolicy : {}), ...delta.syncPolicy }
      : delta.syncPolicy;
  }
  if (plainObject(delta.controlLayout)) next.controlLayout = delta.controlLayoutMigration && plainObject(base.controlLayout) ? base.controlLayout : mergeLayoutPatch(base.controlLayout, delta.controlLayout);
  delete next.controlLayoutMigration;
  return next;
}

function rebuildOptimisticShared(app) {
  let next = plainObject(app.state.sharedConfirmed) ? app.state.sharedConfirmed : {};
  for (const entry of (Array.isArray(app.state.sharedPendingPatches) ? app.state.sharedPendingPatches : [])) {
    next = mergeSharedPatch(next, entry.patch);
  }
  app.state.shared = overlayPendingBookData(next);
  return next;
}

export function putSharedPatch(app, patch = {}, options = {}) {
  const bookFieldsRequested=plainObject(patch)&&['favorites','bookmarks'].some(key=>Object.hasOwn(patch,key));
  let sentViewerPrefs=null, sentRecentOpen=false;
  let delta;
  try { delta = snapshotSyncPatch(plainObject(patch) ? patch : {}); }
  catch (error) { return Promise.resolve({ success:false, synced:false, reason:'invalid-sync-patch', retryable:false, error }); }
  try{
    const fields=['favorites','bookmarks'].filter(key=>Object.hasOwn(delta,key));
    if(fields.length){stageBookDataChanges(app.state,fields,delta);for(const key of fields)delete delta[key];if(!delta.bookChanges){const batch=nextPendingBookChanges();if(batch)delta.bookChanges=batch;}}
  }catch(error){return Promise.resolve({success:false,synced:false,reason:'book-data-not-staged',retryable:false,error});}
  if (Object.prototype.hasOwnProperty.call(delta, 'searchHistory')) delta.searchHistory = normalizeSharedSearchHistory(delta.searchHistory);
  const pendingViewerPrefs = plainObject(delta.viewerPrefs) ? filterSharedViewerPrefs(delta.viewerPrefs) : null;
  const pendingSharedContent = Object.prototype.hasOwnProperty.call(delta, 'searchHistory') ? { searchHistory:delta.searchHistory } : null;
  if (pendingViewerPrefs && Object.keys(pendingViewerPrefs).length) recordPendingViewerPrefs(pendingViewerPrefs,{basePrefs:app?.state?.sharedConfirmed?.viewerPrefs || app?.state?.shared?.viewerPrefs || {}});
  if (pendingSharedContent) recordPendingSharedContent(pendingSharedContent);
  if (pendingViewerPrefs) {
    if (Object.keys(pendingViewerPrefs).length) delta.viewerPrefs = pendingViewerPrefs;
    else delete delta.viewerPrefs;
  }
  if (!Object.keys(delta).length) return Promise.resolve({ success:true, synced:bookFieldsRequested, skipped:true, reason:bookFieldsRequested?'unchanged':'settings-sync-disabled' });
  if (!app?.api || typeof app.api.putShared !== 'function') {
    return Promise.resolve({ success:false, synced:false, reason:'shared-api-unavailable', pass:SHARED_STATE_PARTIAL_WRITE_PASS });
  }
  const context=captureSyncContext(app);
  const recentBefore=readPendingRecentOpens();
  const isCurrent=()=>context.isCurrent() && options.isCurrent?.()!==false;
  const queue=queues.get(app);
  const sameQueue=queue?.context.isCurrent();
  if (!sameQueue || !Array.isArray(app.state.sharedPendingPatches)) app.state.sharedPendingPatches = [];
  if (!plainObject(app.state.sharedConfirmed)) app.state.sharedConfirmed = plainObject(app.state.shared) ? app.state.shared : {};
  const entry = { patch:delta, token:Symbol('shared-patch') };
  app.state.sharedPendingPatches.push(entry);
  app.state.shared = overlayPendingBookData(mergeSharedPatch(app.state.shared, delta));

  const previous = sameQueue ? queue.request : Promise.resolve();
  const request = Promise.resolve(previous).catch(() => null).then(async () => {
    const outcome = await runSyncWriteWithRetry(async () => {
      if(plainObject(app.state.sharedConfirmed?.viewerPrefs) && Number(app.state.sharedVersion||0)>=Number(readPendingPreferenceSync().remoteVersion||0))reconcilePendingPreferenceConflicts(app.state.sharedConfirmed.viewerPrefs,app.state.sharedVersion);
      const outgoing = { ...delta };
      if(options.pendingRecent && outgoing.recentChanges?.upsert){
        outgoing.recentChanges={...outgoing.recentChanges,upsert:activePendingRecentOpens(outgoing.recentChanges.upsert)};
        if(!outgoing.recentChanges.upsert.length)delete outgoing.recentChanges;
      }
      if (plainObject(outgoing.viewerPrefs)) {
        const conflicts=new Set(readPendingPreferenceSync().conflicts);
        outgoing.viewerPrefs = Object.fromEntries(Object.entries(filterSharedViewerPrefs(outgoing.viewerPrefs)).filter(([key])=>!conflicts.has(key)));
        if (!Object.keys(outgoing.viewerPrefs).length) delete outgoing.viewerPrefs;
      }
      if (!Object.keys(outgoing).length) return { success:true, skipped:true, reason:readPendingPreferenceSync().conflicts.length?'preference-conflict':'settings-sync-disabled' };
      sentViewerPrefs=outgoing.viewerPrefs;
      sentRecentOpen=options.pendingRecent===true&&!!outgoing.recentChanges?.upsert?.length;
      const payload = { ...outgoing, updatedAt:Date.now(), syncVersion:Math.max(0, Number(app.state.sharedVersion) || 0) };
      return app.api.putShared(payload,options.requestOptions);
    }, {
      retryKey:'shared',
      isCurrent,
      validateResponse(response){
        if(response?.skipped && ['settings-sync-disabled','preference-conflict'].includes(response.reason))return;
        if(response?.success!==true || !Number.isSafeInteger(response.sharedVersion) || !plainObject(response.shared))throw Object.assign(new Error('서버 응답 형식이 올바르지 않습니다.'),{code:'INVALID_SYNC_RESPONSE'});
      },
      onResponse(response) {
        if(!isCurrent())return;
        if (Number(response?.sharedVersion) < Number(app.state.sharedVersion || 0)) return;
        if(response?.skipped && plainObject(response.shared))reconcilePendingPreferenceConflicts(response.shared.viewerPrefs||{},response.sharedVersion);
        if (response?.syncPolicySummary) app.state.syncPolicySummary = response.syncPolicySummary;
        if (Number.isFinite(Number(response?.sharedVersion))) app.state.sharedVersion = Math.max(0, Number(response.sharedVersion) || 0);
        if (plainObject(response?.shared)) app.state.sharedConfirmed = response.shared;
      }
    });
    if (!isCurrent()) return abortedSyncResult();
    const response = outcome.response || null;
    if (isCurrent() && response && !response.skipped && !outcome.error) {
      if(delta.bookChanges){acknowledgeBookChanges(delta.bookChanges);applyConfirmedBookData(app,app.state.sharedConfirmed||response.shared);const {persistBookData}=await import('../../state/app-state.mjs');if(isCurrent())persistBookData(app.state);}
      acknowledgeRecentMutation(delta,recentBefore);
      if (sentViewerPrefs) clearPendingViewerPrefsIfMatched(sentViewerPrefs, { confirmedPrefs:app.state.sharedConfirmed?.viewerPrefs });
      if (pendingSharedContent) clearPendingSharedContentIfMatched(pendingSharedContent);
      return { ...response, synced:true, recentOpenSynced:sentRecentOpen, reason:'', attempts:outcome.attempts, pass:SHARED_STATE_PARTIAL_WRITE_PASS, serialPass:SHARED_STATE_SERIAL_WRITE_PASS, retryPolicyPass:SYNC_WRITE_RETRY_POLICY_PASS };
    }
    const rejected=delta.bookChanges&&[400,409,413,422].includes(Number(outcome.error?.status||outcome.error?.statusCode));
    if(rejected){acknowledgeBookChanges(delta.bookChanges);applyConfirmedBookData(app,app.state.sharedConfirmed||{});const {persistBookData}=await import('../../state/app-state.mjs');if(isCurrent())persistBookData(app.state);}
    return {
      ...(response || {}),
      success:false,
      synced:false,
      rejected:!!rejected,
      reason:outcome.reason || (response?.skipped ? response.reason : '') || 'request-failed',
      error:outcome.error || undefined,
      attempts:outcome.attempts,
      retryable:outcome.retryable === true,
      nextRetryAt:outcome.nextRetryAt||0,
      pass:SHARED_STATE_PARTIAL_WRITE_PASS,
      serialPass:SHARED_STATE_SERIAL_WRITE_PASS,
      retryPolicyPass:SYNC_WRITE_RETRY_POLICY_PASS
    };
  }).finally(() => {
    if (!context.isCurrent()) return;
    app.state.sharedPendingPatches = (Array.isArray(app.state.sharedPendingPatches) ? app.state.sharedPendingPatches : []).filter(item => item !== entry);
    rebuildOptimisticShared(app);
    if (app.state.sharedSyncRequest === request) app.state.sharedSyncRequest = null;
  });
  queues.set(app, { context, request });
  app.state.sharedSyncRequest = request;
  return bookFieldsRequested?request.then(async result=>{if(!isCurrent()||result.synced!==true)return result;const remaining=await flushPendingBookChanges(app);return remaining.synced===true?{...result,shared:app.state.sharedConfirmed||result.shared}:{...result,...remaining};}):request;
}
