'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const zlib = require('zlib');
const { createIllustratedImageOptimizer, IMAGE_VARIANT_VERSION } = require('./illustrated-image-optimizer');
const nativeImage = require('./native-image-engine');
const {createComicReadBudget}=require('./comic-read-budget');
const {createIllustratedDimensionCache}=require('./illustrated-dimension-cache');
const { validSize, sniffImageSize } = require('./illustration-dimensions');
const presets = require('./illustrated-presets');
const { isImageZipPath, comicArchiveExtension } = presets;
const { comicImageType, classifyImageZipEntry } = require('../../public/scripts/rebuild/shared/comic-source-types.mjs');

const MAX_TEXT_BYTES = 100 * 1024 * 1024;
const MAX_IMAGE_BYTES = 24 * 1024 * 1024;
const MAX_NEW_DIMENSION_PROBES_PER_CHUNK = 64;
const MAX_MANIFEST_BYTES = 100 * 1024 * 1024;
// ZIP payloads can be very large because images remain inside the archive.
// Only the small directory and the requested entry are read into memory.
const MAX_DIRECTORY_BYTES = 256 * 1024 * 1024;
const MAX_ENTRIES = 1000000;
const IMAGE_NAME = /^illustrations\/[a-zA-Z0-9_-]{1,100}\.(?:webp|png|jpe?g|gif|avif)$/i;
const MAX_COMIC_PAGES = 2000;
const COMIC_PAGES_PER_CHUNK = 16;
const COMIC_PAGE_MARKER = '■\n\n';
const comicOrder = new Intl.Collator('en', { numeric:true, sensitivity:'base' });
const inFlight = new Map();
const CRC_TABLE = Uint32Array.from({ length:256 }, (_, index) => {
  let value = index;
  for (let i = 0; i < 8; i++) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  return value >>> 0;
});

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function isIllustratedBundle(filePath) {
  return !!presets.match(filePath);
}
const isComicArchive = filePath => !!comicArchiveExtension(filePath);
const fileFingerprint = stat => [stat.dev,stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs].join(':');

function comicImageName(name, bytes) {
  return bytes <= 512 && !!comicImageType(name) && !/[\\\u0000-\u001f]/.test(name)
    && name.split('/').every(part => part && !part.startsWith('.') && part !== '__MACOSX');
}

function bundleError(message, status = 422, details = {}) {
  const error = new Error(message);
  error.code = 'ILLUSTRATED_BUNDLE_INVALID';
  error.statusCode = status;
  if (details.entry) error.entry = String(details.entry).slice(0, 160);
  if (Number.isSafeInteger(details.size)) error.size = details.size;
  if (Number.isSafeInteger(details.maxBytes)) error.maxBytes = details.maxBytes;
  return error;
}

function safeZipNumber(value) {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw bundleError('ZIP offset is too large');
  return Number(value);
}

async function readExactly(handle, size, offset) {
  const bytes = Buffer.alloc(size);
  let done = 0;
  while (done < size) {
    const result = await handle.read(bytes, done, size - done, offset + done);
    if (!result.bytesRead) throw bundleError('ZIP entry truncated');
    done += result.bytesRead;
  }
  return bytes;
}

function zip64EntryValues(extra, compressed, uncompressed, localOffset) {
  if (compressed !== 0xffffffff && uncompressed !== 0xffffffff && localOffset !== 0xffffffff)
    return { compressed, uncompressed, localOffset };
  let cursor = 0;
  while (cursor + 4 <= extra.length) {
    const id = extra.readUInt16LE(cursor);
    const length = extra.readUInt16LE(cursor + 2);
    cursor += 4;
    if (cursor + length > extra.length) throw bundleError('ZIP64 extra field malformed');
    if (id === 1) {
      const end = cursor + length;
      const next = () => {
        if (cursor + 8 > end) throw bundleError('ZIP64 entry malformed');
        const value = safeZipNumber(extra.readBigUInt64LE(cursor));
        cursor += 8;
        return value;
      };
      if (uncompressed === 0xffffffff) uncompressed = next();
      if (compressed === 0xffffffff) compressed = next();
      if (localOffset === 0xffffffff) localOffset = next();
      return { compressed, uncompressed, localOffset };
    }
    cursor += length;
  }
  throw bundleError('ZIP64 entry metadata missing');
}

