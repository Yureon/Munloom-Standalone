// One sequential, revision-pinned scan builds the exact local UTF-16 index.
// No complete raw Blob or joined decoded document is retained. A range reader
// still needs all text bytes before the canonical manifest can be published.
import {SHA256Stream} from './scripts/rebuild/local/sha256-stream.mjs';
import {LocalChunkIndex,LOCAL_SEGMENT_CHARS} from './scripts/rebuild/local/segment-index.mjs';
const BLOCK=256*1024,SEG=LOCAL_SEGMENT_CHARS;
class InvalidEncoding extends Error{}
export async function scanRangeText(file,id,{signal,encoding='auto'}={}){
 if(!Number.isSafeInteger(file.size)||file.size<=0||file.size>32*1024**2||!['auto','utf-8','euc-kr','utf-16le','utf-16be'].includes(encoding))throw Error('Invalid remote TXT input');
 const check=()=>signal?.throwIfAborted();
 async function bytes(start,end){check();const data=await (await file.readRange(start,end,signal)).arrayBuffer();check();if(data.byteLength!==end-start)throw Error('Remote text length mismatch');return data;}
 const header=new Uint8Array(await bytes(0,Math.min(4,file.size)));
 const detected=encoding==='auto'?(header[0]===255&&header[1]===254?'utf-16le':header[0]===254&&header[1]===255?'utf-16be':'utf-8'):encoding;
 async function pass(kind){
  const decoder=new TextDecoder(kind,{fatal:true}),encoder=new TextEncoder(),digest=new SHA256Stream(),index=new LocalChunkIndex(),segments=[];
  let buffer='',first=true,pendingCR=false,hasContent=false,chars=0;
  function decode(data,stream){try{return decoder.decode(data,{stream});}catch(e){if(e instanceof TypeError)throw new InvalidEncoding('Invalid text encoding');throw e;}}
  function append(part){if(!part)return;if(part.includes('\0'))throw Error('Text contains NUL');if(!hasContent&&part.trim())hasContent=true;chars+=part.length;digest.update(encoder.encode(part));buffer+=part;
   while(buffer.length>=SEG){const segment=buffer.slice(0,SEG);segments.push(segment);index.add(segment);buffer=buffer.slice(SEG);}
  }
  function accept(part){if(first&&part){part=part.replace(/^\uFEFF/,'');first=false;}if(pendingCR){part='\n'+(part.startsWith('\n')?part.slice(1):part);pendingCR=false;}if(part.endsWith('\r')){pendingCR=true;part=part.slice(0,-1);}append(part.replace(/\r\n?/g,'\n'));}
  for(let offset=0;offset<file.size;offset+=BLOCK){check();accept(decode(await bytes(offset,Math.min(file.size,offset+BLOCK)),true));}
  accept(decode(undefined,false));if(pendingCR)append('\n');check();if(!hasContent)throw Error('Empty TXT');
  if(buffer){segments.push(buffer);index.add(buffer);}const hash=digest.digestHex(),manifest=index.finish(id,hash);
  function readTextRange(start,end){check();if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||end>chars)throw Error('Invalid UTF-16 range');const out=[];for(let pos=start;pos<end;){const i=Math.floor(pos/SEG),stop=Math.min(end,(i+1)*SEG);out.push(segments[i].slice(pos-i*SEG,stop-i*SEG));pos=stop;}return out.join('');}
  return {hash,encoding:kind,manifest,readTextRange,chars,segments};
 }
 try{return await pass(detected);}catch(e){if(encoding==='auto'&&detected==='utf-8'&&e instanceof InvalidEncoding)return pass('euc-kr');throw e;}
}
