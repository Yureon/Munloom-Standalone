import {getStorageScopeRevision,loadLocal,saveLocal} from '../../core/storage.mjs';
import {showChoiceDialog,showConfirmDialog} from '../ui/dialog-prompts.mjs';
import {trustedChapterIndex} from './chapter-navigation.mjs';
import {getChapterPattern} from './internal-chapters.mjs';
import {toast} from '../ui.mjs';
const eligible=(app,current)=>!!current?.novel&&!app.api?.isLocal&&!app.isLocalLibrary&&!current.novel.isMultiFile&&!current.novel.isComic&&typeof app.api?.get==='function'&&typeof app.api?.appendPreprocessFlags==='function';
const key=current=>'shared-chapter-choice:'+current.novel.id;
const url=(app,current)=>`/api/novels/${encodeURIComponent(current.novel.id)}/shared-chapters?${app.api.appendPreprocessFlags(new URLSearchParams(),app.state.prefs.preprocess)}`;
function context(app,current){
  const signal=app.state.chunkFetchAbort?.signal,session=app.state.readerSessionId,scope=getStorageScopeRevision();
  return {signal,valid:()=>app.state.current===current&&app.state.readerSessionId===session&&scope===getStorageScopeRevision()&&!signal?.aborted};
}
const compatible=(current,shared)=>!!shared&&shared.contentHash===current.contentHash&&(!current.internalChapters?.preprocessSignature||shared.preprocessSignature===current.internalChapters.preprocessSignature);
const preview=shared=>`${shared.chapterCount}개 회차 · 구분 문구: ${shared.pattern}\n\n${shared.preview.map(row=>`EP.${row.number} ${row.title}`).join('\n')}${shared.chapterCount>shared.preview.length?'\n…':''}`;
function waitForPromptSlot(app,ctx){
  const ready=()=>!document.hidden&&!document.body.classList.contains('modal-layer-open')&&!document.body.classList.contains('settings-page-active')&&!app.els?.continueReadingBar?.classList.contains('open');
  if(!ctx.valid())return Promise.resolve(false);
  if(ready())return Promise.resolve(true);
  return new Promise(resolve=>{
    let observer,timer,settled=false;
    const finish=value=>{if(settled)return;settled=true;observer?.disconnect();clearTimeout(timer);document.removeEventListener('visibilitychange',check);ctx.signal?.removeEventListener('abort',abort);resolve(value);};
    const abort=()=>finish(false),check=()=>{if(!ctx.valid())finish(false);else if(ready())finish(true);};
    observer=new MutationObserver(check);observer.observe(document.body,{attributes:true,attributeFilter:['class']});
    if(app.els?.continueReadingBar)observer.observe(app.els.continueReadingBar,{attributes:true,attributeFilter:['class']});
    document.addEventListener('visibilitychange',check);ctx.signal?.addEventListener('abort',abort,{once:true});timer=setTimeout(abort,60000);check();
  });
}
export async function loadSharedChapterInfo(app,current,{force=false}={}){
  if(!eligible(app,current))return null;
  if(!force&&current.sharedChapterInfo)return current.sharedChapterInfo;
  if(current.sharedChapterRequest)return current.sharedChapterRequest;
  const ctx=context(app,current);
  const request=app.api.get(url(app,current),{signal:ctx.signal,timeoutMs:10000,noRedirect:true}).then(info=>{
    if(!ctx.valid())return null;current.sharedChapterInfo=info;return info;
  }).catch(()=>null).finally(()=>{if(current.sharedChapterRequest===request)delete current.sharedChapterRequest;});
  current.sharedChapterRequest=request;return request;
}
export async function offerSharedChapters(app,current,{manual=false}={}){
  if(!eligible(app,current)||current.sharedChapterPromptPending||(!manual&&current.sharedChapterPromptShown))return false;
  const ctx=context(app,current);current.sharedChapterPromptPending=true;
  try{
    const info=await loadSharedChapterInfo(app,current,{force:manual});const shared=info?.shared;
    if(!ctx.valid()||!compatible(current,shared))return false;
    const decision=loadLocal(key(current),{});
    if(!manual&&(decision?.dismissed||getChapterPattern(current.novel)===shared.pattern))return false;
    // Do not steal focus from another dialog; resume when its layer closes.
    if(!manual&&!await waitForPromptSlot(app,ctx))return false;
    if(!ctx.valid()||!compatible(current,shared))return false;
    current.sharedChapterPromptShown=true;
    const choice=await showChoiceDialog({title:'서버 공유 목차',message:`이 파일에 공유된 목차가 있습니다. 적용하면 이 기기의 회차 구분 문구가 바뀝니다.\n\n${preview(shared)}`,choices:[{value:'apply',label:'공유 목차 사용',primary:true},{value:'dismiss',label:'이 파일에서 다시 보지 않기'}],cancelLabel:'이번에는 사용 안 함',signal:ctx.signal});
    if(!ctx.valid())return false;
    if(choice==='dismiss'){if(!saveLocal(key(current),{dismissed:true}))toast(app,'error','목차 설정 저장 실패','다시 보지 않기 설정을 저장하지 못했습니다.');return false;}
    if(choice!=='apply')return false;
    if(await app.reader.setChapterPattern(shared.pattern,ctx.signal)&&ctx.valid()){
      saveLocal(key(current),{accepted:shared.revision});toast(app,'info','공유 목차 적용','현재 읽기 위치를 유지했습니다.');return true;
    }
  }catch(error){if(ctx.valid())toast(app,'error','공유 목차 적용 실패',String(error.message||error));}
  finally{current.sharedChapterPromptPending=false;}
  return false;
}
export async function publishSharedChapters(app,current){
  if(!eligible(app,current))return false;
  const ctx=context(app,current),index=trustedChapterIndex(current);
  if(!index?.chapterPattern)return false;
  try{
    const info=await loadSharedChapterInfo(app,current,{force:true});if(!ctx.valid()||!info?.canPublish)return false;
    const confirmed=await showConfirmDialog({title:'서버에 목차 공유',message:`${index.chapters.length}개 회차 · 구분 문구: ${index.chapterPattern}\n${info.revision?'기존 서버 공유 목차를 교체합니다.':'다른 사용자가 이 목차를 선택해서 사용할 수 있습니다.'}`,confirmLabel:'서버에 공유',signal:ctx.signal});
    if(!confirmed||!ctx.valid()||current.internalChapters!==index)return false;
    const result=await app.api.put(url(app,current),{pattern:index.chapterPattern,contentHash:index.contentHash,preprocessSignature:index.preprocessSignature,revision:info.revision||''},{signal:ctx.signal,noRedirect:true});
    if(!ctx.valid())return false;
    current.sharedChapterInfo=result;saveLocal(key(current),{accepted:result.shared.revision});toast(app,'info','서버 목차 공유 완료','다른 사용자가 파일을 열 때 선택할 수 있습니다.');return true;
  }catch(error){if(ctx.valid())toast(app,'error','서버 목차 공유 실패',String(error.message||error));return false;}
}
export function sharedChapterAvailable(current,info){return compatible(current,info?.shared);}
