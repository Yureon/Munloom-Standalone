// Provenance is a bounded, non-secret attribute of a committed local book.
// Never store URLs, account IDs, paths, authorization tokens or user-entered labels here. Revision hashes are not credentials.
export const ORIGINS=Object.freeze(['local-file','local-folder','linked','opfs','google','onedrive','dropbox','box','webdav','s3','unknown']);
const names=Object.freeze({'local-file':['로컬 파일','Local file'],'local-folder':['로컬 폴더','Local folder'],linked:['연결 파일','Linked file'],opfs:['OPFS','OPFS'],google:['Google Drive','Google Drive'],onedrive:['OneDrive','OneDrive'],dropbox:['Dropbox','Dropbox'],box:['Box','Box'],webdav:['WebDAV','WebDAV'],s3:['S3','S3'],unknown:['출처 미확인','Unknown source']});
export const originName=(key,english=false)=>names[key]?.[english?1:0]||names.unknown[english?1:0];
export const originKinds=ORIGINS.map(key=>'origin:'+key);
export function providerOrigin(provider){return provider==='dav-basic'||provider==='dav-bearer'?'webdav': ['google','onedrive','dropbox','box','s3'].includes(provider)?provider:'unknown';}
export function normalizeOrigins(value){return ORIGINS.filter(key=>key!=='unknown'&&Array.isArray(value)&&value.includes(key));}
export function rowOrigins(row){if(row.kind==='ordinary'){if(!Array.isArray(row.importOrigins)||!row.importOrigins.length)return ['unknown'];const known=normalizeOrigins(row.importOrigins);return known.length?known:['unknown'];}if(row.kind==='linked'||row.kind==='opfs')return [row.kind];return [providerOrigin(row.provider)];}
const supplied=new WeakMap(),remoteProof=new WeakMap();
const hex=/^[a-f0-9]{64}$/;
// Only a successful full, revision-verified download can supply this token.
export function markRemoteImport(file,token){if(file&&typeof file==='object'&&hex.test(token||'')&&/\.(?:te?xt|epub|cbz)$/i.test(file.name||''))remoteProof.set(file,token);return file;}
export function normalizeRemoteAliases(value){return [...new Set(Array.isArray(value)?value.filter(v=>typeof v==='string'&&hex.test(v)):[])].slice(0,16);}
export function plainCopyBook(book){return !!book&&hex.test(book.contentHash||'')&&book.id==='local-'+book.contentHash&&/\.te?xt$/i.test(book.fileName||'')&&!book.isComic&&!book.sourceExtension&&!book.illustrationCount&&!book.hasIllustrations&&!book.localDeletedAt&&!book.localHiddenAt;}
// A source snapshot must explicitly attest the same canonical content hash,
// raw local text coordinate policy and a safe character address. Never move
// records or infer identity from a file name, range ETag or relative progress.
export function verifiedCopyResume(book,manifest,progress){
 if(!plainCopyBook(book)||!manifest||manifest.novelId!==book.id||manifest.contentHash!==book.contentHash||manifest.sourceType!=='single'||manifest.totalChars!==book.chars||!Array.isArray(manifest.chunks))return null;
 const aliases=new Set(normalizeRemoteAliases(book.importRemoteAliases).map(t=>'local-'+t));
 const states=Array.isArray(progress)?progress:[progress];
 const belongs=(snapshot,id)=>snapshot?.novelId===id;
 if(states.some(p=>p?.byNovel?.[book.id]||belongs(p?.lastRead,book.id)||Object.values(p?.readMeta||{}).some(s=>belongs(s,book.id))||Object.keys(p?.positions||{}).some(k=>k.startsWith('pos-'+book.id+'-'))||Object.values(p?.workAnchors||{}).some(s=>belongs(s,book.id))))return null;
 const candidates=states.flatMap(p=>[p?.lastRead,...Object.values(p?.byNovel||{}),...Object.values(p?.readMeta||{})]).filter(s=>s&&aliases.has(s.novelId)&&Number.isFinite(s.ts)&&s.ts>0).sort((a,b)=>b.ts-a.ts);
 const latest=candidates[0];if(!latest||latest.episodeId||latest.comicHalfCursor||latest.chapterAnchor?.contentHash!==book.contentHash||latest.chapterAnchor?.preprocessSignature!=='local-raw-ep-v1'||latest.chapterAnchor?.illustration||!Number.isSafeInteger(latest.fileCharIndex)||latest.fileCharIndex<0||latest.fileCharIndex>=book.chars)return null;
 const chunk=manifest.chunks.findIndex(c=>Number.isSafeInteger(c.charStart)&&Number.isSafeInteger(c.charEnd)&&latest.fileCharIndex>=c.charStart&&latest.fileCharIndex<c.charEnd);
 if(chunk<0)return null;return {chunk:chunk+1,charIndex:latest.fileCharIndex-manifest.chunks[chunk].charStart,ratio:0,align:'start'};
}
export function markImportOrigin(file,origin){if(file&&typeof file==='object'&&ORIGINS.includes(origin)&&origin!=='unknown')supplied.set(file,origin);return file;}
export function importOrigin(file){return supplied.get(file)||(file?.webkitRelativePath?'local-folder':'local-file');}
export async function recordImportOrigin(book,file,{mutate,signal,illustrationStorage}={}){
 if(!book?.id||!file)return false;
 const origin=importOrigin(file),proof=remoteProof.get(file),format=/\.epub$/i.test(file.name||'')?'epub':/\.cbz$/i.test(file.name||'')?'cbz':null;
 let archiveProof=null,verifiedGeneration=null;
 // Provenance enrichment is best effort after the import committed. Never
 // manufacture a proof from a file name or mark a committed import failed.
 if(proof&&format&&(archiveBookMatches(book,format)||format==='epub'&&illustratedBookMatches(book)))try{
  const {hashBlob,hashComicImport,parseDirect}=await import('./source-store.mjs');
  if(!Number.isSafeInteger(file.size)||file.size<1||file.size>128*1024**2)throw Error('Invalid archive proof size');
  if(format==='epub'&&illustratedBookMatches(book)){
   // A duplicate import may retain different images under the same text ID.
   // Compare the actual committed asset bytes, never just the incoming EPUB.
   const parsed=await parseDirect(file,proof,{signal}),src=parsed.book.archiveResumeProof;
   const storage=illustrationStorage||await import('./scripts/rebuild/local/library-store.mjs');
   const current=await storage.getLocalBookRecord(book.id),manifest=await storage.getLocalManifest(book.id);
   if(src?.version===2&&src.coordinateHash===current?.contentHash&&src.chars===current.chars&&src.illustrationCount===current.illustrationCount&&await readStoredIllustrationHash(current,manifest,{storage,signal})===src.illustrationHash){
    verifiedGeneration=illustrationGeneration(current);archiveProof={token:proof,format,rawHash:src.rawHash,contentHash:src.coordinateHash,illustrationHash:src.illustrationHash,illustrationCount:src.illustrationCount};
   }
  }else{
   const hashes=format==='cbz'?await hashComicImport(file,signal):{rawHash:await hashBlob(file,signal),contentHash:book.contentHash};
   signal?.throwIfAborted();if(hashes.contentHash===book.contentHash)archiveProof={token:proof,format,rawHash:hashes.rawHash,contentHash:book.contentHash};
  }
  signal?.throwIfAborted();
 }catch{archiveProof=null;/* Keep the committed book without a coordinate proof. */}
 const apply=current=>{
  const old=normalizeOrigins(current.importOrigins),aliases=normalizeRemoteAliases(current.importRemoteAliases),next=proof&&!format&&plainCopyBook(current)?normalizeRemoteAliases([proof,...aliases]):aliases;
  const archives=normalizeArchiveProofs(current.importArchiveProofs),nextArchives=archiveProof&&archiveProofMatches(current,archiveProof)&&(!archiveProof.illustrationHash||illustrationGeneration(current)===verifiedGeneration)?normalizeArchiveProofs([archiveProof,...archives.filter(v=>v.token!==proof)]):archives;
  if(old.includes(origin)&&JSON.stringify(aliases)===JSON.stringify(next)&&JSON.stringify(archives)===JSON.stringify(nextArchives))return null;
  return {...current,importOrigins:normalizeOrigins([...old,origin]),...(next.length?{importRemoteAliases:next}:{}),...(nextArchives.length?{importArchiveProofs:nextArchives}:{})};
 };
 const write=mutate||(await import('./scripts/rebuild/local/library-store.mjs')).mutateLocalBookRecords;
 await write([book.id],apply);return true;
}

