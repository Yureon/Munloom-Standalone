// Bounded read-ahead with ordered decode/index builds the exact local UTF-16 index.
// No complete raw Blob or joined decoded document is retained. A range reader
// still needs all text bytes before the canonical manifest can be published.
import {createCommittedChunkPublisher} from './provisional-reader.mjs';
import {SHA256Stream} from './scripts/rebuild/local/sha256-stream.mjs';
import {LocalChunkIndex,LOCAL_SEGMENT_CHARS} from './scripts/rebuild/local/segment-index.mjs';
const BLOCK=256*1024,SEG=LOCAL_SEGMENT_CHARS;
class InvalidEncoding extends Error{}
export const TEXT_SCAN_BLOCK=BLOCK, TEXT_PREVIEW_CHARS=8192;
export const TEXT_FIRST_READ=16*1024, TEXT_PROGRESSIVE_PREVIEW_CHARS=64*1024;
export async function scanRangeText(file,id,{signal,encoding='auto',onProgress,progressive=false,fastPrefix=progressive,createSink=null,rawProof=false}={}){
 if(!Number.isSafeInteger(file.size)||file.size<=0||file.size>(createSink?64:32)*1024**2||!['auto','utf-8','euc-kr','utf-16le','utf-16be'].includes(encoding))throw Error('Invalid remote TXT input');
 if(createSink&&progressive)throw Error('Disk TXT preview is unavailable');
 if(rawProof&&!createSink)throw Error('Raw proof requires disk TXT scan');
 const check=()=>{signal?.throwIfAborted();if(file.closed)throw Error('Remote source closed');};
 const emit=event=>{try{onProgress?.({...event,total:file.size});}catch{/* UI is not part of the parser contract */}};
 async function bytes(start,end,readSignal=signal){check();readSignal?.throwIfAborted();const data=await (await file.readRange(start,end,readSignal)).arrayBuffer();check();readSignal?.throwIfAborted();if(data.byteLength!==end-start)throw Error('Remote text length mismatch');return data;}
 // At most two raw blocks are outstanding. Decode is always in byte order,
 // even if the second request completes first. Attach rejection handlers at
 // issue time; cancel and drain speculative requests before encoding retry.
 async function orderedScan(consume){
  const controller=new AbortController(),cancel=()=>controller.abort(signal?.reason);
  if(signal?.aborted)cancel();else signal?.addEventListener('abort',cancel,{once:true});
  const pending=new Map();let next=prefix?.byteLength||0;
  function fill(){while(next<file.size&&pending.size<2){const start=next,end=Math.min((Math.floor(start/BLOCK)+1)*BLOCK,file.size);next=end;pending.set(start,bytes(start,end,controller.signal).then(data=>({data}),error=>({error,failed:true})));}}
  try{fill();if(prefix){check();await consume(prefix,prefix.byteLength);}for(let offset=prefix?.byteLength||0;offset<file.size;){check();const value=await pending.get(offset);pending.delete(offset);if(value.failed)throw value.error;check();const end=Math.min((Math.floor(offset/BLOCK)+1)*BLOCK,file.size);fill();await consume(value.data,end);offset=end;}}
  finally{controller.abort();await Promise.all(pending.values());signal?.removeEventListener('abort',cancel);}
 }

 // A cold progressive open uses the same prefix for encoding detection and
 // decoding, rather than downloading four bytes followed by a full block.
 // The checkpoint path deliberately keeps its four-byte authorization probe
 // and original aligned block requests.
 const prefix=progressive&&fastPrefix?await bytes(0,Math.min(TEXT_FIRST_READ,file.size)):null;
 const header=new Uint8Array(prefix||await bytes(0,Math.min(4,file.size)),0,Math.min(4,file.size));
 const detected=encoding==='auto'?(header[0]===255&&header[1]===254?'utf-16le':header[0]===254&&header[1]===255?'utf-16be':'utf-8'):encoding;
 async function pass(kind){
  const decoder=new TextDecoder(kind,{fatal:true}),encoder=new TextEncoder(),digest=new SHA256Stream(),index=new LocalChunkIndex(),segments=[];
  const sink=createSink?await createSink():null,rawDigest=rawProof?new SHA256Stream():null;
  let buffer='',first=true,pendingCR=false,hasContent=false,chars=0,preview='',previewSent=0,previewActive=true,publishedChars=0;
  function previewRead(start,end){check();if(!previewActive||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||end>publishedChars||end-start>TEXT_PROGRESSIVE_PREVIEW_CHARS)throw Error('Invalid provisional text range');const out=[];for(let pos=start;pos<end;){const i=Math.floor(pos/SEG),stop=Math.min(end,(i+1)*SEG);out.push((segments[i]??buffer).slice(pos-i*SEG,stop-i*SEG));pos=stop;}return out.join('');}
  const publish=createCommittedChunkPublisher(index.chunks,previewRead,()=>previewActive&&!signal?.aborted&&!file.closed);
  const previewLimit=progressive?TEXT_PROGRESSIVE_PREVIEW_CHARS:TEXT_PREVIEW_CHARS;
  emit({phase:'scan',loaded:0,encoding:kind});
  function decode(data,stream){try{return decoder.decode(data,{stream});}catch(e){if(e instanceof TypeError)throw new InvalidEncoding('Invalid text encoding');throw e;}}
  async function append(part){if(!part)return;if(part.includes('\0'))throw Error('Text contains NUL');if(!hasContent&&part.trim())hasContent=true;chars+=part.length;if(!sink&&(progressive||!previewSent)&&preview.length<previewLimit)preview+=part.slice(0,previewLimit-preview.length);digest.update(encoder.encode(part));buffer+=part;
   while(buffer.length>=SEG){const segment=buffer.slice(0,SEG);if(sink)await sink.write(segment);else segments.push(segment);index.add(segment);if(sink&&index.blockStart>500000)throw Error('Disk TXT block limit exceeded');buffer=buffer.slice(SEG);check();}
  }
  async function accept(part){if(first&&part){part=part.replace(/^\uFEFF/,'');first=false;}if(pendingCR){part='\n'+(part.startsWith('\n')?part.slice(1):part);pendingCR=false;}if(part.endsWith('\r')){pendingCR=true;part=part.slice(0,-1);}await append(part.replace(/\r\n?/g,'\n'));}
  function progress(loaded,complete=false){const event={phase:'scan',loaded,encoding:kind};if(progressive){publishedChars=chars;event.previewChars=chars;event.previewRead=previewRead;event.committedReader=publish(complete);}
   if((progressive||!previewSent)&&preview.length>previewSent&&preview.trim()){
    const safe=preview.replace(/[\uD800-\uDBFF]$/,'');
    if(safe.length>previewSent){event.preview=safe;previewSent=safe.length;if(!progressive)preview='';}
   }emit(event);
  }
  try{await orderedScan(async(data,loaded)=>{rawDigest?.update(new Uint8Array(data));await accept(decode(data,true));progress(loaded);});
  await accept(decode(undefined,false));if(pendingCR)await append('\n');check();if(!hasContent)throw Error('Empty TXT');
  const rawHash=rawDigest?.digestHex();
  if(progressive&&(preview.length>previewSent||publishedChars!==chars))progress(file.size);
  if(buffer){if(sink)await sink.write(buffer);else segments.push(buffer);index.add(buffer);}const hash=digest.digestHex(),manifest=index.finish(id,hash);
  if(sink){if(manifest.totalBlocks>500000)throw Error('Disk TXT block limit exceeded');const readTextRange=await sink.finish(chars);check();return {hash,encoding:kind,manifest,readTextRange,chars,...(rawHash?{rawHash}:{})};}
  if(progressive)progress(file.size,true);
  function readTextRange(start,end){signal?.throwIfAborted();if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||end>chars)throw Error('Invalid UTF-16 range');const out=[];for(let pos=start;pos<end;){const i=Math.floor(pos/SEG),stop=Math.min(end,(i+1)*SEG);out.push(segments[i].slice(pos-i*SEG,stop-i*SEG));pos=stop;}return out.join('');}
  return {hash,encoding:kind,manifest,readTextRange,chars,segments};
  }catch(e){previewActive=false;await sink?.abort();throw e;}
 }
 try{let result;try{result=await pass(detected);}catch(e){if(encoding==='auto'&&detected==='utf-8'&&e instanceof InvalidEncoding){check();emit({phase:'retry',loaded:0,encoding:'euc-kr'});result=await pass('euc-kr');}else throw e;}check();return result;}
 catch(e){emit({phase:'error',loaded:0});throw e;}
}
