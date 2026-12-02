import { openComicZip } from './epub-zip.mjs';
import { getLocalComicArchive, saveLocalComic, loadLocalState, updateLocalState } from './library-store.mjs';
import { safeLocalTxtName } from './txt-export.mjs';
import { isIllustratedZipName, isImageZipPath, comicImageType, classifyImageZipEntry, rasterSize } from '../shared/comic-source-types.mjs';

const MiB = 1024 ** 2;
const MAX_PAGE_BYTES = 24 * MiB;
const MARKER = '■\n\n';
const PAGES_PER_CHUNK = 4;
const order = new Intl.Collator('en', { numeric:true, sensitivity:'base' });

export async function openLocalComic(file,{signal,imageZip=isImageZipPath(file.name),dimensionRevision}={}) {
  if(!imageZip&&isIllustratedZipName(file.name))throw new Error('TXT+일러스트 ZIP은 서버 서재에서 열 수 있습니다.');
  const format=imageZip?'ZIP':'CBZ';
  const invalidPage=()=>new Error(format+' 이미지의 형식 또는 크기를 확인하세요.');
  const classify=imageZip?classifyImageZipEntry:undefined;
  const select=(name,bytes,parts)=>bytes<=512 && !!comicImageType(name) && parts.every(part=>!part.startsWith('.') && part!=='__MACOSX');
  const zip = await openComicZip(file,select,{signal,classify});
  const names = zip.names.sort((a,b)=>order.compare(a,b) || (a<b?-1:1));
  if (!names.length) throw new Error(format+'에 지원하는 이미지 페이지가 없습니다.');
  if (names.length > 2000) throw new Error(format+'는 최대 2,000페이지까지 열 수 있습니다.');
  for (const name of names) {
    const size = zip.sizeOf(name);
    if (!size || Math.max(size,zip.packedSizeOf(name)) > MAX_PAGE_BYTES) throw new Error(format+' 페이지는 이미지당 24 MiB까지 지원합니다.');
  }
  const dimensions=new Map(),dirty=new Map();let saving=null;
  const cacheKey=/^[a-f0-9]{64}$/.test(dimensionRevision||'')?'comic-dimensions.v1:'+(parseInt(dimensionRevision.slice(0,2),16)%16):null;
  const valid=(i,width,height)=>Number.isSafeInteger(i)&&i>=0&&i<names.length&&Number.isSafeInteger(width)&&Number.isSafeInteger(height)&&width>0&&height>0&&width<=32768&&height<=32768&&width*height<=80_000_000;
  if(cacheKey){const saved=await loadLocalState(cacheKey).catch(()=>null);signal?.throwIfAborted();
    if(saved?.revision===dimensionRevision&&Array.isArray(saved.pages)&&saved.pages.length<=names.length)for(const row of saved.pages){const [i,w,h]=Array.isArray(row)?row:[];if(valid(i,w,h))dimensions.set(i,{width:w,height:h});}
  }
  function remember(index,size){const old=dimensions.get(index);dimensions.set(index,size);if(cacheKey&&(old?.width!==size.width||old?.height!==size.height))dirty.set(index,size);}
  function persistDimensions(force=false){
    if(saving)return saving;
    if(!cacheKey||!dirty.size||!force&&dirty.size<8)return Promise.resolve();
    const batch=new Map(dirty);
    saving=updateLocalState(cacheKey,current=>{
      const merged=new Map();if(current.revision===dimensionRevision&&Array.isArray(current.pages)&&current.pages.length<=names.length)for(const row of current.pages){const [i,w,h]=Array.isArray(row)?row:[];if(valid(i,w,h))merged.set(i,[i,w,h]);}
      for(const [i,size] of batch)merged.set(i,[i,size.width,size.height]);
      return {revision:dimensionRevision,pages:[...merged.values()]};
    }).then(()=>{for(const [i,size] of batch)if(dirty.get(i)===size)dirty.delete(i);}).catch(()=>{}).finally(()=>{saving=null;});return saving;
  }
  return {
    persistDimensions,
    count:names.length,
    async readDimensions(index,readSignal=signal){
      readSignal?.throwIfAborted();if(dimensions.has(index))return dimensions.get(index);
      const name=names[index];if(!name)return null;
      try{const mime=comicImageType(name),data=await zip.read(name,MAX_PAGE_BYTES,{signal:readSignal,prefix:mime==='image/jpeg'?256*1024:64});
        let dimensionsFound=rasterSize(data,mime);
        if(!dimensionsFound.length&&mime==='image/jpeg'&&zip.sizeOf(name)>data.length)dimensionsFound=rasterSize(await zip.read(name,MAX_PAGE_BYTES,{signal:readSignal}),mime);
        const [width,height]=dimensionsFound;const size=width&&height&&width<=32768&&height<=32768&&width*height<=80_000_000?{width,height}:null;
        if(size)remember(index,size);return size;
      }catch(e){readSignal?.throwIfAborted();return null;}
    },
    async readPage(index,readSignal=signal,{maxPixels=80_000_000,withDimensions=false}={}) {
      const name = names[index];
      if (!name) throw invalidPage();
      const { data, blob } = await zip.read(name,MAX_PAGE_BYTES,{signal:readSignal,mime:comicImageType(name)});
      const [width,height] = rasterSize(data,blob.type);
      if (!width || !height || width>32768 || height>32768 || width*height>Math.min(80_000_000,maxPixels)) throw invalidPage();
      remember(index,{width,height});
      return withDimensions?{blob,width,height}:blob;
    }
  };
}

export function localComicContent(book,count) {
  const chunks = [];
  for(let start=0;start<count;start+=PAGES_PER_CHUNK) {
    const blockCount = Math.min(PAGES_PER_CHUNK,count-start), charStart = start*MARKER.length;
    const blocks = Array.from({length:blockCount},(_,index)=>{
      const offset = index*MARKER.length;
      return {index,localCharStart:offset,localCharEnd:offset+1,charStart:charStart+offset,charEnd:charStart+offset+1};
    });
    chunks.push({chunk:chunks.length+1,charStart,charEnd:charStart+blockCount*MARKER.length,blockStart:start,blockCount,blocks});
  }
  const text = MARKER.repeat(count);
  return {text,manifest:{version:1,novelId:book.id,sourceType:'single',totalChunks:chunks.length,totalBlocks:count,
    totalChars:text.length,contentHash:book.contentHash,chunks}};
}

export async function importLocalCbz(file,{signal,imageZip=isImageZipPath(file.name)}={}) {
  const comic = await openLocalComic(file,{signal,imageZip});
  const cover = await comic.readPage(0);
  const coverBlob=cover.size<=4*MiB?new Blob([await cover.arrayBuffer()],{type:cover.type}):null;
  signal?.throwIfAborted();
  return saveLocalComic(file,{count:comic.count,chars:comic.count*MARKER.length,coverBlob,signal,imageZip});
}

export async function exportLocalCbz(id,{save}={}) {
  const stored = await getLocalComicArchive(id);
  if (!stored) throw new Error('로컬 이미지 압축 파일을 찾을 수 없습니다.');
  const {book,archive} = stored;
  const filename = safeLocalTxtName(book).replace(/\.txt$/i,book.comicExtension==='zip'?'.zip':'.cbz');
  if (save) await save(archive,filename);
  else {
    const url = URL.createObjectURL(archive), link = document.createElement('a');
    try {
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
    } finally {
      link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
    }
  }
  return {filename,bytes:archive.size};
}
