'use strict';

const NOVELS_CACHE_BUDGET_UTILS_PASS = 'v839-novels-cache-budget-utils-pass';

function createBoundedLru(max, options = {}) {
  const map = new Map();
  const weights = new Map();
  const maxWeight = Math.max(0, Number(options.maxWeight) || 0);
  const measure = typeof options.measure === 'function' ? options.measure : (() => 1);
  let totalWeight = 0;
  let evictions = 0;
  let oversizeBypasses = 0;
  return {
    get(key) {
      if (!map.has(key)) return null;
      const value = map.get(key); map.delete(key); map.set(key, value);
      return value;
    },
    set(key, value) {
      const weight = Math.max(1, Math.floor(Number(measure(value, key)) || 1));
      if (map.has(key)) {
        map.delete(key);
        totalWeight = Math.max(0, totalWeight - (weights.get(key) || 0));
        weights.delete(key);
      }
      if (maxWeight > 0 && weight > maxWeight) {
        oversizeBypasses += 1;
        return false;
      }
      map.set(key, value);
      weights.set(key, weight);
      totalWeight += weight;
      while (map.size > max || (maxWeight > 0 && totalWeight > maxWeight)) {
        const oldest = map.keys().next().value;
        if (oldest == null) break;
        map.delete(oldest);
        totalWeight = Math.max(0, totalWeight - (weights.get(oldest) || 0));
        weights.delete(oldest);
        evictions += 1;
      }
      return true;
    },
    get size() { return map.size; },
    get weight() { return totalWeight; },
    get maxWeight() { return maxWeight; },
    get evictions() { return evictions; },
    get oversizeBypasses() { return oversizeBypasses; }
  };
}

function selectionSnapshotRefWeight(value) {
  const selected = value && value.selected;
  const items = Array.isArray(selected && selected.items) ? selected.items.length : 0;
  const tagDefinitions = selected?.userTagContext?.definitions instanceof Map ? selected.userTagContext.definitions.size : 0;
  const assignments = selected?.userTagContext?.assignments && typeof selected.userTagContext.assignments === 'object'
    ? Object.keys(selected.userTagContext.assignments).length
    : 0;
  return Math.max(1, items + tagDefinitions + assignments);
}

function facetDatasetRefWeight(value) {
  const bundle = value && value.facetBundle;
  if (!bundle) return Math.max(1, Array.isArray(value?.entries) ? value.entries.length : 1);
  const entryGroups = bundle.facetEntries && typeof bundle.facetEntries === 'object' ? bundle.facetEntries : {};
  let refs = 0;
  for (const list of Object.values(entryGroups)) if (Array.isArray(list)) refs += list.length;
  if (Array.isArray(bundle.tagEntries)) refs += bundle.tagEntries.length;
  if (Array.isArray(bundle.folderEntries)) refs += bundle.folderEntries.length;
  return Math.max(1, refs);
}

function cacheBudgetStats(cache) {
  return { entries:cache.size, refs:cache.weight, maxRefs:cache.maxWeight, evictions:cache.evictions, oversizeBypasses:cache.oversizeBypasses };
}

module.exports = {
  NOVELS_CACHE_BUDGET_UTILS_PASS,
  createBoundedLru,
  selectionSnapshotRefWeight,
  facetDatasetRefWeight,
  cacheBudgetStats
};
