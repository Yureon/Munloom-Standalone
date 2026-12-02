export const isIllustratedZipName = name => /_TXT\+일러스트\.zip$/iu.test(String(name || ''));
export const isImageZipPath = name => /\.zip$/i.test(String(name || '')) && !isIllustratedZipName(name);
export const comicArchiveExtension = name => isImageZipPath(name) ? 'zip' : /\.cbz$/i.test(String(name || '')) ? 'cbz' : '';

const types = Object.freeze({ png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', gif:'image/gif', webp:'image/webp' });
export function comicImageType(name) {
  const extension = /\.([a-z]+)$/i.exec(name)?.[1].toLowerCase();
  return Object.hasOwn(types,extension) ? types[extension] : '';
}

export function classifyImageZipEntry(name, byteLength) {
  const directory = name.endsWith('/');
  const parts = (directory ? name.slice(0,-1) : name).split('/');
  if (/[\\\u0000-\u001f\u007f]/.test(name) || parts.some(part=>!part || part==='.' || part==='..')) return 'unsupported';
  const basename = parts.at(-1);
  if (directory || parts[0]==='__MACOSX' || /^(?:\.DS_Store|Thumbs\.db|desktop\.ini|ComicInfo\.xml)$/i.test(basename) || basename.startsWith('._')) return 'ignore';
  return byteLength<=512 && parts.every(part=>!part.startsWith('.')) && comicImageType(name) ? 'page' : 'unsupported';
}

// Read dimensions from raster headers before handing bytes to the browser's
// decoder. An archive member cannot bypass the pixel cap with a forged suffix.
export function rasterSize(bytes, mime) {
  if(mime==='image/avif')return avifRasterSize(bytes);
  if (bytes.length < 12) return [];
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const u16 = (at,le) => view.getUint16(at,le), u32 = (at,le) => view.getUint32(at,le);
  if (mime === 'image/png' && bytes.length >= 24 && u32(0) === 0x89504e47 && u32(4) === 0x0d0a1a0a && u32(12) === 0x49484452)
    return [u32(16),u32(20)];
  if (mime === 'image/gif' && u32(0) === 0x47494638 && [55,57].includes(bytes[4]) && bytes[5] === 97)
    return [u16(6,true),u16(8,true)];
  if (mime === 'image/webp' && bytes.length >= 30 && u32(0) === 0x52494646 && u32(8) === 0x57454250) {
    const kind = u32(12);
    if (kind === 0x56503858)
      return [1+(u32(24,true)&0xffffff),1+bytes[27]+(bytes[28]<<8)+(bytes[29]<<16)];
    if (kind === 0x56503820 && bytes[23] === 0x9d && bytes[24] === 1 && bytes[25] === 0x2a)
      return [u16(26,true)&0x3fff,u16(28,true)&0x3fff];
    if (kind === 0x5650384c && bytes[20] === 0x2f)
      return [1+bytes[21]+((bytes[22]&0x3f)<<8),1+((bytes[22]>>6)&3)+(bytes[23]<<2)+((bytes[24]&15)<<10)];
  }
  if (mime === 'image/jpeg' && u16(0) === 0xffd8) {
    const limit = Math.min(bytes.length,24*1024*1024);
    let at = 2,orientation=1,dimensions=[];
    function exif(from,length){
      if(length<14||String.fromCharCode(...bytes.subarray(from,from+6))!=='Exif\0\0')return 1;
      const t=from+6,end=from+length,le=bytes[t]===73&&bytes[t+1]===73;
      if(!le&&!(bytes[t]===77&&bytes[t+1]===77))return 1;
      const word=p=>p+2<=end?u16(p,le):0,dword=p=>p+4<=end?u32(p,le):0;
      if(word(t+2)!==42)return 1;
      const ifd=t+dword(t+4);if(ifd<t+8||ifd+2>end)return 1;
      for(let i=0;i<Math.min(word(ifd),128);i++){
        const p=ifd+2+i*12;if(p+12>end)break;
        if(word(p)===274&&word(p+2)===3&&dword(p+4)===1){const n=word(p+8);return n>=1&&n<=8?n:1;}
      }return 1;
    }
    while (at + 4 < limit && bytes[at++] === 255) {
      while (at < limit && bytes[at] === 255) at++;
      const marker = bytes[at++];
      if (marker === 217 || marker === 218 || at + 2 > limit) break;
      if (marker === 1 || (marker >= 208 && marker <= 216)) continue;
      const length = u16(at);
      if (length < 2 || at + length > limit) break;
      if(marker===225)orientation=exif(at+2,length-2);
      if ([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker) && length >= 7)
        dimensions=[u16(at+5),u16(at+3)];
      at += length;
    }
    if(dimensions.length)return [5,6,7,8].includes(orientation)?dimensions.reverse():dimensions;
  }
  return [];
}


// AVIF illustration support only. Require a single AV1 primary item, valid
// ispe association and bounded ISO-BMFF metadata. Do not scan compressed data
// for arbitrary magic strings or trust an unrelated tile's dimensions.
export const AVIF_HEADER_LIMIT=2*1024*1024;
export function avifRasterSize(bytes){
 if(bytes.length<32)return [];
 const v=new DataView(bytes.buffer,bytes.byteOffset,Math.min(bytes.length,AVIF_HEADER_LIMIT));
 const u32=p=>v.getUint32(p),u16=p=>v.getUint16(p),kind=p=>String.fromCharCode(...bytes.subarray(p,p+4));
 let visited=0;
 function boxes(start,end,allowTail=false){
  const out=[];
  while(start<end){
   if(++visited>2048||start+8>end)throw Error('AVIF header');
   let size=u32(start),head=8;const type=kind(start+4);
   if(size===1){if(start+16>end)throw Error('AVIF header');const big=v.getBigUint64(start+8);if(big>BigInt(Number.MAX_SAFE_INTEGER))throw Error('AVIF header');size=Number(big);head=16;}
   if(size===0||size<head)throw Error('AVIF header');
   if(size>end-start){if(allowTail&&type==='mdat')break;throw Error('AVIF header');}
   out.push({type,start:start+head,end:start+size});start+=size;
  }return out;
 }
 const single=(list,type)=>{const found=list.filter(x=>x.type===type);if(found.length!==1)throw Error('AVIF header');return found[0];};
 try{
  const top=boxes(0,v.byteLength,true),ftyp=single(top,'ftyp');
  if(top[0]!==ftyp||ftyp.end-ftyp.start<8||(ftyp.end-ftyp.start)%4||top.some(x=>x.type==='moov'))return [];
  const brands=[kind(ftyp.start)];for(let i=ftyp.start+8;i<ftyp.end;i+=4)brands.push(kind(i));
  if(!brands.includes('avif')||brands.includes('avis'))return [];
  const meta=single(top,'meta');if(meta.start+4>meta.end||u32(meta.start)!==0)return [];
  const children=boxes(meta.start+4,meta.end),pitm=single(children,'pitm'),iinf=single(children,'iinf'),iprp=single(children,'iprp');
  const pv=bytes[pitm.start];if(pv>1||pitm.end-pitm.start!==(pv?8:6))return [];
  const primary=pv?u32(pitm.start+4):u16(pitm.start+4);
  const iv=bytes[iinf.start],countWidth=iv===0?2:iv===1?4:0;if(!countWidth||iinf.start+4+countWidth>iinf.end)return [];
  const info=boxes(iinf.start+4+countWidth,iinf.end),count=countWidth===2?u16(iinf.start+4):u32(iinf.start+4);
  if(count!==info.length||count>256)return [];
  let primaryCount=0;
  for(const entry of info){
   const p=entry.start,version=bytes[p],wide=version===3;
   if(entry.type!=='infe'||(version!==2&&!wide)||entry.end-p<(wide?14:12))return [];
   const id=wide?u32(p+4):u16(p+4);
   if(id===primary){if(kind(p+(wide?10:8))!=='av01')return [];primaryCount++;}
  }
  if(primaryCount!==1)return [];
  const props=boxes(iprp.start,iprp.end),ipco=single(props,'ipco'),properties=boxes(ipco.start,ipco.end);
  if(properties.length>256)return [];
  for(const box of properties.filter(x=>x.type==='ispe')){
   if(box.end-box.start!==12||u32(box.start)!==0)return [];
   const w=u32(box.start+4),h=u32(box.start+8);if(!w||!h||w>32768||h>32768||w*h>80_000_000)return [];
  }
  const indices=[];let seen=0;
  for(const a of props.filter(x=>x.type==='ipma')){
   let p=a.start;if(a.end-p<8)return [];
   const version=bytes[p],flags=u32(p)&0xffffff;if(version>1||flags&~1)return [];
   const total=u32(p+4);p+=8;if(total>256)return [];
   for(let i=0;i<total;i++){
    const w=version?4:2;if(p+w+1>a.end)return [];
    const id=version?u32(p):u16(p);p+=w;const n=bytes[p++],width=flags&1?2:1;
    if(p+n*width>a.end)return [];
    if(id===primary)seen++;
    for(let j=0;j<n;j++){
     const index=width===2?u16(p)&0x7fff:bytes[p]&0x7f;p+=width;
     if(index>properties.length)return [];
     if(id===primary&&index)indices.push(index);
    }
   }if(p!==a.end)return [];
  }
  if(seen!==1||new Set(indices).size!==indices.length)return [];
  const associated=indices.map(i=>properties[i-1]),ispe=single(associated,'ispe');
  const rotation=associated.filter(x=>x.type==='irot');if(rotation.length>1||rotation.some(x=>x.end-x.start!==1||bytes[x.start]>3))return [];
  const size=[u32(ispe.start+4),u32(ispe.start+8)];
  return rotation.length&&bytes[rotation[0].start]%2?size.reverse():size;
 }catch{return [];}
}
