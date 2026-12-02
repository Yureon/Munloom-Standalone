'use strict';

function isConfirmedVariant(item) {
  return !!item && item.isVariantGroup === true && ['auto', 'manual'].includes(item.variantGroupMode);
}

// Keep only the confirmed group members of this authorized source snapshot.
// Presentation manager replaces items on regroup and retains the same array
// for display-only patches. No global catalog lookup or cross-scope reuse.
function createVariantInheritanceScope() {
  const cache = new WeakMap();
  return function getScope(novels, presentation) {
    const items = presentation.items;
    let byItems = cache.get(novels);
    if (!byItems) { byItems = new WeakMap(); cache.set(novels, byItems); }
    const previous = byItems.get(items);
    if (previous) return previous;
    const groups = items.filter(isConfirmedVariant);
    const ids = new Set();
    for (const group of groups) {
      for (const memberId of Array.isArray(group.variantMemberIds) ? group.variantMemberIds : []) ids.add(String(memberId));
    }
    const scope = {
      items:groups,
      novels:ids.size ? novels.filter(novel => ids.has(String(novel && novel.id || ''))) : []
    };
    byItems.set(items, scope);
    return scope;
  };
}

module.exports = { createVariantInheritanceScope, isConfirmedVariant };
