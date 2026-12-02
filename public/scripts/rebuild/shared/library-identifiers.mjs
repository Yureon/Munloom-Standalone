// Kept in contract with server/utils/library-identifiers.js by the ID tests.
export const MAX_LIBRARY_ID_LENGTH=8192;
export const MAX_LIBRARY_RECORD_KEY_LENGTH=MAX_LIBRARY_ID_LENGTH*2+128;
export function sanitizeLibraryId(value){
  const text=String(value == null ? '' : value).trim();
  return text && text.length<=MAX_LIBRARY_ID_LENGTH && !/[\u0000-\u001f\u007f]/.test(text) ? text : '';
}
