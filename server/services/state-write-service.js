const { pickAllowedObject } = require('../utils/object');
const stateNormalizer = require('./state-normalizer');
const { createSyncPolicyService } = require('./sync-policy-service');
const {sanitizeLibraryId}=require('../utils/library-identifiers');
const {applySharedBookPatch}=require('./state-book-changes');

const USER_STATE_READ_FAST_PATH_PASS = 'v803-user-state-read-fast-path-pass';

function createHttpError(statusCode, message) {
  const err = new Error(message || 'state write failed');
  err.statusCode = statusCode;
  return err;
}

function parseSyncVersion(value) {
  if (value == null || value === '') return 0;
  const version = Number(value);
  if (!Number.isSafeInteger(version) || version < 0 || version >= Number.MAX_SAFE_INTEGER) {
    throw createHttpError(400, 'syncVersion invalid');
  }
  return version;
}

function parseClientTimestamp(value) {
  if (value == null || value === '') return 0;
  const timestamp = Number(value);
  if (!Number.isSafeInteger(timestamp) || timestamp < 0 || timestamp > Date.now() + 86400000) {
    throw createHttpError(400, 'updatedAt invalid');
  }
  return timestamp;
}

function progressIntent(body, current) {
  if(body.expectedProgressVersion===undefined)return null;
  const base=body.expectedProgressVersion,mutationId=body.snapshot.progressMutationId;
  if(!Number.isSafeInteger(base)||base<0||typeof mutationId!=='string'||!/^[a-f0-9]{32}$/u.test(mutationId)){
    throw createHttpError(400,'progress intent invalid');
  }
  if(current?.progressMutationId===mutationId)return {reason:'same_progress_intent'};
  const incoming=body.snapshot;
  const sameDevice=!!incoming.sourceDeviceId && incoming.sourceDeviceId===current?.sourceDeviceId;
  const sameWriter=sameDevice && /^[a-f0-9]{32}$/u.test(String(incoming.progressWriterId||'')) && incoming.progressWriterId===current?.progressWriterId;
  if(sameWriter && Number.isSafeInteger(incoming.progressWriterSequence) && incoming.progressWriterSequence<=current.progressWriterSequence)return {reason:'progress_superseded_on_same_device'};
  const followsCurrent=!!current?.progressMutationId&&current.progressMutationId===body.previousProgressMutationId;
  if(base!==(current?.serverProgressVersion||0)&&!followsCurrent){
    return {reason:sameDevice?'progress_changed_on_same_device':'progress_changed_on_another_device'};
  }
  return {mutationId};
}