export function registeredFullToken(remote){return remote?.registered===true&&remote.mode==='full'&&typeof remote.token==='string'&&hex.test(remote.token)?remote.token:null;}
// A verified archive import is also an offline copy, even if it has not
// acquired reading history. Never infer this relationship from a file name.
export function storedCopyProof(book,token){
 if(typeof token!=='string'||!hex.test(token))return null;
 if(plainCopyBook(book)&&normalizeRemoteAliases(book.importRemoteAliases).includes(token))return {token,format:'txt',contentHash:book.contentHash};
 return normalizeArchiveProofs(book?.importArchiveProofs).find(p=>p.token===token&&archiveProofMatches(book,p))||null;
}
export function matchesStoredCopy(book,token){return !!storedCopyProof(book,token);}
// Only registered full-download tokens participate. Distinct local IDs are
// ambiguous, including a collision across supported formats.
export function storedCopyCandidates(books,registered){
 const wanted=new Set(registered.map(registeredFullToken).filter(Boolean)),matches=new Map();if(!wanted.size)return matches;
 for(const book of books){
  const tokens=plainCopyBook(book)?normalizeRemoteAliases(book.importRemoteAliases):[];
  for(const p of normalizeArchiveProofs(book?.importArchiveProofs))if(archiveProofMatches(book,p))tokens.push(p.token);
  for(const token of tokens){if(!wanted.has(token))continue;if(!matches.has(token))matches.set(token,book.id);else if(matches.get(token)!==book.id)matches.set(token,null);}
 }
 return matches;
}
export function storedCopyManifestMatches(book,manifest){
 if(illustratedBookMatches(book))return illustratedManifestMatches(book,manifest)&&manifest.chunks.length>0;
 const comic=archiveBookMatches(book,'cbz');
 return (plainCopyBook(book)||archiveBookMatches(book,'epub')||comic)&&manifest?.novelId===book.id&&manifest.contentHash===book.contentHash&&manifest.sourceType==='single'&&Number.isSafeInteger(book.chars)&&book.chars>0&&manifest.totalChars===book.chars&&Array.isArray(manifest.chunks)&&manifest.chunks.length>0&&!manifest.illustrations?.length&&(!comic||manifest.totalBlocks===book.pageCount);
}
// The immutable storage generation is checked again after every async read.
export function storedCopyRevision(book,token){
 const proof=storedCopyProof(book,token);if(!proof)return null;
 return JSON.stringify([proof,book.segmentPrefix??null,book.segmentCount??null,book.size??null,book.chars,book.pageCount??null,...(proof.illustrationHash?[illustrationGeneration(book)]:[])]);
}
export function storageLabel(row){return row.kind==='ordinary'||row.kind==='opfs'?'기기 저장':row.kind==='linked'?'연결 파일':row.kind==='remote-index'?'저장된 검색 인덱스':row.remote?.registered?'원본 연결':'원격 서재';}

