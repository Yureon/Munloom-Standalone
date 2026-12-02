import { hardwareActionBlocked } from './hardware-input.mjs';
import { getStorageScopeRevision } from '../core/storage.mjs';
import { isUiAction, dispatchUiAction } from './hardware-navigation.mjs';
import {createLibraryGamepadNavigation} from './library-gamepad-navigation.mjs';
import {isLibraryGamepadAction} from './settings/gamepad-model.mjs';

export function createHardwareActionDispatcher(app, {ensureReader,ensureSettings,ensureSearch,ensureBookmarks}) {
  app.libraryGamepadNavigation?.dispose();
  const libraryNavigation=app.isLibraryProfile?createLibraryGamepadNavigation(app):null;
  if(libraryNavigation)app.libraryGamepadNavigation=libraryNavigation;else delete app.libraryGamepadNavigation;
  const pending=new Map(),openActions=new Set(['settingsOpen','bookmarksOpen','searchOpen']);
  const context=()=>({state:app.state,runtime:app.lazyFeatures,current:app.state.current,session:app.state.readerSessionId,scope:getStorageScopeRevision()});
  async function run(action,{state,runtime,current,session,scope}) {
    const stillCurrent=(bookScoped=true)=>!hardwareActionBlocked(app) && state===app.state && runtime===app.lazyFeatures && runtime?.active!==false &&
      (!bookScoped || (current===app.state.current && session===app.state.readerSessionId)) && scope===getStorageScopeRevision();
    if(['readerNext','readerPrev','readerPageNext','readerPagePrev','fullscreen','readerChromeToggle','readerLibrary','readerChapterNext','readerChapterPrev'].includes(action)){
      if(!current || app.isLibraryProfile)return false;
      await ensureReader();if(!stillCurrent())return false;
      if(action==='readerChapterNext' || action==='readerChapterPrev')return app.reader.hardwareChapter(action==='readerChapterNext'?1:-1);
      return app.reader.hardwareAction(action);
    }
    if(action==='settingsOpen'){
      await ensureSettings();if(!stillCurrent(false))return false;
      if(app.isLibraryProfile)app.openLibrarySettingsPage?.();else app.openReaderSettings?.();
    } else if(action==='bookmarksOpen'){
      const bookmarks=await ensureBookmarks();if(!stillCurrent())return false;
      bookmarks?.render?.();app.openLayer?.('bookmarkOverlay');
    } else if(action==='themeToggle'){
      const module=await import('./settings/appearance-runtime.mjs');if(!stillCurrent())return false;
      app.state.prefs.themeMode=app.state.prefs.themeMode==='dark'?'light':'dark';module.applyRuntimePrefs(app);
    } else if(['searchOpen','searchNext','searchPrev'].includes(action)){
      if(!current || current.novel?.isComic === true)return false;
      const search=await ensureSearch();if(!stillCurrent())return false;
      if(action==='searchOpen')search?.open?.();else if(app.state.search?.results?.length)search?.move?.(action==='searchNext'?1:-1);
    } else return false;
    return true;
  }
  return async (action,input={})=>{
    if(isLibraryGamepadAction(action))return libraryNavigation?.dispatch(action,input)||false;
    if(isUiAction(action))return dispatchUiAction(app,action,{steps:input.steps});
    if(hardwareActionBlocked(app))return false;
    const token=context();
    if(!openActions.has(action))return run(action,token);
    const existing=pending.get(action);
    if(existing && existing.state===token.state && existing.runtime===token.runtime && existing.scope===token.scope &&
      (action==='settingsOpen' || (existing.current===token.current && existing.session===token.session)))return existing.promise;
    const entry={...token};
    entry.promise=run(action,token).finally(()=>{if(pending.get(action)===entry)pending.delete(action);});
    pending.set(action,entry);
    return entry.promise;
  };
}
