import {createProvisionalSnapshot,captureProvisionalAnchor} from './provisional-session.mjs';
import {resumePreview} from './preview-resume.mjs';
// The canonical iframe owns the sole download. Keep one visible provisional
// reader; a refresh stages at most one replacement until its boot is confirmed.
export function createProvisionalEngine({dialog,canonical,file,readerUrl,newToken,button,labelText,active,atPreview,restorePreview,finish,failed,rememberPosition,confirmResume,canonicalId,onChange}){
 let latest=null,encoding='',current=null,pending=null,section=null,host=null,refresh=null,back=null,final=null,notice=null,count=null,epoch=0,busy=false,complete=false,bootTimer=0;
 const warning=()=>labelText(notice,'미리 읽던 위치로 이동하지 못했습니다. 기존 위치로 리더를 열 수 있습니다.','Could not move to the preview position. You can continue to the reader at its existing position.');
 const normalNotice=()=>labelText(notice,'임시 리더입니다. 읽은 위치와 설정은 저장되지 않습니다.','Temporary reader. Reading position and settings are not saved.');
 function report(){if(!section)return;count.textContent=`${current?.snapshot?.manifest.totalChunks||pending?.snapshot?.manifest.totalChunks||0} / ${latest?.count||0}`;refresh.disabled=busy||!current||!latest||latest.count<=current.snapshot.manifest.totalChunks;back.disabled=busy&&!pending;back.hidden=!!current&&!busy;final.hidden=!complete;final.disabled=busy||!current;section.setAttribute('aria-busy',String(busy));}
 function stopTimer(){clearTimeout(bootTimer);bootTimer=0;}
 function drop(record){if(!record)return;record.live=false;const old=record.frame;record.frame=null;record.snapshot=null;if(old){try{old.contentWindow?.TxtReaderRebuild?.api?.dispose?.();}catch{}old.remove();old.src='about:blank';}}
 function teardown(){stopTimer();epoch++;busy=false;const old=current,candidate=pending;current=pending=null;drop(candidate);drop(old);if(window.__munloomProvisionalSource===lookup)delete window.__munloomProvisionalSource;if(window.__munloomProvisionalReady===notify)delete window.__munloomProvisionalReady;section?.remove();section=host=null;onChange?.();}
 const lookup=(caller,token)=>{if(!active())return null;for(const record of [pending,current])if(record?.live&&record.frame&&caller===record.frame.contentWindow&&record.snapshot?.book.id==='local-'+token)return record.snapshot;return null;};
 function focusCurrent(){if(!current?.frame)return;current.frame.inert=false;try{current.frame.contentWindow.focus();current.frame.contentWindow.TxtReaderRebuild?.hardwareInput?.refresh();}catch{}}
 function rejectCandidate(record){if(pending!==record)return;if(record.reusing){const at=record.anchor;teardown();try{restorePreview(at);}catch{}failed();return;}stopTimer();pending=null;drop(record);busy=false;if(!current){teardown();failed();return;}warning();report();onChange?.();focusCurrent();failed();}
 function notify(caller,token,ok){
  const record=pending;
  if(!record||caller!==record.frame?.contentWindow||!lookup(caller,token))return;
  if(!ok){rejectCandidate(record);return;}
  // The old frame and its lease survive until the candidate confirms boot.
  stopTimer();const old=current;current=record;pending=null;busy=false;
  delete record.frame.dataset.provisionalPending;record.frame.dataset.provisionalEngine='true';record.frame.removeAttribute('aria-hidden');
  drop(old);normalNotice();report();onChange?.();focusCurrent();
 }
 function anchor(){try{return current?captureProvisionalAnchor(current.frame.contentWindow?.TxtReaderRebuild,current.snapshot):null;}catch{return null;}}
 function returnToPreview(){const a=anchor(),at=pending?.reusing?pending.anchor:a?.at;teardown();try{restorePreview(at??null);}catch{failed();}}
 function mount(){
  section=document.createElement('section');section.className='standalone-early-engine';section.dataset.earlyEngine='true';
  const header=document.createElement('div');header.className='standalone-early-engine-controls';
  notice=document.createElement('p');normalNotice();count=document.createElement('span');count.setAttribute('role','status');
  back=button('이전','Previous',returnToPreview);back.dataset.earlyAction='back';
  refresh=button('받은 본문 갱신','Refresh downloaded text',()=>void open(true));refresh.dataset.earlyAction='refresh';
  final=button('미리 읽던 위치로 이동','Continue from preview position',()=>void handoff());final.dataset.earlyAction='resume';final.hidden=true;
  host=document.createElement('div');host.className='standalone-early-engine-frames';header.append(back,refresh,final,count);section.append(notice,header,host);dialog.append(section);
  Object.defineProperty(window,'__munloomProvisionalSource',{value:lookup,configurable:true});Object.defineProperty(window,'__munloomProvisionalReady',{value:notify,configurable:true});onChange?.();
 }
 function startFrame(record){
  const f=document.createElement('iframe');record.frame=f;f.dataset.provisionalPending='true';f.title=file.name;f.inert=true;f.setAttribute('aria-hidden','true');
  f.addEventListener('load',()=>{const owner=[current,pending].find(r=>r?.live&&r.frame===f);if(!owner)return;try{const loc=f.contentWindow.location;if(loc.href==='about:blank')return;const url=new URL(loc.href);if(url.pathname.endsWith('/local-reader.html')&&url.searchParams.get('standaloneSource')==='provisional'&&url.searchParams.get('sourceToken')===owner.token)return;}catch{}if(owner===pending)rejectCandidate(owner);else{teardown();failed();}});
  host.append(f);f.src=readerUrl(record.token,'provisional');
 }
 async function open(reopen=false){
  if(busy||!latest||!active()||(!reopen&&section)||reopen&&(!current||latest.count<=current.snapshot.manifest.totalChunks))return false;
  const previous=current?.snapshot,a=reopen?anchor():null;if(reopen&&!a)return false;
  const reader=latest,kind=encoding,version=++epoch,record={token:newToken(),live:true,frame:null,snapshot:null};pending=record;busy=true;
  if(current){current.frame.inert=true;try{current.frame.contentWindow.TxtReaderRebuild?.hardwareInput?.refresh();}catch{}}report();
  // Cover construction as well as iframe boot; the lease prevents late publication.
  bootTimer=setTimeout(()=>rejectCandidate(record),45000);
  try{
   const at=reopen?a.at:await atPreview();if(!Number.isSafeInteger(at)||at<0)throw Error('No preview anchor');
   const next=await createProvisionalSnapshot(reader,{token:record.token,name:file.name,encoding:kind,at,previous,active:()=>record.live&&active()});
   if(version!==epoch||pending!==record||!active()||!record.live||!reopen&&complete)throw Error('Provisional open superseded');
   record.snapshot=next;
   // Reuse the loaded app only for a verified extension of the same scan.
   // Unsupported or safely rolled-back attempts retain the staged-frame path.
   const old=current,frame=old?.frame,app=frame?.contentWindow?.TxtReaderRebuild;
   if(reopen&&previous.reader.extendsPrefix?.(reader)&&typeof app?.standaloneRefreshPrefix==='function'){
    record.reusing=true;record.anchor=at;
    const valid=()=>version===epoch&&pending===record&&current===old&&record.live&&active();
    const commit=()=>{
     if(!valid())return false;
     frame.contentWindow.history.replaceState(frame.contentWindow.history.state,'',readerUrl(record.token,'provisional'));
     // Keep the same document, but replace the source capability and ID.
     stopTimer();old.frame=null;record.frame=frame;current=record;pending=null;busy=false;record.reusing=false;drop(old);
     try{normalNotice();report();onChange?.();}catch{}focusCurrent();return true;
    };
    let result;try{result=await app.standaloneRefreshPrefix(previous,next,{active:valid,commit});}catch{result='failed';}
    if(result==='committed'&&current===record)return true;
    if(!valid())return false;
    if(!['unsupported','preserved'].includes(result)){rejectCandidate(record);return false;}
    record.reusing=false;
   }
   if(!section)mount();report();startFrame(record);return true;
  }catch{if(pending===record)rejectCandidate(record);return false;}
 }
 async function handoff(){
  if(busy||!current||!complete||!active())return;
  const a=anchor();if(!a){failed();return;}if(rememberPosition&&!confirmResume())return;
  const own=current,version=epoch,owner=canonical.contentWindow;busy=true;own.frame.inert=true;report();
  try{
   const valid=()=>active()&&complete&&version===epoch&&current===own&&owner===canonical.contentWindow;
   const address=await resumePreview(owner.TxtReaderRebuild,canonicalId,a.page.text,a.offset,valid,a.page.charStart,a.page);
   if(!address||!valid())throw Error('Provisional handoff not verified');teardown();finish();
  }catch{if(version===epoch&&section){busy=false;warning();report();focusCurrent();failed();}}
 }
 return {requestBack(caller,token){if(!lookup(caller,token))return false;if(!busy&&current?.frame?.contentWindow===caller&&!current.frame.inert)returnToPreview();return true;},get active(){return !!section;},get available(){return !!latest?.count;},get opening(){return busy;},open,update(reader,kind){latest=reader;encoding=kind;report();},setComplete(){complete=true;report();},reset(){teardown();latest=null;encoding='';complete=false;},dispose:teardown};
}