async function readZipIndex(filePath, options = {}) {
  options.signal?.throwIfAborted();
  const preset=options.preset || presets.match(filePath) || presets.builtin;
  const custom=preset.id!==presets.builtin.id;
  const handle = await fs.promises.open(filePath, (options.imageOnly || options.discover || custom) ? fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) : 'r');
  try {
    const stat = await handle.stat();
    if (stat.size < 22 || !Number.isSafeInteger(stat.size)) throw bundleError('ZIP 크기 또는 파일 구조를 처리할 수 없습니다.', 413, { size:stat.size });
    const tailSize = Math.min(stat.size, 65557);
    const tail = await readExactly(handle, tailSize, stat.size - tailSize);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === 0x06054b50 && i + 22 + tail.readUInt16LE(i + 20) === tail.length) { eocd = i; break; }
    }
    if (eocd < 0) throw bundleError('ZIP directory missing');
    let count = tail.readUInt16LE(eocd + 10);
    let size = tail.readUInt32LE(eocd + 12);
    let offset = tail.readUInt32LE(eocd + 16);
    if (tail.readUInt16LE(eocd + 4) || tail.readUInt16LE(eocd + 6)
      || count !== tail.readUInt16LE(eocd + 8)) throw bundleError('Multi-disk ZIP unsupported');
    if (count === 0xffff || size === 0xffffffff || offset === 0xffffffff) {
      const locatorAt = stat.size - tailSize + eocd - 20;
      if (locatorAt < 0) throw bundleError('ZIP64 locator missing');
      const locator = await readExactly(handle, 20, locatorAt);
      if (locator.readUInt32LE(0) !== 0x07064b50 || locator.readUInt32LE(4) !== 0 || locator.readUInt32LE(16) !== 1)
        throw bundleError('ZIP64 locator unsupported');
      const zip64At = safeZipNumber(locator.readBigUInt64LE(8));
      if (zip64At + 56 > locatorAt) throw bundleError('ZIP64 directory malformed');
      const record = await readExactly(handle, 56, zip64At);
      if (record.readUInt32LE(0) !== 0x06064b50 || record.readBigUInt64LE(4) < 44n
        || record.readUInt32LE(16) || record.readUInt32LE(20)
        || record.readBigUInt64LE(24) !== record.readBigUInt64LE(32)) throw bundleError('ZIP64 directory unsupported');
      count = safeZipNumber(record.readBigUInt64LE(32));
      size = safeZipNumber(record.readBigUInt64LE(40));
      offset = safeZipNumber(record.readBigUInt64LE(48));
      if (offset + size > zip64At) throw bundleError('ZIP64 directory overlaps records');
    }
    const directoryLimit = options.comic || options.discover ? 8 * 1024 * 1024 : MAX_DIRECTORY_BYTES;
    if (count > (options.comic || options.discover ? 10000 : MAX_ENTRIES) || size > directoryLimit || offset + size > stat.size || !Number.isSafeInteger(offset + size))
      throw bundleError('ZIP 중앙 목차가 허용 범위 또는 파일 경계를 벗어났습니다.', 413, { entry:'central-directory', size, maxBytes:directoryLimit });
    // Keep one bounded window instead of allocating the complete central directory.
    let window = Buffer.alloc(0);
    let windowStart = -1;
    async function directoryBytes(position, length) {
      options.signal?.throwIfAborted();
      if (position + length > size) throw bundleError('ZIP directory malformed');
      if (position < windowStart || position + length > windowStart + window.length) {
        windowStart = position;
        window = await readExactly(handle, Math.min(size - position, Math.max(1024 * 1024, length)), offset + position);
      }
      return window.subarray(position - windowStart, position - windowStart + length);
    }
    const entries = new Map();
    let pos = 0;
    for (let n = 0; n < count; n++) {
      if((n&255)===0)options.signal?.throwIfAborted();
      const header = await directoryBytes(pos, 46);
      if (header.readUInt32LE(0) !== 0x02014b50) throw bundleError('ZIP directory malformed');
      const flags = header.readUInt16LE(8);
      const method = header.readUInt16LE(10);
      const checksum = header.readUInt32LE(16);
      const nameLength = header.readUInt16LE(28);
      const extraLength = header.readUInt16LE(30);
      const commentLength = header.readUInt16LE(32);
      const length = 46 + nameLength + extraLength + commentLength;
      const record = await directoryBytes(pos, length);
      const nameBytes = record.subarray(46, 46 + nameLength);
      const name = nameBytes.toString('utf8');
      const imageKind = options.imageOnly ? classifyImageZipEntry(name,nameLength) : '';
      if (imageKind==='unsupported') throw bundleError('이미지 ZIP에는 지원하는 이미지 페이지만 넣을 수 있습니다.');
      const selected = options.discover ? presets.safeEntry(name) && /\.(?:txt|json|webp|png|jpe?g|gif|avif)$/i.test(name) : options.imageOnly ? imageKind==='page' : options.comic ? comicImageName(name, nameLength)
        : name === preset.textFile || name === preset.manifestFile || (!options.textOnly && (custom ? presets.imageEntry(preset,name) : IMAGE_NAME.test(name)));
      if (selected) {
        const { compressed, uncompressed, localOffset } = zip64EntryValues(
          record.subarray(46 + nameLength, 46 + nameLength + extraLength),
          header.readUInt32LE(20), header.readUInt32LE(24), header.readUInt32LE(42));
        if (entries.has(name) || (flags & (options.imageOnly || options.discover || custom ? 0x41 : 1)) || ![0, 8].includes(method)
          || !Number.isSafeInteger(localOffset + compressed) || localOffset + compressed > offset)
          throw bundleError('Unsupported ZIP entry');
        if (options.comic && entries.size >= MAX_COMIC_PAGES) throw bundleError('이미지 압축 파일은 최대 2,000페이지까지 열 수 있습니다.', 413);
        if (options.imageOnly && (!uncompressed || Math.max(compressed,uncompressed)>MAX_IMAGE_BYTES))
          throw bundleError('이미지 ZIP 페이지는 이미지당 24 MiB까지 지원합니다.', 413);
        entries.set(name, { name, method, checksum, compressed, uncompressed, localOffset, dataLimit:offset,
          ...(options.comic || custom || options.discover ? { nameBytes:Buffer.from(nameBytes) } : {}) });
      }
      pos += length;
    }
    if (pos !== size) throw bundleError('ZIP directory size mismatch');
    if (!options.discover && (options.comic ? !entries.size : !entries.has(preset.textFile) || (preset.manifestFile && !entries.has(preset.manifestFile))))
      throw bundleError(options.imageOnly ? 'ZIP에 지원하는 이미지 페이지가 없습니다.' : options.comic ? 'CBZ에 지원하는 이미지 페이지가 없습니다.' : 'ZIP needs book.txt and illustrations.json');
    return { entries, stat };
  } finally { await handle.close(); }
}

async function inspectImageZip(filePath) {
  return readZipIndex(filePath,{comic:true,imageOnly:true});
}

