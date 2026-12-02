import {captureLogicalComicHalf,logicalComicRestoreTarget} from './comic-logical-pages.mjs';
import { readerControlPrefs } from './control-prefs.mjs';
export const isReaderPaged = app => !!app?.state && readerControlPrefs(app).readerReadingMode === 'paged';

// Keep page measurement and transition code outside the default scroll reader graph.
export function installReaderPagedBridge(app, options) {
  let controller = null, pending = null, disposed = false, intent = 0;
  const enabled=()=>!disposed && isReaderPaged(app);
  const captureScope=()=>({current:app.state.current,session:app.state.readerSessionId,chapter:app.state.current?.chapterView,intent});
  const inScope=scope=>enabled() && !!scope.current && scope.current===app.state.current && scope.session===app.state.readerSessionId && scope.chapter===app.state.current?.chapterView && scope.intent===intent;
  const ensure = () => {
    if(!enabled())return Promise.resolve(null);
    if (controller) return Promise.resolve(controller);
    if (!pending) pending = import('./paged-mode.mjs').then(async module => {
      if(!enabled())return null;
      await module.ensureReaderPageStyles();
      if (!enabled()) return null;
      controller = module.createReaderPageController(app, options);
      controller.setEnabled(isReaderPaged(app));
      return controller;
    }).catch(error => { if(enabled())options.onError?.(error); return null; }).finally(() => { pending = null; });
    return pending;
  };
  const bridge = {
    sync() {
      if (disposed) return;
      if (controller) controller.setEnabled(isReaderPaged(app));
      else if (isReaderPaged(app)) void ensure();
    },
    async turn(direction, source) {
      if(!enabled() || !app.state.current)return false;
      // Concurrent page intents belong to the controller's bounded queue.
      // Only cancel/dispose invalidates the shared lazy-load generation.
      const scope=captureScope();
      const target = await ensure();
      if (inScope(scope)) return target?.turn(direction, source) ?? false;
      return false;
    },
    async captureSnapshot() {if(!enabled() || !app.state.current)return null;const scope=captureScope(),target=await ensure();return inScope(scope)?target?.captureSnapshot() ?? null:null;},
    async settleLayout() {if(!enabled() || !app.state.current)return false;const scope=captureScope(),target=await ensure();return inScope(scope)?target?.settleLayout() ?? false:false;},
    refresh(options) { if(!disposed)controller?.refresh(options); },
    ownsCommittedSpreadPosition(){return enabled()&&controller?.ownsCommittedSpreadPosition()===true;},
    ownsActiveSpreadPosition(){return enabled()&&controller?.ownsActiveSpreadPosition()===true;},
    isStagingSpreadPosition(){return enabled()&&controller?.isStagingSpreadPosition()===true;},
    deferPassiveSpreadAnchor(){return enabled()&&controller?.deferPassiveSpreadAnchor()===true;},
    captureComicHalf(address){return !disposed?(captureLogicalComicHalf(app,address)||controller?.captureComicHalf(address))??null:null;},
    canStepComicHalf(direction){return !disposed&&controller?.canStepComicHalf(direction)===true;},
    async restoreComicHalf(cursor){if(disposed||!app.state.current||!cursor)return false;
      if(!enabled()){
        const target=logicalComicRestoreTarget(app,cursor);if(target===null)return false;
        options.beforeAnchorRestore?.(target);app.els.reader.scrollTop=target;options.onComicHalfMove?.(0,'comic-half-restore');return true;
      }const scope=captureScope(),target=await ensure();return inScope(scope)&&target?.restoreComicHalf(cursor)===true;},
    getContentCursorDiagnostics() { return !disposed ? controller?.getContentCursorDiagnostics() ?? null : null; },
    async prepareIndependentChapterEnd(options){if(!enabled()||!app.state.current)return false;const scope=captureScope(),target=await ensure();return inScope(scope)?target?.prepareIndependentChapterEnd(options)??false:false;},
    isChapterIndexPending(){return !disposed&&controller?.isChapterIndexPending()===true;},
    alignEnd() { return !disposed && controller?.alignEnd() === true; },
    isAtEnd() { return !disposed && controller?.isAtEnd() === true; },
    cancel(options) { if(!disposed){intent++; controller?.cancel(options);} },
    dispose() { if(!disposed){intent++; disposed = true; controller?.dispose();} }
  };
  app.readerPages = bridge;
  bridge.sync();
  return bridge;
}
