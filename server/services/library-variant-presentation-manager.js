'use strict';
const {createVariantFingerprintScheduler}=require('./library-variant-fingerprint-scheduler');
const { presentationItemAliases,titleTopologyTokens,mergeSortedPresentationItems,addTopologyComponentIds,updateTopologyTitleMembership,titleTopologyTokenParts,patchPresentationDisplayFields } = require('./library-variant-presentation-topology-utils');

const {
  buildLibraryVariantPresentation,
  variantCandidateBucketIsActive
} = require('./library-variant-service');
const { createLibraryVariantPresentationAsyncBuilder } = require('./library-variant-presentation-async-builder');
const { createLibraryVariantPresentationAsyncCoordinator, createLibraryVariantPresentationClosedError } = require('./library-variant-presentation-async-coordinator');

const { createVariantInheritanceScope } = require('./metadata-variant-inheritance-scope');

const LIBRARY_VARIANT_PRESENTATION_ENGINE_PASS = 'v820-library-variant-presentation-engine-pass';
const LIBRARY_VARIANT_INCREMENTAL_FINGERPRINT_PASS = 'v833-library-variant-incremental-fingerprint-pass';
const LIBRARY_VARIANT_ASYNC_COLD_BUILD_PASS = 'v848-library-variant-async-cold-build-pass';