async function readEntry(filePath, entry, maxBytes, fingerprint = '', prefix = 0) {
  if (!entry) throw bundleError('ZIP 항목을 찾을 수 없습니다.');
  if (entry.uncompressed > maxBytes || entry.compressed > maxBytes)
    throw bundleError(`${entry.name} 항목이 허용 용량을 초과했습니다. ZIP 전체 용량과 별도로 적용되는 제한입니다.`, 413, { entry:entry.name, size:Math.max(entry.uncompressed,entry.compressed), maxBytes });
  // Highly repetitive, legitimate text can compress by more than 300:1.
  // The absolute compressed/uncompressed limits above, and inflateRaw's
  // maxOutputLength below, bound memory even if ZIP metadata is misleading.
  const handle = await fs.promises.open(filePath, fingerprint ? fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) : 'r');
  try {
    if (fingerprint && fileFingerprint(await handle.stat()) !== fingerprint) throw bundleError('ZIP 파일이 변경됐습니다.', 409);
    const header = await readExactly(handle, 30, entry.localOffset);
    if (header.readUInt32LE(0) !== 0x04034b50 || (header.readUInt16LE(6) & (fingerprint ? 0x41 : 1)) || header.readUInt16LE(8) !== entry.method) throw bundleError('ZIP local entry mismatch');
    const nameSize = header.readUInt16LE(26);
    const dataStart = entry.localOffset + 30 + nameSize + header.readUInt16LE(28);
    if (dataStart + entry.compressed > entry.dataLimit || nameSize > (entry.nameBytes ? 512 : 200)) throw bundleError('ZIP local entry exceeds bounds');
    const localName = await readExactly(handle, nameSize, entry.localOffset + 30);
    if (entry.nameBytes ? !localName.equals(entry.nameBytes) : localName.toString('utf8') !== entry.name) throw bundleError('ZIP local filename mismatch');
    // Header-only metadata is advisory: the actual page read still verifies
    // every byte, CRC and revision. Bound both compressed input and output.
    if(prefix){
      const input=await readExactly(handle,Math.min(entry.compressed,entry.method===0?prefix:prefix<=64?4096:256*1024),dataStart);
      let result=input;
      if(entry.method===8){
        const decoder=zlib.createInflateRaw({finishFlush:zlib.constants.Z_SYNC_FLUSH,chunkSize:16384});
        const parts=[];let length=0;decoder.end(input);
        try{for await(const part of decoder){const piece=part.subarray(0,prefix-length);parts.push(piece);length+=piece.length;if(length>=prefix)break;}}
        finally{decoder.destroy();}
        result=Buffer.concat(parts,length);
      }
      if(fingerprint&&fileFingerprint(await handle.stat())!==fingerprint)throw bundleError('ZIP 파일이 변경됐습니다.',409);
      return result;
    }
    const compressed = await readExactly(handle, entry.compressed, dataStart);
    const result = entry.method === 8
      ? await new Promise((resolve, reject) => zlib.inflateRaw(compressed, { maxOutputLength:fingerprint ? entry.uncompressed : maxBytes }, (error, data) => error ? reject(bundleError('ZIP entry decompression failed')) : resolve(data)))
      : compressed;
    if (result.length !== entry.uncompressed || crc32(result) !== entry.checksum) throw bundleError('ZIP entry checksum mismatch');
    if (fingerprint && fileFingerprint(await handle.stat()) !== fingerprint) throw bundleError('ZIP 파일이 변경됐습니다.', 409);
    return result;
  } finally { await handle.close(); }
}

async function discoverIllustratedPreset(source){
  const zip=await readZipIndex(source,{discover:true});
  const names=[...zip.entries.keys()],textFiles=names.filter(n=>/\.txt$/i.test(n)).slice(0,32),manifestFiles=names.filter(n=>/\.json$/i.test(n)).slice(0,32);
  const images=names.filter(n=>/\.(?:webp|png|jpe?g|gif|avif)$/i.test(n));
  const directories=[...new Set(images.map(n=>n.includes('/')?n.slice(0,n.lastIndexOf('/')+1):''))].slice(0,32);
  const jsonCandidates=[];
  for(const name of manifestFiles.slice(0,4)){
    const entry=zip.entries.get(name);if(Math.max(entry.uncompressed,entry.compressed)>1024*1024)continue;
    try{const parsed=JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(await readEntry(source,entry,1024*1024,fileFingerprint(zip.stat))));
      const paths=(obj,prefix='',depth=0,budget={n:0})=>{
        if(!obj||typeof obj!=='object'||Array.isArray(obj)||depth>=8||budget.n>=256)return [];
        const out=[];for(const key of Object.keys(obj).slice(0,64)){if(++budget.n>256)break;if(!/^[a-zA-Z0-9_-]{1,64}$/.test(key)||['__proto__','constructor','prototype'].includes(key))continue;
          const name=prefix?prefix+'.'+key:key;if(name.length>256)continue;const value=obj[key];out.push([name,value]);if(value&&typeof value==='object'&&!Array.isArray(value))out.push(...paths(value,name,depth+1,budget));}
        return out;
      };
      for(const [key,value] of paths(parsed))if(Array.isArray(value)&&value.length&&value[0]&&typeof value[0]==='object'){
        const fields=paths(value[0]).filter(([,v])=>v===null||typeof v!=='object').map(([k])=>k).slice(0,32),find=choices=>choices.map(choice=>fields.find(field=>field===choice||field.endsWith('.'+choice))).find(Boolean);
        jsonCandidates.push({manifestFile:name,arrayField:key,fields,offsetField:find(['utf16_offset','char_offset','byte_offset','offset','line'])||'',fileField:find(['file','path','image','src'])||'',availableField:find(['available'])||'',widthField:find(['width'])||'',heightField:find(['height'])||''});
        if(jsonCandidates.length>=32)break;
      }
    }catch(error){if(error.statusCode===409)throw error;}
    if(jsonCandidates.length>=32)break;
  }
  return {textFiles,manifestFiles,imageDirectories:directories,imageCount:images.length,jsonCandidates};
}

function normalizeIllustrations(manifest, entries, text) {
  let parsed;
  try { parsed=presets.interpretLegacy(text,manifest,entries); }
  catch(error){throw bundleError(error.message);}
  return parsed.items.map(({width,height,...item})=>({...item,dimensions:validSize(width,height)}));
}

