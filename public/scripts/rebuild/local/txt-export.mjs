import {getLocalBook,readLocalRange} from './library-store.mjs';

// Export text from the original canonical (NFC-independent) UTF-16 fileChar
// sequence. Keep surrogate pairs intact across range boundaries.
export const EXPORT_CHARS_PER_READ = 131072;
function checkAbort(signal){if(signal?.aborted)throw signal.reason||new DOMException('취소됨','AbortError');}
export function safeLocalTxtName(book) {
 const name=String(book?.title||book?.fileName||'novel').replace(/\.te?xt$/i,'').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g,'_').replace(/[. ]+$/g,'').slice(0,180)||'novel';
 return name+'.txt';
}
export async function* exportLocalTextChunks(id,{signal,book:providedBook}={}) {
 checkAbort(signal);const book=providedBook||await getLocalBook(id);checkAbort(signal);
 if(!book)throw new Error('로컬 작품을 찾을 수 없습니다.');
 if(book.isComic)throw new Error('CBZ 작품은 원본 파일로 내려받을 수 있습니다.');
 const encoder=new TextEncoder();let carry='';
 for(let start=0;start<book.chars;start+=EXPORT_CHARS_PER_READ){
  if(signal?.aborted)throw signal.reason||new DOMException('취소됨','AbortError');
  let value=await readLocalRange(id,start,Math.min(start+EXPORT_CHARS_PER_READ,book.chars),book);
  checkAbort(signal);if(value===null)throw new Error('로컬 TXT 본문을 찾을 수 없습니다.');
  value=carry+value;carry='';
  if(value.length&&start+EXPORT_CHARS_PER_READ<book.chars){
   const last=value.charCodeAt(value.length-1);
   if(last>=0xD800&&last<=0xDBFF){carry=value.slice(-1);value=value.slice(0,-1);}
  }
  if(value)yield encoder.encode(value);
 }
 checkAbort(signal);if(carry)yield encoder.encode(carry);
}
export async function exportLocalTxt(id,{signal,picker=globalThis.showSaveFilePicker,save,book:providedBook}={}){
 checkAbort(signal);const book=providedBook||await getLocalBook(id);checkAbort(signal);if(!book)throw new Error('로컬 작품을 찾을 수 없습니다.');
 if(book.isComic)throw new Error('CBZ 작품은 원본 파일로 내려받을 수 있습니다.');
 const filename=safeLocalTxtName(book);
 if(typeof picker==='function'){
  let handle;
  try{handle=await picker({suggestedName:filename,types:[{description:'TXT',accept:{'text/plain':['.txt']}}]});}
  catch(error){if(error?.name==='AbortError')return {cancelled:true};throw error;}
  checkAbort(signal);const writable=await handle.createWritable();
  try{checkAbort(signal);for await(const bytes of exportLocalTextChunks(id,{signal})){checkAbort(signal);await writable.write(bytes);checkAbort(signal);}checkAbort(signal);await writable.close();return {filename,streamed:true};}
  catch(error){await writable.abort?.().catch(()=>{});throw error;}
 }
 // Blob fallback is deliberately bounded. Stream to a file on browsers with
 // File System Access rather than allocate a whole >128MiB novel in RAM.
 if(Number(book.chars)>64*1024*1024)throw new Error('대용량 TXT 다운로드는 파일 저장 API를 지원하는 브라우저에서 이용해 주세요.');
 const chunks=[];for await(const bytes of exportLocalTextChunks(id,{signal}))chunks.push(bytes);
 checkAbort(signal);const blob=new Blob(chunks,{type:'text/plain;charset=utf-8'});
 if(typeof save==='function')await save(blob,filename);
 else {
  const url=URL.createObjectURL(blob);
  try{const a=document.createElement('a');a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();}
  finally{setTimeout(()=>URL.revokeObjectURL(url),60000);}
 }
 return {filename,bytes:blob.size};
}
