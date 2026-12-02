'use strict';
// Only the in-place display patch fields from presentation-topology-utils are
// eligible. Regroups, binding/presence changes, unknown fields and incomplete
// journals must take the ordinary full rebuild path. Never reuse across lists.
const SAFE_FIELDS=new Set(['tags','genres','publicationStatus','publicationYear','sourceLanguage','$metadata']);
function shelfIndexDelta(getChanges,from,to) {
  if(typeof getChanges!=='function'||!/^\d+$/.test(String(from))||!/^\d+$/.test(String(to))||!Number.isSafeInteger(Number(from))||!Number.isSafeInteger(Number(to))||Number(to)<=Number(from))return null;
  let delta;
  try{delta=getChanges(Number(from));}catch{return null;}
  if(delta?.complete!==true||Number(delta.fromRevision)!==Number(from)||Number(delta.toRevision)!==Number(to)||!Array.isArray(delta.changes))return null;
  const searchIds=new Set(),dimensions=new Set();
  for(const change of delta.changes){
    if(!change||change.groupingSensitive!==false||change.groupLocal!==false||change.presenceChanged!==false||!Array.isArray(change.changedFields)||!Array.isArray(change.novelIds)||!change.changedFields.every(field=>SAFE_FIELDS.has(field)))return null;
    // Each display patch also replaces the metadata object, independent of its
    // data fields; be conservative about metadata/provider projections.
    dimensions.add('metadata');dimensions.add('providers');
    if(change.changedFields.includes('publicationStatus'))dimensions.add('publication');
    if(change.changedFields.includes('tags')||change.changedFields.includes('genres')){
      dimensions.add('tags');
      if(!change.novelIds.length)return null;
      for(const id of change.novelIds){if(typeof id!=='string'||!id)return null;searchIds.add(id);if(searchIds.size>8192)return null;}
    }
  }
  return {searchIds,dimensions};
}
module.exports={shelfIndexDelta};
