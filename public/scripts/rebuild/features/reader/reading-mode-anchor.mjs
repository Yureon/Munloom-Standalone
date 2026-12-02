import {readerAppearancePrefs} from './control-prefs.mjs';
import { captureReaderPageTextAnchor, measureReaderPageAnchor, collectReaderPageBoxes, resolveReaderPageStartCorrection, resolveReaderPageInset } from './paged-page-geometry.mjs';

// Retain the same character across repeated view changes. Recapturing the first
// glyph of each newly wrapped line would gradually walk backwards through text.
export function createReadingModeAnchorGuard(app, options = {}) {
  const reader=app.els.reader,content=app.els.content,win=reader.ownerDocument.defaultView;
  let held=null,frame=0,ticket=0,pending=false,disposed=false,pagePaused=false;
  const active=()=>!pagePaused && !reader.ownerDocument.hidden;
  const current=() => held && held.current===app.state.current && held.session===app.state.readerSessionId && held.chapter===app.state.current?.chapterView;
  const owner={priority:Number(options.priority)||0,get pending(){return pending;},isCurrent:()=>current() && (pending || Math.abs(reader.scrollTop-held.scrollTop)<=2),capture:()=>held?.anchor,cancel:()=>cancel()};
  const pageInset=()=>resolveReaderPageInset(reader.clientHeight,readerAppearancePrefs(app).padV,
    win.getComputedStyle(content).lineHeight,reader.classList.contains('reader-spread')?2:1);
  function stop() { ticket++;if(frame)win.cancelAnimationFrame(frame);frame=0;pending=false; }
  function release() { if(app.state.readerPositionAnchorOwner===owner)app.state.readerPositionAnchorOwner=null; }
  function cancel() { stop();held=null;release(); }
  function restore(anchor, { alignStart=false, immediate=false } = {}) {
    if(disposed)return;
    if(!anchor || !app.state.current){cancel();return;}
    const previous=app.state.readerPositionAnchorOwner;
    // An explicit resume owns its correction while layout changes settle.
    // A page-layout guard must not recapture the temporary opening position.
    if(previous && previous!==owner && previous.isCurrent() && previous.pending && previous.priority>owner.priority){cancel();return;}
    // A recheck joins the pending correction; its next frame measures fresh DOM.
    if(previous===owner && pending && current() && held.anchor===anchor && held.alignStart===alignStart)return;
    if(previous && previous!==owner)previous.cancel();
    stop();
    held={anchor,alignStart,current:app.state.current,session:app.state.readerSessionId,chapter:app.state.current.chapterView,scrollTop:reader.scrollTop};
    pending=true;const token=ticket;let tries=0;
    app.state.readerPositionAnchorOwner=owner;
    if(!active()){pending=false;return;}
    options.beforeCorrection?.(reader.scrollTop);
    function step() {
      frame=0;
      if(!active()){stop();return;}
      if (token!==ticket || disposed || !current() || app.state.readerPositionAnchorOwner!==owner) { cancel();return; }
      const point=measureReaderPageAnchor(reader,content,held.anchor);
      if (point!=null) {
        const inset=held.alignStart?pageInset():0;
        let delta=point-reader.getBoundingClientRect().top-(held.alignStart?Math.max(inset,held.anchor.viewportY):held.anchor.viewportY);
        if (held.alignStart && held.anchor.imageIndex == null) delta=resolveReaderPageStartCorrection(
          collectReaderPageBoxes(reader,content).map(box=>({...box,top:box.top-inset,bottom:box.bottom-inset})),delta,reader.clientHeight-inset*2);
        if (Math.abs(delta)>0.5) {
          const target=Math.max(0,Math.min(reader.scrollHeight-reader.clientHeight,reader.scrollTop+delta));
          options.beforeCorrection?.(target);reader.scrollTop=target;
          options.onCorrection?.();
        }
      }
      held.scrollTop=reader.scrollTop;
      // Let virtual row measurements settle before finishing the transaction.
      if (++tries<8) frame=win.requestAnimationFrame(step);
      else { pending=false;options.onSettled?.(); }
    }
    if(immediate)step();else frame=win.requestAnimationFrame(step);
  }
  const input=()=>cancel();
  const scroll=()=>{if(held && !pending && Math.abs(reader.scrollTop-held.scrollTop)>2)cancel();};
  const load=event=>{
    if(active() && current() && app.state.readerPositionAnchorOwner===owner && event.target?.closest?.('[data-virtual-id]')?.dataset.virtualId===held.anchor.rowId)
      restore(held.anchor,{alignStart:held.alignStart});
  };
  const resume=()=>{if(active() && current() && app.state.readerPositionAnchorOwner===owner)restore(held.anchor,{alignStart:held.alignStart});};
  const visibility=()=>{if(reader.ownerDocument.hidden)stop();else resume();};
  const leave=()=>{pagePaused=true;stop();};
  const show=()=>{if(pagePaused){pagePaused=false;resume();}};
  reader.ownerDocument.addEventListener?.('visibilitychange',visibility);
  win.addEventListener?.('pagehide',leave);
  win.addEventListener?.('pageshow',show);
  content.addEventListener?.('load',load,true);
  reader.addEventListener('pointerdown',input,{passive:true});
  reader.addEventListener('touchstart',input,{passive:true});
  reader.addEventListener('wheel',input,{passive:true,capture:true});
  win.addEventListener?.('keydown',input,{capture:true});
  reader.addEventListener('scroll',scroll,{passive:true});
  return {
    capture() {
      const active=app.state.readerPositionAnchorOwner;
      if(active && active!==owner && active.isCurrent())return active.capture();
      if (current() && (pending || Math.abs(reader.scrollTop-held.scrollTop)<=2)) return held.anchor;
      return captureReaderPageTextAnchor(reader,content,Math.max(36,pageInset()));
    },
    restore,cancel,pause:stop,isCurrent:owner.isCurrent,
    recheck() { if (active() && current() && (pending || Math.abs(reader.scrollTop-held.scrollTop)<=2)) restore(held.anchor,{alignStart:held.alignStart}); },
    dispose() { disposed=true;cancel();reader.ownerDocument.removeEventListener?.('visibilitychange',visibility);win.removeEventListener?.('pagehide',leave);win.removeEventListener?.('pageshow',show);content.removeEventListener?.('load',load,true);reader.removeEventListener('pointerdown',input);reader.removeEventListener('touchstart',input);reader.removeEventListener('wheel',input,{capture:true});win.removeEventListener?.('keydown',input,{capture:true});reader.removeEventListener('scroll',scroll); }
  };
}
