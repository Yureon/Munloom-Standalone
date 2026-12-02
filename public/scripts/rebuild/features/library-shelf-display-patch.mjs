import {libraryAccessSignature,libraryShelfQueryKey} from './library-return-state.mjs';
import {libraryShelfFilterCount} from './library-shelf-filters.mjs';
import {resetLibraryDerivedCaches} from './library-load-state.mjs';
// Local patch only for a complete, single-generation display-only change.
// Do not infer safety from identical truncated titles or tag lists.
export function verifiedShelfDisplayPatch(state, patch) {
  const proof=patch?.shelfDisplayProof, id=String(patch?.id||'');
  const access=libraryAccessSignature(state);
  if (!proof || !id || proof.id!==id || !access || state.libraryViewMode!=='shelf' ||
      state.libraryShelfLoading || state.libraryShelfRequestPromise || state.libraryShelfError || state.libraryReturnPreview ||
      state.libraryFullCatalogLoaded || state.libraryBulkSelectionMode || state.libraryShelfRebasePending ||
      libraryShelfFilterCount(state.libraryShelfFilters)>0 || state.libraryAdultPreferenceSaving || state.libraryShowAdultWorks===false || state.libraryShelfLoadedKey!==libraryShelfQueryKey(state) ||
      state.libraryShelfAccessSignature!==access || typeof proof.epoch!=='string' || !proof.epoch ||
      !Number.isSafeInteger(proof.fromRevision) || proof.toRevision!==proof.fromRevision+1 ||
      state.libraryShelfCardRevision!==`${proof.epoch}:${proof.fromRevision}` ||
      !Array.isArray(proof.fields) || !proof.fields.length || !proof.fields.every(field=>['publicationYear','sourceLanguage'].includes(field)) ||
      !Array.isArray(patch.progressAliases) || patch.progressAliases.length!==1 || patch.progressAliases[0]!==id) return null;
  const row=(state.libraryShelfItems||[]).find(novel=>novel?.id===id);
  if (!row || row.isVariantGroup || Number(row.variantCount)>1 || Number(row.hiddenVariantCount)>0 ||
      !Array.isArray(row.progressAliases) || row.progressAliases.length!==1 || row.progressAliases[0]!==id ||
      !row.metadata || !patch.metadata || row.metadata.recordId!==patch.metadata.recordId ||
      row.metadata.providerId!==patch.metadata.providerId || row.metadata.sourceUrl!==patch.metadata.sourceUrl ||
      JSON.stringify(row.metadata.fields)!==JSON.stringify(patch.metadata.fields)) return null;
  const fields={id,progressAliases:[id],metadata:patch.metadata};
  if (proof.fields.includes('publicationYear')) fields.publicationYear=Number.isFinite(Number(patch.publicationYear))?Number(patch.publicationYear):null;
  if (proof.fields.includes('sourceLanguage')) fields.sourceLanguage=String(patch.sourceLanguage||'').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,24);
  return {row,fields,revision:`${proof.epoch}:${proof.toRevision}`};
}

export function applyVerifiedShelfDisplayPatch(state,safe) {
  const {row,fields,revision}=safe;
  const id=fields.id;
  const targets=new Set([row,state.novelById?.get?.(id),state.current?.novel,
    ...(Array.isArray(state.novels)?state.novels.filter(novel=>novel?.id===id):[])]);
  let updated=0;
  for(const target of targets) {
    if(!target || target.id!==id) continue;
    for(const field of ['publicationYear','sourceLanguage','metadata']) if(Object.prototype.hasOwnProperty.call(fields,field)) target[field]=fields[field];
    updated++;
  }
  resetLibraryDerivedCaches(state);
  state.libraryShelfCardRevision=revision;
  state.libraryMetadataPatchSerial=Math.max(0,Number(state.libraryMetadataPatchSerial)||0)+1;
  return {updated,ids:[id],pass:'v1222-verified-shelf-display-patch'};
}