function createStateWriteService(options = {}) {
  const {
    syncStateService,
    normalizer = stateNormalizer,
    syncPolicyService = createSyncPolicyService({ normalizer })
  } = options;
  const progressJournalBatchDelayMs = Math.max(0, Math.min(100, Number.isFinite(Number(options.progressJournalBatchDelayMs))
    ? Number(options.progressJournalBatchDelayMs)
    : Number(process.env.PROGRESS_JOURNAL_BATCH_DELAY_MS || 12)));
  const progressJournalBatchMax = Math.max(1, Math.min(64, Number.isFinite(Number(options.progressJournalBatchMax))
    ? Math.floor(Number(options.progressJournalBatchMax))
    : Math.floor(Number(process.env.PROGRESS_JOURNAL_BATCH_MAX || 16))));

  if (!syncStateService || typeof syncStateService.get !== 'function' || typeof syncStateService.set !== 'function' || typeof syncStateService.saveSoon !== 'function') {
    throw new Error('createStateWriteService requires syncStateService with get/set/saveSoon methods');
  }

  const {
    createEmptyUserState,
    createEmptyDeviceProfile,
    normalizeUserState,
    normalizeProgressStateInput,
    normalizeProgressSnapshotInput,
    mergeProgressSnapshotDelta,
    mergeProgressSnapshotDeltaIncremental,
    ensurePlainObject,
    getRequestedDeviceId,
    getSharedSyncUpdatedAt,
    getSharedSyncVersion,
    getDeviceSyncUpdatedAt,
    getDeviceSyncVersion,
    getDeviceProfileForResponse,
    validateSharedState,
    validateDeviceState,
    mergeSharedState,
    mergeDeviceState,
    normalizeDeviceProfile,
    markSharedSyncUpdatedAt,
    markSharedSyncVersion,
    markDeviceSyncUpdatedAt,
    markDeviceSyncVersion,
    reconcileDeviceCollections
  } = normalizer;

  const required = {
    createEmptyUserState,
    createEmptyDeviceProfile,
    normalizeUserState,
    normalizeProgressStateInput,
    normalizeProgressSnapshotInput,
    mergeProgressSnapshotDelta,
    mergeProgressSnapshotDeltaIncremental,
    ensurePlainObject,
    getRequestedDeviceId,
    getSharedSyncUpdatedAt,
    getSharedSyncVersion,
    getDeviceSyncUpdatedAt,
    getDeviceSyncVersion,
    getDeviceProfileForResponse,
    validateSharedState,
    validateDeviceState,
    mergeSharedState,
    mergeDeviceState,
    normalizeDeviceProfile,
    markSharedSyncUpdatedAt,
    markSharedSyncVersion,
    markDeviceSyncUpdatedAt,
    markDeviceSyncVersion,
    reconcileDeviceCollections,
    syncPolicyService
  };
  Object.keys(required).forEach((key) => {
    if (!required[key]) throw new Error(`createStateWriteService missing normalizer dependency: ${key}`);
  });
  ['buildSyncPolicySummary', 'evaluateSharedWrite', 'evaluateDeviceWrite', 'registerDeviceSeen'].forEach((key) => {
    if (typeof syncPolicyService[key] !== 'function') throw new Error(`createStateWriteService missing syncPolicyService method: ${key}`);
  });

  let durableMutationChain = Promise.resolve();
  let progressBatchTimer = null;
  let pendingProgressRequests = [];
  let progressBatchCount = 0;
  let progressBatchRequestCount = 0;
  let progressBatchMaxObserved = 0;
  let durableMutationPending = 0;

  function getSyncData() {
    return syncStateService.get();
  }

  function setSyncData(next) {
    return syncStateService.set(next);
  }

  function saveSyncData() {
    return syncStateService.saveSoon();
  }

  function getUserStateResponse(req) {
    // syncStateService normalizes state on load/set and journal replay mutates that
    // normalized in-memory object incrementally. Re-normalizing the whole object
    // here clones the entire progress map on every GET; only reconcile the small
    // device collection for the requesting device instead.
    const normalized = getSyncData();
    const hintedDeviceId = typeof syncPolicyService.safeDeviceId === 'function'
      ? syncPolicyService.safeDeviceId(req.get('x-device-id'))
      : '';
    reconcileDeviceCollections(normalized, {
      currentDeviceId:hintedDeviceId,
      createDeviceProfile:(updatedAt) => normalizeDeviceProfile({ updatedAt })
    });
    const requestedDeviceId = getRequestedDeviceId(req, normalized);

    return {
      version: normalized.version || 1,
      updatedAt: normalized.updatedAt || Date.now(),
      sharedUpdatedAt: getSharedSyncUpdatedAt(normalized),
      sharedVersion: getSharedSyncVersion(normalized),
      deviceUpdatedAt: getDeviceSyncUpdatedAt(normalized, requestedDeviceId),
      deviceVersion: getDeviceSyncVersion(normalized, requestedDeviceId),
      shared: normalized.shared || createEmptyUserState().shared,
      device: getDeviceProfileForResponse(normalized, requestedDeviceId),
      deviceProfiles: normalized.deviceProfiles || {},
      currentDeviceId: requestedDeviceId,
      syncPolicySummary: syncPolicyService.buildSyncPolicySummary(normalized, requestedDeviceId),
      stateReadFastPathPass:USER_STATE_READ_FAST_PATH_PASS
    };
  }

  function getUserStateProgressNovelResponse(req, routeNovelId, requestedEpisodeId = '', requestedWorkKey = '') {
    const novelId = sanitizeLibraryId(routeNovelId);
    const episodeId = sanitizeLibraryId(requestedEpisodeId);
    if (!novelId) throw createHttpError(400, 'progress novel id invalid');
    if (requestedEpisodeId && !episodeId) throw createHttpError(400, 'progress episode id invalid');
    const normalized = getSyncData();
    const progress = normalized?.shared?.progress && typeof normalized.shared.progress === 'object'
      ? normalized.shared.progress
      : {};
    const byNovel = {};
    const readMeta = {};
    const positions = {};
    const primary = progress.byNovel && Object.prototype.hasOwnProperty.call(progress.byNovel, novelId) ? progress.byNovel[novelId] : null;
    if (primary) byNovel[novelId] = primary;
    const lastRead = String(progress.lastRead?.novelId || '') === novelId ? progress.lastRead : null;
    const episodeIds = new Set([episodeId, String(primary?.episodeId || ''), String(lastRead?.episodeId || '')].filter(Boolean));
    const snapshots = [primary, lastRead].filter(Boolean);
    for (const id of episodeIds) {
      for (const key of [`${novelId}-${id}`, `${novelId}::${id}`]) {
        const value = progress.readMeta?.[key];
        if (value && String(value.novelId || '') === novelId) {
          readMeta[key] = value;
          snapshots.push(value);
        }
      }
    }
    const seenPositionKeys = new Set();
    for (const snapshot of snapshots) {
      if (!snapshot || String(snapshot.novelId || '') !== novelId) continue;
      const id = String(snapshot.episodeId || 'single');
      const baseKey = `pos-${novelId}-${id}`;
      if (!seenPositionKeys.has(baseKey) && Object.prototype.hasOwnProperty.call(progress.positions || {}, baseKey)) {
        positions[baseKey] = progress.positions[baseKey];
        seenPositionKeys.add(baseKey);
      }
      if (Number.isFinite(Number(snapshot.chunk))) {
        const chunkKey = `${baseKey}-${Math.max(1, Math.floor(Number(snapshot.chunk)))}`;
        if (!seenPositionKeys.has(chunkKey) && Object.prototype.hasOwnProperty.call(progress.positions || {}, chunkKey)) {
          positions[chunkKey] = progress.positions[chunkKey];
          seenPositionKeys.add(chunkKey);
        }
      }
    }
    return {
      version:normalized.version || 1,
      updatedAt:normalized.updatedAt || Date.now(),
      sharedUpdatedAt:getSharedSyncUpdatedAt(normalized),
      sharedVersion:getSharedSyncVersion(normalized),
      shared:{ progress:{ lastRead, byNovel, readMeta, positions, ...(/^[a-f0-9]{64}$/u.test(String(requestedWorkKey)) && progress.workAnchors?.[requestedWorkKey] ? {workAnchors:{[requestedWorkKey]:progress.workAnchors[requestedWorkKey]}} : {}) } },
      progressNovelId:novelId,
      progressEpisodeId:episodeId || null,
      progressNovelPass:'v852-progress-novel-response-pass'
    };
  }

  function getUserStateBootstrapResponse(req) {
    const normalized = getSyncData();
    const hintedDeviceId = typeof syncPolicyService.safeDeviceId === 'function'
      ? syncPolicyService.safeDeviceId(req.get('x-device-id'))
      : '';
    reconcileDeviceCollections(normalized, {
      currentDeviceId:hintedDeviceId,
      createDeviceProfile:(updatedAt) => normalizeDeviceProfile({ updatedAt })
    });
    const requestedDeviceId = getRequestedDeviceId(req, normalized);
    const shared = normalized.shared || createEmptyUserState().shared;
    const progress = shared.progress && typeof shared.progress === 'object' ? shared.progress : {};
    return {
      version:normalized.version || 1,
      updatedAt:normalized.updatedAt || Date.now(),
      sharedUpdatedAt:getSharedSyncUpdatedAt(normalized),
      sharedVersion:getSharedSyncVersion(normalized),
      deviceUpdatedAt:getDeviceSyncUpdatedAt(normalized, requestedDeviceId),
      deviceVersion:getDeviceSyncVersion(normalized, requestedDeviceId),
      shared:{
        ...shared,
        progress:{ lastRead:progress.lastRead || null, byNovel:{}, readMeta:{}, positions:{} }
      },
      device:getDeviceProfileForResponse(normalized, requestedDeviceId),
      deviceProfiles:normalized.deviceProfiles || {},
      currentDeviceId:requestedDeviceId,
      syncPolicySummary:syncPolicyService.buildSyncPolicySummary(normalized, requestedDeviceId),
      stateReadFastPathPass:USER_STATE_READ_FAST_PATH_PASS,
      stateBootstrapPass:'v850-user-state-bootstrap-pass'
    };
  }

  function saveSharedState(nextShared) {
    const check = validateSharedState(nextShared);
    if (!check.ok) {
      throw createHttpError(400, check.error);
    }

    const state = normalizeUserState(getSyncData());
    const incomingUpdatedAt = parseClientTimestamp(nextShared && nextShared.updatedAt);
    const incomingBaseVersion = parseSyncVersion(nextShared && nextShared.syncVersion);
    const proposedVersion = incomingBaseVersion ? incomingBaseVersion + 1 : 0;
    const sharedDecision = syncPolicyService.evaluateSharedWrite(state, { incomingUpdatedAt, incomingVersion: proposedVersion });
    const currentUpdatedAt = sharedDecision.currentUpdatedAt;
    if (sharedDecision.stale) {
      setSyncData(state);
      return {
        success: true,
        skipped: true,
        reason: sharedDecision.reason,
        updatedAt: state.updatedAt,
        sharedUpdatedAt: currentUpdatedAt,
        sharedVersion: sharedDecision.currentVersion,
        shared: state.shared,
        syncPolicySummary: syncPolicyService.buildSyncPolicySummary(state, null)
      };
    }

    applySharedBookPatch(state,nextShared,mergeSharedState);
    state.version = 1;
    state.updatedAt = Date.now();
    markSharedSyncUpdatedAt(state, Math.max(state.updatedAt, incomingUpdatedAt || 0));
    markSharedSyncVersion(state, proposedVersion || (sharedDecision.currentVersion + 1));
    setSyncData(state);
    saveSyncData();

    return {
      success: true,
      updatedAt: state.updatedAt,
      sharedUpdatedAt: getSharedSyncUpdatedAt(state),
      sharedVersion: getSharedSyncVersion(state),
      shared: state.shared,
      syncPolicySummary: syncPolicyService.buildSyncPolicySummary(state, null)
    };
  }

  function saveProgressState(body) {
    const nextProgress = pickAllowedObject(body, ['progress', 'updatedAt', 'syncVersion']);
    if (!ensurePlainObject(nextProgress.progress)) {
      throw createHttpError(400, 'progress invalid');
    }

    const state = normalizeUserState(getSyncData());
    const incomingUpdatedAt = parseClientTimestamp(nextProgress.updatedAt);
    const incomingVersion = parseSyncVersion(nextProgress.syncVersion);
    const sharedDecision = syncPolicyService.evaluateSharedWrite(state, { incomingUpdatedAt, incomingVersion });
    const currentUpdatedAt = sharedDecision.currentUpdatedAt;
    const currentVersion = sharedDecision.currentVersion;

    if (sharedDecision.stale) {
      setSyncData(state);
      return {
        success: true,
        skipped: true,
        reason: sharedDecision.reason,
        updatedAt: state.updatedAt,
        sharedUpdatedAt: currentUpdatedAt,
        sharedVersion: currentVersion,
        shared: state.shared,
        syncPolicySummary: syncPolicyService.buildSyncPolicySummary(state, null)
      };
    }

    state.shared.progress = normalizeProgressStateInput(nextProgress.progress);
    state.version = 1;
    state.updatedAt = Date.now();
    const savedAt = markSharedSyncUpdatedAt(state, Math.max(state.updatedAt, incomingUpdatedAt || 0));
    const savedVersion = markSharedSyncVersion(state, incomingVersion || (currentVersion + 1));
    setSyncData(state);
    saveSyncData();

    return {
      success: true,
      updatedAt: state.updatedAt,
      sharedUpdatedAt: savedAt,
      sharedVersion: savedVersion,
      shared: state.shared,
      syncPolicySummary: syncPolicyService.buildSyncPolicySummary(state, nextProgress.progress && nextProgress.progress.lastRead && nextProgress.progress.lastRead.sourceDeviceId)
    };
  }

  function saveProgressDelta(body, routeNovelId) {
    const nextProgress = pickAllowedObject(body, ['snapshot', 'updatedAt', 'syncVersion', '_accessDenied','expectedProgressVersion','previousProgressMutationId']);
    if (nextProgress._accessDenied) throw createHttpError(403, 'library access denied');
    if (!ensurePlainObject(nextProgress.snapshot)) throw createHttpError(400, 'progress snapshot invalid');

    const state = normalizeUserState(getSyncData());
    const current=state.shared.progress?.byNovel?.[sanitizeLibraryId(routeNovelId)];
    const intent=progressIntent(nextProgress,current);
    const merged = mergeProgressSnapshotDelta(state.shared.progress, {...nextProgress.snapshot,serverProgressVersion:0}, routeNovelId);
    if (!merged) throw createHttpError(400, 'progress snapshot invalid');
    const incomingUpdatedAt = intent ? 0 : parseClientTimestamp(nextProgress.updatedAt);
    const incomingVersion = parseSyncVersion(nextProgress.syncVersion);
    const sharedDecision = syncPolicyService.evaluateSharedWrite(state, { incomingUpdatedAt, incomingVersion });
    const currentUpdatedAt = sharedDecision.currentUpdatedAt;
    const currentVersion = sharedDecision.currentVersion;

    if (sharedDecision.stale||intent?.reason) {
      setSyncData(state);
      return {
        success:true,
        skipped:true,
        reason:intent?.reason||sharedDecision.reason,
        updatedAt:state.updatedAt,
        sharedUpdatedAt:currentUpdatedAt,
        sharedVersion:currentVersion,
        progressSnapshot:state.shared.progress?.byNovel?.[merged.snapshot.novelId] || null,
        syncPolicySummary:syncPolicyService.buildSyncPolicySummary(state, merged.snapshot.sourceDeviceId)
      };
    }

    state.version = 1;
    state.updatedAt = Date.now();
    const savedAt = markSharedSyncUpdatedAt(state, Math.max(state.updatedAt, incomingUpdatedAt || 0));
    const savedVersion = markSharedSyncVersion(state, incomingVersion || (currentVersion + 1));
    const committed=mergeProgressSnapshotDelta(state.shared.progress,{...merged.snapshot,serverProgressVersion:savedVersion,progressMutationId:intent?.mutationId},routeNovelId);
    state.shared.progress = committed.progress;
    setSyncData(state);
    saveSyncData();

    return {
      success:true,
      updatedAt:state.updatedAt,
      sharedUpdatedAt:savedAt,
      sharedVersion:savedVersion,
      progressSnapshot:committed.snapshot,
      progressDelta:{ novelId:merged.snapshot.novelId, readMetaKey:merged.readMetaKey, positionKeys:merged.positionKeys },
      syncPolicySummary:syncPolicyService.buildSyncPolicySummary(state, merged.snapshot.sourceDeviceId)
    };
  }

  function saveDeviceState(req, nextDevice) {
    const check = validateDeviceState(nextDevice);
    if (!check.ok) {
      throw createHttpError(400, check.error);
    }

    const raw = getSyncData();
    const rawDeviceId = (nextDevice && nextDevice.deviceId) || req.get('x-device-id') || '';
    const hintedDeviceId = (typeof syncPolicyService.safeDeviceId === 'function' && syncPolicyService.safeDeviceId(rawDeviceId)) || '';
    const state = normalizeUserState(raw, { currentDeviceId:hintedDeviceId });
    const deviceId = hintedDeviceId
      || getRequestedDeviceId(req, state)
      || 'default-device';

    const incomingUpdatedAt = parseClientTimestamp(nextDevice && nextDevice.updatedAt);
    const incomingVersion = parseSyncVersion(nextDevice && nextDevice.syncVersion);
    const deviceDecision = syncPolicyService.evaluateDeviceWrite(state, deviceId, { incomingUpdatedAt, incomingVersion });
    const currentUpdatedAt = deviceDecision.currentUpdatedAt;
    const currentVersion = deviceDecision.currentVersion;

    if (deviceDecision.stale) {
      setSyncData(state);
      return {
        success: true,
        skipped: true,
        reason: deviceDecision.reason,
        updatedAt: state.updatedAt,
        deviceUpdatedAt: currentUpdatedAt,
        deviceVersion: currentVersion,
        deviceId,
        device: state.deviceProfiles[deviceId] || createEmptyDeviceProfile(),
        deviceProfiles: state.deviceProfiles,
        syncPolicySummary: syncPolicyService.buildSyncPolicySummary(state, deviceId)
      };
    }

    state.deviceProfiles[deviceId] = mergeDeviceState(state.deviceProfiles[deviceId], nextDevice);
    syncPolicyService.registerDeviceSeen(state, deviceId, nextDevice, incomingUpdatedAt || Date.now());
    state.version = 1;
    state.updatedAt = Date.now();
    const savedAt = markDeviceSyncUpdatedAt(state, deviceId, Math.max(state.updatedAt, incomingUpdatedAt || 0));
    const savedVersion = markDeviceSyncVersion(state, deviceId, incomingVersion || (currentVersion + 1));
    reconcileDeviceCollections(state, {
      currentDeviceId:deviceId,
      createDeviceProfile:(updatedAt) => normalizeDeviceProfile({ updatedAt })
    });
    setSyncData(state);
    saveSyncData();

    return {
      success: true,
      updatedAt: state.updatedAt,
      deviceUpdatedAt: savedAt,
      deviceVersion: savedVersion,
      deviceId,
      device: state.deviceProfiles[deviceId],
      deviceProfiles: state.deviceProfiles,
      syncPolicySummary: syncPolicyService.buildSyncPolicySummary(state, deviceId)
    };
  }


  function appendDurableOperation(task) {
    durableMutationPending += 1;
    const operation = durableMutationChain.catch(() => {}).then(task);
    operation.then(
      () => { durableMutationPending = Math.max(0, durableMutationPending - 1); },
      () => { durableMutationPending = Math.max(0, durableMutationPending - 1); }
    );
    durableMutationChain = operation.catch(() => {});
    return operation;
  }

  function evaluateProgressSharedWrite(shadowState, incomingUpdatedAt, incomingVersion) {
    return syncPolicyService.evaluateSharedWrite(shadowState, { incomingUpdatedAt, incomingVersion });
  }

  async function persistProgressJournalItems(items) {
    if (!items.length) return { results:[], batchSize:0 };
    if (typeof syncStateService.appendProgressJournalBatch === 'function') {
      return syncStateService.appendProgressJournalBatch(items);
    }
    const results = [];
    for (const item of items) {
      const result = await syncStateService.appendProgressJournal(item.entry, item.applyMutation);
      results.push(result && Object.prototype.hasOwnProperty.call(result, 'result') ? result.result : result);
    }
    return { results, batchSize:items.length };
  }

  async function processProgressRequestBatch(requests) {
    const state = getSyncData();
    const shadowState = {
      shared: {
        updatedAt:getSharedSyncUpdatedAt(state),
        syncVersion:getSharedSyncVersion(state)
      },
      syncMeta: {
        sharedUpdatedAt:getSharedSyncUpdatedAt(state),
        sharedVersion:getSharedSyncVersion(state)
      }
    };
    const outcomes = new Array(requests.length);
    const accepted = [];
    const latestByNovel=new Map();

    requests.forEach((request, index) => {
      try {
        const nextProgress = pickAllowedObject(request.body, ['snapshot', 'updatedAt', 'syncVersion', '_accessDenied','expectedProgressVersion','previousProgressMutationId']);
        if (nextProgress._accessDenied) throw createHttpError(403, 'library access denied');
        if (!ensurePlainObject(nextProgress.snapshot)) throw createHttpError(400, 'progress snapshot invalid');
        const routeId = sanitizeLibraryId(request.routeNovelId);
        const snapshot = normalizeProgressSnapshotInput({...nextProgress.snapshot,serverProgressVersion:0}, routeId, nextProgress.snapshot.episodeId);
        if (!snapshot || !routeId || snapshot.novelId !== routeId) throw createHttpError(400, 'progress snapshot invalid');

        const current=latestByNovel.get(routeId)??state.shared?.progress?.byNovel?.[routeId];
        const intent=progressIntent(nextProgress,current);
        const incomingUpdatedAt = intent ? 0 : parseClientTimestamp(nextProgress.updatedAt);
        const incomingVersion = parseSyncVersion(nextProgress.syncVersion);
        const sharedDecision = evaluateProgressSharedWrite(shadowState, incomingUpdatedAt, incomingVersion);
        if (sharedDecision.stale||intent?.reason) {
          outcomes[index] = {
            type:'stale',
            snapshot,
            reason:intent?.reason||sharedDecision.reason,
            currentUpdatedAt:sharedDecision.currentUpdatedAt,
            currentVersion:sharedDecision.currentVersion
          };
          return;
        }

        const stateUpdatedAt = Date.now();
        const savedAt = Math.max(stateUpdatedAt, incomingUpdatedAt || 0);
        const savedVersion = incomingVersion || (sharedDecision.currentVersion + 1);
        snapshot.serverProgressVersion=savedVersion;
        if(intent?.mutationId)snapshot.progressMutationId=intent.mutationId;
        latestByNovel.set(routeId,snapshot);
        markSharedSyncUpdatedAt(shadowState, savedAt);
        markSharedSyncVersion(shadowState, savedVersion);
        const item = {
          index,
          routeId,
          snapshot,
          stateUpdatedAt,
          savedAt,
          savedVersion,
          merged:null,
          entry: {
            schemaVersion:1,
            op:'progress-delta',
            routeNovelId:routeId,
            snapshot,
            stateUpdatedAt,
            sharedUpdatedAt:savedAt,
            sharedVersion:savedVersion
          }
        };
        accepted.push(item);
        outcomes[index] = { type:'accepted', item };
      } catch (error) {
        outcomes[index] = { type:'error', error };
      }
    });

    if (accepted.length) {
      const journalItems = accepted.map((item) => ({
        entry:item.entry,
        applyMutation:() => {
          const merged = mergeProgressSnapshotDeltaIncremental(state.shared.progress, item.snapshot, item.routeId);
          if (!merged) throw createHttpError(400, 'progress snapshot invalid');
          state.shared.progress = merged.progress;
          state.version = 1;
          state.updatedAt = item.stateUpdatedAt;
          markSharedSyncUpdatedAt(state, item.savedAt);
          markSharedSyncVersion(state, item.savedVersion);
          item.merged = merged;
          return merged;
        }
      }));
      try {
        await persistProgressJournalItems(journalItems);
      } catch (error) {
        const wrapped = error && error.statusCode ? error : createHttpError(503, 'state persistence failed');
        if (!wrapped.code) wrapped.code = 'STATE_PROGRESS_JOURNAL_FAILED';
        if (!wrapped.cause && wrapped !== error) wrapped.cause = error;
        throw wrapped;
      }
    }

    return outcomes.map((outcome) => {
      if (outcome.type === 'error') return { ok:false, error:outcome.error };
      if (outcome.type === 'stale') {
        return {
          ok:true,
          value: {
            success:true,
            skipped:true,
            reason:outcome.reason,
            updatedAt:state.updatedAt,
            sharedUpdatedAt:getSharedSyncUpdatedAt(state),
            sharedVersion:getSharedSyncVersion(state),
            progressSnapshot:state.shared?.progress?.byNovel?.[outcome.snapshot.novelId] || null,
            syncPolicySummary:syncPolicyService.buildSyncPolicySummary(state, outcome.snapshot.sourceDeviceId)
          }
        };
      }
      const item = outcome.item;
      const merged = item.merged;
      return {
        ok:true,
        value: {
          success:true,
          persisted:true,
          persistence:'progress-journal',
          updatedAt:item.stateUpdatedAt,
          sharedUpdatedAt:item.savedAt,
          sharedVersion:item.savedVersion,
          progressSnapshot:merged.snapshot,
          progressDelta:{ novelId:merged.snapshot.novelId, readMetaKey:merged.readMetaKey, positionKeys:merged.positionKeys },
          syncPolicySummary:syncPolicyService.buildSyncPolicySummary(state, merged.snapshot.sourceDeviceId)
        }
      };
    });
  }

  function flushPendingProgressBatchesNow() {
    if (progressBatchTimer) clearTimeout(progressBatchTimer);
    progressBatchTimer = null;
    const operations = [];
    while (pendingProgressRequests.length) {
      const batch = pendingProgressRequests.splice(0, progressJournalBatchMax);
      progressBatchCount += 1;
      progressBatchRequestCount += batch.length;
      progressBatchMaxObserved = Math.max(progressBatchMaxObserved, batch.length);
      const operation = appendDurableOperation(() => processProgressRequestBatch(batch));
      operation.then((results) => {
        batch.forEach((request, index) => {
          const result = results[index];
          if (result && result.ok) request.resolve(result.value);
          else request.reject(result?.error || createHttpError(503, 'state persistence failed'));
        });
      }).catch((error) => batch.forEach((request) => request.reject(error)));
      operations.push(operation);
    }
    return operations.length ? Promise.allSettled(operations) : Promise.resolve([]);
  }

  function scheduleProgressBatchFlush() {
    if (progressBatchTimer || !pendingProgressRequests.length) return;
    if (progressJournalBatchDelayMs === 0) {
      queueMicrotask(() => flushPendingProgressBatchesNow());
      return;
    }
    progressBatchTimer = setTimeout(() => flushPendingProgressBatchesNow(), progressJournalBatchDelayMs);
  }

  function enqueueProgressDeltaRequest(body, routeNovelId) {
    return new Promise((resolve, reject) => {
      pendingProgressRequests.push({ body, routeNovelId, resolve, reject });
      if (pendingProgressRequests.length >= progressJournalBatchMax) flushPendingProgressBatchesNow();
      else scheduleProgressBatchFlush();
    });
  }

  function enqueueDurableOperation(task) {
    flushPendingProgressBatchesNow();
    return appendDurableOperation(task);
  }

  async function flushPendingJournalBatches() {
    await flushPendingProgressBatchesNow();
    await durableMutationChain.catch(() => {});
    return true;
  }

  function getMutationStatus() {
    return {
      pendingProgressRequests:pendingProgressRequests.length,
      progressBatchScheduled:!!progressBatchTimer,
      progressJournalBatchDelayMs,
      progressJournalBatchMax,
      progressBatchCount,
      progressBatchRequestCount,
      progressBatchMaxObserved,
      durableMutationPending
    };
  }

  async function persistMutationResult(result) {
    if (!result || result.skipped) return result;
    if (typeof syncStateService.flushAndWait !== 'function') return result;
    try {
      await syncStateService.flushAndWait();
      return { ...result, persisted:true };
    } catch (error) {
      const wrapped = createHttpError(503, 'state persistence failed');
      wrapped.code = 'STATE_PERSISTENCE_FAILED';
      wrapped.cause = error;
      throw wrapped;
    }
  }

  function runDurableMutation(mutate) {
    return enqueueDurableOperation(async () => {
      const previous = normalizeUserState(getSyncData());
      try {
        return await persistMutationResult(mutate());
      } catch (error) {
        if (error && error.code === 'STATE_PERSISTENCE_FAILED') {
          setSyncData(previous);
          saveSyncData();
        }
        throw error;
      }
    });
  }

  function saveSharedStateAsync(nextShared) {
    if (typeof syncStateService.appendStateJournal !== 'function') {
      return runDurableMutation(() => saveSharedState(nextShared));
    }
    return enqueueDurableOperation(async () => {
      const check = validateSharedState(nextShared);
      if (!check.ok) throw createHttpError(400, check.error);

      const state = normalizeUserState(getSyncData());
      const incomingUpdatedAt = parseClientTimestamp(nextShared && nextShared.updatedAt);
      const incomingBaseVersion = parseSyncVersion(nextShared && nextShared.syncVersion);
      const proposedVersion = incomingBaseVersion ? incomingBaseVersion + 1 : 0;
      const sharedDecision = syncPolicyService.evaluateSharedWrite(state, { incomingUpdatedAt, incomingVersion:proposedVersion });
      if (sharedDecision.stale) {
        setSyncData(state);
        return {
          success:true,
          skipped:true,
          reason:sharedDecision.reason,
          updatedAt:state.updatedAt,
          sharedUpdatedAt:sharedDecision.currentUpdatedAt,
          sharedVersion:sharedDecision.currentVersion,
          shared:state.shared,
          syncPolicySummary:syncPolicyService.buildSyncPolicySummary(state, null)
        };
      }

      const sharedPatch = pickAllowedObject(nextShared, [
        'favorites', 'bookmarks', 'bookChanges', 'recents', 'recentChanges', 'userTags', 'novelUserTags', 'searchHistory',
        'progress', 'theme', 'viewerPrefs', 'lastOpenedNovelId', 'syncPolicy', 'controlLayout', 'controlLayoutMigration'
      ]);
      applySharedBookPatch(state,sharedPatch,mergeSharedState);
      state.version = 1;
      state.updatedAt = Date.now();
      const savedAt = markSharedSyncUpdatedAt(state, Math.max(state.updatedAt, incomingUpdatedAt || 0));
      const savedVersion = markSharedSyncVersion(state, proposedVersion || (sharedDecision.currentVersion + 1));
      const entry = {
        schemaVersion:1,
        op:'shared-state',
        sharedPatch,
        stateUpdatedAt:state.updatedAt,
        sharedUpdatedAt:savedAt,
        sharedVersion:savedVersion
      };
      try {
        await syncStateService.appendStateJournal(entry, () => setSyncData(state));
      } catch (error) {
        if (error && error.statusCode) throw error;
        const wrapped = createHttpError(503, 'state persistence failed');
        wrapped.code = 'STATE_MUTATION_JOURNAL_FAILED';
        wrapped.cause = error;
        throw wrapped;
      }
      return {
        success:true,
        persisted:true,
        persistence:'state-journal',
        updatedAt:state.updatedAt,
        sharedUpdatedAt:savedAt,
        sharedVersion:savedVersion,
        shared:state.shared,
        syncPolicySummary:syncPolicyService.buildSyncPolicySummary(state, null)
      };
    });
  }

  function saveProgressStateAsync(body) {
    return runDurableMutation(() => saveProgressState(body));
  }

  function saveProgressDeltaAsync(body, routeNovelId) {
    if (typeof syncStateService.appendProgressJournal !== 'function') {
      return runDurableMutation(() => saveProgressDelta(body, routeNovelId));
    }
    return enqueueProgressDeltaRequest(body, routeNovelId);
  }

  function saveDeviceStateAsync(req, nextDevice) {
    if (typeof syncStateService.appendStateJournal !== 'function') {
      return runDurableMutation(() => saveDeviceState(req, nextDevice));
    }
    return enqueueDurableOperation(async () => {
      const check = validateDeviceState(nextDevice);
      if (!check.ok) throw createHttpError(400, check.error);

      const raw = getSyncData();
      const rawDeviceId = (nextDevice && nextDevice.deviceId) || req.get('x-device-id') || '';
      const hintedDeviceId = (typeof syncPolicyService.safeDeviceId === 'function' && syncPolicyService.safeDeviceId(rawDeviceId)) || '';
      const state = normalizeUserState(raw, { currentDeviceId:hintedDeviceId });
      const deviceId = hintedDeviceId || getRequestedDeviceId(req, state) || 'default-device';
      const incomingUpdatedAt = parseClientTimestamp(nextDevice && nextDevice.updatedAt);
      const incomingVersion = parseSyncVersion(nextDevice && nextDevice.syncVersion);
      const deviceDecision = syncPolicyService.evaluateDeviceWrite(state, deviceId, { incomingUpdatedAt, incomingVersion });
      if (deviceDecision.stale) {
        setSyncData(state);
        return {
          success:true,
          skipped:true,
          reason:deviceDecision.reason,
          updatedAt:state.updatedAt,
          deviceUpdatedAt:deviceDecision.currentUpdatedAt,
          deviceVersion:deviceDecision.currentVersion,
          deviceId,
          device:state.deviceProfiles[deviceId] || createEmptyDeviceProfile(),
          deviceProfiles:state.deviceProfiles,
          syncPolicySummary:syncPolicyService.buildSyncPolicySummary(state, deviceId)
        };
      }

      state.deviceProfiles[deviceId] = mergeDeviceState(state.deviceProfiles[deviceId], nextDevice);
      syncPolicyService.registerDeviceSeen(state, deviceId, nextDevice, incomingUpdatedAt || Date.now());
      state.version = 1;
      state.updatedAt = Date.now();
      const savedAt = markDeviceSyncUpdatedAt(state, deviceId, Math.max(state.updatedAt, incomingUpdatedAt || 0));
      const savedVersion = markDeviceSyncVersion(state, deviceId, incomingVersion || (deviceDecision.currentVersion + 1));
      reconcileDeviceCollections(state, {
        currentDeviceId:deviceId,
        createDeviceProfile:(updatedAt) => normalizeDeviceProfile({ updatedAt })
      });
      const entry = {
        schemaVersion:1,
        op:'device-state',
        deviceId,
        deviceProfile:state.deviceProfiles[deviceId],
        syncPolicy:state.shared && state.shared.syncPolicy ? state.shared.syncPolicy : null,
        stateUpdatedAt:state.updatedAt,
        deviceUpdatedAt:savedAt,
        deviceVersion:savedVersion
      };
      try {
        await syncStateService.appendStateJournal(entry, () => setSyncData(state));
      } catch (error) {
        if (error && error.statusCode) throw error;
        const wrapped = createHttpError(503, 'state persistence failed');
        wrapped.code = 'STATE_MUTATION_JOURNAL_FAILED';
        wrapped.cause = error;
        throw wrapped;
      }
      return {
        success:true,
        persisted:true,
        persistence:'state-journal',
        updatedAt:state.updatedAt,
        deviceUpdatedAt:savedAt,
        deviceVersion:savedVersion,
        deviceId,
        device:state.deviceProfiles[deviceId],
        deviceProfiles:state.deviceProfiles,
        syncPolicySummary:syncPolicyService.buildSyncPolicySummary(state, deviceId)
      };
    });
  }

  function saveRecoveryImportState(req, input = {}) {
    const shared = Object.prototype.hasOwnProperty.call(input || {}, 'shared') ? input.shared : null;
    const device = Object.prototype.hasOwnProperty.call(input || {}, 'device') ? input.device : null;
    if (!shared && !device) throw createHttpError(400, 'recovery import state is empty');
    if (shared) {
      const check = validateSharedState(shared);
      if (!check.ok) throw createHttpError(400, check.error);
    }
    if (device) {
      const check = validateDeviceState(device);
      if (!check.ok) throw createHttpError(400, check.error);
    }

    const raw = getSyncData();
    const rawDeviceId = (device && device.deviceId) || req.get('x-device-id') || '';
    const hintedDeviceId = (typeof syncPolicyService.safeDeviceId === 'function' && syncPolicyService.safeDeviceId(rawDeviceId)) || '';
    const state = normalizeUserState(raw, { currentDeviceId:hintedDeviceId });
    const deviceId = hintedDeviceId || getRequestedDeviceId(req, state) || 'default-device';
    const now = Date.now();
    let sharedVersion = getSharedSyncVersion(state);
    let deviceVersion = getDeviceSyncVersion(state, deviceId);

    if (shared) {
      state.shared = mergeSharedState(state.shared, shared);
      sharedVersion = Math.max(1, sharedVersion + 1);
      markSharedSyncUpdatedAt(state, now);
      markSharedSyncVersion(state, sharedVersion);
    }
    if (device) {
      state.deviceProfiles[deviceId] = mergeDeviceState(state.deviceProfiles[deviceId], { ...device, deviceId });
      syncPolicyService.registerDeviceSeen(state, deviceId, state.deviceProfiles[deviceId], now);
      deviceVersion = Math.max(1, deviceVersion + 1);
      markDeviceSyncUpdatedAt(state, deviceId, now);
      markDeviceSyncVersion(state, deviceId, deviceVersion);
    }
    reconcileDeviceCollections(state, {
      currentDeviceId:deviceId,
      createDeviceProfile:(updatedAt) => normalizeDeviceProfile({ updatedAt })
    });
    state.version = 1;
    state.updatedAt = now;
    setSyncData(state);
    saveSyncData();
    return {
      success:true,
      recoveryImport:true,
      updatedAt:state.updatedAt,
      sharedUpdatedAt:getSharedSyncUpdatedAt(state),
      sharedVersion:getSharedSyncVersion(state),
      deviceUpdatedAt:getDeviceSyncUpdatedAt(state, deviceId),
      deviceVersion:getDeviceSyncVersion(state, deviceId),
      shared:state.shared,
      deviceId,
      device:getDeviceProfileForResponse(state, deviceId),
      deviceProfiles:state.deviceProfiles,
      syncPolicySummary:syncPolicyService.buildSyncPolicySummary(state, deviceId)
    };
  }

  async function cleanupReadDataAsync(body, resolveCatalog) {
    const { prepareReadDataCleanup, cleanupError } = require('./read-data-cleanup-service');
    return enqueueDurableOperation(async () => {
      const catalog = await resolveCatalog();
      const state = body?.checksOnly === true ? getSyncData() : normalizeUserState(getSyncData());
      const prepared = await prepareReadDataCleanup(state.shared, body, catalog);
      if (body.checksOnly === true) return prepared;
      const result = { success:true, catalogRevision:prepared.catalogRevision, previewToken:prepared.previewToken, counts:prepared.plan.counts, total:prepared.plan.total, backup:prepared.backup };
      if (body.apply !== true) return result;
      if (!body.previewToken || body.previewToken !== prepared.previewToken) throw cleanupError(409, '독서 데이터가 변경되었습니다. 자동 정리를 다시 실행해 주세요.');
      const previous = normalizeUserState(getSyncData());
      prepared.rules.applyReadDataCleanup(state.shared, prepared.plan);
      if (prepared.plan.total) {
        state.updatedAt = Date.now();
        markSharedSyncUpdatedAt(state, state.updatedAt);
        markSharedSyncVersion(state, getSharedSyncVersion(state) + 1);
        setSyncData(state);
        saveSyncData();
        try { await persistMutationResult({ success:true }); }
        catch (error) { setSyncData(previous); saveSyncData(); throw error; }
      }
      return { ...result, persisted:true, sharedVersion:getSharedSyncVersion(state), sharedUpdatedAt:getSharedSyncUpdatedAt(state) };
    });
  }

  function saveRecoveryImportStateAsync(req, input) {
    return runDurableMutation(() => saveRecoveryImportState(req, input));
  }

  function removeRegisteredDevices(req, targetId = null) {
    const currentId = syncPolicyService.safeDeviceId(req.get('x-device-id'));
    if (!currentId) throw createHttpError(400, 'current device id is required');
    const selectedId = targetId === null ? null : syncPolicyService.safeDeviceId(targetId);
    if (targetId !== null && !selectedId) throw createHttpError(400, 'invalid device id');
    if (selectedId === currentId) throw createHttpError(400, 'current device cannot be removed');
    const state = normalizeUserState(getSyncData());
    const policy = state.shared.syncPolicy;
    const ids = new Set([
      ...policy.devices.map(device => device.id),
      ...Object.keys(state.deviceProfiles || {}),
      ...Object.keys(state.syncMeta?.deviceUpdatedAt || {}),
      ...Object.keys(state.syncMeta?.deviceVersions || {})
    ]);
    const removed = Array.from(ids).filter(id => id !== currentId && (selectedId === null || id === selectedId));
    if (selectedId && !removed.length) throw createHttpError(404, 'device not found');
    removed.forEach(id => {
      delete state.deviceProfiles[id];
      delete state.syncMeta.deviceUpdatedAt[id];
      delete state.syncMeta.deviceVersions[id];
    });
    policy.devices = policy.devices.filter(device => !removed.includes(device.id));
    if (removed.includes(policy.preferredDeviceId)) policy.preferredDeviceId = null;
    state.updatedAt = Date.now();
    setSyncData(state);
    saveSyncData();
    return { success:true, removed, syncPolicySummary:syncPolicyService.buildSyncPolicySummary(state, currentId) };
  }

  function removeRegisteredDevicesAsync(req, targetId = null) {
    return runDurableMutation(() => removeRegisteredDevices(req, targetId));
  }

  function getLegacySyncState() {
    const state = normalizeUserState(getSyncData());
    setSyncData(state);
    return state.legacy || {};
  }

  return {
    getUserStateResponse,
    getUserStateBootstrapResponse,
    getUserStateProgressNovelResponse,
    saveSharedState,
    saveSharedStateAsync,
    saveProgressState,
    saveProgressStateAsync,
    saveProgressDelta,
    saveProgressDeltaAsync,
    saveDeviceState,
    saveDeviceStateAsync,
    saveRecoveryImportState,
    saveRecoveryImportStateAsync,
    cleanupReadDataAsync,
    removeRegisteredDevicesAsync,
    flushPendingJournalBatches,
    getMutationStatus,
    getLegacySyncState
  };
}

module.exports = {
  createStateWriteService,
  parseSyncVersion,
  parseClientTimestamp
};
