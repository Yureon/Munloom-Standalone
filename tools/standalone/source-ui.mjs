import {recoveryMessage} from './recovery-message.mjs';
import {markImportOrigin} from './shelf-origin.mjs';
import {createUnifiedActionPanel} from './unified-actions.mjs';
import {createProvisionalEngine} from './provisional-engine-ui.mjs';
import {installProvisionalInput} from './provisional-input.mjs';
import {createProvisionalNavigation} from './provisional-reader.mjs';
import {createProvisionalLayout,validTextBoundary} from './provisional-layout.mjs';
import {sortSources,sourcePage,SOURCE_PAGE_SIZE} from './shelf-tools.mjs';
import {cacheSetting,enableTextCache,disableTextCache,maintainRemoteTextStorage} from './text-cache.mjs';
import {standaloneLabel} from './labels.mjs';
import {t,currentSiteLanguage,setSiteLanguageText,setSiteLanguageAttribute} from './scripts/rebuild/features/settings/site-language-runtime.mjs';
import {newToken,isDirectSource,sourceLimit,remoteReadLimit,listSources,registerLinked,registerFolder,registerOpfs,removeSource,sourceFile,permission,readLinkedFileForSession,maintainSourceStaging,summarizeOpfsSources} from './source-store.mjs';
import {buildReaderPageUrl} from './scripts/rebuild/features/library-navigation-actions.mjs';
import {localStorageCapacity,requestLocalPersistence,formatLocalStorageCapacity,formatLocalStorageBytes} from './scripts/rebuild/local/storage-capacity.mjs';
export const tr=(ko,en)=>{const lang=currentSiteLanguage();if(lang==='ko')return ko;const key=ko.trim(),translated=t(key,lang),value=translated!==key?translated:standaloneLabel(key,lang)||en.trim();return (ko.match(/^\s*/)?.[0]||'')+value+(ko.match(/\s*$/)?.[0]||'');};
export const operationError=(error,context='local',provider='')=>recoveryMessage(error,tr,{context,provider});
// Retain the Korean source in the common runtime so an already-mounted
// control can be translated again when the user changes language or the
// asynchronous dictionary arrives. Never bind user titles/paths/credentials.
export function labelText(element,ko,en){setSiteLanguageText(element,ko);return element;}
export function labelAttr(element,name,ko,en){setSiteLanguageAttribute(element,name,ko);return element;}
export function labelOption(value,ko,en){return labelText(new Option('',value),ko,en);}

