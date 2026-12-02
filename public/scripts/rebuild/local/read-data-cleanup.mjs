import {listLocalBookIds,loadLocalState,updateLocalStateWithBookIds} from './library-store.mjs';
import {planReadDataCleanup,applyReadDataCleanup,readDataCleanupBackup} from '../shared/read-data-cleanup.mjs';
const digest=async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(v=>v.toString(16).padStart(2,'0')).join('');
const error=()=>Object.assign(new Error('독서 데이터가 변경되었습니다. 자동 정리를 다시 실행해 주세요.'),{status:409,code:'LOCAL_READ_DATA_CHANGED'});
const fields=['bookmarks','recents','favorites','userTags','novelUserTags'];
function snapshot(raw={}){return JSON.parse(JSON.stringify({progress:raw.progress||{},bookmarks:raw.bookmarks||[],recents:raw.recents||[],favorites:[...raw.favorites||[]],userTags:raw.userTags||[],novelUserTags:raw.novelUserTags||{},lastOpenedNovelId:raw.lastOpenedNovelId}));}
export async function cleanupLocalReadData(api,body){
 await api.app?.localBookDataWrite;
 const bookIds=(await listLocalBookIds()).sort(),ids=new Set(bookIds),catalogRevision=await digest(bookIds.join(','));
 if(body.catalogRevision&&body.catalogRevision!==catalogRevision)throw error();
 const missing=check=>check.kind==='position'?!(check.key.match(/local-[a-f0-9]{64}/)?.[0]&&ids.has(check.key.match(/local-[a-f0-9]{64}/)[0])):!ids.has(check.novelId)||!!check.episodeId;
 if(body.checksOnly)return{success:true,catalogRevision,missingChecks:(body.checks||[]).filter(missing)};
 const saved=await loadLocalState('reader-state')||{},raw=api.app?.state||saved.shared||{},localFingerprint=JSON.stringify(snapshot(raw)),source={...raw};
 for(const field of fields)if(saved.shared?.[field]!==undefined)source[field]=saved.shared[field];
 const data=snapshot(source),plan=planReadDataCleanup(data,missing),previewToken=await digest(catalogRevision+JSON.stringify(data)),backup=readDataCleanupBackup(data,plan);
 if(!body.apply)return{success:true,catalogRevision,previewToken,total:plan.total,backup,shared:data};
 if(body.previewToken!==previewToken)throw error();
 const fingerprint=JSON.stringify(saved.shared||{});applyReadDataCleanup(data,plan);
 const result=await updateLocalStateWithBookIds('reader-state',bookIds,current=>{
  if(JSON.stringify(current.shared||{})!==fingerprint||api.app&&JSON.stringify(snapshot(api.app.state))!==localFingerprint)throw error();
  return{...current,shared:{...current.shared,...data},sharedVersion:(current.sharedVersion||0)+1};
 });
 return{success:true,persisted:true,catalogRevision,sharedVersion:result.sharedVersion,total:plan.total,backup,shared:result.shared};
}
