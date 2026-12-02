import { readerControlPrefs } from './control-prefs.mjs';
import {captureReaderPageTextAnchor} from './paged-page-geometry.mjs';

// Keep an explicit previous-chapter end while virtual rows/images settle.
// Ownership ends on user input, another navigation, or a chapter/session change.
export function createChapterEndAnchor(app,{beforeCorrection,onSettled}={}) {
  const reader=app.els.reader,content=app.els.content,win=reader.ownerDocument.defaultView;
  let held=null,frame=0,disposed=false,pagePaused=false,pending=false,observer=null,finishInitial=null,runningStep=false;
  const finish=ok=>{const resolve=finishInitial;finishInitial=null;resolve?.(ok);};
  const valid=()=>held && held.current===app.state.current && held.chapter===app.state.current?.chapterView && held.session===app.state.readerSessionId;
  const active=()=>!pagePaused && !reader.ownerDocument.hidden;
  const owner={kind:'chapter-end',priority:2,isInScope:valid,recheck:()=>recheck(),get pending(){return pending;},isCurrent:()=>valid() && (pending || Math.abs(reader.scrollTop-held.scrollTop)<=2),capture:()=>captureReaderPageTextAnchor(reader,content),cancel:()=>cancel()};
  const stop=()=>{if(frame)win.cancelAnimationFrame(frame);frame=0;};
  const cancel=event=>{finish(false);stop();unwatch();held=null;pending=false;if(app.state.readerPositionAnchorOwner===owner)app.state.readerPositionAnchorOwner=null;if(event?.type)app.state.readerPositionInputVersion=(Number(app.state.readerPositionInputVersion)||0)+1;app.state.lastReaderChapterEndAnchor={phase:'cancelled',reason:event?.type || 'navigation'};};
  const geometry=()=>[reader.scrollHeight,reader.clientHeight,reader.clientWidth,content.scrollHeight,content.clientHeight,content.clientWidth,readerControlPrefs(app).readerReadingMode,readerControlPrefs(app).readerPageCount].join(':');
  const unwatch=()=>observer?.disconnect();
  function recheck() {
    if(!valid() || disposed || app.state.readerPositionAnchorOwner!==owner){unwatch();return;}
    if(!active())return;
    // A native size observer catches growth after the load event, even when
    // it arrives later than the bounded settling window. Legacy engines keep
    // the original event-driven settling fallback.
    if(held.needsAlignment || held.geometry!==geometry() || Math.abs(reader.scrollTop-held.scrollTop)>2)run();
  }
  function watch() {
    if(!active() || !valid() || typeof win.ResizeObserver!=='function')return;
    try {
      if(!observer)observer=new win.ResizeObserver(recheck);
      observer.observe(content);observer.observe(reader);
    } catch {unwatch();observer=null;}
  }
  function run() {
    if(frame || runningStep || !valid() || disposed || !active() || app.state.readerPositionAnchorOwner!==owner)return;
    pending=true;
    let tries=0;
    const step=()=>{
      frame=0;if(!active()){stop();finish(false);return;}if(!valid() || disposed || app.state.readerPositionAnchorOwner!==owner){cancel();return;}
      runningStep=true;
      try {
      const measured=geometry();
      if(held.geometry!==measured || Math.abs(reader.scrollTop-held.scrollTop)>0.5 || held.needsAlignment){
        beforeCorrection?.(reader.scrollTop);
        if(readerControlPrefs(app).readerReadingMode==='paged')held.needsAlignment=app.readerPages?.alignEnd?.()!==true;
        else {reader.scrollTop=Math.max(0,reader.scrollHeight-reader.clientHeight);held.needsAlignment=false;}
        held.scrollTop=reader.scrollTop;held.geometry=geometry();
      }
      if(!held.needsAlignment && held.progressTop!==held.scrollTop){held.progressTop=held.scrollTop;app.reader?.updateProgress?.();}
      const limit=held.needsAlignment&&app.readerPages?.isChapterIndexPending?.()?25:8;
      app.state.lastReaderChapterEndAnchor={phase:tries+1>=limit?'settled':'settling',top:reader.scrollTop,chapter:held.chapter?.id};
      if(++tries<limit)frame=win.requestAnimationFrame(step);
      else {pending=false;finish(!held.needsAlignment);onSettled?.();}
      }catch(error){cancel();app.state.lastReaderChapterEndAnchor={phase:'error',reason:String(error?.message||error)};}finally{runningStep=false;}
    };
    frame=win.requestAnimationFrame(step);
  }
  const events=['pointerdown','touchstart','wheel'];
  for(const event of events)reader.addEventListener(event,cancel,{passive:true,capture:true});
  win.addEventListener?.('keydown',cancel,{capture:true});
  content.addEventListener?.('load',recheck,true);
  reader.ownerDocument.fonts?.addEventListener?.('loadingdone',run);
  const visibility=()=>{if(reader.ownerDocument.hidden){stop();unwatch();finish(false);}else{watch();run();}};
  const leave=()=>{pagePaused=true;stop();unwatch();finish(false);};
  const show=()=>{if(pagePaused){pagePaused=false;watch();run();}};
  reader.ownerDocument.addEventListener?.('visibilitychange',visibility);
  win.addEventListener?.('pagehide',leave);win.addEventListener?.('pageshow',show);
  return {
    restore(){if(disposed || !app.state.current || !active())return Promise.resolve(false);cancel();app.state.readerPositionAnchorOwner?.cancel();held={current:app.state.current,chapter:app.state.current.chapterView,session:app.state.readerSessionId,scrollTop:reader.scrollTop};held.needsAlignment=true;pending=true;app.state.readerPositionAnchorOwner=owner;const initial=new Promise(resolve=>{finishInitial=resolve;});watch();run();return initial;},
    cancel,
    dispose(){disposed=true;cancel();for(const event of events)reader.removeEventListener(event,cancel,true);win.removeEventListener?.('keydown',cancel,true);content.removeEventListener?.('load',recheck,true);reader.ownerDocument.fonts?.removeEventListener?.('loadingdone',run);reader.ownerDocument.removeEventListener?.('visibilitychange',visibility);win.removeEventListener?.('pagehide',leave);win.removeEventListener?.('pageshow',show);}
  };
}
