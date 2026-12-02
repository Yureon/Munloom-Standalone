const {sanitizeLibraryId,MAX_LIBRARY_RECORD_KEY_LENGTH}=require('../utils/library-identifiers');
const {sanitizeBookmarkList}=require('./state-normalizer-lists');
const RECEIPT_LIMIT=4096;
const validId=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{8,100}$/.test(value);
function validBookChanges(value){
  return !!value&&typeof value==='object'&&!Array.isArray(value)&&validId(value.id)&&
    Array.isArray(value.operations)&&value.operations.length<=100&&
    value.operations.every(op=>op&&typeof op==='object'&&typeof op.novelId==='string'&&op.novelId.length>0&&sanitizeLibraryId(op.novelId)===op.novelId&&(
      op.kind==='favorite'&&typeof op.value==='boolean'||
      op.kind==='bookmark'&&typeof op.bookmarkId==='string'&&op.bookmarkId.length>0&&op.bookmarkId.length<=MAX_LIBRARY_RECORD_KEY_LENGTH&&!/[\u0000-\u001f\u007f]/.test(op.bookmarkId)&&
      (op.value===null||op.value&&typeof op.value==='object'&&op.value.id===op.bookmarkId&&op.value.novelId===op.novelId&&sanitizeBookmarkList([op.value]).length===1)
    ));
}
function applyBookChanges(shared,changes){
  if(!validBookChanges(changes))return shared;
  const favorites=new Set(shared.favorites||[]),bookmarks=new Map((shared.bookmarks||[]).map(item=>[JSON.stringify([item.novelId,item.id]),item]));
  for(const op of changes.operations){
    if(op.kind==='favorite'){if(op.value)favorites.add(op.novelId);else favorites.delete(op.novelId);}
    else{const key=JSON.stringify([op.novelId,op.bookmarkId]);if(op.value===null)bookmarks.delete(key);else bookmarks.set(key,sanitizeBookmarkList([op.value])[0]);}
  }
  if(favorites.size>2000||bookmarks.size>1000)throw Object.assign(new Error('즐겨찾기 또는 북마크 한도를 초과했습니다.'),{statusCode:409,code:'BOOK_DATA_LIMIT'});
  return{...shared,favorites:[...favorites],bookmarks:[...bookmarks.values()]};
}
// Receipts live in syncMeta, outside shared API payloads. Journal replay uses
// the same helper, so retrying an acknowledged batch cannot resurrect a delete.
function applySharedBookPatch(state,patch,merge){
  const receipts=state.syncMeta?.bookMutationIds||[],duplicate=patch.bookChanges&&receipts.includes(patch.bookChanges.id);
  const delta={...patch};if(duplicate)delete delta.bookChanges;
  state.shared=merge(state.shared,delta);
  if(patch.bookChanges&&!duplicate){state.syncMeta=state.syncMeta||{};state.syncMeta.bookMutationIds=[...receipts,patch.bookChanges.id].slice(-RECEIPT_LIMIT);}
  return state.shared;
}
module.exports={validBookChanges,applyBookChanges,applySharedBookPatch,RECEIPT_LIMIT};
