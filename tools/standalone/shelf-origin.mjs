// Provenance is a bounded, non-secret attribute of a committed local book.
// Never store URLs, account IDs, paths, tokens or user-entered labels here.
export const ORIGINS=Object.freeze(['local-file','local-folder','linked','opfs','google','onedrive','webdav','s3','unknown']);
const names=Object.freeze({'local-file':['로컬 파일','Local file'],'local-folder':['로컬 폴더','Local folder'],linked:['연결 파일','Linked file'],opfs:['OPFS','OPFS'],google:['Google Drive','Google Drive'],onedrive:['OneDrive','OneDrive'],webdav:['WebDAV','WebDAV'],s3:['S3','S3'],unknown:['출처 미확인','Unknown source']});
export const originName=(key,english=false)=>names[key]?.[english?1:0]||names.unknown[english?1:0];
export const originKinds=ORIGINS.map(key=>'origin:'+key);
export function providerOrigin(provider){return provider==='dav-basic'||provider==='dav-bearer'?'webdav': ['google','onedrive','s3'].includes(provider)?provider:'unknown';}
export function normalizeOrigins(value){return ORIGINS.filter(key=>key!=='unknown'&&Array.isArray(value)&&value.includes(key));}
export function rowOrigins(row){if(row.kind==='ordinary'){const known=normalizeOrigins(row.importOrigins);return known.length?known:['unknown'];}if(row.kind==='linked'||row.kind==='opfs')return [row.kind];return [providerOrigin(row.provider)];}
const supplied=new WeakMap(),remoteProof=new WeakMap();
const hex=/^[a-f0-9]{64}$/;
// Only a successful full, revision-verified download can supply this token.
export function markRemoteImport(file,token){if(file&&typeof file==='object'&&hex.test(token||'')&&/\.te?xt$/i.test(file.name||''))remoteProof.set(file,token);return file;}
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
export async function recordImportOrigin(book,file,{mutate}={}){
 if(!book?.id||!file)return false;
 const origin=importOrigin(file),proof=remoteProof.get(file);const apply=current=>{const old=normalizeOrigins(current.importOrigins),aliases=normalizeRemoteAliases(current.importRemoteAliases),next=proof&&plainCopyBook(current)?normalizeRemoteAliases([proof,...aliases]):aliases;if(old.includes(origin)&&JSON.stringify(aliases)===JSON.stringify(next))return null;return {...current,importOrigins:normalizeOrigins([...old,origin]),...(next.length?{importRemoteAliases:next}:{})};};
 const write=mutate||(await import('./scripts/rebuild/local/library-store.mjs')).mutateLocalBookRecords;
 await write([book.id],apply);return true;
}

export function storageLabel(row){return row.kind==='ordinary'||row.kind==='opfs'?'기기 저장':row.kind==='linked'?'연결 파일':row.kind==='remote-index'?'저장된 검색 인덱스':row.remote?.registered?'원본 연결':'원격 서재';}
