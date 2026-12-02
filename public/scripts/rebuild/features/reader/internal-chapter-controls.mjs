import { readerControlPrefs } from './control-prefs.mjs';
import {installChapterEdgeGesture} from './chapter-edge-gesture.mjs';
import {toast,setUiAttribute} from '../ui.mjs';
import {createReadingModeAnchorGuard} from './reading-mode-anchor.mjs';
import {activeChapterView} from './chapter-view.mjs';
import {trustedChapterIndex} from './chapter-navigation.mjs';
import {cancelInternalChapterJump} from './internal-chapters.mjs';
import {chapterSourceToRenderedOffset} from './chapter-text-presentation.mjs';
import {createChapterEndAnchor} from './chapter-end-anchor.mjs';
export function installInternalChapterControls(app,{jump,beforeCorrection,onSettled}={}) {
  let drawer=null,promise=null,disposed=false,busy=false;
  const button=app.els.readerChapterToolbarBtn || document.getElementById?.('reader-chapter-toolbar-btn');
  const anchorGuard=createReadingModeAnchorGuard(app,{priority:1,beforeCorrection,onSettled,onCorrection:()=>app.readerPages?.refresh?.()});
  const endGuard=createChapterEndAnchor(app,{beforeCorrection,onSettled});
  const supported=()=>!!trustedChapterIndex(app.state.current);
  const recoverable=()=>!!app.state.current && !app.state.current.novel.isMultiFile && !app.state.current.novel.isComic && typeof app.reader?.refreshInternalChapters==='function';
  const blocked=()=>readerControlPrefs(app).textSelectionMode===true || document.hidden ||
    document.body.classList.contains('library-open') || document.body.classList.contains('modal-layer-open') || document.body.classList.contains('settings-page-active');
  async function open() {
    if(disposed || busy || (!supported() && !recoverable()))return false;
    busy=true;if(button)button.disabled=true;
    try {
      const displayCurrent=app.state.current;
      let indexError='';
      if(!displayCurrent.internalChapters || app.state.internalChapterIndexError || (supported() && !activeChapterView(displayCurrent))){
        try {await app.reader.refreshInternalChapters();}
        catch(error){indexError=String(error.message || error);}
      }
      if(disposed || app.state.current?.novel!==displayCurrent.novel)return false;
      const displayBook=app.state.current;
      if(!promise)promise=import('./chapter-drawer.mjs').then(module=>module.createChapterDrawer(app,{jump,
        readPattern:app.reader.getChapterPattern,applyPattern:app.reader.setChapterPattern,
        onPositionJump:()=>app.reader.openPositionJump?.({preferChapters:false}),onError:error=>toast(app,'error','회차 이동 실패',String(error.message || error))})).catch(error=>{promise=null;throw error;});
      const ready=await promise;if(disposed){ready.dispose();return false;}drawer=ready;
      if(app.state.current!==displayBook)return false;
      app.readerPages?.cancel?.({preserveSpreadPosition:true});return drawer.open(indexError);
    } catch(error) {toast(app,'error','목차 열기 실패',String(error.message || error));return false;}finally{busy=false;if(button)button.disabled=false;}
  }
  const click=()=>{void open();};button?.addEventListener('click',click);
  const updateButton=()=>{if(button){const hidden=!(supported() || recoverable());if(button.hidden!==hidden)button.hidden=hidden;setUiAttribute(button,'title','화 목차 열기');setUiAttribute(button,'aria-label','화 목차 열기');}};updateButton();
  const gesture=installChapterEdgeGesture(app.els.reader,{supported,blocked,open,context:()=>app.state.current,onClaim:()=>{
    anchorGuard.cancel();endGuard.cancel();app.readerPages?.cancel?.({preserveSpreadPosition:true});app.state.readerChapterGestureActive=true;app.state.readerSuppressNextClickUntil=Date.now()+600;
  },onRelease:()=>{app.state.readerChapterGestureActive=false;app.state.readerSuppressNextClickUntil=Date.now()+600;}});
  return {open,updateButton,isGestureStart:gesture.ownsStart,alignEnd(){anchorGuard.cancel();return endGuard.restore();},align(address,{immediate=false}={}){
    endGuard.cancel();
    const view=activeChapterView(app.state.current),bound=view?.index.chunkBounds[Number(address.chunk)-1];
    const position=address.fileCharIndex ?? (bound?.[0]+Number(address.charIndex));
    // A chapter-start jump includes its heading. A body-glyph anchor would
    // scroll past that heading and turn an exact 0% into a small nonzero value.
    if(view && address.align==='start' && position===view.start){anchorGuard.cancel();return;}
    const row=app.state.readerVirtual?.rows?.find(row=>row.type==='body' && Number(row.chunk)===Number(address.chunk) && row.start<=address.charIndex && row.end>address.charIndex);
    if(row) {
      const imageIndex=address.illustrationAnchor?row.illustrations?.findIndex(image=>image.id===address.illustrationAnchor.id):-1;
      const viewportY=Number.isFinite(address.viewportY)?Math.min(app.els.reader.clientHeight-1,Math.max(-4096,address.viewportY)):36;
      const anchor=imageIndex>=0?{rowId:row.id,imageIndex,imageRatio:address.illustrationAnchor.ratio,viewportY}
        :{rowId:row.id,offset:chapterSourceToRenderedOffset(row,address.charIndex-row.start),viewportY};
      anchorGuard.restore(anchor,{alignStart:readerControlPrefs(app).readerReadingMode==='paged',immediate});
    }
  },cancelNavigation:()=>cancelInternalChapterJump(app),cancelAnchor(){anchorGuard.cancel();endGuard.cancel();},close(){gesture.cancel();anchorGuard.cancel();endGuard.cancel();drawer?.close();},dispose(){disposed=true;cancelInternalChapterJump(app);button?.removeEventListener('click',click);gesture.dispose();anchorGuard.dispose();endGuard.dispose();drawer?.dispose();}};
}
