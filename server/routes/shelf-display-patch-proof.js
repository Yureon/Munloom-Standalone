'use strict';
// A process-scoped epoch prevents a stale client from accepting a coincident
// revision after restart/restore. No persistent state or timer is needed.
const epoch = require('node:crypto').randomUUID();
const safeFields = new Set(['publicationYear','sourceLanguage']);
function shelfDisplayPatchProof(service, id) {
  if (!id || typeof service?.getPresentationRevision !== 'function' || typeof service?.getPresentationChangesSince !== 'function') return null;
  try {
    const toRevision = service.getPresentationRevision();
    if (!Number.isSafeInteger(toRevision) || toRevision < 1) return null;
    const fromRevision = toRevision - 1;
    const delta = service.getPresentationChangesSince(fromRevision);
    if (delta?.complete !== true || delta.fromRevision !== fromRevision || delta.toRevision !== toRevision || !Array.isArray(delta.changes) || !delta.changes.length) return null;
    const fields = new Set();
    for (const change of delta.changes) {
      if (change?.groupingSensitive !== false || change.groupLocal !== false || change.presenceChanged !== false ||
          !Array.isArray(change.novelIds) || change.novelIds.length !== 1 || change.novelIds[0] !== id ||
          !Array.isArray(change.changedFields) || !change.changedFields.every(field=>safeFields.has(field))) return null;
      change.changedFields.forEach(field=>fields.add(field));
    }
    return fields.size ? {epoch,fromRevision,toRevision,id,fields:[...fields]} : null;
  } catch { return null; }
}
module.exports={epoch,shelfDisplayPatchProof};
