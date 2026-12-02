import {exportLocalTextChunks,safeLocalTxtName} from './txt-export.mjs';
import {getLocalBookRecord,getLocalComicArchive} from './library-store.mjs';
const table=Uint32Array.from({length:256},(_,i)=>{let n=i;for(let k=0;k<8;k++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
const check=signal=>{if(signal?.aborted)throw signal.reason||new DOMException('취소됨','AbortError');};
function header(size,fields){const bytes=new Uint8Array(size),view=new DataView(bytes.buffer);for(const[at,value,width]of fields)width===2?view.setUint16(at,value,true):view.setUint32(at,value,true);return bytes;}
// STORE + data descriptors allow each TXT to stream once, without buffering a
// complete book to discover its CRC/UTF-8 byte length before writing its header.
export async function writeStoredZip(entries,write,{signal,onProgress}={}){
 let offset=0;const central=[],encoder=new TextEncoder();
 const emit=async bytes=>{check(signal);if(offset+bytes.length>2*1024**3)throw new Error('묶음 크기가 2 GiB를 초과합니다. 선택 범위를 줄여 주세요.');await write(bytes);offset+=bytes.length;};
 for(const entry of entries){check(signal);onProgress?.({completed:central.length/2,total:entries.length,name:entry.name});const name=encoder.encode(entry.name),start=offset;let crc=0xffffffff,bytes=0;
  const date=new Date(entry.mtime||Date.now()),dosTime=(date.getHours()<<11)|(date.getMinutes()<<5)|Math.floor(date.getSeconds()/2),dosDate=((Math.max(1980,Math.min(2107,date.getFullYear()))-1980)<<9)|((date.getMonth()+1)<<5)|date.getDate();
  const buffer=entry.buffer,flags=buffer?0x800:0x808;
  if(buffer){for(const byte of buffer)crc=table[(crc^byte)&255]^(crc>>>8);bytes=buffer.length;}
  await emit(header(30,[[0,0x04034b50],[4,20,2],[6,flags,2],[8,0,2],[10,dosTime,2],[12,dosDate,2],[14,buffer?(crc^0xffffffff)>>>0:0],[18,bytes],[22,bytes],[26,name.length,2]]));await emit(name);
  if(buffer)await emit(buffer);
  else{
   for await(const chunk of entry.chunks()){for(const byte of chunk)crc=table[(crc^byte)&255]^(crc>>>8);bytes+=chunk.length;await emit(chunk);}
   await emit(header(16,[[0,0x08074b50],[4,(crc^0xffffffff)>>>0],[8,bytes],[12,bytes]]));
  }
  central.push(header(46,[[0,0x02014b50],[4,20,2],[6,20,2],[8,flags,2],[10,0,2],[12,dosTime,2],[14,dosDate,2],[16,(crc^0xffffffff)>>>0],[20,bytes],[24,bytes],[28,name.length,2],[42,start]]),name);
 }
 const begin=offset;for(const part of central)await emit(part);const count=central.length/2;await emit(header(22,[[0,0x06054b50],[8,count,2],[10,count,2],[12,offset-begin],[16,begin]]));return{bytes:offset,count};
}
export async function exportLocalTxtZip(ids,{signal,save,onProgress,picker=globalThis.showSaveFilePicker}={}){
 if(!ids.length||ids.length>100)throw new Error('한 번에 1~100개 작품을 선택하세요.');
 const filename='local-library.zip';let handle;if(typeof picker==='function')try{handle=await picker({suggestedName:filename,types:[{description:'ZIP',accept:{'application/zip':['.zip']}}]});}catch(error){if(error.name==='AbortError')return{cancelled:true};throw error;}
 check(signal);
 const books=await Promise.all(ids.map(getLocalBookRecord));check(signal);if(books.some(book=>!book))throw new Error('로컬 작품을 찾을 수 없습니다.');
 if(!handle&&books.reduce((n,b)=>n+(b.isComic?b.size:Number(b.chars||0)*3),0)>128*1024**2)throw new Error('대용량 다운로드는 파일 저장 API를 지원하는 브라우저에서 이용해 주세요.');
 const entries=books.map((book,index)=>{
  const name=safeLocalTxtName(book),prefix=String(index+1).padStart(3,'0')+'-';
  if(!book.isComic)return{name:prefix+name,mtime:book.mtime,chunks:()=>exportLocalTextChunks(book.id,{signal})};
  return{name:prefix+name.replace(/\.txt$/i,book.comicExtension==='zip'?'.zip':'.cbz'),mtime:book.mtime,async *chunks(){
   check(signal);
   const stored=await getLocalComicArchive(book.id);
   if(!stored)throw new Error('로컬 CBZ 파일을 찾을 수 없습니다.');
   yield* stored.archive.stream();
  }};
 }),parts=[],stream=handle?await handle.createWritable():null;
 try{const result=await writeStoredZip(entries,bytes=>stream?stream.write(bytes):parts.push(bytes),{signal,onProgress});check(signal);if(stream)await stream.close();else{const blob=new Blob(parts,{type:'application/zip'});if(save)await save(blob,filename);else{const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}}return{filename,...result};}
 catch(error){await stream?.abort().catch(()=>{});throw error;}
}
