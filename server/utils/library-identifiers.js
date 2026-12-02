// Library IDs encode full relative UTF-8 paths, not short hashes. Keep the
// complete ID within a bounded limit; truncation aliases different books.
const MAX_LIBRARY_ID_LENGTH=8192;
const MAX_LIBRARY_RECORD_KEY_LENGTH=MAX_LIBRARY_ID_LENGTH*2+128;
function sanitizeLibraryId(value){
  const text=String(value == null ? '' : value).trim();
  return text && text.length<=MAX_LIBRARY_ID_LENGTH && !/[\u0000-\u001f\u007f]/.test(text) ? text : '';
}
function sanitizeLibraryIds(values,limit=2000){
  return [...new Set((Array.isArray(values)?values:[]).map(sanitizeLibraryId).filter(Boolean))].slice(0,limit);
}
module.exports={MAX_LIBRARY_ID_LENGTH,MAX_LIBRARY_RECORD_KEY_LENGTH,sanitizeLibraryId,sanitizeLibraryIds};