function mapFormattedPositions(raw, items, formatter, options) {
  if (!items.length) return [];
  const canonical = formatter(raw, options).text;
  // Private-use sentinels do not become reader characters. Verify that formatting
  // around them produced exactly the canonical text before using their offsets.
  const marker = i => `\uE000${i.toString(36)}\uE001`;
  let cursor = 0;
  let marked = '';
  items.forEach((item, i) => { marked += raw.slice(cursor, item.offset) + marker(i); cursor = item.offset; });
  marked += raw.slice(cursor);
  const transformed = formatter(marked, options, { preservePositionMarkers:true }).text;
  const re = /\uE000([0-9a-z]+)\uE001/g;
  const found = new Set();
  let match;
  while ((match = re.exec(transformed))) found.add(parseInt(match[1], 36));
  const clean = transformed.replace(re, '');
  if (found.size !== items.length) return [];
  // Derive offsets without repeating the full formatting pass for every image.
  let removed = 0;
  const mapped = [];
  re.lastIndex = 0;
  while ((match = re.exec(transformed))) {
    const index = parseInt(match[1], 36);
    mapped[index] = { ...items[index], formattedOffset:match.index - removed };
    removed += match[0].length;
  }
  if (clean === canonical) return mapped;
  const aligned = alignOffsets(clean, canonical, mapped.map(item => item.formattedOffset));
  return aligned ? mapped.map((item, i) => ({ ...item, formattedOffset:aligned[i] })) : [];
}

// Sentinel insertion can preserve whitespace that the canonical formatter removes.
// Match source characters exactly and align whole whitespace runs in one pass.
// Never guess across a changed non-whitespace character.
function alignOffsets(withoutMarkers, canonical, offsets) {
  const mapped = [];
  let i = 0, j = 0, index = 0;
  const whitespace = value => !!value && /\s/u.test(value);
  while (i < withoutMarkers.length || j < canonical.length) {
    while (index < offsets.length && offsets[index] <= i) mapped[index++] = j;
    if (i < withoutMarkers.length && j < canonical.length && withoutMarkers[i] === canonical[j]) {
      i++; j++; continue;
    }
    if (!whitespace(withoutMarkers[i]) && !whitespace(canonical[j])) return null;
    const from = i, target = j;
    while (i < withoutMarkers.length && whitespace(withoutMarkers[i])) i++;
    while (j < canonical.length && whitespace(canonical[j])) j++;
    while (index < offsets.length && offsets[index] < i) {
      const ratio = (offsets[index] - from) / Math.max(1, i - from);
      mapped[index++] = target + Math.floor(ratio * (j - target));
    }
  }
  while (index < offsets.length) mapped[index++] = j;
  return mapped;
}

