// Opt-in, lossless wire representation of serializeShelfNovel rows. No user
// fields are discarded. Keep the legacy endpoint and the detail APIs intact.
export const SHELF_CARD_WIRE = 'compact-v1';
export const SHELF_VARIANT_DETAILS = 'deferred-v1';
export const SHELF_VARIANT_MEMBERS = 'members-v1';
const DEFAULTS = Object.freeze({
  modifiedAt:0, categoryPath:'', mutationPermissionPath:'', category:[],
  isMultiFile:false, hasIllustrations:false, isVirtualEpisodeGroup:false,
  episodeGroupingKind:'', episodeGroupingPass:'', coverUrl:'', author:'',
  description:'', genres:[], tags:[], userTags:[], publicationStatus:'',
  publicationYear:null, sourceLanguage:'', metadata:null, variantGroupId:'',
  variantPreferenceKey:'', variantManualRepresentativeId:'', variantGroupMode:'',
  variantManualGroupId:'', variantReviewCandidateCount:0, variantCount:1,
  hiddenVariantCount:0, isVariantGroup:false, variantTitleOnly:false, variants:[]
});
const hasOwn=(object,key)=>Object.prototype.hasOwnProperty.call(object,key);
const sameArray = (a,b) => Array.isArray(a) && Array.isArray(b) && a.length===b.length && a.every((v,i)=>v===b[i]);
const defaultEqual = (a,b) => Array.isArray(b) ? sameArray(a,b) : a===b;
export function packShelfCardBody(body) {
  // Only call on the shelf serializer's complete rows. A missing property in
  // that contract must not silently acquire a different value on decode.
  if (!Array.isArray(body?.items) || !body.items.length || body.items.some(row => !row ||
    Object.keys(DEFAULTS).some(key=>!hasOwn(row,key)) ||
    !hasOwn(row,'synopsis') || !Array.isArray(row.progressAliases) || !Array.isArray(row.variantMemberIds))) return body;
  const items=body.items.map(row=>{
    const out={...row};
    for(const [key,value] of Object.entries(DEFAULTS)) if(defaultEqual(out[key],value)) delete out[key];
    if(row.synopsis===row.description) delete out.synopsis;
    if(sameArray(row.variantMemberIds,row.progressAliases)) delete out.variantMemberIds;
    if(sameArray(row.progressAliases,[row.id])) delete out.progressAliases;
    return out;
  });
  return {...body,cardWire:SHELF_CARD_WIRE,items};
}
export function unpackShelfCardBody(body) {
  if(body?.cardWire!==SHELF_CARD_WIRE || !Array.isArray(body.items)) return body;
  const items=body.items.map(row=>{
    const out={...row};
    for(const [key,value] of Object.entries(DEFAULTS)) if(!hasOwn(out,key)) out[key]=Array.isArray(value)?[]:value;
    if(!hasOwn(out,'synopsis')) out.synopsis=out.description;
    if(!hasOwn(out,'progressAliases')) out.progressAliases=[out.id];
    if(!hasOwn(out,'variantMemberIds')) out.variantMemberIds=out.progressAliases.slice();
    return out;
  });
  const {cardWire,...rest}=body;
  return {...rest,items};
}