// Archive identity and coordinate identity are deliberately distinct. No
// legacy or range-only snapshot qualifies without an explicit full proof.
export function normalizeArchiveProofs(value){
 const out=[],seen=new Set();for(const p of Array.isArray(value)?value:[]){
  if(!p||![p.token,p.rawHash,p.contentHash].every(v=>typeof v==='string'&&hex.test(v))||!['epub','cbz'].includes(p.format)||seen.has(p.token))continue;
  const illustrated=p.illustrationHash!==undefined||p.illustrationCount!==undefined;
  if(illustrated&&(p.format!=='epub'||typeof p.illustrationHash!=='string'||!hex.test(p.illustrationHash)||!validImageCount(p.illustrationCount)))continue;
  seen.add(p.token);out.push({token:p.token,format:p.format,rawHash:p.rawHash,contentHash:p.contentHash,...(illustrated?{illustrationHash:p.illustrationHash,illustrationCount:p.illustrationCount}:{})});if(out.length===16)break;
 }return out;
}
export function archiveBookMatches(book,format){
 if(!book||book.isLocal!==true||!hex.test(book.contentHash||'')||book.id!=='local-'+book.contentHash||book.localDeletedAt||book.localHiddenAt||book.isMultiFile||!Number.isSafeInteger(book.chars)||book.chars<=0)return false;
 if(format==='epub')return !book.isComic&&/\.te?xt$/i.test(book.fileName||'')&&!book.illustrationCount&&!book.hasIllustrations&&(!book.sourceExtension||book.sourceExtension==='epub');
 return format==='cbz'&&book.isComic===true&&/\.cbz$/i.test(book.fileName||'')&&book.comicExtension!=='zip'&&Number.isSafeInteger(book.pageCount)&&book.pageCount>0&&book.pageCount<=2000&&book.chars===book.pageCount*3;
}
// EPUB extraction permits at most 128 raster assets / 512 placements / 32 MiB.
// Hash only the reader-visible extracted assets, their ordered indices and
// UTF-16 insertion offsets. Do not trust the text-only book ID for images.
const validImageCount=n=>Number.isSafeInteger(n)&&n>0&&n<=128;
export function illustratedBookMatches(book){
 return !!book&&book.isLocal===true&&!book.isComic&&!book.isMultiFile&&!book.localDeletedAt&&!book.localHiddenAt&&hex.test(book.contentHash||'')&&book.id==='local-'+book.contentHash&&/\.te?xt$/i.test(book.fileName||'')&&(!book.sourceExtension||book.sourceExtension==='epub')&&Number.isSafeInteger(book.chars)&&book.chars>0&&validImageCount(book.illustrationCount);
}
function archiveProofMatches(book,p){return p.contentHash===book?.contentHash&&(p.illustrationHash?illustratedBookMatches(book)&&p.illustrationCount===book.illustrationCount:archiveBookMatches(book,p.format));}
const illustrationGeneration=book=>JSON.stringify([book?.id,book?.contentHash,book?.segmentPrefix??null,book?.segmentCount??null,book?.addedAt??null,book?.illustrationCount,book?.chars]);
function placementList(chars,placements,count){
 if(!Number.isSafeInteger(chars)||chars<=0||!validImageCount(count)||!Array.isArray(placements)||!placements.length||placements.length>512)return null;
 const list=[];let previous=-1;const used=new Set();
 for(const p of placements){if(!Number.isSafeInteger(p?.offset)||p.offset<previous||p.offset<0||p.offset>chars||!Number.isSafeInteger(p.index)||p.index<0||p.index>=count)return null;previous=p.offset;used.add(p.index);list.push([p.offset,p.index]);}
 return used.size===count?list:null;
}
export async function illustrationLayoutHash(chars,placements,count,read,{signal}={}){
 const list=placementList(chars,placements,count);if(!list)return null;
 const {hashBlob}=await import('./source-store.mjs'),{SHA256Stream}=await import('./scripts/rebuild/local/sha256-stream.mjs');
 const assets=[];let size=0;
 for(let i=0;i<count;i++){
  signal?.throwIfAborted();const blob=await read(i);signal?.throwIfAborted();
  if(!blob||!Number.isSafeInteger(blob.size)||blob.size<=0||typeof blob.slice!=='function'||(size+=blob.size)>32*1024**2)return null;
  assets.push([blob.size,await hashBlob(blob,signal)]);
 }
 return new SHA256Stream().update(new TextEncoder().encode(JSON.stringify(['epub-layout-v1',chars,list,assets]))).digestHex();
}
function illustratedManifestMatches(book,manifest){return illustratedBookMatches(book)&&manifest?.novelId===book.id&&manifest.contentHash===book.contentHash&&manifest.sourceType==='single'&&manifest.totalChars===book.chars&&Array.isArray(manifest.chunks)&&!!placementList(book.chars,manifest.illustrations,book.illustrationCount);}
export async function readStoredIllustrationHash(book,manifest,{storage,signal}={}){
 if(!illustratedManifestMatches(book,manifest))return null;
 storage??=await import('./scripts/rebuild/local/library-store.mjs');
 const generation=illustrationGeneration(book),revision=storage.localIllustrationRevision(book),placements=JSON.stringify(manifest.illustrations);
 const hash=await illustrationLayoutHash(book.chars,manifest.illustrations,book.illustrationCount,i=>storage.readLocalIllustration(book.id,i,revision),{signal});
 signal?.throwIfAborted();const current=await storage.getLocalBookRecord(book.id),latest=await storage.getLocalManifest(book.id);
 return hash&&illustrationGeneration(current)===generation&&illustratedManifestMatches(current,latest)&&JSON.stringify(latest.illustrations)===placements&&JSON.stringify(latest.chunks)===JSON.stringify(manifest.chunks)?hash:null;
}
// An image anchor identifies a placement, not merely the asset index.
// At EOF the source viewport may clamp to the previous character: never infer that coordinate.
function exactImageAnchor(manifest,pos,anchor){
 if(!anchor||typeof anchor.id!=='string'||!/^epub-(?:0|[1-9][0-9]{0,2})$/.test(anchor.id)||typeof anchor.ratio!=='number'||!Number.isFinite(anchor.ratio)||anchor.ratio<0||anchor.ratio>1)return null;
 const placement=manifest.illustrations?.[Number(anchor.id.slice(5))];
 return placement?.offset===pos&&pos<manifest.totalChars?{id:anchor.id,ratio:anchor.ratio}:null;
}
// Revalidate in the destination reader: the shelf's one-shot intent is not
// evidence that the image records still belong to the same storage generation.
export async function validateIllustratedArchiveIntent(novel,intent,{storage}={}){
 if(!hex.test(intent?.archiveIllustrationHash||'')||!Number.isSafeInteger(intent.chunk)||!Number.isSafeInteger(intent.charIndex)||intent.charIndex<0)return false;
 storage??=await import('./scripts/rebuild/local/library-store.mjs');
 const book=await storage.getLocalBookRecord(novel.id),manifest=await storage.getLocalManifest(novel.id);
 if(book?.contentHash!==novel.contentHash||!illustratedManifestMatches(book,manifest)||!normalizeArchiveProofs(book.importArchiveProofs).some(p=>p.illustrationHash===intent.archiveIllustrationHash&&archiveProofMatches(book,p)))return false;
 const chunk=manifest.chunks[intent.chunk-1];if(!chunk||!Number.isSafeInteger(chunk.charStart)||!Number.isSafeInteger(chunk.charEnd)||intent.charIndex>=chunk.charEnd-chunk.charStart)return false;
 const pos=chunk.charStart+intent.charIndex;
 if(intent.illustrationAnchor){if(!exactImageAnchor(manifest,pos,intent.illustrationAnchor))return false;}
 else if(manifest.illustrations.some(p=>p.offset===pos||p.offset===pos+1))return false;
 return await readStoredIllustrationHash(book,manifest,{storage})===intent.archiveIllustrationHash;
}
export function hasTargetProgress(id,states){
 return states.some(p=>p?.byNovel?.[id]||p?.lastRead?.novelId===id||Object.values(p?.readMeta||{}).some(s=>s?.novelId===id)||Object.keys(p?.positions||{}).some(k=>k.startsWith('pos-'+id+'-'))||Object.values(p?.workAnchors||{}).some(s=>s?.novelId===id));
}
export function verifiedArchiveCopyResume(book,manifest,progress,{orderHash,illustrationHash}={}){
 const states=Array.isArray(progress)?progress:[progress];if(!book||hasTargetProgress(book.id,states))return null;
 const proofs=new Map(normalizeArchiveProofs(book.importArchiveProofs).filter(p=>archiveProofMatches(book,p)).map(p=>['local-'+p.token,p]));
 if(!proofs.size||manifest?.novelId!==book.id||manifest.contentHash!==book.contentHash||manifest.sourceType!=='single'||manifest.totalChars!==book.chars||!Array.isArray(manifest.chunks))return null;
 const latest=states.flatMap(p=>[p?.lastRead,...Object.values(p?.byNovel||{}),...Object.values(p?.readMeta||{})]).filter(p=>p&&proofs.has(p.novelId)&&Number.isFinite(p.ts)&&p.ts>0).sort((a,b)=>b.ts-a.ts)[0];
 if(!latest||latest.episodeId)return null;
 const proof=proofs.get(latest.novelId),src=latest.archiveResumeProof;
 const illustrated=!!proof.illustrationHash;
 if(src?.version!==(illustrated?2:1)||src.format!==proof.format||src.rawHash!==proof.rawHash||src.chars!==book.chars)return null;
 if(illustrated){if(!illustratedManifestMatches(book,manifest)||src.illustrationHash!==proof.illustrationHash||src.illustrationCount!==proof.illustrationCount||illustrationHash!==proof.illustrationHash)return null;}
 else if(manifest.illustrations?.length)return null;
 if(proof.format==='epub'){
  if(src.coordinateHash!==book.contentHash||latest.chapterAnchor?.contentHash!==src.rawHash||latest.chapterAnchor?.preprocessSignature!=='local-raw-ep-v1'||(!illustrated&&latest.chapterAnchor?.illustration)||latest.comicHalfCursor||!Number.isSafeInteger(latest.fileCharIndex)||latest.fileCharIndex<0||latest.fileCharIndex>=book.chars)return null;
  const chunk=manifest.chunks.findIndex(c=>Number.isSafeInteger(c.charStart)&&Number.isSafeInteger(c.charEnd)&&latest.fileCharIndex>=c.charStart&&latest.fileCharIndex<c.charEnd);
  const anchor=latest.chapterAnchor?.illustration;
  const image=illustrated&&anchor?exactImageAnchor(manifest,latest.fileCharIndex,anchor):null;
  if(anchor&&!image)return null;
  if(illustrated&&!image&&manifest.illustrations.some(p=>p.offset===latest.fileCharIndex||p.offset===latest.fileCharIndex+1))return null;
  return chunk<0?null:{chunk:chunk+1,charIndex:latest.fileCharIndex-manifest.chunks[chunk].charStart,ratio:0,align:'start',archiveCopyResume:true,...(illustrated?{archiveIllustrationHash:proof.illustrationHash}:{}),...(image?{illustrationAnchor:image}:{})};
 }
 const page=latest.globalBlockIndex;
 if(!hex.test(orderHash||'')||src.orderHash!==orderHash||!Number.isSafeInteger(page)||page<0||page>=book.pageCount||latest.fileCharIndex!==page*3)return null;
 const chunk=manifest.chunks.findIndex(c=>Number.isSafeInteger(c.blockStart)&&Number.isSafeInteger(c.blockCount)&&page>=c.blockStart&&page<c.blockStart+c.blockCount);
 if(chunk<0)return null;const c=manifest.chunks[chunk],blockIndex=page-c.blockStart,block=c.blocks?.[blockIndex];
 if(latest.chunk!==chunk+1||latest.blockIndex!==blockIndex||block?.charStart!==page*3||block?.localCharStart!==blockIndex*3||manifest.totalBlocks!==book.pageCount)return null;
 const half=latest.comicHalfCursor;
 if(half&&(half.id!=='cbz-page-'+(page+1)||half.contentHash!==src.rawHash||!['left','right'].includes(half.side)))return null;
 return {chunk:chunk+1,globalBlockIndex:page,blockIndex,charIndex:blockIndex*3,ratio:0,align:'start',archiveCopyResume:true,...(half?{comicHalfCursor:{id:half.id,contentHash:book.contentHash,side:half.side}}:{})};
}