function createIllustratedBundleService({ cacheDir = path.join(os.tmpdir(), 'txt-reader-illustrated-cache'), libraryPath = '' } = {}) {
  const manifests = new Map();
  const coordinates = new Map();
  const comics = new Map(), comicLoads = new Map(), comicImageReads = new Map();
  const comicReadBudget=createComicReadBudget();
  const dimensionCacheDir=path.join(cacheDir,'comic-dimensions-v1');
  const cacheSlot=revision=>path.join(dimensionCacheDir,(parseInt(revision.slice(0,2),16)%16)+'.json');
  const dimensionWrites=new Map();
  async function readComicDimensions(revision,count){
    try{
      const file=cacheSlot(revision),stat=await fs.promises.lstat(file);
      if(!stat.isFile()||stat.size>128*1024)return new Map();
      const value=JSON.parse(await fs.promises.readFile(file,'utf8'));
      if(value.revision!==revision||!Array.isArray(value.pages)||value.pages.length>count)return new Map();
      return new Map(value.pages.flatMap(row=>{const [i,w,h]=Array.isArray(row)?row:[],size=validSize(w,h);return Number.isSafeInteger(i)&&i>=0&&i<count&&size&&w*h<=80_000_000?[[i,size]]:[];}));
    }catch{return new Map();}
  }
  function rememberComicDimension(comic,index,size){
    const old=comic.dimensions.get(index);comic.dimensions.set(index,size);
    if(old?.width!==size.width||old?.height!==size.height)comic.dimensionDirty++;
  }
  async function persistComicDimensions(comic,force=false){
    if(comic.cachePersist)return comic.cachePersist;
    const dirty=comic.dimensionDirty;
    if(!dirty||!force&&dirty<8)return;
    const target=cacheSlot(comic.imageRevision);
    // At most one writer per slot; collisions evict only disposable metadata.
    if(dimensionWrites.has(target))return;
    const data=JSON.stringify({revision:comic.imageRevision,pages:[...comic.dimensions].map(([i,d])=>[i,d.width,d.height])});
    const temp=target+'.'+crypto.randomBytes(8).toString('hex')+'.tmp';
    const job=(async()=>{try{await fs.promises.mkdir(dimensionCacheDir,{recursive:true});await fs.promises.writeFile(temp,data,{flag:'wx'});await fs.promises.rename(temp,target);comic.dimensionDirty=Math.max(0,comic.dimensionDirty-dirty);}
      catch{}finally{await fs.promises.unlink(temp).catch(()=>{});dimensionWrites.delete(target);comic.cachePersist=null;}})();
    comic.cachePersist=job;dimensionWrites.set(target,job);return job;
  }
  const imageOptimizer = createIllustratedImageOptimizer({ cacheDir:path.join(cacheDir, 'reader-images') });
  const illustratedDimensions=createIllustratedDimensionCache(readEntry);
  // Only a small number of comic image headers may be probed in parallel. Reuse each
  // answer for all occurrences of the same ZIP entry and for later chunks.
  function joinImageWork(jobs,key,work,signal,{priority=1,maxPending=36,onBusy}={}){
    signal?.throwIfAborted();
    let job=jobs.get(key);
    if(job?.controller.signal.aborted){
      // Let the abandoned task release its actual resources before retrying.
      return job.promise.catch(()=>{}).then(()=>{signal?.throwIfAborted();return joinImageWork(jobs,key,work,signal,{priority,maxPending,onBusy});});
    }
    if(!job){
      if(jobs.size>=maxPending){if(onBusy)return onBusy();throw bundleError('CBZ work busy',503);}
      job={controller:new AbortController(),waiters:0,priority,promise:null,settled:false};
      jobs.set(key,job);
      job.promise=Promise.resolve().then(()=>{job.controller.signal.throwIfAborted();return work(job);}).finally(()=>{
        job.settled=true;if(jobs.get(key)===job)jobs.delete(key);
      });
    }
    job.priority=Math.max(job.priority,priority);
    job.waiters++;
    return new Promise((resolve,reject)=>{
      let done=false;
      const finish=(error,value)=>{if(done)return;done=true;signal?.removeEventListener('abort',abort);job.waiters--;error?reject(error):resolve(value);};
      const abort=()=>{finish(signal.reason||new DOMException('Aborted','AbortError'));if(!job.waiters&&!job.settled)job.controller.abort();};
      job.promise.then(value=>finish(null,value),error=>finish(error));
      if(signal){signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();}
    });
  }
  let activeDimensionProbes = 0;
  const waitingDimensionProbes = [];
  function drainDimensionProbes(){
    while(activeDimensionProbes<2&&waitingDimensionProbes.length){
      let i=0;
      // Aged requests win in arrival order, otherwise choose highest live priority.
      if(Date.now()-waitingDimensionProbes[0].at<1000){
        for(let j=1;j<waitingDimensionProbes.length;j++)if(waitingDimensionProbes[j].job.priority>waitingDimensionProbes[i].job.priority)i=j;
      }
      const [item]=waitingDimensionProbes.splice(i,1),signal=item.job.controller.signal;
      signal.removeEventListener('abort',item.abort);activeDimensionProbes++;
      Promise.resolve().then(()=>{signal.throwIfAborted();return item.task();}).then(item.resolve,item.reject).finally(()=>{activeDimensionProbes--;drainDimensionProbes();});
    }
  }
  function boundedDimensionProbe(job,task){
    const signal=job.controller.signal;signal.throwIfAborted();
    if(waitingDimensionProbes.length>=64)return Promise.resolve(null);
    return new Promise((resolve,reject)=>{
      const item={job,task,resolve,reject,at:Date.now(),abort:null};
      item.abort=()=>{const i=waitingDimensionProbes.indexOf(item);if(i>=0){waitingDimensionProbes.splice(i,1);signal.removeEventListener('abort',item.abort);reject(signal.reason);drainDimensionProbes();}};
      signal.addEventListener('abort',item.abort,{once:true});waitingDimensionProbes.push(item);drainDimensionProbes();
    });
  }
  async function load(filePath, {preset:override,preview=false,uploadedSample=false}={}) {
    const preset=override||presets.match(filePath);
    if(!preset)throw bundleError('No illustrated preset matched');
    const custom=preset.id!==presets.builtin.id;
    const source = path.resolve(filePath);
    const stat = await fs.promises.lstat(source);
    if (!stat.isFile() || stat.isSymbolicLink()) throw bundleError('Illustrated ZIP must be a regular library file');
    if (libraryPath && !(preview&&uploadedSample)) {
      const [root, canonical] = await Promise.all([fs.promises.realpath(libraryPath), fs.promises.realpath(source)]);
      if (!canonical.startsWith(root + path.sep)) throw bundleError('Illustrated ZIP is outside the library', 403);
    }
    const fingerprint = fileFingerprint(stat);
    const signature = `${source}:${fingerprint}`+(custom?`:${presets.ruleRevision(preset)}`:'');
    const hot = preview?null:manifests.get(signature);
    if (hot && fs.existsSync(hot.bookPath)) return hot;
    if (!preview && inFlight.has(signature)) return inFlight.get(signature);
    const task = (async () => {
      const zip = await readZipIndex(source,{preset});
      const key = crypto.createHash('sha256').update(signature).digest('hex');
      const bookPath = path.join(cacheDir, `${key}.txt`);
      const bookEntry = zip.entries.get(preset.textFile);
      let cachedBook = null;
      try {
        const cachedStat = await fs.promises.stat(bookPath);
        if (!custom && !preview && cachedStat.isFile() && cachedStat.size === bookEntry.uncompressed && cachedStat.size <= MAX_TEXT_BYTES) {
          const bytes = await fs.promises.readFile(bookPath);
          if (crc32(bytes) === bookEntry.checksum) cachedBook = bytes;
        }
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
      const [bookBytes, manifestBytes] = await Promise.all([
        cachedBook || readEntry(source, bookEntry, MAX_TEXT_BYTES, fingerprint),
        preset.manifestFile?readEntry(source, zip.entries.get(preset.manifestFile), MAX_MANIFEST_BYTES, fingerprint):null
      ]);
      let raw, manifest;
      try {
        raw = presets.decodePresetText(preset,bookBytes);
        manifest = manifestBytes?JSON.parse(new TextDecoder('utf-8', { fatal:true }).decode(manifestBytes)):null;
      } catch { throw bundleError('Illustrated ZIP text encoding or manifest is invalid'); }
      let illustrations;
      if(custom){const normalized=presets.interpret(preset,raw,manifest,zip.entries);raw=normalized.raw;illustrations=normalized.items.map(item=>{const entry=zip.entries.get(item.file);if(!entry.uncompressed||Math.max(entry.uncompressed,entry.compressed)>MAX_IMAGE_BYTES)throw bundleError('Illustration entry exceeds image budget',413);return {...item,dimensions:validSize(item.width,item.height)};});}
      else illustrations=normalizeIllustrations(manifest,zip.entries,raw);
      const latest = await fs.promises.stat(source);
      if (fileFingerprint(zip.stat) !== fingerprint || fileFingerprint(latest) !== fingerprint) throw bundleError('ZIP changed while loading', 409);
      if(preview){
        const samples=[];
        for(const item of illustrations.slice(0,8)){
          const sample={file:item.file,offset:item.offset,before:raw.slice(Math.max(0,item.offset-60),item.offset),after:raw.slice(item.offset,item.offset+60)};
          const entry=zip.entries.get(item.file),mime=comicImageType(item.file);
          if(samples.length<3&&mime&&Math.max(entry.uncompressed,entry.compressed)<=128*1024){
            const data=await readEntry(source,entry,128*1024,fingerprint),size=sniffImageSize(data,path.extname(item.file).toLowerCase());
            if(size&&size.width*size.height<=2_000_000)sample.image=`data:${mime};base64,${data.toString('base64')}`;
          }
          samples.push(sample);
        }
        return {presetId:preset.id,textLength:raw.length,illustrations:illustrations.length,samples};
      }
      await fs.promises.mkdir(cacheDir, { recursive:true });
      const normalizedBytes=custom?Buffer.from(raw,'utf8'):bookBytes;
      if(normalizedBytes.length>MAX_TEXT_BYTES)throw bundleError('Normalized text exceeds size limit',413);
      if(custom){
        // Rule revision already partitions the path. Reuse only verified equal
        // bytes so an LRU eviction does not churn the downstream text cache.
        try{const existing=await fs.promises.lstat(bookPath);if(existing.isFile()&&!existing.isSymbolicLink()&&existing.size===normalizedBytes.length){
          const digest=crypto.createHash('sha256');for await(const part of fs.createReadStream(bookPath))digest.update(part);
          if(digest.digest('hex')===crypto.createHash('sha256').update(normalizedBytes).digest('hex'))cachedBook=true;
        }}catch(error){if(error.code!=='ENOENT')throw error;}
      }
      if (!cachedBook) {
        const temp = `${bookPath}.${process.pid}.${crypto.randomBytes(5).toString('hex')}.tmp`;
        try { await fs.promises.writeFile(temp, normalizedBytes); await fs.promises.rename(temp, bookPath); }
        finally { await fs.promises.rm(temp, { force:true }).catch(() => {}); }
      }
      const imageRevision = crypto.createHash('sha256').update(`${key}:${IMAGE_VARIANT_VERSION}`).digest('hex');
      const result = { source, signature, fingerprint, bookPath, raw, illustrations, entries:zip.entries, key, imageRevision };
      manifests.clear(); manifests.set(signature, result);
      coordinates.clear();
      return result;
    })().finally(() => {if(!preview)inFlight.delete(signature);});
    if(!preview)inFlight.set(signature, task);
    return task;
  }
  async function materialize(filePath) { return (await load(filePath)).bookPath; }

  function epubIllustration(bundle, name) {
    const entry = bundle.entries.get(name);
    const type = comicImageType(name);
    if (!type || !entry?.uncompressed || Math.max(entry.uncompressed, entry.compressed) > MAX_IMAGE_BYTES) return null;
    return {
      type, size:entry.uncompressed,
      async read() {
        const data = await readEntry(bundle.source, entry, MAX_IMAGE_BYTES, bundle.fingerprint);
        return sniffImageSize(data, path.extname(name).toLowerCase()) ? data : null;
      }
    };
  }
  async function loadComic(filePath) {
    const stat = await fs.promises.lstat(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) throw bundleError('CBZ 파일을 확인하세요.');
    const source = await fs.promises.realpath(filePath);
    if (libraryPath && !source.startsWith(await fs.promises.realpath(libraryPath) + path.sep))
      throw bundleError('CBZ 파일에 접근할 수 없습니다.', 403);
    const fingerprint = fileFingerprint(stat);
    const signature = JSON.stringify(['cbz-v1', source, fingerprint]);
    const hot = comics.get(signature);
    if (hot) { comics.delete(signature); comics.set(signature, hot); return hot; }
    if (comicLoads.has(signature)) return comicLoads.get(signature);
    if (comicLoads.size >= 4) throw bundleError('다른 CBZ를 열고 있습니다. 잠시 후 다시 시도하세요.', 503);
    const task = (async () => {
      const zip = isImageZipPath(filePath) ? await inspectImageZip(source) : await readZipIndex(source, { comic:true });
      if (fileFingerprint(zip.stat) !== fingerprint || fileFingerprint(await fs.promises.lstat(source)) !== fingerprint)
        throw bundleError('CBZ 파일이 변경됐습니다.', 409);
      const pages = [...zip.entries.values()].sort((a,b) => comicOrder.compare(a.name,b.name) || (a.name < b.name ? -1 : 1));
      if (pages.some(page => !page.uncompressed || Math.max(page.compressed, page.uncompressed) > MAX_IMAGE_BYTES))
        throw bundleError('CBZ 페이지는 이미지당 24 MiB까지 지원합니다.', 413);
      const text = COMIC_PAGE_MARKER.repeat(pages.length), chunkBounds = [];
      for (let i = 0; i < pages.length; i += COMIC_PAGES_PER_CHUNK)
        chunkBounds.push([i * COMIC_PAGE_MARKER.length, Math.min(pages.length, i + COMIC_PAGES_PER_CHUNK) * COMIC_PAGE_MARKER.length]);
      const imageRevision = crypto.createHash('sha256').update(signature + IMAGE_VARIANT_VERSION).digest('hex');
      const entry = { storage:'memory', text, chunkBounds, totalChars:text.length, textHash:imageRevision, statSig:signature };
      const dimensions=await readComicDimensions(imageRevision,pages.length);
      const comic = { source, fingerprint, signature, pages, imageRevision, entry, dimensions, dimensionDirty:0, dimensionJobs:new Map() };
      comics.set(signature, comic);
      if (comics.size > 6) comics.delete(comics.keys().next().value);
      return comic;
    })().finally(() => comicLoads.delete(signature));
    comicLoads.set(signature, task);
    return task;
  }
  // No archive-wide eager extraction. Each content chunk probes its own
  // entries, with at most two concurrent metadata readers across works.
  async function comicPageDimensions(comic,index,signal,priority){
    signal?.throwIfAborted();
    if(comic.dimensions.has(index))return comic.dimensions.get(index);
    const page=comic.pages[index];if(!page)return null;
    return joinImageWork(comic.dimensionJobs,index,job=>boundedDimensionProbe(job,async()=>{
      const signal=job.controller.signal;
      signal.throwIfAborted();
      try{
        const ext=path.extname(page.name).toLowerCase();
        const bytes=await readEntry(comic.source,page,MAX_IMAGE_BYTES,comic.fingerprint,/^\.jpe?g$/.test(ext)?256*1024:64);
        signal.throwIfAborted();
        let size=sniffImageSize(bytes,ext);
        if(!size&&/^\.jpe?g$/.test(ext)&&page.uncompressed>bytes.length){
          signal?.throwIfAborted();
          size=await comicReadBudget.run(page.compressed+page.uncompressed,async()=>sniffImageSize(await readEntry(comic.source,page,MAX_IMAGE_BYTES,comic.fingerprint),ext),{signal});
        }
        signal.throwIfAborted();
        const valid=size&&size.width*size.height<=80_000_000?size:null;
        if(valid&&!comic.dimensions.has(index))rememberComicDimension(comic,index,valid);
        return comic.dimensions.get(index)||null;
      }catch(error){if(signal.aborted)throw signal.reason||error;return null;}
    }),signal,{priority,maxPending:66,onBusy:()=>null});
  }
  async function comicPagesForChunk(comic, range, srcBase,{signal,priority=2}={}) {
    const length = COMIC_PAGE_MARKER.length, first = range.start / length, last = range.end / length;
    const result=[];
    for(let index=first;index<last;index++){
      signal?.throwIfAborted();
      const dimensions=await comicPageDimensions(comic,index,signal,priority);
      result.push({id:'cbz-page-'+(index+1),offset:(index-first)*length,src:`${srcBase}/${index}?rev=${comic.imageRevision}`,encodedBytes:comic.pages[index].uncompressed,...(dimensions||{})});
    }
    signal?.throwIfAborted();
    await persistComicDimensions(comic,last-first>4);signal?.throwIfAborted();return result;
  }
  async function forChunk(filePath, range, formatter, options, srcBase,{signal}={}) {
    signal?.throwIfAborted();
    const bundle = await load(filePath);
    const optionKey = JSON.stringify(options || {});
    const key = bundle.signature + ':' + optionKey;
    let mapped = coordinates.get(key);
    if (!mapped) {
      mapped = mapFormattedPositions(bundle.raw, bundle.illustrations, formatter, options);
      coordinates.set(key, mapped);
      if (coordinates.size > 4) coordinates.delete(coordinates.keys().next().value);
    }
    const start = Number(range?.start) || 0;
    const end = Number(range?.end) || 0;
    const result = [];
    // An image exactly at the end belongs to the next chunk, except at EOF.
    let lo = 0, hi = mapped.length;
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (mapped[mid].formattedOffset < start) lo = mid + 1; else hi = mid; }
    for (let i = lo; i < mapped.length; i++) {
      const item = mapped[i];
      const atFinalEnd = Number(range?.currentChunk) === Number(range?.totalChunks) && item.formattedOffset === end;
      if (item.formattedOffset >= end && !atFinalEnd) break;
      result.push({ id:item.id, offset:item.formattedOffset - start, src:`${srcBase}/${encodeURIComponent(item.index)}?rev=${bundle.imageRevision}`,
        __item:item });
    }
    // Resolve only images present in this chunk, not all images in a huge ZIP.
    // No guessed size: a malformed/unrecognized image keeps the old fallback.
    const scheduled=new Set();let cursor=0,stopped=false;
    async function worker(){
      while(!stopped&&cursor<result.length){
        signal?.throwIfAborted();
        const image=result[cursor++],item=image.__item;
        const known=illustratedDimensions.known(bundle,item);
        const allowed=known||scheduled.has(item.file)||scheduled.size<MAX_NEW_DIMENSION_PROBES_PER_CHUNK;
        if(!known&&allowed)scheduled.add(item.file);
        const dimensions=allowed?await illustratedDimensions.get(bundle,item):null;
        delete image.__item;
        if(dimensions){image.width=dimensions.width;image.height=dimensions.height;}
      }
    }
    try{await Promise.all([worker(),worker()]);}finally{stopped=true;}
    signal?.throwIfAborted();
    return result;
  }
  async function image(filePath, index, width = 1200, { display = false, revision, signal } = {}) {
    signal?.throwIfAborted();
    if (isComicArchive(filePath)) {
      const comic = await loadComic(filePath), page = comic.pages[index];
      signal?.throwIfAborted();
      if (!page || revision && revision !== comic.imageRevision) return null;
      const key = comic.imageRevision + '-' + index;
      const weight=page.uncompressed+page.compressed;
      return joinImageWork(comicImageReads,key,job=>comicReadBudget.run(weight,()=>{
        job.controller.signal.throwIfAborted();return readEntry(comic.source,page,MAX_IMAGE_BYTES,comic.fingerprint);
      },{signal:job.controller.signal}).then(data=>{
        job.controller.signal.throwIfAborted();
        const extension = path.extname(page.name).toLowerCase(), size = sniffImageSize(data, extension);
        if (!size || size.width * size.height > 80_000_000) throw bundleError('이미지의 형식 또는 크기를 확인하세요.');
        rememberComicDimension(comic,index,size);
        void persistComicDimensions(comic);
        return { data, mime:comicImageType(page.name), etag:'"cbz-'+key+'"', variant:'original', revision:comic.imageRevision };
      }),signal);
    }
    const bundle = await load(filePath);
    signal?.throwIfAborted();
    if(revision && revision!==bundle.imageRevision)return null;
    const item = bundle.illustrations.find(entry => entry.index === Number(index));
    if (!item) return null;
    const entry = bundle.entries.get(item.file);
    const result = await imageOptimizer.get({ signature:bundle.signature, name:item.file, checksum:entry.checksum,
      width, display, loadOriginal:async()=>{
        const data=await readEntry(bundle.source,entry,MAX_IMAGE_BYTES,bundle.fingerprint);
        const size=sniffImageSize(data,path.extname(item.file).toLowerCase());
        if(size)illustratedDimensions.remember(bundle,item.file,size);
        return data;
      } });
    signal?.throwIfAborted();
    return {...result,revision:bundle.imageRevision};
  }
  // Explicit thumbnail requests never return the original as fallback. Reuse
  // the existing isolated single-job engine; no new decoder or disk format.
  const comicThumbs=new Map();let comicThumbBytes=0,comicThumbBusy=false;
  const comicRenderJobs=new Map();
  function shareComicRender(key,work,signal){return joinImageWork(comicRenderJobs,key,job=>work(job.controller.signal),signal);}
  async function comicThumbnail(filePath,index,revision,{signal}={}){
    signal?.throwIfAborted();
    if(!/^[a-f0-9]{64}$/.test(String(revision||''))||!nativeImage.enabled())return null;
    const comic=await loadComic(filePath);
    signal?.throwIfAborted();
    if(comic.imageRevision!==revision||!comic.pages[index])return null;
    const key=revision+'-'+index;
    const cached=comicThumbs.get(key);
    if(cached){comicThumbs.delete(key);comicThumbs.set(key,cached);return cached;}
    return shareComicRender(`thumb:${key}`,async signal=>{
    if(comicThumbBusy||!nativeImage.engine.available())throw bundleError('CBZ thumbnail busy',503);
    comicThumbBusy=true;
    try{
      const original=await image(filePath,index,'original',{revision,signal});
    signal.throwIfAborted();
      if(!original)return null;
      const data=await nativeImage.engine.render({kind:'cover',data:original.data,width:160,quality:75,maxPixels:8*1024*1024,maxOutputBytes:128*1024},3500);
      signal.throwIfAborted();
      const size=data&&sniffImageSize(data,'.webp');
      if(!size||size.width>160||size.height>320||data.length>128*1024)return null;
      const result={data,mime:'image/webp',etag:'"cbz-thumb-v1192-'+crypto.createHash('sha256').update(data).digest('hex')+'"',variant:'comic-thumbnail',revision};
      comicThumbs.set(key,result);comicThumbBytes+=data.length;
      while(comicThumbs.size>64||comicThumbBytes>2*1024*1024){const oldest=comicThumbs.keys().next().value;comicThumbBytes-=comicThumbs.get(oldest).data.length;comicThumbs.delete(oldest);}
      return result;
    }finally{comicThumbBusy=false;}
    },signal);
  }
  // Separate URL policy and bounded LRU; never persist a reduced page as an
  // original. Unsupported formats, busy engine, or non-beneficial results
  // return the already-read original without a second ZIP read.
  const comicPreviews=new Map();let comicPreviewBytes=0;
  async function comicDisplayPreview(filePath,index,width,revision,{signal}={}){
    signal?.throwIfAborted();
    if(![1200,2048,4096].includes(width)||! /^[a-f0-9]{64}$/.test(String(revision||'')))return null;
    const comic=await loadComic(filePath);
    signal?.throwIfAborted();
    if(comic.imageRevision!==revision||!comic.pages[index])return null;
    const key=revision+'-'+index+'-'+width;
    const cached=nativeImage.enabled()?comicPreviews.get(key):null;
    if(cached){comicPreviews.delete(key);comicPreviews.set(key,cached);return cached;}
    return shareComicRender(`preview:${key}`,async signal=>{
    const original=await image(filePath,index,'original',{revision,signal});
    signal.throwIfAborted();
    if(!original||!nativeImage.engine.available()||comicThumbBusy||original.data.length<32768)return original;
    const size=sniffImageSize(original.data,path.extname(comic.pages[index].name).toLowerCase());
    if(!size||size.width<=width||size.width*size.height>8*1024*1024)return original;
    comicThumbBusy=true;
    try{
      const data=await nativeImage.engine.render({kind:'comic-preview',data:original.data,width,maxPixels:8*1024*1024,maxOutputBytes:Math.min(4*1024*1024,original.data.length-1)},3500);
      signal.throwIfAborted();
      const out=data&&sniffImageSize(data,'.webp');
      if(!out||out.width!==width||out.height!==Math.round(size.height*width/size.width)||data.length>=original.data.length)return original;
      const result={data,mime:'image/webp',etag:'"cbz-preview-v1192-'+crypto.createHash('sha256').update(data).digest('hex')+'"',variant:'comic-preview',revision};
      comicPreviews.set(key,result);comicPreviewBytes+=data.length;
      while(comicPreviews.size>16||comicPreviewBytes>8*1024*1024){const oldest=comicPreviews.keys().next().value;comicPreviewBytes-=comicPreviews.get(oldest).data.length;comicPreviews.delete(oldest);}
      return result;
    }finally{comicThumbBusy=false;}
    },signal);
  }
  function isCachePathInUse(candidate) {
    const resolved=path.resolve(candidate);
    if (inFlight.size && resolved.startsWith(path.resolve(cacheDir)+path.sep)) return true;
    return [...manifests.values()].some(bundle=>path.resolve(bundle.bookPath)===resolved || resolved.startsWith(path.resolve(bundle.bookPath)+'.'));
  }
  return { illustrationDimensionDiagnostics:illustratedDimensions.diagnostics, comicReadDiagnostics:comicReadBudget.diagnostics, isIllustratedBundle, isComicArchive, previewPreset:(file,preset)=>load(file,{preset,preview:true}), discoverPreset:discoverIllustratedPreset, previewUploadedPreset:(file,preset)=>load(file,{preset,preview:true,uploadedSample:true}), load, loadComic, comicPagesForChunk, materialize, epubIllustration, forChunk, image, comicThumbnail, comicDisplayPreview, imageOptimizer, isCachePathInUse };
}

module.exports = { createIllustratedBundleService, isIllustratedBundle, isComicArchive, inspectImageZip, readZipIndex, mapFormattedPositions };
