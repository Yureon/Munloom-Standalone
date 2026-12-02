'use strict';

const { id, nowIso, aliasList } = require('./metadata-store-record-utils');
const { isConfirmedVariant } = require('./metadata-variant-inheritance-scope');
const PASS = 'v916-variant-metadata-durable-inheritance-pass';
const BATCH_SIZE = 128;

function identity(value) {
  return String(value || '').normalize('NFKC').toLocaleLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
}

function selectSource(members, getOwned) {
  return selectSourceFromRecords(members.map(getOwned));
}

function selectSourceFromRecords(ownedRecords) {
  const records = ownedRecords.filter(record => record && record.data && Array.isArray(record.fields) && record.fields.length);
  // A confirmed file group can still contain conflicting manual metadata.
  // Never choose one of those identities silently.
  for (const field of ['title', 'author']) {
    if (new Set(records.map(record => identity(record.data[field])).filter(Boolean)).size > 1) return null;
  }
  records.sort((a, b) => b.fields.length - a.fields.length || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')) || String(a.id).localeCompare(String(b.id)));
  return records[0] || null;
}

function createMetadataVariantInheritanceManager(options) {
  const { getOwned, getRecord, setRecord, deleteRecord, markDirty, flush, runSerializedDurableMutation, cloneJson } = options;

  async function inherit(novels, presentation) {
    if (!Array.isArray(novels) || !Array.isArray(presentation && presentation.items)) return { copied:0, pass:PASS };
    const groups = presentation.items.filter(isConfirmedVariant);
    if (!groups.length) return { copied:0, pass:PASS };
    const memberIds = new Set();
    for (const group of groups) {
      for (const memberId of Array.isArray(group.variantMemberIds) ? group.variantMemberIds : []) memberIds.add(String(memberId));
    }
    const rawById = new Map();
    for (const novel of novels) {
      const key = String(novel && novel.id || '');
      if (memberIds.has(key)) rawById.set(key, novel);
    }
    let copied = 0;
    let pending = [];
    async function commit() {
      if (!pending.length) return;
      const batch = pending;
      pending = [];
      copied += await runSerializedDurableMutation(async () => {
        const inserted = [];
        try {
          for (const { members, targets, groupId } of batch) {
            const source = selectSource(members, getOwned);
            if (!source) continue;
            for (const target of targets) {
              if (getOwned(target)) continue;
              // JSON cloning evaluates lazy synopsis getters and copies the actual
              // data, so no source file/record is required to read the new record.
              const record = cloneJson(source);
              const at = nowIso();
              record.id = id('wm_');
              record.novelId = String(target.id);
              record.aliases = aliasList(target);
              record.createdAt = at;
              record.updatedAt = at;
              record.inheritedFrom = { novelId:String(source.novelId), recordId:String(source.id), groupId, at, pass:PASS };
              setRecord(record.id, record);
              inserted.push(record);
            }
          }
          if (!inserted.length) return 0;
          markDirty('applied', [], inserted.map(record => record.id));
          await flush();
          return inserted.length;
        } catch (error) {
          const removed = [];
          for (const record of inserted) {
            // Successful shard writes compact resident records before the final
            // manifest commit. That replacement object is still our mutation.
            const current = getRecord(record.id);
            if (!current || current.updatedAt !== record.updatedAt || current.inheritedFrom !== record.inheritedFrom) continue;
            deleteRecord(record.id);
            removed.push(record.id);
          }
          if (removed.length) markDirty('applied', [], removed);
          throw error;
        }
      });
      await new Promise(resolve => setImmediate(resolve));
    }
    let pendingTargets = 0;
    for (const item of groups) {
      const ids = new Set((Array.isArray(item.variantMemberIds) ? item.variantMemberIds : []).map(String));
      const members = Array.from(ids, memberId => rawById.get(memberId)).filter(Boolean);
      if (members.length < 2) continue;
      // Read ownership once per member in the planning phase. The commit
      // still rereads the sources and targets inside the durable mutation.
      const owned = members.map(getOwned);
      const targets = members.filter((member, index) => !owned[index]);
      if (!targets.length || !selectSourceFromRecords(owned)) continue;
      while (targets.length) {
        const chunk = targets.splice(0, BATCH_SIZE - pendingTargets);
        pending.push({ members, targets:chunk, groupId:String(item.variantGroupId || '') });
        pendingTargets += chunk.length;
        if (pendingTargets === BATCH_SIZE) { await commit(); pendingTargets = 0; }
      }
    }
    await commit();
    return { copied, pass:PASS };
  }
  return { inherit, pass:PASS };
}

module.exports = { createMetadataVariantInheritanceManager, METADATA_VARIANT_INHERITANCE_PASS:PASS };
