'use strict';

const { variantSourceForNovel } = require('./library-variant-service');

const LIBRARY_VARIANT_WORKER_COMPACT_PAYLOAD_PASS = 'v849-library-variant-worker-compact-payload-pass';

function text(value) { return value == null ? '' : String(value); }

function projectNovelForVariantWorker(novel = {}) {
  const description = novel.description || novel.synopsis || '';
  return {
    id:text(novel.id),
    title:text(novel.title),
    singlePath:novel.singlePath == null ? null : text(novel.singlePath),
    categoryPath:text(novel.categoryPath),
    isMultiFile:!!novel.isMultiFile,
    variantSource:novel.isMultiFile ? variantSourceForNovel(novel) : null,
    fileName:text(novel.fileName),
    author:text(novel.author),
    description:text(description),
    coverUrl:text(novel.coverUrl),
    fileBytes:Math.max(0, Number(novel.fileBytes) || 0),
    fileMtimeMs:Math.max(0, Number(novel.fileMtimeMs) || 0),
    metadata:!!novel.metadata
  };
}

function projectFingerprintForVariantWorker(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    bytes:Math.max(0, Number(raw.bytes) || 0),
    mtimeMs:Math.max(0, Number(raw.mtimeMs) || 0),
    prefixHash:text(raw.prefixHash),
    prefixSketch:text(raw.prefixSketch),
    middleHash:text(raw.middleHash),
    middleSketch:text(raw.middleSketch),
    replacementRatio:Math.max(0, Number(raw.replacementRatio) || 0)
  };
}

function projectPreferenceSnapshotForVariantWorker(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  return {
    representatives:source.representatives && typeof source.representatives === 'object' ? source.representatives : {},
    exclusions:source.exclusions && typeof source.exclusions === 'object' ? source.exclusions : {},
    manualGroups:source.manualGroups && typeof source.manualGroups === 'object' ? source.manualGroups : {}
  };
}

function stripWorkerItemSourceFields(item) {
  if (!item || typeof item !== 'object') return item;
  const out = { ...item };
  for (const key of [
    'variantSource','singlePath','categoryPath','isMultiFile','fileName','description','synopsis','coverUrl',
    'fileBytes','fileMtimeMs','metadata','category','episodes','genres','tags','publicationStatus',
    'publicationYear','sourceLanguage','cover','contentFingerprint'
  ]) delete out[key];
  return out;
}

function dehydrateVariantWorkerPresentation(value) {
  if (!value || typeof value !== 'object') return value;
  const out = { ...value };
  out.items = (Array.isArray(value.items) ? value.items : []).map(stripWorkerItemSourceFields);
  // byAlias duplicates references to every item and is cheap to rebuild on the
  // main thread after the compact worker result is hydrated with the canonical
  // enriched novel objects.
  delete out.byAlias;
  delete out.byId;
  return out;
}


function dehydrateVariantWorkerTopology(topology) {
  if (!topology || typeof topology !== 'object') return topology;
  const components = [];
  const seenComponents = new Set();
  if (topology.componentById instanceof Map) {
    for (const members of topology.componentById.values()) {
      if (!Array.isArray(members) || seenComponents.has(members)) continue;
      seenComponents.add(members);
      components.push(members);
    }
  }
  return {
    pass:topology.pass,
    components,
    titleBuckets:topology.titleBuckets instanceof Map ? [...topology.titleBuckets.entries()] : [],
    inactiveExactTitleKeys:topology.inactiveExactTitleKeys instanceof Set ? [...topology.inactiveExactTitleKeys] : [],
    inactiveCoarseKeys:topology.inactiveCoarseKeys instanceof Set ? [...topology.inactiveCoarseKeys] : []
  };
}

function hydrateVariantWorkerTopology(raw) {
  if (!raw || typeof raw !== 'object') return raw;
  const componentById = new Map();
  for (const rawMembers of Array.isArray(raw.components) ? raw.components : []) {
    const members = Object.freeze((Array.isArray(rawMembers) ? rawMembers : []).map(text).filter(Boolean));
    for (const id of members) componentById.set(id, members);
  }
  const titleBuckets = new Map();
  const titleKeysById = new Map();
  for (const entry of Array.isArray(raw.titleBuckets) ? raw.titleBuckets : []) {
    if (!Array.isArray(entry) || entry.length < 2) continue;
    const token = text(entry[0]);
    if (!token) continue;
    const ids = (Array.isArray(entry[1]) ? entry[1] : []).map(text).filter(Boolean);
    titleBuckets.set(token, ids);
    for (const id of ids) {
      const keys = titleKeysById.get(id) || [];
      keys.push(token);
      titleKeysById.set(id, keys);
    }
  }
  return {
    pass:raw.pass,
    componentById,
    titleBuckets,
    titleKeysById,
    inactiveExactTitleKeys:new Set((Array.isArray(raw.inactiveExactTitleKeys) ? raw.inactiveExactTitleKeys : []).map(text).filter(Boolean)),
    inactiveCoarseKeys:new Set((Array.isArray(raw.inactiveCoarseKeys) ? raw.inactiveCoarseKeys : []).map(text).filter(Boolean))
  };
}

function hydrateVariantWorkerPresentation(value, enriched = []) {
  if (!value || typeof value !== 'object') return value;
  const originals = new Map((Array.isArray(enriched) ? enriched : [])
    .map(novel => [text(novel && novel.id), novel])
    .filter(entry => entry[0]));
  const items = (Array.isArray(value.items) ? value.items : []).map(plan => {
    const original = originals.get(text(plan && plan.id));
    return original ? { ...original, ...plan } : plan;
  });
  const byAlias = new Map();
  for (const item of items) {
    const aliases = Array.isArray(item && item.progressAliases) ? item.progressAliases : [item && item.id];
    for (const alias of aliases) if (alias) byAlias.set(text(alias), item);
  }
  return {
    ...value,
    items,
    byAlias,
    compactWorkerPayloadPass:LIBRARY_VARIANT_WORKER_COMPACT_PAYLOAD_PASS
  };
}

module.exports = {
  LIBRARY_VARIANT_WORKER_COMPACT_PAYLOAD_PASS,
  projectNovelForVariantWorker,
  projectFingerprintForVariantWorker,
  projectPreferenceSnapshotForVariantWorker,
  dehydrateVariantWorkerPresentation,
  hydrateVariantWorkerPresentation,
  dehydrateVariantWorkerTopology,
  hydrateVariantWorkerTopology
};
