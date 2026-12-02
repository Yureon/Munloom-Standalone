import {createReadingModeAnchorGuard} from './reading-mode-anchor.mjs';

// Toolbar visibility changes viewport height, including page-sized images.
// Keep the measured character/image fraction, not an estimated block ratio.
export function createReaderChromeAnchor(app,options={}) {
  const guard=createReadingModeAnchorGuard(app,options);
  function clearViewportRestore() {
    const v=app.state.readerVirtual,win=app.els.reader.ownerDocument.defaultView;
    for(const timer of v?.viewportTransitionTimers || [])win.clearTimeout(timer);
    if(v){v.viewportTransitionTimers=[];v.pendingViewportTransitionAnchor=null;}
  }
  return {
    capture() {
      app.internalChapterControls?.cancelAnchor?.();
      clearViewportRestore();
      app.state.readerViewportTransitionUntil=Date.now()+400;
      // A committed spread already restores its exact source cursor during reflow.
      if (app.readerPages?.ownsCommittedSpreadPosition?.()) return null;
      if (app.els.reader.scrollTop <= 1 && !guard.isCurrent() && !app.state.readerPositionAnchorOwner?.pending) return null;
      return guard.capture();
    },
    restore:anchor=>guard.restore(anchor,{immediate:true}),
    isCurrent:guard.isCurrent,
    cancel(){guard.cancel();clearViewportRestore();},
    dispose(){guard.dispose();clearViewportRestore();}
  };
}