function createLibraryVariantPresentationManager(options = {}) {
  const metadataService = options.metadataService || null;
  const libraryService = options.libraryService || null;
  const libraryContentFingerprintService = options.libraryContentFingerprintService || null;
  const libraryVariantPreferenceService = options.libraryVariantPreferenceService || null;
  const enrichNovel = typeof options.enrichNovel === 'function' ? options.enrichNovel : (novel => novel);
  const getMetadataRevision = typeof options.getMetadataRevision === 'function' ? options.getMetadataRevision : (() => 0);
  const LIBRARY_FINGERPRINT_ENTRY_DELAY_MS = Math.max(1000, Math.min(120000, Number(options.libraryFingerprintEntryDelayMs) || 15000));
  const LIBRARY_VARIANT_INCREMENTAL_METADATA_PASS = String(options.incrementalMetadataPass || 'v814-library-variant-incremental-metadata-pass');
  const LIBRARY_VARIANT_LOCAL_REGROUP_PASS = String(options.localRegroupPass || 'v817-library-variant-local-regroup-pass');
  let variantPresentationCache = new WeakMap();
  let closed = false;
  const inheritanceScope = createVariantInheritanceScope();
  const fingerprintScheduler=createVariantFingerprintScheduler(libraryContentFingerprintService, LIBRARY_FINGERPRINT_ENTRY_DELAY_MS);
  const scheduleVariantFingerprintWork=fingerprintScheduler.schedule;

  const asyncBuilder = createLibraryVariantPresentationAsyncBuilder({
    enrichNovel,
    libraryContentFingerprintService,
    libraryVariantPreferenceService,
    variantWorkerPool:options.variantWorkerPool,
    variantWorkerCount:options.variantWorkerCount,
    variantWorkerMaxPending:options.variantWorkerMaxPending,
    variantWorkerIdleTtlMs:options.variantWorkerIdleTtlMs,
    variantSnapshotCachePath:options.variantSnapshotCachePath,
    variantSnapshotCacheEnabled:options.variantSnapshotCacheEnabled,
    variantSnapshotCompressionLevel:options.variantSnapshotCompressionLevel,
    variantSnapshotWriteDelayMs:options.variantSnapshotWriteDelayMs,
    libraryService,
    logger:options.logger
  });

  function metadataPresentationChangesSince(revision) {
    if (!metadataService || typeof metadataService.getPresentationChangesSince !== 'function') return null;
    try { return metadataService.getPresentationChangesSince(revision); }
    catch { return null; }
  }

  function fingerprintPresentationChangesSince(revision) {
    if (!libraryContentFingerprintService || typeof libraryContentFingerprintService.getChangesSince !== 'function') return null;
    try { return libraryContentFingerprintService.getChangesSince(revision); }
    catch { return null; }
  }

  function rawNovelForPresentationId(filtered, novelId) {
    const id = String(novelId || '');
    if (!id) return null;
    if (libraryService && typeof libraryService.getNovelByIdCached === 'function') {
      try {
        const indexed = libraryService.getNovelByIdCached(id);
        if (indexed) return indexed;
      } catch {}
    }
    return (Array.isArray(filtered) ? filtered : []).find(novel => String(novel && novel.id || '') === id) || null;
  }

  function resolveChangedPresentationIds(filtered, value, topology, changes) {
    const ids = new Set();
    for (const change of Array.isArray(changes) ? changes : []) {
      for (const aliasValue of Array.isArray(change && change.novelIds) ? change.novelIds : []) {
        const alias = String(aliasValue || '');
        if (!alias) continue;
        const directVisible = !!(topology && topology.componentById instanceof Map && topology.componentById.has(alias))
          || (value.byAlias instanceof Map && value.byAlias.has(alias) && !!rawNovelForPresentationId(filtered, alias));
        if (directVisible) { ids.add(alias); continue; }
        const item = value.byAlias instanceof Map ? value.byAlias.get(alias) : null;
        if (!item) continue;
        for (const memberId of presentationItemAliases(item)) {
          if (rawNovelForPresentationId(filtered, memberId)) ids.add(memberId);
        }
      }
    }
    return ids;
  }

  function tryLocalMetadataRegroup(filtered, cached, changes) {
    const value = cached && cached.value;
    const topology = cached && cached.topology;
    if (!value || !(value.byAlias instanceof Map) || !Array.isArray(value.items)) return false;
    if (!topology || !(topology.componentById instanceof Map) || !(topology.titleBuckets instanceof Map)
      || !(topology.titleKeysById instanceof Map) || !(topology.inactiveExactTitleKeys instanceof Set)
      || !(topology.inactiveCoarseKeys instanceof Set)) return false;

    const changedIds = resolveChangedPresentationIds(filtered, value, topology, changes);
    if (!changedIds.size) return true;
    const plans = new Map();
    const affectedIds = new Set();
    const visitedComponents = new Set();
    for (const id of changedIds) {
      const raw = rawNovelForPresentationId(filtered, id);
      if (!raw) return false;
      addTopologyComponentIds(topology, id, affectedIds, visitedComponents);
      const topologyMember = topology.componentById.has(id);
      const oldTokens = topologyMember ? (topology.titleKeysById.get(id) || []) : [];
      const enriched = enrichNovel(raw);
      const newTokens = topologyMember ? titleTopologyTokens(enriched) : [];
      plans.set(id, { raw, enriched, topologyMember, oldTokens:[...oldTokens], newTokens });
    }

    const bucketDeltas = new Map();
    for (const [id, plan] of plans) {
      if (!plan.topologyMember) continue;
      const oldSet = new Set(plan.oldTokens);
      const newSet = new Set(plan.newTokens);
      for (const token of new Set([...oldSet, ...newSet])) {
        const current = bucketDeltas.get(token) || { delta:0, changedIds:new Set() };
        current.delta += Number(newSet.has(token)) - Number(oldSet.has(token));
        current.changedIds.add(id);
        bucketDeltas.set(token, current);
      }
    }

    const nextInactiveExact = new Set(topology.inactiveExactTitleKeys);
    const nextInactiveCoarse = new Set(topology.inactiveCoarseKeys);
    for (const [token, info] of bucketDeltas) {
      const { kind, key } = titleTopologyTokenParts(token);
      const bucket = Array.isArray(topology.titleBuckets.get(token)) ? topology.titleBuckets.get(token) : [];
      const oldCount = bucket.length;
      const newCount = Math.max(0, oldCount + Number(info.delta || 0));
      const activeBefore = variantCandidateBucketIsActive(kind, key, oldCount);
      const activeAfter = variantCandidateBucketIsActive(kind, key, newCount);
      if (activeBefore || activeAfter) {
        for (const bucketId of bucket) addTopologyComponentIds(topology, bucketId, affectedIds, visitedComponents);
        for (const changedId of info.changedIds) addTopologyComponentIds(topology, changedId, affectedIds, visitedComponents);
      }
      if (kind === 'exact' && key.startsWith('title:')) {
        if (newCount > 128) nextInactiveExact.add(key);
        else nextInactiveExact.delete(key);
      } else if (kind === 'coarse') {
        if (newCount > 64) nextInactiveCoarse.add(key);
        else nextInactiveCoarse.delete(key);
      }
    }

    const rawMembers = [];
    for (const id of affectedIds) {
      const raw = plans.get(id)?.raw || rawNovelForPresentationId(filtered, id);
      if (!raw) return false;
      rawMembers.push(raw);
    }
    if (!rawMembers.length) return true;
    const enrichedMembers = rawMembers.map(novel => plans.get(String(novel && novel.id || ''))?.enriched || enrichNovel(novel));
    const localTopology = {};
    const rebuilt = buildLibraryVariantPresentation(enrichedMembers, {
      fingerprintService:libraryContentFingerprintService,
      preferenceService:libraryVariantPreferenceService,
      queueFingerprintWork:false,
      incrementalTopologyOut:localTopology,
      inactiveExactTitleKeys:nextInactiveExact,
      inactiveCoarseKeys:nextInactiveCoarse
    });
    if (!rebuilt || !Array.isArray(rebuilt.items) || !(rebuilt.byAlias instanceof Map)) return false;

    const oldItems = new Set();
    for (const id of affectedIds) {
      const item = value.byAlias.get(String(id || ''));
      if (item) oldItems.add(item);
    }
    if (!oldItems.size) return false;
    const remainingItems = value.items.filter(item => !oldItems.has(item));
    const collator = new Intl.Collator('ko', { numeric:true, sensitivity:'base' });
    value.items = mergeSortedPresentationItems(remainingItems, rebuilt.items, collator);

    for (const item of oldItems) {
      for (const alias of presentationItemAliases(item)) {
        if (value.byAlias.get(alias) === item) value.byAlias.delete(alias);
      }
      if (value.byId instanceof Map) value.byId.delete(String(item && item.id || ''));
    }
    for (const item of rebuilt.items) {
      for (const alias of presentationItemAliases(item)) value.byAlias.set(alias, item);
      if (value.byId instanceof Map && item && item.id) value.byId.set(String(item.id), item);
    }

    if (Array.isArray(value.reviewGroups)) {
      value.reviewGroups = value.reviewGroups.filter(group => !(Array.isArray(group && group.members)
        && group.members.some(member => affectedIds.has(String(member && member.id || '')))));
      value.reviewGroups.push(...(Array.isArray(rebuilt.reviewGroups) ? rebuilt.reviewGroups : []));
    }

    for (const [id, plan] of plans) {
      if (plan.topologyMember) updateTopologyTitleMembership(topology, id, plan.oldTokens, plan.newTokens);
    }
    for (const id of affectedIds) topology.componentById.delete(String(id || ''));
    if (localTopology.componentById instanceof Map) {
      for (const [id, members] of localTopology.componentById) topology.componentById.set(String(id), members);
    }
    topology.inactiveExactTitleKeys = nextInactiveExact;
    topology.inactiveCoarseKeys = nextInactiveCoarse;

    // The replaced cards are disjoint from the retained cards. Update the
    // aggregate from those two sets instead of scanning the whole catalog.
    const removedHidden = [...oldItems].reduce((sum, item) => sum + Math.max(0, Number(item.hiddenVariantCount) || 0), 0);
    value.hiddenVariantCount = Math.max(0, value.hiddenVariantCount - removedHidden + rebuilt.hiddenVariantCount);
    value.incrementalMetadataRegroupPass = LIBRARY_VARIANT_LOCAL_REGROUP_PASS;
    value.incrementalMetadataRegroupNovelCount = changedIds.size;
    value.incrementalMetadataRegroupAffectedCount = affectedIds.size;
    return true;
  }

  function tryIncrementalFingerprintPresentationRefresh(filtered, cached, fingerprintRevision) {
    if (!cached || !cached.value || cached.fingerprintRevision === fingerprintRevision) return false;
    const delta = fingerprintPresentationChangesSince(cached.fingerprintRevision);
    if (!delta || delta.complete !== true || Math.max(0, Number(delta.toRevision) || 0) !== fingerprintRevision) return false;
    const changes = Array.isArray(delta.changes) ? delta.changes : [];
    if (!changes.length) {
      cached.fingerprintRevision = fingerprintRevision;
      cached.value.fingerprintRevision = fingerprintRevision;
      cached.value.incrementalFingerprintPass = LIBRARY_VARIANT_INCREMENTAL_FINGERPRINT_PASS;
      return true;
    }
    const localChanges = changes.map(change => ({
      novelIds:[String(change && change.novelId || '')].filter(Boolean),
      groupingSensitive:true,
      groupLocal:true
    })).filter(change => change.novelIds.length);
    if (!localChanges.length) return false;
    if (!tryLocalMetadataRegroup(filtered, cached, localChanges)) return false;
    cached.fingerprintRevision = fingerprintRevision;
    cached.value.fingerprintRevision = fingerprintRevision;
    cached.value.incrementalFingerprintPass = LIBRARY_VARIANT_INCREMENTAL_FINGERPRINT_PASS;
    cached.value.incrementalFingerprintChanges = changes.length;
    return true;
  }

  function tryIncrementalMetadataPresentationRefresh(filtered, cached, metadataRevision) {
    if (!cached || !cached.value || cached.metadataRevision === metadataRevision) return false;
    const delta = metadataPresentationChangesSince(cached.metadataRevision);
    if (!delta || delta.complete !== true || Math.max(0, Number(delta.toRevision) || 0) !== metadataRevision) return false;
    const changes = Array.isArray(delta.changes) ? delta.changes : [];
    if (!changes.length) {
      cached.metadataRevision = metadataRevision;
      cached.value.metadataRevision = metadataRevision;
      cached.value.incrementalMetadataPass = LIBRARY_VARIANT_INCREMENTAL_METADATA_PASS;
      return true;
    }
    const value = cached.value;
    if (!(value.byAlias instanceof Map) || !Array.isArray(value.items)) return false;

    const localChanges = changes.filter(change => change && (change.groupingSensitive || change.groupLocal));
    if (localChanges.length && !tryLocalMetadataRegroup(filtered, cached, localChanges)) return false;

    const displayChangesByItem = new Map();
    for (const change of changes) {
      if (!change || change.groupingSensitive || change.groupLocal) continue;
      const fields = Array.isArray(change.changedFields) ? change.changedFields : [];
      for (const aliasValue of Array.isArray(change.novelIds) ? change.novelIds : []) {
        const alias = String(aliasValue || '');
        const item = value.byAlias.get(alias);
        if (!item || String(item.id || '') !== alias) continue;
        const current = displayChangesByItem.get(item) || new Set();
        for (const field of fields) current.add(String(field));
        displayChangesByItem.set(item, current);
      }
    }

    for (const [item, fieldSet] of displayChangesByItem) {
      const raw = rawNovelForPresentationId(filtered, String(item && item.id || ''));
      if (raw) patchPresentationDisplayFields(item, raw, Array.from(fieldSet), enrichNovel);
    }
    // Display-only changes do not affect group membership or hidden counts.
    cached.metadataRevision = metadataRevision;
    value.metadataRevision = metadataRevision;
    value.incrementalMetadataPass = LIBRARY_VARIANT_INCREMENTAL_METADATA_PASS;
    value.incrementalMetadataChanges = changes.length;
    return true;
  }

  function currentRevisionBundle() {
    return {
      metadataRevision:getMetadataRevision(),
      fingerprintRevision:libraryContentFingerprintService && typeof libraryContentFingerprintService.getRevision === 'function'
        ? libraryContentFingerprintService.getRevision()
        : 0,
      preferenceRevision:libraryVariantPreferenceService && typeof libraryVariantPreferenceService.getRevision === 'function'
        ? libraryVariantPreferenceService.getRevision()
        : 0
    };
  }

  function tryReusableVariantPresentation(filtered, revisions = currentRevisionBundle()) {
    if (!Array.isArray(filtered)) return null;
    const cached = variantPresentationCache.get(filtered);
    if (!cached) return null;
    if (cached.preferenceRevision !== revisions.preferenceRevision) return null;
    const fingerprintReady = cached.fingerprintRevision === revisions.fingerprintRevision
      || tryIncrementalFingerprintPresentationRefresh(filtered, cached, revisions.fingerprintRevision);
    if (!fingerprintReady) return null;
    if (cached.metadataRevision === revisions.metadataRevision) return cached.value;
    return tryIncrementalMetadataPresentationRefresh(filtered, cached, revisions.metadataRevision) ? cached.value : null;
  }

  function getCachedVariantPresentation(filtered) {
    if (closed) return null;
    if (!Array.isArray(filtered)) return null;
    const cached = variantPresentationCache.get(filtered);
    if (!cached || !cached.value) return null;
    const revisions = currentRevisionBundle();
    if (cached.metadataRevision !== revisions.metadataRevision) return null;
    if (cached.fingerprintRevision !== revisions.fingerprintRevision) return null;
    if (cached.preferenceRevision !== revisions.preferenceRevision) return null;
    return cached.value;
  }

  function finalizeVariantPresentation(filtered, enriched, value, topology, revisions, extra = {}) {
    if (closed) throw createLibraryVariantPresentationClosedError();
    value.metadataRevision = revisions.metadataRevision;
    value.fingerprintRevision = revisions.fingerprintRevision;
    value.preferenceRevision = revisions.preferenceRevision;
    value.byId = new Map((Array.isArray(value.items) ? value.items : []).map(novel => [String(novel && novel.id || ''), novel]).filter(entry => entry[0]));
    if (extra.asyncColdBuild === true) value.asyncColdBuildPass = LIBRARY_VARIANT_ASYNC_COLD_BUILD_PASS;
    if (extra.cache !== false) {
      variantPresentationCache.set(filtered, {
        metadataRevision:revisions.metadataRevision,
        fingerprintRevision:revisions.fingerprintRevision,
        preferenceRevision:revisions.preferenceRevision,
        value,
        topology
      });
      scheduleVariantFingerprintWork(filtered, enriched);
    }
    return value;
  }

  function buildVariantPresentationSync(filtered, revisions = currentRevisionBundle()) {
    const enriched = filtered.map(enrichNovel);
    const topology = {};
    const value = buildLibraryVariantPresentation(enriched, {
      fingerprintService:libraryContentFingerprintService,
      preferenceService:libraryVariantPreferenceService,
      queueFingerprintWork:false,
      incrementalTopologyOut:topology
    });
    return finalizeVariantPresentation(filtered, enriched, value, topology, revisions);
  }

  function getVariantPresentation(filtered) {
    if (closed) throw createLibraryVariantPresentationClosedError();
    if (!Array.isArray(filtered)) return buildLibraryVariantPresentation([], { queueFingerprintWork:false });
    const revisions = currentRevisionBundle();
    return tryReusableVariantPresentation(filtered, revisions) || buildVariantPresentationSync(filtered, revisions);
  }

  const asyncCoordinator = createLibraryVariantPresentationAsyncCoordinator({
    asyncBuilder,
    getCurrentRevisions:currentRevisionBundle,
    tryReusable:tryReusableVariantPresentation,
    prepare:metadataService && typeof metadataService.inheritVariantMetadataDurably === 'function'
      ? (filtered, value) => {
        const scope = inheritanceScope(filtered, value);
        return metadataService.inheritVariantMetadataDurably(scope.novels, { items:scope.items });
      }
      : null,
    finalize:(filtered, enriched, value, topology, revisions, opts={}) => finalizeVariantPresentation(filtered, enriched, value, topology, revisions, { asyncColdBuild:true, cache:opts.cache !== false }),
    empty:() => buildLibraryVariantPresentation([], { queueFingerprintWork:false }),
    pass:LIBRARY_VARIANT_ASYNC_COLD_BUILD_PASS
  });

  const getVariantPresentationAsync = asyncCoordinator.get;
  const getVariantWorkerStatus = asyncCoordinator.getStatus;
  let warmHandle = null, warmPromise = null;
  const warmStatus = { phase:'idle', completed:0, failed:0, lastError:'', lastSnapshotId:'', cardCount:0 };
  function prepareLibraryPresentation() {
    if (closed) return Promise.reject(new Error('library card preparation is closed'));
    if (warmPromise) return warmPromise;
    warmStatus.phase = 'preparing'; warmStatus.lastError = '';
    const task = (async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const source = await libraryService.getLibraryCachedAsync();
        const value = await getVariantPresentationAsync(source);
        if (closed) throw new Error('library card preparation is closed');
        if (source !== libraryService.getLibraryCached()) continue;
        warmStatus.phase = 'saving';
        if (typeof libraryService.flushDurableCatalogCache === 'function') {
          const saved = await libraryService.flushDurableCatalogCache();
          const catalog = libraryService.getCacheStatus?.()?.libraryCache;
          if (saved === false && catalog?.catalogCachePath && catalog?.durableCatalogLastError)
            throw new Error(catalog.durableCatalogLastError);
        }
        if (closed) throw createLibraryVariantPresentationClosedError();
        await asyncCoordinator.flushSnapshot();
        if (closed) throw createLibraryVariantPresentationClosedError();
        const current = currentRevisionBundle();
        if (source !== libraryService.getLibraryCached()
          || value.metadataRevision !== current.metadataRevision
          || value.fingerprintRevision !== current.fingerprintRevision
          || value.preferenceRevision !== current.preferenceRevision) continue;
        warmStatus.lastSnapshotId = String(libraryService.getCacheStatus?.()?.libraryCache?.catalogSnapshotId || '');
        warmStatus.cardCount = value.items.length; warmStatus.completed++; warmStatus.phase = 'ready';
        return { count:source.length, cardCount:value.items.length, catalogSnapshotId:warmStatus.lastSnapshotId };
      }
      throw Object.assign(new Error('library changed during card preparation'), { code:'LIBRARY_VARIANT_PRESENTATION_STALE' });
    })().catch(error => { warmStatus.failed++; warmStatus.phase = 'failed'; warmStatus.lastError = String(error?.message || error); throw error; })
      .finally(() => { if (warmPromise === task) warmPromise = null; });
    warmPromise = task;
    return task;
  }
  function scheduleWarm() {
    if (closed || warmHandle) return;
    warmHandle = setImmediate(() => {
      warmHandle = null;
      void prepareLibraryPresentation().catch(error => { if (!closed) (options.logger || console).warn?.('library card preparation failed:', error?.message || error); });
    });
    warmHandle.unref?.();
  }
  const unsubscribe = typeof libraryService?.subscribeLibrarySnapshot === 'function'
    ? libraryService.subscribeLibrarySnapshot(scheduleWarm) : null;
  if (unsubscribe && typeof libraryService.getLibraryCachedAsync === 'function') scheduleWarm();
  async function close() {
    if (closed) { await asyncCoordinator.close(); return; }
    fingerprintScheduler.close();
    variantPresentationCache = new WeakMap();
    closed = true; if (warmHandle) clearImmediate(warmHandle); warmHandle = null; unsubscribe?.();
    await asyncCoordinator.close();
  }



  return {
    getVariantPresentation,
    getVariantPresentationAsync,
    getCachedVariantPresentation,
    getVariantWorkerStatus,
    prepareLibraryPresentation,
    getPreparationStatus:() => ({ ...warmStatus, pending:!!warmPromise }),
    close
  };
}

module.exports = {
  LIBRARY_VARIANT_PRESENTATION_ENGINE_PASS,
  LIBRARY_VARIANT_INCREMENTAL_FINGERPRINT_PASS,
  LIBRARY_VARIANT_ASYNC_COLD_BUILD_PASS,
  createLibraryVariantPresentationManager
};
