'use strict';

const { loadJsonWithBackup, atomicWriteJsonAsync } = require('../repositories/json-file-store');

const LIBRARY_VARIANT_PREFERENCE_PASS = 'v721-library-variant-manual-group-pass';
const LIBRARY_VARIANT_UNDO_PASS = 'v725-library-variant-undo-pass';
const LIBRARY_VARIANT_INDEX_PASS = 'v862-library-variant-preference-index-pass';
const LIBRARY_VARIANT_HOT_PATH_INDEX_PASS = 'v864-library-variant-hot-path-index-pass';
const SCHEMA_VERSION = 2;

function cleanKey(value, limit = 512) {
  return String(value || '').normalize('NFKC').trim().slice(0, limit);
}

function pairKey(left, right) {
  const ids = [cleanKey(left, 200), cleanKey(right, 200)].filter(Boolean).sort();
  return ids.length === 2 && ids[0] !== ids[1] ? `${ids[0]}\0${ids[1]}` : '';
}

function normalizeMemberIds(values) {
  return [...new Set((Array.isArray(values) ? values : [])
    .map(value => cleanKey(value, 200))
    .filter(Boolean))]
    .sort();
}

function manualGroupId(memberIds) {
  const ids = normalizeMemberIds(memberIds);
  if (ids.length < 2) return '';
  const crypto = require('crypto');
  return crypto.createHash('sha256').update(`library-manual-variant-v721\0${ids.join('\0')}`).digest('hex').slice(0, 40);
}

function normalizeState(value) {
  const input = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const representatives = {};
  const exclusions = {};
  const manualGroups = {};
  for (const [groupKey, novelId] of Object.entries(input.representatives || {})) {
    const key = cleanKey(groupKey);
    const id = cleanKey(novelId, 200);
    if (key && id) representatives[key] = id;
  }
  for (const [key, enabled] of Object.entries(input.exclusions || {})) {
    const normalized = cleanKey(key);
    if (normalized && enabled === true) exclusions[normalized] = true;
  }
  for (const [rawGroupId, rawMembers] of Object.entries(input.manualGroups || {})) {
    const members = normalizeMemberIds(Array.isArray(rawMembers) ? rawMembers : rawMembers && rawMembers.memberIds);
    if (members.length < 2) continue;
    const groupId = cleanKey(rawGroupId, 80) || manualGroupId(members);
    if (groupId) manualGroups[groupId] = members;
  }
  return {
    schemaVersion:SCHEMA_VERSION,
    updatedAt:Math.max(0, Number(input.updatedAt) || 0),
    representatives,
    exclusions,
    manualGroups
  };
}

