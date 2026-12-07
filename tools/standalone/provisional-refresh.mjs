import {captureProvisionalAnchor} from './provisional-session.mjs';
import {previewAddress} from './preview-resume.mjs';
// The existing reader's transactional open owns coordinate/cache invalidation.
// Stage a second ID in the same API instance, never reinterpret old requests
// as a new revision. The parent owns the lease and the synchronous commit.
export async function refreshProvisionalReader(app,old,next,{active,commit}){
 const state=app?.state,api=app?.api,reader=app?.reader;
 const valid=()=>!api?.disposed&&active();
 if(!state?.standaloneProvisional||state.standaloneDirectBootPending||!api?.standaloneDirect||api.standaloneProvisionalCandidate||typeof reader?.openNovel!=='function'||!valid()||!old?.reader?.extendsPrefix?.(next?.reader)||next.manifest.totalChunks<=old.manifest.totalChunks||next.book.id===old.book.id)return 'unsupported';
 const before=state.current,anchor=captureProvisionalAnchor(app,old);
 if(!anchor||anchor.at!==next.entry.fileCharIndex)return 'unsupported';
 const original=api.standaloneDirect;
 if(await original!==old||!valid()||api.standaloneDirect!==original||api.standaloneProvisionalCandidate||state.current!==before)return 'unsupported';
 const candidate=next;api.standaloneProvisionalCandidate=candidate;
 const matches=s=>state.current?.novel?.id===s.book.id&&state.current?.contentHash===s.book.contentHash;
 const open=async(s,entry)=>{
  const opened=await reader.openNovel({...s.book},{...entry,totalChunks:s.manifest.totalChunks,source:'standalone-provisional-resume'});
  return !!opened&&opened===state.current&&matches(s)&&state.loadedChunks?.has(entry.chunk);
 };
 try{
  if(await open(next,next.entry)&&valid()){
   api.standaloneDirect=Promise.resolve(next);
   try{if(commit()&&!api.disposed)return 'committed';}catch{}
   if(!api.disposed)api.standaloneDirect=original;
  }
 }catch{}
 finally{if(api.standaloneProvisionalCandidate===candidate)api.standaloneProvisionalCandidate=null;}
 if(api.disposed)return 'failed';
 api.standaloneDirect=original;
 if(!valid())return 'failed';
 if(state.current===before&&matches(old))return 'preserved';
 try{
  // Reopen the previous immutable snapshot at the verified original address.
  const entry=previewAddress(old,old.book.id,old.book.contentHash,anchor.page.text,anchor.offset,anchor.page.charStart,anchor.page);
  if(entry&&await open(old,entry)&&valid())return 'preserved';
 }catch{}
 return 'failed';
}
