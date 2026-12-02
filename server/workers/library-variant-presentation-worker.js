'use strict';

const { parentPort,workerData } = require('worker_threads');
if(workerData?.illustratedPresets)require('../services/illustrated-presets').setWorkerPresets(workerData.illustratedPresets);
const { buildLibraryVariantPresentation } = require('../services/library-variant-service');
const { dehydrateVariantWorkerPresentation, dehydrateVariantWorkerTopology } = require('../services/library-variant-worker-payload');

const { unpackVariantFingerprints } = require('../services/library-variant-fingerprint-transfer');

const LIBRARY_VARIANT_PRESENTATION_WORKER_PASS = 'v848-library-variant-presentation-worker-pass';

function pairKey(leftId, rightId) {
  const left = String(leftId || '');
  const right = String(rightId || '');
  if (!left || !right || left === right) return '';
  return left < right ? `${left}\0${right}` : `${right}\0${left}`;
}

function createPreferenceAdapter(snapshot = {}) {
  const representatives = snapshot.representatives && typeof snapshot.representatives === 'object' ? snapshot.representatives : {};
  const exclusions = snapshot.exclusions && typeof snapshot.exclusions === 'object' ? snapshot.exclusions : {};
  const manualGroups = snapshot.manualGroups && typeof snapshot.manualGroups === 'object' ? snapshot.manualGroups : {};
  const manualByNovel = new Map();
  for (const [groupId, rawMembers] of Object.entries(manualGroups)) {
    const memberIds = [...new Set((Array.isArray(rawMembers) ? rawMembers : []).map(value => String(value || '')).filter(Boolean))];
    if (memberIds.length < 2) continue;
    const group = { groupId:String(groupId || ''), memberIds };
    for (const novelId of memberIds) manualByNovel.set(novelId, group);
  }
  return {
    list:() => ({ representatives, exclusions, manualGroups }),
    getRepresentative:key => String(representatives[String(key || '')] || ''),
    isExcluded:(leftId, rightId) => !!exclusions[pairKey(leftId, rightId)],
    getManualGroupForNovel:novelId => {
      const group = manualByNovel.get(String(novelId || ''));
      return group ? { groupId:group.groupId, memberIds:[...group.memberIds] } : null;
    },
    isIncluded:(leftId, rightId) => {
      const left = manualByNovel.get(String(leftId || ''));
      return !!(left && left.memberIds.includes(String(rightId || '')));
    }
  };
}

function normalizeError(error) {
  return {
    name:String(error && error.name || 'Error'),
    message:String(error && error.message || error || 'variant presentation worker failed'),
    code:String(error && error.code || ''),
    stack:String(error && error.stack || '')
  };
}

parentPort.on('message', (message) => {
  const id = Number(message && message.id) || 0;
  const payload = message && message.payload || {};
  try {
    const source = Array.isArray(payload.library) ? payload.library : [];
    const fingerprints = payload.packedFingerprints ? unpackVariantFingerprints(payload.packedFingerprints, source.length)
      : Array.isArray(payload.fingerprints) ? payload.fingerprints : [];
    const fingerprintByNovelId = new Map();
    const fingerprintByPath = new Map();
    for (let index = 0; index < source.length; index += 1) {
      const novel = source[index];
      const fingerprint = fingerprints[index] || null;
      if (!fingerprint || !novel) continue;
      const id = String(novel.id || '');
      const singlePath = String(novel.singlePath || '');
      if (id) fingerprintByNovelId.set(id, fingerprint);
      if (singlePath) fingerprintByPath.set(singlePath, fingerprint);
    }
    const fingerprintService = {
      getCached:novel => fingerprintByNovelId.get(String(novel && novel.id || ''))
        || fingerprintByPath.get(String(novel && novel.singlePath || ''))
        || null
    };
    const topology = {};
    const value = buildLibraryVariantPresentation(source, {
      fingerprintService,
      preferenceService:createPreferenceAdapter(payload.preferenceSnapshot || {}),
      queueFingerprintWork:false,
      incrementalTopologyOut:topology
    });
    parentPort.postMessage({ id, ok:true, result:{ pass:LIBRARY_VARIANT_PRESENTATION_WORKER_PASS, value:dehydrateVariantWorkerPresentation(value), topology:dehydrateVariantWorkerTopology(topology) } });
  } catch (error) {
    parentPort.postMessage({ id, ok:false, error:normalizeError(error) });
  }
});
