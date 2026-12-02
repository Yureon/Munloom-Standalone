// Ignore only the class token toggled by the page projection itself.
// Any other class change may affect layout and must invalidate the projection.
const DEFERRED = 'reader-page-illustration-deferred';
function withoutDeferredClass(value) {
  return String(value || '').trim().split(/\s+/).filter(name=>name && name!==DEFERRED).sort().join(' ');
}
export function isDeferredPageMarkerOnlyMutation(record) {
  if(record?.type!=='attributes' || record.attributeName!=='class' ||
      record.oldValue==null || !record.target?.getAttribute) return false;
  const before=String(record.oldValue);
  const after=String(record.target.getAttribute('class')||'');
  if(!before.split(/\s+/).includes('reader-illustration') &&
     !after.split(/\s+/).includes('reader-illustration'))return false;
  // If another class changed at the same time, do NOT skip remeasurement.
  return before!==after && withoutDeferredClass(before)===withoutDeferredClass(after);
}

// Image address and presentation mutations must repaint the right-hand
// projection even when the reserved image box has not moved. Otherwise the
// canonical image may change while a right-page clone shows the old artwork.
const INERT_IMAGE_ATTRIBUTES = new Set(['loading','decoding','alt','title','role','tabindex','aria-label','data-comic-half']);
export function isIgnorableReaderSourceMutation(record, sameImageBox) {
  if (isDeferredPageMarkerOnlyMutation(record)) return true;
  return record?.type === 'attributes' && record.target?.tagName === 'IMG' &&
    INERT_IMAGE_ATTRIBUTES.has(record.attributeName) && Boolean(sameImageBox?.(record.target));
}
