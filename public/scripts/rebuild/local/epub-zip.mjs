const MiB = 1024 ** 2;
const utf8 = new TextDecoder('utf-8', { fatal:true });
const crcTable = Uint32Array.from({ length:256 }, (_, value) => {
  for (let i = 0; i < 8; i++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value >>> 0;
});
const invalid = () => new Error('EPUB 압축 파일이 손상됐거나 지원하지 않는 형식입니다.');
const encrypted = () => new Error('DRM 또는 암호화된 EPUB은 가져올 수 없습니다.');

const sliceAt=(file,start,end)=>file.readRange?file.readRange(start,end):file.slice(start,end);
async function bytesAt(file, start, length, signal, badZip) {
  signal?.throwIfAborted();
  const bytes = new Uint8Array(await (await sliceAt(file,start,start+length)).arrayBuffer());
  signal?.throwIfAborted();
  if (bytes.length !== length) throw badZip();
  return bytes;
}

async function inflate(part, size, signal, badZip, format) {
  let decoder;
  try { decoder = new DecompressionStream('deflate-raw'); }
  catch { throw new Error('이 브라우저는 압축된 '+format+' 가져오기를 지원하지 않습니다.'); }
  const reader = part.stream().pipeThrough(decoder).getReader();
  const output = new Uint8Array(size);
  let length = 0;
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal?.addEventListener('abort', cancel, { once:true });
  try {
    for (;;) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      signal?.throwIfAborted();
      if (done) break;
      if (length + value.length > size) throw badZip();
      output.set(value, length);
      length += value.length;
    }
    if (length !== size) throw badZip();
    return output;
  } finally {
    signal?.removeEventListener('abort', cancel);
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function openReadingZip(file, { signal, select, classify, format='EPUB' } = {}) {
  const comic = format === 'CBZ' || format === 'ZIP' || format === 'Illustrated TXT';
  const badZip = select ? () => new Error(format+' 압축 파일이 손상됐거나 지원하지 않는 형식입니다.') : invalid;
  const decodeName = select ? new TextDecoder() : utf8;
  const tail = await bytesAt(file, Math.max(0, file.size - 65557), Math.min(file.size, 65557), signal, badZip);
  const end = new DataView(tail.buffer);
  let at = tail.length - 22;
  while (at >= 0 && (end.getUint32(at, true) !== 0x06054b50 || at + 22 + end.getUint16(at + 20, true) !== tail.length)) at--;
  if (at < 0 || end.getUint16(at + 4, true) || end.getUint16(at + 6, true)) throw badZip();
  let count = end.getUint16(at + 10, true);
  let directorySize = end.getUint32(at + 12, true), directoryStart = end.getUint32(at + 16, true);
  let directoryEnd=file.size-tail.length+at;
  const safe64=(view,pos)=>{const n=view.getBigUint64(pos,true);if(n>BigInt(Number.MAX_SAFE_INTEGER))throw badZip();return Number(n);};
  const zip64Allowed=format==='Illustrated TXT';
  if(count!==end.getUint16(at+8,true))throw badZip();
  if(count===0xffff||directorySize===0xffffffff||directoryStart===0xffffffff){
    if(!zip64Allowed||directoryEnd<20)throw badZip();
    const locator=new DataView((await bytesAt(file,directoryEnd-20,20,signal,badZip)).buffer);
    if(locator.getUint32(0,true)!==0x07064b50||locator.getUint32(4,true)||locator.getUint32(16,true)!==1)throw badZip();
    const recordAt=safe64(locator,8);
    if(recordAt>directoryEnd-76)throw badZip();
    const record=new DataView((await bytesAt(file,recordAt,56,signal,badZip)).buffer);
    if(record.getUint32(0,true)!==0x06064b50||safe64(record,4)<44||safe64(record,4)!==directoryEnd-20-recordAt-12||record.getUint32(16,true)||record.getUint32(20,true)||safe64(record,24)!==safe64(record,32))throw badZip();
    const c=safe64(record,32),sz=safe64(record,40),st=safe64(record,48);
    if(count!==0xffff&&count!==c||directorySize!==0xffffffff&&directorySize!==sz||directoryStart!==0xffffffff&&directoryStart!==st)throw badZip();
    count=c;directorySize=sz;directoryStart=st;directoryEnd=recordAt;
  }
  if (!count || count > (comic ? 10000 : 4096) || directorySize > (comic ? 8 : 2) * MiB
    || directoryStart>directoryEnd||directorySize!==directoryEnd-directoryStart) throw badZip();
  const directory = new DataView((await bytesAt(file, directoryStart, directorySize, signal, badZip)).buffer);
  const entries = new Map();
  let cursor = 0;
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > directorySize || directory.getUint32(cursor, true) !== 0x02014b50) throw badZip();
    const flags = directory.getUint16(cursor + 8, true), method = directory.getUint16(cursor + 10, true);
    const crc = directory.getUint32(cursor + 16, true), nameLength = directory.getUint16(cursor + 28, true);
    let packed = directory.getUint32(cursor + 20, true),size = directory.getUint32(cursor + 24, true),offset = directory.getUint32(cursor + 42, true);
    const extraLength=directory.getUint16(cursor+30,true);
    const next = cursor + 46 + nameLength + directory.getUint16(cursor + 30, true) + directory.getUint16(cursor + 32, true);
    if (next > directorySize || !nameLength || nameLength > 2048 || directory.getUint16(cursor + 34, true)) throw badZip();
    if(packed===0xffffffff||size===0xffffffff||offset===0xffffffff){
      if(!zip64Allowed)throw badZip();
      let e=cursor+46+nameLength,stop=e+extraLength,found=false;
      while(e+4<=stop){const tag=directory.getUint16(e,true),len=directory.getUint16(e+2,true);e+=4;if(e+len>stop)throw badZip();
        if(tag===1){if(found)throw badZip();found=true;let n=e;const read64=()=>{if(n+8>e+len)throw badZip();const v=safe64(directory,n);n+=8;return v;};
          if(size===0xffffffff)size=read64();if(packed===0xffffffff)packed=read64();if(offset===0xffffffff)offset=read64();
        }e+=len;
      }
      if(!found||e!==stop)throw badZip();
    }
    if(offset>directoryStart-30||packed>directoryStart)throw badZip();
    const nameBytes = new Uint8Array(directory.buffer, cursor + 46, nameLength);
    const name = decodeName.decode(nameBytes);
    const parts = name.replace(/\/$/, '').split('/');
    const unsafe = /[\\\u0000-\u001f\u007f]/.test(name) || parts.some(part => !part || part === '.' || part === '..');
    cursor = next;
    const imageKind=classify?.(name,nameLength);
    if (imageKind==='unsupported') throw new Error('이미지 ZIP에는 지원하는 이미지 페이지만 넣을 수 있습니다.');
    if (imageKind==='ignore' || !classify && select && (unsafe || !select(name,nameLength,parts))) continue;
    if (unsafe || entries.has(name) || (method !== 0 && method !== 8)) throw badZip();
    if (flags & 0x41) throw select ? badZip() : encrypted();
    entries.set(name, { flags, method, crc, packed, size, offset, nameBytes:select ? nameBytes.slice() : nameBytes });
  }
  if (cursor !== directorySize) throw badZip();

  async function read(name, limit, { signal:readSignal=signal, mime, prefix=0 } = {}) {
    const entry = entries.get(name);
    if (!entry || entry.size > limit || (select && entry.packed > limit + 65536)) throw new Error(format+' 안의 파일이 없거나 허용 크기를 초과했습니다.');
    const { offset, size, packed, method, flags, crc, nameBytes } = entry;
    const nameLength = nameBytes.length;
    const header = new DataView((await bytesAt(file, offset, 30, readSignal, badZip)).buffer);
    const extra = header.getUint16(28, true);
    const start = offset + 30 + nameLength + extra;
    if (header.getUint32(0, true) !== 0x04034b50 || header.getUint16(6, true) !== flags || header.getUint16(8, true) !== method
      || header.getUint16(26, true) !== nameLength || start + packed > directoryStart || (!select && name === 'mimetype' && extra)) throw badZip();
    const localName = await bytesAt(file, offset + 30, nameLength, readSignal, badZip);
    if (nameBytes.some((byte, index) => localName[index] !== byte) || (!method && packed !== size)) throw badZip();
    if(comic&&prefix>0){
      const length=Math.min(size,prefix,256*1024);
      if(!method)return bytesAt(file,start,length,readSignal,badZip);
      // Feed bounded input in small pieces; stop at the requested header.
      let position=0;const maxInput=Math.min(packed,prefix<=64?4096:256*1024);
      const input=new ReadableStream({async pull(controller){
        try{readSignal?.throwIfAborted();if(position>=maxInput){controller.close();return;}
          const n=Math.min(file.readRange?32*1024:1024,maxInput-position),part=await bytesAt(file,start+position,n,readSignal,badZip);position+=n;controller.enqueue(part);
        }catch(e){controller.error(e);}
      }});
      const decoder=input.pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      const output=new Uint8Array(length);let used=0;
      const cancel=()=>{void decoder.cancel().catch(()=>{});};readSignal?.addEventListener('abort',cancel,{once:true});
      try{while(used<length){readSignal?.throwIfAborted();const {done,value}=await decoder.read();if(done)break;const take=value.subarray(0,length-used);output.set(take,used);used+=take.length;}return output.subarray(0,used);}
      finally{readSignal?.removeEventListener('abort',cancel);await decoder.cancel().catch(()=>{});decoder.releaseLock();}
    }
    const data = method === 0 ? await bytesAt(file, start, size, readSignal, badZip) : await inflate(await sliceAt(file,start,start+packed), size, readSignal, badZip, format);
    let actual = 0xffffffff;
    for (const byte of data) actual = (actual >>> 8) ^ crcTable[(actual ^ byte) & 255];
    if (((actual ^ 0xffffffff) >>> 0) !== crc) throw badZip();
    return mime ? { data, blob:method === 0&&!file.readRange ? file.slice(start,start+size,mime) : new Blob([data],{type:mime}) } : data;
  }

  const type = entries.get('mimetype');
  if (!select && (!type || type.offset !== 0 || type.method !== 0 || utf8.decode(await read('mimetype', 20)) !== 'application/epub+zip')) throw invalid();
  return { read, sizeOf:name => entries.get(name)?.size,
    ...(comic ? { names:[...entries.keys()], packedSizeOf:name=>entries.get(name)?.packed } : {}) };
}

export const openEpubZip = (file, { signal } = {}) => openReadingZip(file,{signal});
export const openComicZip = (file, select, { signal, classify } = {}) => openReadingZip(file,{signal,format:classify?'ZIP':'CBZ',select,classify});
export const openDocumentZip = (file, select, { signal,format } = {}) => openReadingZip(file,{signal,format,select});

export const openIllustratedZip = (file, select, {signal}={}) => openReadingZip(file,{signal,format:'Illustrated TXT',select});
