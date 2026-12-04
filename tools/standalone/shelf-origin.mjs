// Provenance is a bounded, non-secret attribute of a committed local book.
// Never store URLs, account IDs, paths, tokens or user-entered labels here.
export const ORIGINS=Object.freeze(['local-file','local-folder','linked','opfs','google','onedrive','webdav','s3','unknown']);
const names=Object.freeze({'local-file':['로컬 파일','Local file'],'local-folder':['로컬 폴더','Local folder'],linked:['연결 파일','Linked file'],opfs:['OPFS','OPFS'],google:['Google Drive','Google Drive'],onedrive:['OneDrive','OneDrive'],webdav:['WebDAV','WebDAV'],s3:['S3','S3'],unknown:['출처 미확인','Unknown source']});
export const originName=(key,english=false)=>names[key]?.[english?1:0]||names.unknown[english?1:0];
export const originKinds=ORIGINS.map(key=>'origin:'+key);
export function providerOrigin(provider){return provider==='dav-basic'||provider==='dav-bearer'?'webdav': ['google','onedrive','s3'].includes(provider)?provider:'unknown';}
export function normalizeOrigins(value){return ORIGINS.filter(key=>key!=='unknown'&&Array.isArray(value)&&value.includes(key));}
export function rowOrigins(row){if(row.kind==='ordinary'){const known=normalizeOrigins(row.importOrigins);return known.length?known:['unknown'];}if(row.kind==='linked'||row.kind==='opfs')return [row.kind];return [providerOrigin(row.provider)];}
const supplied=new WeakMap();
export function markImportOrigin(file,origin){if(file&&typeof file==='object'&&ORIGINS.includes(origin)&&origin!=='unknown')supplied.set(file,origin);return file;}
export function importOrigin(file){return supplied.get(file)||(file?.webkitRelativePath?'local-folder':'local-file');}
export async function recordImportOrigin(book,file,{mutate}={}){
 if(!book?.id||!file)return false;
 const origin=importOrigin(file);const apply=current=>{const old=normalizeOrigins(current.importOrigins);if(old.includes(origin))return null;return {...current,importOrigins:normalizeOrigins([...old,origin])};};
 const write=mutate||(await import('./scripts/rebuild/local/library-store.mjs')).mutateLocalBookRecords;
 await write([book.id],apply);return true;
}

export function storageLabel(row){return row.kind==='ordinary'||row.kind==='opfs'?'기기 저장':row.kind==='linked'?'연결 파일':row.kind==='remote-index'?'저장된 검색 인덱스':'원격 서재';}
