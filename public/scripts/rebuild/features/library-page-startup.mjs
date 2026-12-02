import { readLibraryNavigationContext } from './library-navigation-context.mjs';
import { restoreLibraryAdultPreference } from './library-adult-display.mjs';
import { restoreLibraryReturnState, clearLibraryReturnState } from './library-return-state.mjs';
import { markPerformancePhase } from '../core/performance-metrics.mjs';

export function prepareLibraryPageNavigation(app) {
  const target = readLibraryNavigationContext();
  app.state.libraryNavigationTarget = target;
  if (target.explicitView) app.state.libraryViewMode = target.view;
  app.state.libraryCatalogMode = app.state.libraryViewMode === 'shelf' ? 'shelf' : app.state.libraryViewMode === 'explorer' ? 'explorer' : 'tree';
  return target;
}

// Auth/scope has already been verified. Do not wait for the full settings sync
// before starting the library's independent preference and catalog requests.
export function startLibraryPageStartup(app) {
  prepareLibraryPageNavigation(app);
  return (async()=>{
    try {
      await restoreLibraryAdultPreference(app);
      const returned = restoreLibraryReturnState(app);
      if (returned?.mode === 'shelf') markPerformancePhase('libraryReturnPreviewReady',{count:returned.items.length});
      const result = await app.library.load({source:returned ? 'library-return-refresh' : 'library-page-startup',adultPreferencePrepared:true,
        preserveScroll:returned?.mode === 'shelf',preserveLoadedWindow:returned?.mode === 'shelf',preserveLiveScroll:returned?.mode === 'shelf',
        scrollAnchor:returned?.scrollAnchor || null,resetScroll:!returned});
      markPerformancePhase('libraryFirstListReady',{count:app.state.libraryShelfItems?.length || app.state.novels?.length || 0});
      return result;
    } catch(error) {
      if ([401,403].includes(Number(error?.status))) {
        clearLibraryReturnState(app.state);
        app.state.libraryShelfCardRevision=null;
        app.state.libraryShelfItems=[];app.state.novels=[];app.state.novelById.clear();
      }
      app.state.libraryShelfLoading=false;
      app.state.libraryShelfError=error?.message || String(error);
      app.state.libraryStartupError=app.state.libraryShelfError;
      app.library.render({source:'library-startup-error',resetScroll:false,followActive:false});
      return {loaded:false,error:app.state.libraryShelfError};
    }
  })();
}
