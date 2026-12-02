'use strict';
const { SHELF_CARD_WIRE, SHELF_VARIANT_DETAILS, SHELF_VARIANT_MEMBERS, packShelfCardBody } = require('../../public/scripts/rebuild/shared/shelf-card-wire.mjs');
const NOVELS_SHELF_RESPONSE_ASSEMBLY_PASS='v838-novels-shelf-response-assembly-pass';
function buildShelfResponseCacheKey(o={}){return o.stableHash({pass:o.queryCachePass,librarySignature:o.librarySignature,authScope:o.authScope,metadataRevision:o.metadataRevision,fingerprintRevision:o.fingerprintRevision,preferenceRevision:o.preferenceRevision,collectionSnapshot:o.collectionSnapshot,sharedRevision:o.sharedRevision,favoriteRevision:o.favoriteRevision,recentRevision:o.recentRevision,tagRevision:o.tagRevision,query:{...(o.normalizedQuery||{}),...(o.cardWire === SHELF_CARD_WIRE ? {cardWire:SHELF_CARD_WIRE} : {}),...(o.cardWire === SHELF_CARD_WIRE && [SHELF_VARIANT_DETAILS,SHELF_VARIANT_MEMBERS].includes(o.variantDetails) ? {variantDetails:o.variantDetails} : {}),...(o.livePaging ? {livePaging:o.livePaging} : {}),titleInitial:o.titleInitial||'',requestedOffset:o.requestedOffset,limit:o.limit}});}
function buildShelfResponseBody(o={}){const n=o.offset+o.page.length;return{ok:true,pass:o.apiPass,responseAssemblyPass:NOVELS_SHELF_RESPONSE_ASSEMBLY_PASS,stabilityPass:o.stabilityPass,hotPathPass:o.hotPathPass,lazyUserTagsPass:o.lazyUserTagsPass,membershipCachePass:o.membershipCachePass,queryCachePass:o.queryCachePass,selectionSnapshotCachePass:o.selectionSnapshotCachePass,searchIndexPass:o.searchIndexPass,variantPresentationPass:o.variantPresentationPass,hiddenVariantCount:o.presentation.hiddenVariantCount,titleIndex:(o.selected.titleIndex||[]).map(({key,count})=>({key,count})),titleJump:o.titleInitial?{key:o.titleInitial,found:!!o.titleGroup,index:o.titleGroup?.index??-1}:null,items:o.page,total:o.selected.items.length,offset:o.offset,nextCursor:n<o.selected.items.length?o.encodeShelfCursor(n):'',scope:o.selected.scope,sort:o.selected.sort,focus:{pass:o.focusPass,requested:o.selected.focusNovelId||'',found:o.selected.focusIndex>=0,index:o.selected.focusIndex,offset:o.offset},filters:{excludedPublicationStatuses:o.selected.filters.excludedPublicationStatuses,excludedTags:o.selected.filters.excludedTags,excludedFolders:o.selected.filters.excludedFolders,publicationStatuses:o.selected.filters.publicationStatuses,authors:o.selected.filters.authors,categories:o.selected.filters.categories,tags:o.selected.filters.tags,groupKinds:o.selected.filters.groupKinds,metadataStatuses:o.selected.filters.metadataStatuses,metadataProviderIds:o.selected.filters.metadataProviderIds,folders:o.selected.filters.folders},metadataRevision:o.metadataRevision,snapshotRevision:o.snapshotRevision,snapshotPass:o.snapshotPass,counts:{all:o.presentation.items.length,favorites:o.selected.favoriteCount,recent:o.selected.recentCount}};}
// Body assembly produces JSON-compatible data only. Keep immutable wire bytes
// and the snapshot token, not the full object graph in the response LRU.
function prepareShelfJsonResponse(body,etag){return {raw:Buffer.from(JSON.stringify(body),'utf8'),etag,snapshotRevision:body.snapshotRevision||''};}

function preserveShelfCompressionThreshold(prepared, legacyBody, compactBody) {
  const threshold=32*1024;
  if(!compactBody.cardWire || prepared.raw.length>=threshold || prepared.raw.length<1024) return prepared;
  // Removed fields each contributed one comma plus a quoted key, colon, value.
  // Exclude the extra negotiated marker and epoch, if present. Stop at the
  // threshold; this never creates the full legacy JSON string.
  // Nested comparison detail is intentionally omitted only in the negotiated
  // projection; retain compression eligibility rather than rebuilding it.
  if(compactBody.items.some(row=>row.variantDetailsDeferred)){prepared.compressionThresholdBytes=1024;return prepared;}
  let legacyBytes=prepared.raw.length;
  for(const key of ['cardWire','cardRevisionEpoch']) if(Object.prototype.hasOwnProperty.call(compactBody,key)) legacyBytes-=key.length+4+Buffer.byteLength(JSON.stringify(compactBody[key]));
  for(let i=0;i<legacyBody.items.length;i++){
    const row=legacyBody.items[i], packed=compactBody.items[i];
    for(const key of Object.keys(row)) if(!Object.prototype.hasOwnProperty.call(packed,key)) {
      legacyBytes+=key.length+4+Buffer.byteLength(JSON.stringify(row[key]));
      if(legacyBytes>=threshold){prepared.compressionThresholdBytes=1024;return prepared;}
    }
  }
  return prepared;
}
module.exports={preserveShelfCompressionThreshold,SHELF_CARD_WIRE,SHELF_VARIANT_DETAILS,SHELF_VARIANT_MEMBERS,packShelfCardBody,prepareShelfJsonResponse,NOVELS_SHELF_RESPONSE_ASSEMBLY_PASS,buildShelfResponseCacheKey,buildShelfResponseBody};
