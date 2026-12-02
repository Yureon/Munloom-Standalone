import {listLocalFonts,registerLocalFontFaces,registerCachedAccountFontFaces,LOCAL_FONT_REVISION,ACCOUNT_FONT_CACHE_REVISION} from './font-store.mjs';
import {resolveActiveFontFamily} from '../features/settings/font-resources.mjs';
import {captureSyncContext} from '../features/sync/sync-context.mjs';
const KEY='txt-reader.rebuild.scope.!device-local-library-v1!.prefs';
const keys=['uiFontFamily','fontFamily','fontFamilyShared','fontFamilyDevice'];
export function installLocalFontRuntime(app,applyPrefs){
 app.localFontCleanup?.();const context=captureSyncContext(app);let disposed=false,queued=false,dirty=false,revision=0;
 const current=()=>!disposed&&context.isCurrent();
 async function refresh(){
  queued=false;if(!current()||document.hidden)return;dirty=false;const token=++revision;
  try{
   const selected=globalThis.TxtReaderLocalAppearance.resolve();
   const prefs=selected.prefs,delta=Object.fromEntries(keys.filter(key=>typeof prefs[key]==='string'&&app.state.prefs[key]!==prefs[key]).map(key=>[key,prefs[key]]));
   const next={...app.state.prefs,...delta},families=[next.uiFontFamily,resolveActiveFontFamily(next)];
   const active=()=>current()&&token===revision;
   const [accountFaces]=await Promise.allSettled([
    registerCachedAccountFontFaces(families,active),
    listLocalFonts().then(items=>active()&&registerLocalFontFaces(items,{families}))
   ]);
   if(!active())return;
   if(Object.keys(delta).length){
    Object.assign(app.state.prefs,delta);
    if(selected.source==='account'&&app.localAppearanceReference)
     app.localAppearanceReference.expected=JSON.stringify(globalThis.TxtReaderLocalAppearance.project(app.state.prefs));
    applyPrefs(app);
   }else if(accountFaces.status==='fulfilled'&&accountFaces.value)app.reader?.invalidateLayout?.();
  }catch{/* The existing face/fallback remains usable until the next refresh. */}
 }
 function schedule(){dirty=true;if(queued||document.hidden||!current())return;queued=true;queueMicrotask(()=>void refresh());}
 const storage=event=>{if([KEY,LOCAL_FONT_REVISION,ACCOUNT_FONT_CACHE_REVISION,'txt-reader.localAppearanceHistory.v1','txt-reader.localAppearanceMode.v1','txt-reader.offline-epoch.v1'].includes(event.key)||event.key?.startsWith('txt-reader.offline-account.v1'))schedule();},visible=()=>{if(dirty&&!document.hidden)schedule();};
 window.addEventListener('storage',storage);document.addEventListener('visibilitychange',visible);
 app.localFontCleanup=()=>{disposed=true;revision++;window.removeEventListener('storage',storage);document.removeEventListener('visibilitychange',visible);};
}
