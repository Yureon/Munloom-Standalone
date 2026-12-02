import {getScopedStorageKey} from '../core/storage.mjs';
import {sanitizeLibraryId} from '../shared/library-identifiers.mjs';
const KEY='readerOpenIntent.v1134',MAX_AGE=10*60_000;
const numeric=['chunk','totalChunks','ratio','episodeDocumentRatio','documentRatio','globalBlockIndex','blockIndex','charIndex','ts'];
function cleanOptions(input={}){
  const out={};
  for(const key of numeric)if(input[key]!=null && Number.isFinite(Number(input[key])))out[key]=Number(input[key]);
  if(typeof input.episodeId==='string')out.episodeId=sanitizeLibraryId(input.episodeId);
  for(const key of ['workKey','align'])if(typeof input[key]==='string')out[key]=input[key].slice(0,500);
  if(input.chapterAnchor && typeof input.chapterAnchor==='object'){
    try {const raw=JSON.stringify(input.chapterAnchor);if(raw.length<=12000)out.chapterAnchor=JSON.parse(raw);}catch{}
  }
  return out;
}
export function stageReaderOpenIntent(novelId,options={},storage=globalThis.sessionStorage){
  const position=cleanOptions(options);
  if(!Object.keys(position).some(key=>numeric.includes(key)||key==='chapterAnchor'))return '';
  const token=globalThis.crypto?.randomUUID?.() || String(Date.now())+'-'+Math.random().toString(16).slice(2);
  try {storage.setItem(getScopedStorageKey(KEY),JSON.stringify({novelId,token,at:Date.now(),position}));return token;}catch{return '';}
}
export function readReaderOpenIntent(novelId,token,storage=globalThis.sessionStorage){
  if(!token)return null;
  try {
    const raw=storage.getItem(getScopedStorageKey(KEY));if(!raw || raw.length>20000)return null;
    const value=JSON.parse(raw),age=Date.now()-Number(value.at);
    if(value.novelId!==novelId||value.token!==token||!Number.isFinite(age)||age<0||age>MAX_AGE)return null;
    return cleanOptions(value.position);
  }catch{return null;}
}
export function finishReaderOpenIntent(novelId,token,storage=globalThis.sessionStorage){
  if(!readReaderOpenIntent(novelId,token,storage))return;
  try {storage.removeItem(getScopedStorageKey(KEY));}catch{}
}
