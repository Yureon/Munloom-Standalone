export const CROSS_DEVICE_PROGRESS_FRESHNESS_PASS = 'v861-cross-device-progress-freshness-pass';

function plainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function timestamp(value) {
  return Math.max(0, Number(value?.ts ?? value?.sourceSavedAt) || 0);
}

export function newerProgressSnapshot(remoteValue, localValue) {
  if (remoteValue == null) return localValue;
  if (localValue == null) return remoteValue;
  if(localValue.progressMutationId&&localValue.progressMutationId===remoteValue.progressMutationId){
    if(remoteValue.serverProgressVersion)return remoteValue;
    if(localValue.serverProgressVersion)return localValue;
  }
  const localPending=Number.isSafeInteger(localValue.progressBaseVersion),remotePending=Number.isSafeInteger(remoteValue.progressBaseVersion);
  if(localPending!==remotePending)return localPending?localValue:remoteValue;
  if(localValue.serverProgressVersion&&remoteValue.serverProgressVersion){
    return remoteValue.serverProgressVersion>=localValue.serverProgressVersion?remoteValue:localValue;
  }
  return timestamp(remoteValue) >= timestamp(localValue) ? remoteValue : localValue;
}

function positionKeysForSnapshot(snapshot) {
  if (!snapshot?.novelId) return [];
  const novelId = String(snapshot.novelId);
  const episodeId = snapshot.episodeId || 'single';
  const baseKey = `pos-${novelId}-${episodeId}`;
  const keys = [baseKey];
  if (Number.isFinite(Number(snapshot.chunk))) keys.push(`${baseKey}-${Math.max(1, Math.floor(Number(snapshot.chunk)))}`);
  return keys;
}

function buildPositionEvidence(progress = {}) {
  const evidence = new Map();
  const record = (snapshot) => {
    const ts = timestamp(snapshot);
    if (!snapshot?.novelId) return;
    for (const key of positionKeysForSnapshot(snapshot)){
      const previous=evidence.get(key);
      evidence.set(key,{ts:Math.max(ts,previous?.ts||0),snapshot:newerProgressSnapshot(snapshot,previous?.snapshot)});
    }
  };
  record(progress.lastRead);
  for (const snapshot of Object.values(plainObject(progress.byNovel) ? progress.byNovel : {})) record(snapshot);
  for (const snapshot of Object.values(plainObject(progress.readMeta) ? progress.readMeta : {})) record(snapshot);
  for (const [key, value] of Object.entries(plainObject(progress.positions) ? progress.positions : {})) {
    if (plainObject(value) && Number(value.ts) > 0){
      const previous=evidence.get(key);
      evidence.set(key,{ts:Math.max(Number(value.ts),previous?.ts||0),snapshot:previous?.snapshot});
    }
  }
  return evidence;
}

function mergeSnapshotRecord(localRecord, remoteRecord) {
  const local = plainObject(localRecord) ? localRecord : {};
  const remote = plainObject(remoteRecord) ? remoteRecord : {};
  const out = { ...local };
  for (const [key, value] of Object.entries(remote)) out[key] = newerProgressSnapshot(value, out[key]);
  return out;
}

function mergePositions(localProgress, remoteProgress) {
  const localPositions = plainObject(localProgress?.positions) ? localProgress.positions : {};
  const remotePositions = plainObject(remoteProgress?.positions) ? remoteProgress.positions : {};
  const localEvidence = buildPositionEvidence(localProgress);
  const remoteEvidence = buildPositionEvidence(remoteProgress);
  const out = {};
  const keys = new Set([...Object.keys(localPositions), ...Object.keys(remotePositions)]);
  for (const key of keys) {
    const hasLocal = Object.prototype.hasOwnProperty.call(localPositions, key);
    const hasRemote = Object.prototype.hasOwnProperty.call(remotePositions, key);
    if (!hasLocal) { out[key] = remotePositions[key]; continue; }
    if (!hasRemote) { out[key] = localPositions[key]; continue; }
    const local=localEvidence.get(key)?.snapshot,remote=remoteEvidence.get(key)?.snapshot;
    if(local&&remote&&(Number.isSafeInteger(local.progressBaseVersion)||Number.isSafeInteger(remote.progressBaseVersion)||
      (local.serverProgressVersion&&remote.serverProgressVersion))){
      out[key]=newerProgressSnapshot(remote,local)===remote?remotePositions[key]:localPositions[key];
      continue;
    }
    const localTs = localEvidence.get(key)?.ts||0;
    const remoteTs = remoteEvidence.get(key)?.ts||0;
    out[key] = remoteTs > localTs ? remotePositions[key] : localPositions[key];
  }
  return out;
}

export function mergeProgressByFreshness(local = {}, remote = {}) {
  const localProgress = plainObject(local) ? local : {};
  const remoteProgress = plainObject(remote) ? remote : {};
  return {
    lastRead:newerProgressSnapshot(remoteProgress.lastRead, localProgress.lastRead) || null,
    byNovel:mergeSnapshotRecord(localProgress.byNovel, remoteProgress.byNovel),
    readMeta:mergeSnapshotRecord(localProgress.readMeta, remoteProgress.readMeta),
    ...(localProgress.workAnchors || remoteProgress.workAnchors ? {workAnchors:mergeSnapshotRecord(localProgress.workAnchors,remoteProgress.workAnchors)} : {}),
    positions:mergePositions(localProgress, remoteProgress)
  };
}