export function button(ko,en,fn){const b=document.createElement('button');b.type='button';labelText(b,ko,en);b.onclick=fn;return b;}
// Use the native import dialog's visual primitives, but retain the original
// modal ownership, data selectors and close/cancel policy.
export function managementDialog(dialog,title,id){
 dialog.classList.add('local-import-dialog');dialog.dataset.standaloneManagement='true';
 title.id=id;dialog.setAttribute('aria-labelledby',id);return dialog;
}
// Native dialogs already restore focus on close. Only supply a fallback when
// focus is genuinely lost; a delayed close event must not steal new focus.
function usableFocusTarget(el){return !!(el?.isConnected&&!el.matches(':disabled')&&!el.closest('[hidden],[inert]')&&el.getClientRects().length&&getComputedStyle(el).visibility==='visible');}
export function focusManagementControl(dialog,...candidates){
 if(!dialog.open)return false;
 const active=document.activeElement;if(active&&active!==document.body&&active!==document.documentElement&&!dialog.contains(active))return false;
 for(const el of candidates)if(el&&dialog.contains(el)&&usableFocusTarget(el)){el.focus({preventScroll:true});if(document.activeElement===el)return true;}return false;
}
export function restoreManagementFocus(...candidates){
 const active=document.activeElement;if(active!==document.body&&active!==document.documentElement&&usableFocusTarget(active))return false;
 const open=Array.from(document.querySelectorAll('dialog[open]'));
 for(const el of candidates)if(usableFocusTarget(el)&&open.every(dialog=>dialog.contains(el))){el.focus({preventScroll:true});if(document.activeElement===el)return true;}return false;
}
export function managementHeader(title,close){
 const header=document.createElement('header');header.className='local-import-header standalone-management-header';header.append(title);if(close)header.append(close);return header;
}
export function managementField(parent,control,ko,en){
 const label=document.createElement('label');label.className='standalone-management-field';
 const caption=document.createElement('span');labelText(caption,ko,en);label.append(caption,control);parent.append(label);return control;
}
export function filePicker(panel,labelKo,labelEn,callback,{allowed=()=>true}={}){const input=document.createElement('input');input.type='file';input.dataset.standalonePicker=labelEn.startsWith('Temporary')?'temporary':'opfs';input.accept='.txt,.text,.epub,.cbz,.zip';input.hidden=true;const b=button(labelKo,labelEn,()=>{if(allowed())input.click();});input.onchange=()=>{const file=input.files?.[0];input.value='';if(file&&allowed())void callback(file);};panel.append(b,input);return b;}
function readerUrl(token,kind,rememberPosition=false){const url=new URL(buildReaderPageUrl('local-'+token,'',{local:true}),location.origin);url.searchParams.set('standaloneSource',kind);url.searchParams.set('sourceToken',token);if(rememberPosition)url.searchParams.set('rememberPosition','1');return url.href;}
// Capture only a fully opened, remembered reader; failures during page exit
// are best effort, not a successful-save acknowledgement.
export function checkpointTemporaryReader(app){
 if(!app?.state?.current||app.state.standaloneDirectBootPending||app.state.standaloneExitPending||typeof app.reader?.flushStandaloneProgress!=='function')return false;
 try{void Promise.resolve(app.reader.flushStandaloneProgress()).catch(()=>{});return true;}catch{return false;}
}
export function openTemporary(file,{token=newToken(),release=()=>{},rememberPosition=false,expectedHash='',onRecover=null}={}){
 if(!isDirectSource(file?.name))throw Error('Unsupported reading file');
 if(document.querySelector('.standalone-temporary'))throw Error('Close the current reader first');
 if(file.size>(file.kind==='remote-range'?remoteReadLimit(file.name):sourceLimit(file.name)))throw Error('Direct file size limit');
 if(!/^[a-f0-9]{64}$/.test(token))throw Error('Invalid source ID');
 if(expectedHash&&(!rememberPosition||!/^[a-f0-9]{64}$/.test(expectedHash)||file.kind==='remote-range'))throw Error('Invalid linked file session');
 const dialog=document.createElement('dialog'),frame=document.createElement('iframe');dialog.className='standalone-temporary';labelAttr(dialog,'aria-label','임시 리더','Temporary reader');labelAttr(frame,'title','임시 리더','Temporary reader');
 let closing=false,movingPreview=false,readerReady=false,reopenAfterClose=false,unsubscribeFailure,cancelExitWait,disposed=false;
 // Seal the reader before hiding/removing its frame. Hiding it can trigger
 // resize, visibility and cleanup handlers with meaningless coordinates.
 const seal=()=>{try{const state=frame.contentWindow?.TxtReaderRebuild?.state;if(state)state.standaloneExitPending=true;}catch{}frame.inert=true;};
 const finish=async(recover=false)=>{
  if(closing||movingPreview)return;closing=true;close.disabled=true;let timer,reader;
  try{
   reader=frame.contentWindow?.TxtReaderRebuild;
   if(reader?.state)reader.state.standaloneExitPending=true;
   if(rememberPosition&&!frame.inert&&reader?.state?.current&&!reader.state.standaloneDirectBootPending){
    const result=await Promise.race([reader.reader.flushStandaloneProgress({exit:true}),new Promise((_,reject)=>{cancelExitWait=()=>{clearTimeout(timer);reject(Error('Reader disposed'));};timer=setTimeout(()=>reject(Error('Save timeout')),5000);})]);
    if(!result?.saved)throw Error('Reading position not confirmed');
   }
  }catch(e){if(disposed)return;if(!confirm(tr('독서 위치 저장을 확인하지 못했습니다. 그래도 닫을까요?','Reading position was not confirmed saved. Close anyway?'))){if(reader?.state)delete reader.state.standaloneExitPending;closing=false;close.disabled=false;return;}}
  finally{clearTimeout(timer);cancelExitWait=null;}
  if(disposed)return;
  reopenAfterClose=recover===true;seal();dialog.close();
 };
 const close=button('임시 읽기 종료','Close temporary reader',()=>void finish());close.className='standalone-reader-fallback';
 // Only show the outer action when the actual reader cannot own navigation.
 const syncExit=()=>{const fallback=!readerReady||!!scanPanel&&!scanPanel.hidden,focus=!fallback&&document.activeElement===close;close.hidden=!fallback;dialog.dataset.readerFallback=String(fallback);if(focus)try{frame.contentWindow?.focus();}catch{}};
 dialog.addEventListener('cancel',e=>{e.preventDefault();void finish();});
 // The preview is deliberately separate from the canonical reader. It never
 // writes reading progress, and is discarded on encoding retry/failure.
 let scanPanel,scanNotify,disposeScan,backPreviewReader;
 if(file.kind==='remote-range'&&/\.te?xt$/i.test(file.name)){
  scanPanel=document.createElement('section');scanPanel.className='standalone-text-scan';scanPanel.dataset.textScan='waiting';
  const status=document.createElement('p');status.setAttribute('role','status');labelText(status,'원격 TXT 읽기 준비 중…','Preparing remote TXT…');
  const meter=document.createElement('progress');meter.max=file.size;meter.value=0;labelAttr(meter,'aria-label','본문 인덱싱 진행률','Text indexing progress');
  const count=document.createElement('span');count.className='standalone-text-scan-count';count.setAttribute('aria-hidden','true');
  const details=document.createElement('details');details.hidden=true;const summary=document.createElement('summary');labelText(summary,'앞부분 미리 읽기','Preview beginning');
  const note=document.createElement('p');labelText(note,'임시 미리보기입니다. 인코딩이 바뀔 수 있으며 읽은 위치는 저장되지 않습니다. 정식 리더는 전체 인덱싱 후 열립니다.','Temporary preview. Encoding may change; preview position is not saved. The full reader opens after indexing.');
  const preview=document.createElement('pre');preview.setAttribute('data-user-content','');preview.tabIndex=0;details.append(summary,note,preview);
  let early=null,previewStart=0,available=0,readWindow=null,indexedMode=false;const previousStarts=[],indexedNavigation=createProvisionalNavigation();
  let leafMode=0,layoutBusy=false,layoutFrame=0,layoutSize='',layoutEpoch=0;const pageHistory=[];
  const getPrefs=()=>{try{return frame.contentWindow?.TxtReaderRebuild?.state?.prefs||window.TxtReaderRebuild?.state?.prefs||{};}catch{return window.TxtReaderRebuild?.state?.prefs||{};}};
  const layout=createProvisionalLayout(document,getPrefs);
  const layoutControls=document.createElement('div');layoutControls.className='standalone-provisional-layout-controls';layoutControls.hidden=true;
  const modeSelect=document.createElement('select');modeSelect.dataset.previewLayout='true';setSiteLanguageAttribute(modeSelect,'aria-label','읽기 방식');
  for(const [value,key] of [['0','세로 스크롤'],['1','한 페이지'],['2','두 페이지']]){const option=new Option('',value);setSiteLanguageText(option,key);modeSelect.append(option);}layoutControls.append(modeSelect);
  details.insertBefore(layoutControls,preview);details.append(layout.viewport);
  function scrollToTextOffset(offset){const node=preview.firstChild;if(node?.nodeType!==3||!validTextBoundary(node.data,offset)||offset>=node.length)return;
   const range=document.createRange();range.setStart(node,offset);range.setEnd(node,offset+(node.data.codePointAt(offset)>0xffff?2:1));const rect=range.getBoundingClientRect();if(rect.height>0)preview.scrollTop+=rect.top-preview.getBoundingClientRect().top-preview.clientTop;
  }
  function restoreScroll(offset=0){const focused=document.activeElement===layout.viewport;leafMode=0;modeSelect.value='0';layout.hide();preview.hidden=false;pageHistory.length=0;const page=indexedNavigation.current;if(page){preview.textContent=page.text;preview.scrollTop=0;scrollToTextOffset(offset);renderIndexed();if(focused)preview.focus({preventScroll:true});}}
  function showLeaves(page,start=0,limit=page.text.length){const focused=document.activeElement===preview;preview.hidden=true;try{const result=layout.show(page,leafMode,start,limit);if(!result){restoreScroll(start);if(focused)preview.focus({preventScroll:true});return false;}layoutSize=layoutDimensions();renderIndexed();if(focused)layout.viewport.focus({preventScroll:true});return true;}catch{restoreScroll(start);if(focused)preview.focus({preventScroll:true});return false;}}
  modeSelect.onchange=async()=>{
   const mode=Number(modeSelect.value),page=indexedNavigation.current,epoch=++layoutEpoch;
   if(!indexedMode||!page||movingPreview||closing||layoutBusy||![0,1,2].includes(mode)){modeSelect.value=String(leafMode);return;}
   layoutBusy=true;modeSelect.disabled=true;
   try{let at=layout.current?.start??0;
    if(!leafMode){const {visiblePreviewOffset}=await import('./preview-resume.mjs');if(epoch!==layoutEpoch||page!==indexedNavigation.current||!dialog.open||closing||movingPreview)return;const found=visiblePreviewOffset(preview,scanPanel);if(found===null&&preview.scrollTop>0){modeSelect.value='0';return;}at=found??0;}
    if(epoch!==layoutEpoch||!indexedMode||page!==indexedNavigation.current)return;
    pageHistory.length=0;leafMode=mode;if(mode)showLeaves(page,at);else restoreScroll(at);(leafMode?layout.viewport:preview).focus({preventScroll:true});
   }finally{layoutBusy=false;modeSelect.disabled=false;modeSelect.value=String(leafMode);}
  };
  function layoutDimensions(){return `${layout.viewport.clientWidth}:${scanPanel.clientHeight}:${Math.round(layout.viewport.getBoundingClientRect().top)}`;}
  function reflowLeaves(force=false){if(!leafMode||layoutFrame||closing||movingPreview||early?.active)return;const size=layoutDimensions();if(!force&&size===layoutSize)return;
   layoutFrame=requestAnimationFrame(()=>{layoutFrame=0;const page=indexedNavigation.current,current=layout.current;if(!leafMode||!page||!current||closing||movingPreview||early?.active)return;pageHistory.length=0;showLeaves(page,current.start);});
  }
  const resizeLayout=typeof ResizeObserver==='function'?new ResizeObserver(()=>reflowLeaves()):null;resizeLayout?.observe(layout.viewport);resizeLayout?.observe(scanPanel);
  const fontLayout=()=>reflowLeaves(true);document.fonts?.addEventListener?.('loadingdone',fontLayout);
  const nav=document.createElement('div');nav.className='standalone-preview-nav';nav.hidden=true;
  const position=document.createElement('span');position.setAttribute('aria-live','polite');
  const prev=button('이전 페이지','Previous page',()=>{if(movingPreview||layoutBusy)return;if(indexedMode){moveIndexed(-1);return;}if(!previousStarts.length)return;previewStart=previousStarts.pop();renderWindow(true);});
  const next=button('다음 페이지','Next page',()=>{if(movingPreview||layoutBusy||next.disabled)return;if(indexedMode){moveIndexed(1);return;}previousStarts.push(previewStart);previewStart+=preview.textContent.length;renderWindow(true);});
  // The overlay owns input until the canonical reader is actually revealed.
  // Inert the iframe before focusing the preview, and reset both existing
  // gamepad engines so held buttons cannot carry across the handoff.
  function syncPreviewInput(){
   const owns=dialog.open&&(details.open||early?.active)&&!scanPanel.hidden&&scanPanel.dataset.textScan!=='error';
   const indexed=owns&&indexedMode&&!early?.active;
   if(indexed)scanPanel.dataset.indexedReading='true';else delete scanPanel.dataset.indexedReading;
   syncExit();if(frame.inert===owns&&(dialog.dataset.previewInput==='true')===indexed)return;
   frame.inert=owns;if(indexed)dialog.dataset.previewInput='true';else delete dialog.dataset.previewInput;
   try{frame.contentWindow?.TxtReaderRebuild?.hardwareInput?.refresh();}catch{}
   window.TxtReaderRebuild?.hardwareInput?.refresh();
  }
  function turnScreen(delta){
   if(early?.active)return false;
   if(!leafMode){const before=preview.scrollTop,max=Math.max(0,preview.scrollHeight-preview.clientHeight),ratio=Math.max(30,Math.min(100,Number(getPrefs().tapScrollPercent)||90))/100;
    const target=Math.max(0,Math.min(max,before+delta*Math.max(1,Math.round(preview.clientHeight*ratio))));
    if(Math.abs(target-before)>1){preview.scrollTop=target;return true;}
   }
   const control=delta<0?prev:next;if(control.disabled)return false;const old=indexedNavigation.current;control.click();if(!leafMode&&delta<0&&indexedNavigation.current!==old)preview.scrollTop=preview.scrollHeight-preview.clientHeight;return true;
  }
  const inputActive=()=>dialog.open&&details.open&&!scanPanel.hidden&&indexedMode&&frame.inert&&!early?.active&&!movingPreview&&!layoutBusy&&!closing;
  const inputDisposers=[preview,layout.viewport].map(surface=>installProvisionalInput(surface,{active:()=>inputActive()&&!surface.hidden,prefs:getPrefs,turn:turnScreen,paged:()=>leafMode>0}));
  prev.dataset.previewPage='previous';next.dataset.previewPage='next';nav.append(prev,position,next);details.insertBefore(nav,preview);
  const indexedButton=button('분할 본문 읽기','Read in text blocks',async()=>{
   if(indexedMode||movingPreview||closing||!details.open||!indexedNavigation.count)return;
   const old=preview.textContent,start=previewStart,ownerRead=readWindow;
   try{
    const {visiblePreviewOffset}=await import('./preview-resume.mjs');
    if(closing||movingPreview||indexedMode||!dialog.open||!details.open||previewStart!==start||readWindow!==ownerRead||!preview.textContent.startsWith(old))return;
    const offset=visiblePreviewOffset(preview,scanPanel);if(offset===null&&preview.scrollTop>0)return;
    const at=start+(offset??0);if(!indexedNavigation.open(at))return;
    indexedMode=true;scanPanel.dataset.indexedReading='true';indexedButton.hidden=true;layoutControls.hidden=false;renderIndexed(true);syncPreviewInput();preview.focus({preventScroll:true});
    // Preserve the actual glyph rather than a proportional scroll position.
    const node=preview.firstChild,local=at-previewStart;
    if(node?.nodeType===3&&local>=0&&local<node.length){const range=document.createRange();range.setStart(node,local);range.setEnd(node,Math.min(node.length,local+1));const rect=range.getBoundingClientRect();preview.scrollTop+=rect.top-preview.getBoundingClientRect().top-preview.clientTop;}
   }catch{/* An unavailable/revoked chunk cannot be opened. */}
  });indexedButton.hidden=true;indexedButton.dataset.previewAction='indexed';details.insertBefore(indexedButton,nav);
  const earlyButton=button('확정 본문을 리더로 읽기','Read downloaded text in reader',async()=>{if(movingPreview||layoutBusy)return;movingPreview=true;earlyButton.disabled=true;try{await early.open();}finally{movingPreview=false;earlyButton.disabled=false;}});earlyButton.hidden=true;earlyButton.dataset.previewAction='early-engine';details.insertBefore(earlyButton,nav);
  early=createProvisionalEngine({dialog,canonical:frame,file,readerUrl,newToken,button,labelText,rememberPosition,canonicalId:'local-'+token,
   active:()=>dialog.open&&!closing&&details.open&&!scanPanel.hidden&&['scan','indexed','ready'].includes(scanPanel.dataset.textScan),
   atPreview:async()=>{const {visiblePreviewOffset}=await import('./preview-resume.mjs');const offset=leafMode?layout.current?.start:visiblePreviewOffset(preview,scanPanel);return Number.isSafeInteger(offset)?previewStart+offset:!leafMode&&preview.scrollTop===0&&preview.textContent?previewStart:null;},
   restorePreview:at=>{if(Number.isSafeInteger(at)){const page=indexedNavigation.open(at);if(page){indexedMode=true;layoutControls.hidden=false;indexedButton.hidden=true;renderIndexed(true);restoreScroll(at-page.charStart);}}syncPreviewInput();preview.focus({preventScroll:true});},
   finish:()=>hidePreview(),failed:()=>{labelText(status,'미리 읽던 위치로 이동하지 못했습니다. 기존 위치로 리더를 열 수 있습니다.','Could not move to the preview position. You can continue to the reader at its existing position.');syncPreviewInput();},
   confirmResume:()=>confirm(tr('기존 독서 위치 대신 미리 읽던 위치로 이동할까요?','Move to the preview position instead of the saved reading position?')),
   onChange:()=>syncPreviewInput()});
  backPreviewReader=(caller,requested)=>early.requestBack(caller,requested);
  function clearPreview(){early?.reset();earlyButton.hidden=true;layoutEpoch++;if(layoutFrame)cancelAnimationFrame(layoutFrame);layoutFrame=0;leafMode=0;modeSelect.value='0';layout.hide();layoutControls.hidden=true;preview.hidden=false;pageHistory.length=0;readWindow=null;available=0;previewStart=0;previousStarts.length=0;indexedNavigation.reset();indexedMode=false;delete scanPanel.dataset.indexedReading;indexedButton.hidden=true;nav.hidden=true;preview.textContent='';syncPreviewInput();}
  function moveIndexed(delta){try{
   if(!leafMode){if(indexedNavigation.move(delta))renderIndexed(true);return;}
   const page=indexedNavigation.current,current=layout.current;if(!page||!current||page.chunk!==current.chunk)return;
   if(delta===1){if(current.end===page.text.length&&page.chunk>=indexedNavigation.count)return;
    pageHistory.push({chunk:page.chunk,start:current.start,end:current.end});if(pageHistory.length>256)pageHistory.shift();
    if(current.end<page.text.length)showLeaves(page,current.end);else{const following=indexedNavigation.move(1);if(following)showLeaves(following);}
   }else{
    const prior=pageHistory.pop();if(prior&&(prior.chunk===page.chunk&&prior.end===current.start||prior.chunk===page.chunk-1&&current.start===0)){
     const target=prior.chunk===page.chunk?page:indexedNavigation.move(-1);if(target)showLeaves(target,prior.start,prior.end);return;
    }
    pageHistory.length=0;const target=current.start>0?page:indexedNavigation.move(-1);if(!target)return;const end=target===page?current.start:target.text.length;
    const result=layout.previous(target,leafMode,end);if(!result){let at=Math.max(0,end-1);if(!validTextBoundary(target.text,at))at--;restoreScroll(at);}else{layoutSize=layoutDimensions();renderIndexed();}
   }
  }catch{clearPreview();}}
  function renderIndexed(reset=false){const page=indexedNavigation.current;if(!page)return;previewStart=page.charStart;if(reset||preview.textContent!==page.text){preview.textContent=page.text;preview.scrollTop=0;}nav.hidden=false;const current=leafMode?layout.current:null;
   prev.disabled=movingPreview||page.chunk===1&&(!current||current.start===0);next.disabled=movingPreview||page.chunk>=indexedNavigation.count&&(!current||current.end>=page.text.length);
   position.textContent=`${page.chunk} / ${indexedNavigation.count} · ${page.charStart+(current?.start??0)+1}–${page.charStart+(current?.end??page.text.length)}`;
  }

  function renderWindow(reset=false){if(!readWindow)return;try{const text=readWindow(previewStart,Math.min(available,previewStart+64*1024)).replace(/[\uD800-\uDBFF]$/,'');const old=preview.textContent;
   if(reset){preview.textContent=text;preview.scrollTop=0;}else if(text.startsWith(old)&&text.length>old.length){const top=preview.scrollTop,tail=text.slice(old.length);if(preview.firstChild?.nodeType===3)preview.firstChild.appendData(tail);else preview.append(document.createTextNode(tail));preview.scrollTop=top;}
   const end=previewStart+preview.textContent.length;nav.hidden=available<=64*1024&&!previousStarts.length;prev.disabled=!previousStarts.length||movingPreview;next.disabled=!preview.textContent.length||end>=available||movingPreview||(available-end===1&&preview.textContent.length<64*1024);position.textContent=`${previewStart+1}–${end} / ${available}`;if(text.trim())details.hidden=false;
  }catch{clearPreview();}}
  disposeScan=()=>{inputDisposers.forEach(dispose=>dispose());resizeLayout?.disconnect();document.fonts?.removeEventListener?.('loadingdone',fontLayout);clearPreview();};
  const hidePreview=()=>{details.open=false;clearPreview();scanPanel.hidden=true;syncPreviewInput();try{frame.contentWindow?.focus();}catch{}};
  const dismiss=button('리더로 이동','Continue to reader',hidePreview);dismiss.hidden=true;dismiss.dataset.previewAction='default';
  const resume=button('미리 읽던 위치로 이동','Continue from preview position',async()=>{
   if(movingPreview||layoutBusy||closing||!dialog.open||!details.open||scanPanel.dataset.textScan!=='ready')return;
   const text=preview.textContent,start=previewStart,owner=frame.contentWindow,committed=indexedMode?indexedNavigation.current:null,leaf=leafMode?layout.current:null;
   movingPreview=true;close.disabled=dismiss.disabled=resume.disabled=true;
   try{
    const {visiblePreviewOffset,resumePreview}=await import('./preview-resume.mjs');
    const active=()=>dialog.open&&!closing&&frame.contentWindow===owner&&details.open&&scanPanel.dataset.textScan==='ready'&&preview.textContent===text&&previewStart===start&&(!leaf||layout.current===leaf);
    if(!active())return;
    const offset=leaf?leaf.start:visiblePreviewOffset(preview,scanPanel);
    if(offset===null)throw Error('No visible text anchor');
    if(rememberPosition&&!confirm(tr('기존 독서 위치 대신 미리 읽던 위치로 이동할까요?','Move to the preview position instead of the saved reading position?')))return;
    const address=await resumePreview(owner.TxtReaderRebuild,'local-'+token,text,offset,active,start,committed,leaf?.end??text.length);
    if(!address)throw Error('Preview position not verified');
    hidePreview();
   }catch{if(dialog.open&&!closing&&!scanPanel.hidden)labelText(status,'미리 읽던 위치로 이동하지 못했습니다. 기존 위치로 리더를 열 수 있습니다.','Could not move to the preview position. You can continue to the reader at its existing position.');}
   finally{movingPreview=false;close.disabled=dismiss.disabled=resume.disabled=false;}
  });resume.hidden=true;resume.dataset.previewAction='resume';
  scanPanel.append(status,meter,count,dismiss,resume,details);
  summary.addEventListener('click',event=>{if(movingPreview)event.preventDefault();});
  details.addEventListener('toggle',()=>{if(!details.open){if(early.active||early.opening)early.dispose();if(scanPanel.dataset.textScan==='ready'){clearPreview();scanPanel.hidden=true;}}syncPreviewInput();});
  scanNotify=(caller,requested,event)=>{
   if(caller!==frame.contentWindow||requested!==token||closing||!dialog.open||!event)return;
   // The parser finishing is not the same as the canonical reader opening.
   // Only the owning iframe's reader entry may complete this transition.
   if(event.phase==='reader-ready'){
    if(scanPanel.dataset.textScan!=='indexed')return;
    event={phase:'ready',loaded:file.size,total:file.size};
   }else if(event.phase==='reader-error')event={phase:'error',loaded:0,total:file.size};
   else if(event.phase==='ready')return;
   if(event.total!==file.size||!['scan','retry','indexed','ready','error'].includes(event.phase))return;
   const phase=scanPanel.dataset.textScan;
   if(phase==='ready'||phase==='error'||phase==='indexed'&&!['ready','error'].includes(event.phase))return;
   const previous=scanPanel.dataset.textScan;scanPanel.dataset.textScan=event.phase;
   if(event.phase==='error'){clearPreview();details.open=false;scanPanel.hidden=true;syncPreviewInput();return;}
   if(event.phase==='retry'){clearPreview();details.open=false;details.hidden=true;syncPreviewInput();labelText(status,'문자 인코딩 재검사 중…','Retrying text encoding…');}
   if(event.phase==='scan'){if(previous!=='scan')labelText(status,'원격 TXT 인덱싱 중…','Indexing remote TXT…');if(typeof event.previewRead==='function'&&Number.isSafeInteger(event.previewChars)&&event.previewChars>=available&&event.previewChars<=file.size){readWindow=event.previewRead;available=event.previewChars;
    if(event.committedReader){try{indexedNavigation.update(event.committedReader);early.update(event.committedReader,event.encoding);earlyButton.hidden=!early.available;indexedButton.hidden=indexedMode||!indexedNavigation.count;}catch{clearPreview();return;}}
    if(!early.active){if(indexedMode)renderIndexed();else renderWindow();}}else if(typeof event.preview==='string'&&event.preview.length<=64*1024){
    // The same encoding pass publishes monotonically growing snapshots.
    // Append without replacing the text node or resetting the user's scroll.
    const old=preview.textContent;if(event.preview.startsWith(old)&&event.preview.length>old.length){
     const top=preview.scrollTop,tail=event.preview.slice(old.length);if(preview.firstChild?.nodeType===3)preview.firstChild.appendData(tail);else preview.append(document.createTextNode(tail));preview.scrollTop=top;details.hidden=false;
    }
   }}
   const loaded=Number.isSafeInteger(event.loaded)?Math.max(0,Math.min(file.size,event.loaded)):0;meter.value=loaded;count.textContent=`${Math.floor(loaded/file.size*100)}%`;
   if(event.phase==='indexed'){earlyButton.hidden=true;labelText(status,'정식 리더 준비 중…','Preparing full reader…');}
   if(event.phase==='ready'){early.setComplete();earlyButton.hidden=true;labelText(status,'본문 인덱싱 완료','Text indexing complete');if(details.open){dismiss.hidden=false;resume.hidden=!preview.textContent;reflowLeaves(true);}else{clearPreview();scanPanel.hidden=true;}}syncPreviewInput();
  };
  Object.defineProperty(window,'__munloomTemporaryTextProgress',{value:scanNotify,configurable:true});
 }
 // Bind the volatile lease to one open dialog and one WindowProxy. Revoke it
 // before pagehide/close, even if the browser retains the document in BFCache.
 let revoked=false,released=false;
 const releaseOnce=()=>{if(!released){released=true;release();}};
 const payload=expectedHash?Object.freeze({kind:'linked-file-session',file,expectedHash}):file;
 const lookup=(caller,requested)=>!revoked&&dialog.open&&caller===frame.contentWindow&&requested===token?payload:null;
 Object.defineProperty(window,'__munloomTemporarySource',{value:lookup,configurable:true});
 const ready=(caller,requested,ok)=>{if(!lookup(caller,requested))return false;readerReady=ok===true;syncExit();return true;};
 // Return a synchronous acknowledgement even while the asynchronous save is
 // running or the user chooses to stay. Never fall through to iframe navigation.
 const exit=(caller,requested)=>{if(lookup(caller,requested)){void finish();return true;}return !revoked&&dialog.open&&backPreviewReader?.(caller,requested)===true;};
 Object.defineProperty(window,'__munloomTemporaryReaderReady',{value:ready,configurable:true});
 Object.defineProperty(window,'__munloomTemporaryExit',{value:exit,configurable:true});
 // Keep the current reader and saved position intact until the user chooses
 // recovery. Do not silently swap in another remote revision or account.
 let recoveryButton=null;
 if(file.kind==='remote-range'&&typeof onRecover==='function'&&typeof file.subscribeFailure==='function'){
  recoveryButton=button('원격 연결 복구 및 이어읽기','Reconnect and resume reading',()=>void finish(true));recoveryButton.className='standalone-remote-reader-recover';recoveryButton.hidden=true;
  unsubscribeFailure=file.subscribeFailure(()=>{if(!revoked&&!closing&&dialog.open){recoveryButton.hidden=false;}});
 }
 const checkpoint=()=>{try{if(rememberPosition&&dialog.open&&!closing&&!frame.inert)checkpointTemporaryReader(frame.contentWindow?.TxtReaderRebuild);}catch{}};
 const visibility=()=>{if(document.hidden)checkpoint();else if(!closing&&!revoked&&dialog.open){try{frame.contentWindow?.TxtReaderRebuild?.hardwareInput?.refresh();}catch{}if(recoveryButton&&file.closed)recoveryButton.hidden=false;}};document.addEventListener('visibilitychange',visibility);window.addEventListener('pageshow',visibility);window.addEventListener('online',visibility);window.addEventListener('offline',checkpoint);
 const dispose=()=>{if(disposed)return;disposed=true;closing=true;revoked=true;cancelExitWait?.();seal();dialog.removeEventListener('close',dispose);window.removeEventListener('pagehide',leave);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pageshow',visibility);window.removeEventListener('online',visibility);window.removeEventListener('offline',checkpoint);unsubscribeFailure?.();if(window.__munloomTemporarySource===lookup)delete window.__munloomTemporarySource;if(window.__munloomTemporaryReaderReady===ready)delete window.__munloomTemporaryReaderReady;if(window.__munloomTemporaryExit===exit)delete window.__munloomTemporaryExit;if(scanNotify&&window.__munloomTemporaryTextProgress===scanNotify)delete window.__munloomTemporaryTextProgress;disposeScan?.();scanPanel?.replaceChildren();seal();try{frame.contentWindow?.TxtReaderRebuild?.api?.dispose?.();}catch{}releaseOnce();frame.src='about:blank';dialog.remove();window.TxtReaderRebuild?.hardwareInput?.refresh();if(reopenAfterClose&&typeof onRecover==='function')queueMicrotask(onRecover);};
 // close is a queued event in browsers; pagehide can suspend the document
 // before it runs. Revoke and dispose synchronously, including in BFCache.
 const leave=()=>{checkpoint();reopenAfterClose=false;seal();revoked=true;if(dialog.open)dialog.close();dispose();};window.addEventListener('pagehide',leave);
 dialog.addEventListener('close',dispose,{once:true});
 frame.addEventListener('load',()=>{try{if(frame.contentWindow.location.pathname.endsWith('/local-library.html'))dialog.close();}catch{dialog.close();}});
 dialog.append(close,frame);if(recoveryButton)dialog.append(recoveryButton);syncExit();if(scanPanel)dialog.append(scanPanel);document.body.append(dialog);dialog.showModal();window.TxtReaderRebuild?.hardwareInput?.refresh();frame.src=readerUrl(token,'temporary',rememberPosition);
}
export async function openSaved(record,{beforeOpen=()=>true}={}){
 if(record.kind==='linked'){
  if(document.querySelector('.standalone-temporary'))throw Error('Close the current reader first');
  const file=await readLinkedFileForSession(record);
  if(!beforeOpen())return;
  openTemporary(file,{token:record.token,expectedHash:record.hash,rememberPosition:true});return;
 }
 if(record.kind!=='opfs')throw Error('Source unavailable.');
 if(beforeOpen())location.assign(readerUrl(record.token,record.kind));
}
// A copy is a normal committed library import, never a second direct-source
// record. The ordinary importer owns progress, duplicate detection and errors.
export async function copySavedToLibrary(app,record,{beforeOpen=()=>true,trigger}={}){
 const file=record.kind==='linked'?await readLinkedFileForSession(record):await sourceFile(record);
 if(beforeOpen()){markImportOrigin(file,record.kind);return app.standaloneImportFiles([file],typeof trigger==='function'?trigger():trigger);}
}
export function downloadFile(file){const a=document.createElement('a'),url=URL.createObjectURL(file);a.href=url;a.download=file.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
// One admission owner per library page, shared by the native importer and
// source manager. Acquisition is synchronous, before asking for OS permission.
export function createSourceRegistrationGate({allowed=()=>true,onChange=()=>{}}={}){
 let held=false;
 return {get busy(){return held;},allowed:()=>!held&&allowed(),begin(){if(held||!allowed())return null;held=true;onChange(true);let released=false;return ()=>{if(released)return;released=true;held=false;onChange(false);};}};
}
// Only management owns removal/export. Never offer these on remote or
// ordinary rows, and never route a source token through native mutations.
export function sourceManagementItems(record,actions){
 const item=(key,label,run,danger=false)=>({key,label,run,danger});
 const remove=item('remove',record.kind==='opfs'?'보관본 삭제':'연결 기록 제거',actions.remove,true);
 if(record.kind==='folder')return [item('open','탐색',actions.read),remove].filter(x=>typeof x.run==='function');
 if(record.kind==='linked'||record.kind==='opfs')return [item('open','읽기',actions.read),item('export','원본 내보내기',actions.export),item('copy','일반 서재에 복사',actions.copy),remove].filter(x=>typeof x.run==='function');
 return [];
}
export function installSourceUi(panel,app,{quickActions,quickStatus}={}){
 const section=document.createElement('details');section.className='standalone-source-panel';const summary=document.createElement('summary');labelText(summary,'연결 서재 및 저장 공간','Connected library & storage');section.append(summary);
 const info=document.createElement('p');labelText(info,'TXT 최대 32 MiB, EPUB·CBZ·지원 ZIP 최대 128 MiB. 대형 파일은 일반 가져오기를 사용하세요. 통합 백업에서 원본을 보존할 수 있습니다.','Direct TXT up to 32 MiB; EPUB, CBZ and supported ZIP up to 128 MiB. Use ordinary import for larger files. Portable backup can include originals.');section.append(info);
 const storageActions=document.createElement('div');storageActions.className='local-import-actions standalone-storage-actions';storageActions.dataset.standaloneRegistrationActions='true';section.append(storageActions);
 const search=document.createElement('input');search.type='search';labelAttr(search,'placeholder','연결 서재 검색','Search connected library');labelAttr(search,'aria-label','연결 서재 검색','Search connected library');const status=document.createElement('p');status.setAttribute('role','status');const list=document.createElement('div');list.className='standalone-source-list';
 let busy=false,refreshEpoch=0,rows=null,offset=0,searchTimer,action=null,visit=0,sourceRevision=0,loading=false;
 const menuTokens=new WeakMap();
 function syncMenus(){for(const b of list.querySelectorAll('[data-source-menu]'))b.setAttribute('aria-disabled',String(busy||gate.busy||loading));}
 const active=()=>section.open&&!section.hidden&&(!section.closest('dialog')||section.closest('dialog').open);
 const actionView=document.createElement('section');actionView.dataset.sourceActionView='true';actionView.className='standalone-source-action-view';actionView.hidden=true;status.dataset.sourceStatus='true';
 function closeAction({restore=true}={}){const previous=action;action=null;actionView.hidden=true;actionView.replaceChildren();delete section.dataset.sourceActionOpen;previous?.opener.setAttribute('aria-expanded','false');if(restore&&active()&&previous?.opener.isConnected){if(previous.scroller)previous.scroller.scrollTop=previous.scrollTop;previous.opener.focus({preventScroll:true});}}
 actionView.addEventListener('keydown',event=>{if(event.key==='Escape'&&!event.isComposing){event.preventDefault();event.stopPropagation();closeAction();}});
 // Permission prompts must start in the click's activation. Once the file
 // has resolved, hand off only if the original management visit still owns it.
 function launchGuard(){const owner=visit,revision=sourceRevision;let trigger;return {beforeOpen:()=>{if(owner!==visit||revision!==sourceRevision||!active())return false;trigger=app.standaloneLeaveSourceWorkspace?.();return true;},trigger:()=>trigger};}
 function showAction(record,opener){
  if(!active()||busy||gate.busy||loading||!opener.isConnected)return;
  closeAction({restore:false});const scroller=section.closest('.standalone-tools');const owner={opener,record,epoch:refreshEpoch,visit,scroller,scrollTop:scroller?.scrollTop||0};action=owner;
  const current=()=>action===owner&&active()&&owner.epoch===refreshEpoch&&owner.visit===visit&&!busy&&!gate.busy&&!loading&&opener.isConnected;
  const launch=launchGuard();const read=()=>run(async()=>{if(record.kind==='folder'){if(!await permission(record.handle,{prompt:true}))throw Error('Folder permission declined.');if(launch.beforeOpen())app.standaloneBrowseFolder(record.handle);}else await openSaved(record,launch);});
  const items=sourceManagementItems(record,{read,export:()=>run(async()=>{if(record.kind==='linked'&&!await permission(record.handle,{prompt:true}))throw Error('Permission declined.');downloadFile(await sourceFile(record));}),copy:()=>run(()=>copySavedToLibrary(app,record,launch)),remove:()=>{if(confirm((record.kind==='opfs'?tr('보관본 삭제','Delete stored copy'):tr('연결 기록 제거','Forget connection'))+'\n'+tr('이 항목을 제거합니까? 연결 원본은 삭제되지 않습니다.','Remove this entry? External originals will not be deleted.')))void run(()=>removeSource(record));}});
  if(!items.length){action=null;return;}
  const head=document.createElement('header');head.className='las-header';const title=document.createElement('div');title.className='las-title';title.textContent=record.name;title.dataset.userContent='';const sub=document.createElement('div');sub.className='las-sub';if(record.kind==='opfs')sub.textContent='OPFS';else labelText(sub,record.kind==='folder'?'폴더':'연결 파일');head.append(title,sub);
  const panel=createUnifiedActionPanel(items,{onCancel:()=>closeAction(),onSelect:item=>{const allowed=current();closeAction();if(allowed)void item.run();}});actionView.replaceChildren(head,panel);section.dataset.sourceActionOpen='true';opener.setAttribute('aria-expanded','true');actionView.hidden=false;panel.querySelector('button')?.focus({preventScroll:true});actionView.scrollIntoView({block:'nearest'});
 }
 async function run(fn){if(busy||gate.busy)return;busy=true;section.setAttribute('aria-busy','true');status.textContent='';syncMenus();let failure;try{await fn();}catch(e){failure=e;}try{await refresh();}catch(e){failure??=e;}finally{if(failure)status.textContent=operationError(failure);busy=false;section.removeAttribute('aria-busy');syncMenus();}}
 const gate=createSourceRegistrationGate({allowed:()=>!busy&&(app.standaloneImportCanStart?.()??true),onChange:held=>{if(held)section.setAttribute('aria-busy','true');else section.removeAttribute('aria-busy');for(const b of storageActions.querySelectorAll('button'))b.disabled=held;syncMenus();app.standaloneSyncImportControls?.();}});
 app.standaloneSourceRegistrationBusy=()=>gate.busy;
 app.standaloneBeginSourceOperation=()=>gate.begin();
 const report=(ko,en)=>{labelText(status,ko,en);if(quickStatus&&storageActions.closest('[data-standalone-import-actions],.standalone-import-advanced'))labelText(quickStatus,ko,en);};
 async function register(fn){const release=gate.begin();if(!release)return;report('처리 중…','Working…');try{await fn();await refresh();}catch(e){if(e?.name==='AbortError')report('취소','Cancel');else{const message=operationError(e);status.textContent=message;if(quickStatus&&storageActions.closest('[data-standalone-import-actions],.standalone-import-advanced'))quickStatus.textContent=message;}}finally{release();}}
 const temporary=filePicker(quickActions||section,'임시 읽기','Temporary read',file=>{try{openTemporary(file);}catch(e){(quickStatus||status).textContent=operationError(e);}},{allowed:()=>gate.allowed()});temporary.dataset.standaloneTemporary='true';labelAttr(temporary,'title','임시 파일 읽기 (저장 안 함)','Temporary file (no file saved)');labelAttr(temporary,'aria-label','임시 파일 읽기 (저장 안 함)','Temporary file (no file saved)');
 if(typeof globalThis.showOpenFilePicker==='function'){const link=button('원본 파일 연결','Link original file',()=>register(async()=>{const [handle]=await showOpenFilePicker({multiple:false,types:[{description:'Reading files',accept:{'text/plain':['.txt','.text'],'application/epub+zip':['.epub'],'application/zip':['.zip'],'application/vnd.comicbook+zip':['.cbz']}}]});if(handle){await registerLinked(handle);report('연결 저장 완료','Connection saved');}}));link.dataset.standaloneLinkFile='true';storageActions.append(link);}
 if(typeof navigator.storage?.getDirectory==='function'&&typeof globalThis.FileSystemFileHandle?.prototype?.createWritable==='function')filePicker(storageActions,'OPFS에 파일 보관','Save file in OPFS',file=>register(async()=>{await registerOpfs(file);report('OPFS 저장 완료','Saved in OPFS');}),{allowed:()=>gate.allowed()});
 const cacheLabel=document.createElement('label'),cacheToggle=document.createElement('input');cacheToggle.type='checkbox';cacheToggle.checked=!!cacheSetting();cacheLabel.append(cacheToggle,document.createTextNode(tr('원격 TXT 본문 캐시 (기기에 평문 보관)','Remote TXT cache (plaintext on this device)')));const cacheStatus=document.createElement('p');
 let cacheEpoch=0;const cacheRefresh=async()=>{const mine=++cacheEpoch;try{const v=await maintainRemoteTextStorage();if(mine!==cacheEpoch)return;cacheToggle.checked=!!cacheSetting();if(!v){cacheStatus.textContent='—';return;}cacheStatus.textContent=`TXT: ${v.count} · ${(v.bytes/1024**2).toFixed(2)} MiB / 64 MiB · ${tr('전송 재개용 원본','Raw download checkpoint')}: ${(v.checkpointBytes/1024**2).toFixed(2)} MiB / 32 MiB`;}catch{if(mine===cacheEpoch)labelText(cacheStatus,'캐시 용량 확인 불가','Cache size unavailable');}};
 cacheToggle.onchange=()=>{if(busy||gate.busy){cacheToggle.checked=!!cacheSetting();return;}void run(async()=>{if(cacheToggle.checked){if(!confirm(tr('원격 소설 본문을 이 기기에 평문으로 보관할까요? 최대 64 MiB, 4개 작품 및 전송 재개용 원본 최대 32 MiB. 연결 인증은 계속 필요합니다.','Store remote novel text in plaintext on this device? Up to 64 MiB and 4 books plus one raw download checkpoint up to 32 MiB. Remote authentication is still required.'))){cacheToggle.checked=false;return;}enableTextCache();}else{disableTextCache();}await cacheRefresh();});};
 const cacheControls=document.createElement('section');cacheControls.className='local-import-section standalone-cache-controls';cacheControls.append(cacheLabel,button('원격 본문 캐시 비우기','Clear remote text cache',()=>void run(async()=>{disableTextCache();cacheToggle.checked=false;await cacheRefresh();})),cacheStatus);section.append(cacheControls);
 const capacity=document.createElement('p'),opfsUsage=document.createElement('p'),count=document.createElement('p'),paging=document.createElement('div');opfsUsage.dataset.sourceOpfsUsage='true';count.setAttribute('role','status');paging.className='standalone-source-paging';
 const previous=button('이전','Previous',()=>{offset-=SOURCE_PAGE_SIZE;render();}),next=button('다음','Next',()=>{offset+=SOURCE_PAGE_SIZE;render();});paging.append(previous,next);paging.hidden=true;
 section.append(button('저장소 영속성 요청','Request persistent storage',()=>run(async()=>{const r=await requestLocalPersistence();status.textContent=r.granted?tr('영속성 허용됨','Persistence granted'):tr('영속성 미허용 또는 미지원','Persistence unavailable or declined');})),capacity,opfsUsage,search,button('목록 새로고침','Refresh list',()=>void app.standaloneRefreshSources()),count,list,paging,actionView,status);
 function render(){
  closeAction({restore:false});if(!active()||!rows)return;
  const found=sourcePage(rows,search.value,{offset});offset=found.offset;
  const focused=list.contains(document.activeElement),focusToken=menuTokens.get(document.activeElement);let focusTarget;
  list.replaceChildren();count.textContent=found.total?`${found.total} · ${offset+1}–${offset+found.rows.length}`:tr('작품 없음','No entries');
  paging.hidden=found.total<=SOURCE_PAGE_SIZE;previous.disabled=offset===0;next.disabled=offset+found.rows.length>=found.total;
  for(const record of found.rows){
   const row=document.createElement('div');row.className='standalone-source-row';row.dataset.sourceRecord='true';const label=document.createElement('span');label.textContent=record.name+' · '+record.kind;label.setAttribute('data-user-content','');row.append(label);
   if(['folder','linked','opfs'].includes(record.kind)){const menu=button('⋯','More',()=>showAction(record,menu));menu.className='library-action-btn';menu.dataset.sourceMenu='true';labelAttr(menu,'aria-label','작품 작업');labelAttr(menu,'title','작품 작업');menu.setAttribute('aria-expanded','false');menuTokens.set(menu,record.token);if(focused&&focusToken===record.token)focusTarget=menu;row.append(menu);}list.append(row);
  }
  syncMenus();if(focused)(focusTarget||search).focus({preventScroll:true});
 }
 async function refresh(){
  closeAction();if(!active())return;
  clearTimeout(searchTimer);const epoch=++refreshEpoch;loading=true;syncMenus();const capacityRead=localStorageCapacity().catch(()=>({}));let snapshot;try{snapshot=await listSources();}catch(error){if(epoch===refreshEpoch&&active()){rows=null;list.replaceChildren();count.textContent='';paging.hidden=true;}throw error;}finally{if(epoch===refreshEpoch){loading=false;syncMenus();}}if(epoch!==refreshEpoch||!active())return;
  rows=sortSources(snapshot);render();const usage=summarizeOpfsSources(snapshot);opfsUsage.textContent=`OPFS: ${usage.count} · ${formatLocalStorageBytes(usage.bytes)}${usage.unknown?` + ? (${usage.unknown})`:""}`;
  const c=await capacityRead,f=formatLocalStorageCapacity(c);if(epoch!==refreshEpoch||!active())return;capacity.textContent=(f?`${f.usage} / ${f.quota} · ${tr('사용 가능 추정','Estimated available')} ${f.available}`:tr('저장 공간 추정 불가','Storage estimate unavailable'))+' · '+(c.persistent===true?tr('영속성 허용','Persistent'):tr('영속성 미확인','Persistence not granted'));
 }
 search.addEventListener('input',()=>{closeAction({restore:false});clearTimeout(searchTimer);offset=0;searchTimer=setTimeout(render,120);});
 app.standaloneRefreshSources=()=>refresh().catch(e=>{if(section.open)status.textContent=operationError(e);});app.standaloneOpenTemporary=openTemporary;
 section.addEventListener('toggle',()=>{visit++;closeAction({restore:false});if(active()){void app.standaloneRefreshSources();void cacheRefresh();void maintainSourceStaging().then(r=>{if(r.removed&&active())void app.standaloneRefreshSources();}).catch(()=>{});}else{refreshEpoch++;loading=false;clearTimeout(searchTimer);rows=null;offset=0;list.replaceChildren();count.textContent='';paging.hidden=true;}});
 window.addEventListener('storage',event=>{if((event.key==='munloom-remote-text-cache-v1'||event.key===null)&&active())void cacheRefresh();});
 window.addEventListener('munloom-source-change',()=>{sourceRevision++;closeAction();if(active()&&!busy&&!gate.busy)void app.standaloneRefreshSources();});
 panel.append(section);
 return {registrationActions:storageActions};
}