function createLibraryVariantPreferenceService(options = {}) {
  const storePath = String(options.storePath || '').trim();
  const logger = options.logger || console;
  if (!storePath) throw new Error('library variant preference storePath is required');
  const loaded = loadJsonWithBackup(storePath, null);
  let state = normalizeState(loaded.data);
  let revision = 1;
  let dirty = false;
  let flushPromise = Promise.resolve();
  let memberToManualGroup = new Map();
  let manualGroupMembers = new Map();
  let exclusionNeighbors = new Map();
  let summaryCounts = { representativeCount:0, exclusionCount:0, manualGroupCount:0, manualGroupMemberCount:0 };

  function rebuildPreferenceIndexes() {
    const nextMemberToGroup = new Map();
    const nextGroupMembers = new Map();
    for (const [groupId, memberIds] of Object.entries(state.manualGroups || {})) {
      if (!Array.isArray(memberIds)) continue;
      const normalizedGroupId = String(groupId);
      const frozenMembers = Object.freeze(memberIds.map(memberId => String(memberId)));
      nextGroupMembers.set(normalizedGroupId, frozenMembers);
      for (const memberId of frozenMembers) nextMemberToGroup.set(memberId, normalizedGroupId);
    }
    const nextExclusionNeighbors = new Map();
    let exclusionCount = 0;
    for (const [key, enabled] of Object.entries(state.exclusions || {})) {
      if (enabled !== true) continue;
      const pair = String(key || '').split('\0');
      if (pair.length !== 2 || !pair[0] || !pair[1] || pair[0] === pair[1]) continue;
      exclusionCount += 1;
      for (const [left, right] of [[pair[0], pair[1]], [pair[1], pair[0]]]) {
        let neighbors = nextExclusionNeighbors.get(left);
        if (!neighbors) { neighbors = new Set(); nextExclusionNeighbors.set(left, neighbors); }
        neighbors.add(right);
      }
    }
    memberToManualGroup = nextMemberToGroup;
    manualGroupMembers = nextGroupMembers;
    exclusionNeighbors = nextExclusionNeighbors;
    summaryCounts = {
      representativeCount:Object.keys(state.representatives || {}).length,
      exclusionCount,
      manualGroupCount:nextGroupMembers.size,
      manualGroupMemberCount:nextMemberToGroup.size
    };
  }
  rebuildPreferenceIndexes();

  function snapshot() {
    return JSON.parse(JSON.stringify(state));
  }

  function getRevision() { return revision; }
  function getRepresentative(groupKey) {
    return state.representatives[cleanKey(groupKey)] || '';
  }
  function isExcluded(leftId, rightId) {
    const key = pairKey(leftId, rightId);
    return !!(key && state.exclusions[key]);
  }
  function getManualGroupForNovel(novelId) {
    const id = cleanKey(novelId, 200);
    if (!id) return null;
    const groupId = memberToManualGroup.get(id) || '';
    const memberIds = groupId ? manualGroupMembers.get(groupId) : null;
    return Array.isArray(memberIds) ? { groupId, memberIds:[...memberIds] } : null;
  }
  function isIncluded(leftId, rightId) {
    const left = getManualGroupForNovel(leftId);
    if (!left) return false;
    return left.memberIds.includes(cleanKey(rightId, 200));
  }
  function list() {
    return { pass:LIBRARY_VARIANT_PREFERENCE_PASS, revision, ...snapshot() };
  }
  function forEachManualGroup(visitor) {
    if (typeof visitor !== 'function') return 0;
    let count = 0;
    for (const [groupId, memberIds] of manualGroupMembers.entries()) {
      visitor(groupId, memberIds);
      count += 1;
    }
    return count;
  }
  function forEachExcludedNeighbor(novelId, visitor) {
    if (typeof visitor !== 'function') return 0;
    const id = cleanKey(novelId, 200);
    const neighbors = id ? exclusionNeighbors.get(id) : null;
    if (!(neighbors instanceof Set) || !neighbors.size) return 0;
    let count = 0;
    for (const neighborId of neighbors) { visitor(neighborId); count += 1; }
    return count;
  }
  function getSummary() {
    return {
      pass:LIBRARY_VARIANT_PREFERENCE_PASS,
      indexPass:LIBRARY_VARIANT_INDEX_PASS,
      hotPathIndexPass:LIBRARY_VARIANT_HOT_PATH_INDEX_PASS,
      revision,
      schemaVersion:state.schemaVersion,
      updatedAt:state.updatedAt,
      ...summaryCounts
    };
  }

  function captureUndoState(memberIds) {
    const seed = new Set(normalizeMemberIds(memberIds));
    if (!seed.size) throw Object.assign(new Error('variant undo scope requires at least one novel id'), { code:'LIBRARY_VARIANT_PREFERENCE_INVALID' });
    const affected = new Set(seed);
    let expanded = true;
    while (expanded) {
      expanded = false;
      for (const ids of Object.values(state.manualGroups || {})) {
        if (!Array.isArray(ids) || !ids.some(id => affected.has(id))) continue;
        for (const id of ids) if (!affected.has(id)) { affected.add(id); expanded = true; }
      }
    }
    const scopedGroups = {};
    for (const [groupId, ids] of Object.entries(state.manualGroups || {})) {
      if (Array.isArray(ids) && ids.some(id => affected.has(id))) scopedGroups[groupId] = [...ids];
    }
    const scopedExclusions = {};
    for (const [key, enabled] of Object.entries(state.exclusions || {})) {
      if (enabled !== true) continue;
      const pair = String(key || '').split('\0');
      if (pair.length === 2 && affected.has(pair[0]) && affected.has(pair[1])) scopedExclusions[key] = true;
    }
    return {
      pass:LIBRARY_VARIANT_UNDO_PASS,
      memberIds:normalizeMemberIds([...affected]),
      manualGroups:scopedGroups,
      exclusions:scopedExclusions
    };
  }

  async function restoreUndoState(rawSnapshot, expectedRevision) {
    if (Number(expectedRevision) !== revision) {
      throw Object.assign(new Error('중복·판본 설정이 이후에 변경되어 안전하게 되돌릴 수 없습니다.'), { code:'LIBRARY_VARIANT_UNDO_CONFLICT', status:409 });
    }
    const undo = rawSnapshot && rawSnapshot.pass === LIBRARY_VARIANT_UNDO_PASS ? rawSnapshot : null;
    const affectedIds = normalizeMemberIds(undo && undo.memberIds);
    if (!undo || !affectedIds.length) throw Object.assign(new Error('variant undo snapshot is invalid'), { code:'LIBRARY_VARIANT_PREFERENCE_INVALID' });
    const affected = new Set(affectedIds);
    mutate(current => {
      for (const [groupId, ids] of Object.entries(current.manualGroups || {})) {
        if (Array.isArray(ids) && ids.some(id => affected.has(id))) delete current.manualGroups[groupId];
      }
      for (const [groupId, ids] of Object.entries(undo.manualGroups || {})) {
        const members = normalizeMemberIds(ids);
        if (members.length >= 2) current.manualGroups[cleanKey(groupId, 80) || manualGroupId(members)] = members;
      }
      for (const key of Object.keys(current.exclusions || {})) {
        const pair = String(key || '').split('\0');
        if (pair.length === 2 && affected.has(pair[0]) && affected.has(pair[1])) delete current.exclusions[key];
      }
      for (const [key, enabled] of Object.entries(undo.exclusions || {})) {
        if (enabled === true) current.exclusions[cleanKey(key)] = true;
      }
      return true;
    });
    await flush();
    return list();
  }

  function mutate(fn) {
    const changed = fn(state) === true;
    if (!changed) return false;
    state.updatedAt = Date.now();
    dirty = true;
    revision += 1;
    rebuildPreferenceIndexes();
    return true;
  }

  async function flush() {
    if (!dirty) return true;
    const value = snapshot();
    dirty = false;
    flushPromise = flushPromise.then(() => atomicWriteJsonAsync(storePath, value)).catch(error => {
      dirty = true;
      logger.warn?.('library variant preference flush failed:', error && error.message || error);
      throw error;
    });
    await flushPromise;
    return true;
  }

  async function setRepresentative(groupKey, novelId) {
    const key = cleanKey(groupKey);
    const id = cleanKey(novelId, 200);
    if (!key || !id) throw Object.assign(new Error('groupKey and novelId are required'), { code:'LIBRARY_VARIANT_PREFERENCE_INVALID' });
    mutate(current => {
      if (current.representatives[key] === id) return false;
      current.representatives[key] = id;
      return true;
    });
    await flush();
    return list();
  }

  async function clearRepresentative(groupKey) {
    const key = cleanKey(groupKey);
    if (!key) return list();
    mutate(current => {
      if (!Object.prototype.hasOwnProperty.call(current.representatives, key)) return false;
      delete current.representatives[key];
      return true;
    });
    await flush();
    return list();
  }

  async function setExcluded(leftId, rightId, excluded = true) {
    const key = pairKey(leftId, rightId);
    if (!key) throw Object.assign(new Error('two distinct novel ids are required'), { code:'LIBRARY_VARIANT_PREFERENCE_INVALID' });
    mutate(current => {
      if (excluded) {
        if (current.exclusions[key] === true) return false;
        current.exclusions[key] = true;
        return true;
      }
      if (!Object.prototype.hasOwnProperty.call(current.exclusions, key)) return false;
      delete current.exclusions[key];
      return true;
    });
    await flush();
    return list();
  }

  async function setManualGroup(memberIds) {
    const requested = normalizeMemberIds(memberIds);
    if (requested.length < 2) throw Object.assign(new Error('at least two distinct novel ids are required'), { code:'LIBRARY_VARIANT_PREFERENCE_INVALID' });
    mutate(current => {
      const merged = new Set(requested);
      const removeGroups = [];
      for (const [groupId, ids] of Object.entries(current.manualGroups || {})) {
        if (!Array.isArray(ids) || !ids.some(id => merged.has(id))) continue;
        ids.forEach(id => merged.add(id));
        removeGroups.push(groupId);
      }
      const nextMembers = normalizeMemberIds([...merged]);
      const nextGroupId = manualGroupId(nextMembers);
      let changed = false;
      for (const groupId of removeGroups) {
        delete current.manualGroups[groupId];
        changed = true;
      }
      if (!Array.isArray(current.manualGroups[nextGroupId]) || current.manualGroups[nextGroupId].join('\0') !== nextMembers.join('\0')) {
        current.manualGroups[nextGroupId] = nextMembers;
        changed = true;
      }
      for (let left = 0; left < nextMembers.length; left += 1) {
        for (let right = left + 1; right < nextMembers.length; right += 1) {
          const key = pairKey(nextMembers[left], nextMembers[right]);
          if (key && current.exclusions[key]) {
            delete current.exclusions[key];
            changed = true;
          }
        }
      }
      return changed;
    });
    await flush();
    return list();
  }

  async function removeFromManualGroup(novelId, options = {}) {
    const id = cleanKey(novelId, 200);
    if (!id) return list();
    const excludeRemaining = options.excludeRemaining === true;
    mutate(current => {
      let changed = false;
      for (const [groupId, ids] of Object.entries(current.manualGroups || {})) {
        if (!Array.isArray(ids) || !ids.includes(id)) continue;
        const remaining = ids.filter(value => value !== id);
        delete current.manualGroups[groupId];
        changed = true;
        if (remaining.length >= 2) current.manualGroups[manualGroupId(remaining)] = normalizeMemberIds(remaining);
        if (excludeRemaining) {
          for (const other of remaining) {
            const key = pairKey(id, other);
            if (key) current.exclusions[key] = true;
          }
        }
        break;
      }
      return changed;
    });
    await flush();
    return list();
  }

  async function excludeGroups(leftIds, rightIds) {
    const left = normalizeMemberIds(leftIds);
    const right = normalizeMemberIds(rightIds);
    if (!left.length || !right.length) throw Object.assign(new Error('two novel groups are required'), { code:'LIBRARY_VARIANT_PREFERENCE_INVALID' });
    mutate(current => {
      let changed = false;
      const affected = new Set([...left, ...right]);
      for (const [groupId, ids] of Object.entries(current.manualGroups || {})) {
        if (!Array.isArray(ids) || !ids.some(id => affected.has(id))) continue;
        const leftPart = ids.filter(id => left.includes(id));
        const rightPart = ids.filter(id => right.includes(id));
        if (!leftPart.length || !rightPart.length) continue;
        delete current.manualGroups[groupId];
        changed = true;
        const keepLeft = ids.filter(id => !right.includes(id));
        const keepRight = ids.filter(id => !left.includes(id));
        if (keepLeft.length >= 2) current.manualGroups[manualGroupId(keepLeft)] = normalizeMemberIds(keepLeft);
        if (keepRight.length >= 2) current.manualGroups[manualGroupId(keepRight)] = normalizeMemberIds(keepRight);
      }
      for (const leftId of left) for (const rightId of right) {
        const key = pairKey(leftId, rightId);
        if (key && current.exclusions[key] !== true) { current.exclusions[key] = true; changed = true; }
      }
      return changed;
    });
    await flush();
    return list();
  }

  async function stop() {
    try { await flush(); return { ok:true, pass:LIBRARY_VARIANT_PREFERENCE_PASS }; }
    catch (error) { return { ok:false, pass:LIBRARY_VARIANT_PREFERENCE_PASS, error:String(error && error.message || error) }; }
  }

  return {
    pass:LIBRARY_VARIANT_PREFERENCE_PASS,
    getRevision,
    getRepresentative,
    isExcluded,
    isIncluded,
    getManualGroupForNovel,
    forEachManualGroup,
    forEachExcludedNeighbor,
    getSummary,
    list,
    captureUndoState,
    restoreUndoState,
    setRepresentative,
    clearRepresentative,
    setExcluded,
    setManualGroup,
    removeFromManualGroup,
    excludeGroups,
    flush,
    stop,
    pairKey
  };
}

module.exports = {
  LIBRARY_VARIANT_PREFERENCE_PASS,
  LIBRARY_VARIANT_UNDO_PASS,
  LIBRARY_VARIANT_INDEX_PASS,
  LIBRARY_VARIANT_HOT_PATH_INDEX_PASS,
  createLibraryVariantPreferenceService,
  pairKey,
  manualGroupId
};
