// One source picker, one visible search field, one shelf surface. Ordinary
// file-management retains the native renderer and its mutation handlers;
// external IDs never enter the native catalog. No new storage or history key.
export function mountShelfEntry({initialSource='ordinary',app,unified,nativeList,searchWrap,nativeSearch,bulkBar,header,closeWorkspace,syncChrome}){
 if(!nativeList||!searchWrap||!nativeSearch)return null;
 const {section,input,filter,scope,toolbar}=unified;
 if(header&&toolbar){toolbar.hidden=true;header.append(toolbar);}
 const mainShelf=document.createElement('section');mainShelf.className='standalone-main-shelf';mainShelf.dataset.standaloneMainShelf='true';mainShelf.id='standalone-main-shelf';mainShelf.hidden=true;
 nativeList.after(mainShelf);mainShelf.append(section);section.open=false;
 filter.classList.add('standalone-source-select');filter.dataset.standaloneSourceSelect='true';filter.value='ordinary';filter.setAttribute('aria-controls',nativeList.id);
 input.classList.add('standalone-main-query');input.hidden=true;searchWrap.append(input);
 let active=false,source='ordinary';
 const busy=()=>!!(app.state?.libraryBulkSelectionMode||app.state?.libraryBulkSelectionBusy||bulkBar&&!bulkBar.hidden);
 // The visible bar drives disabled state. The live state guard below also
 // rejects transient busy work, without trapping the picker in disabled state
 // if that work ends without another bar mutation.
 const syncBulk=()=>{filter.disabled=!active&&!!bulkBar&&!bulkBar.hidden;};
 const observer=new MutationObserver(syncBulk);if(bulkBar)observer.observe(bulkBar,{attributes:true,attributeFilter:['hidden']});syncBulk();
 function select(next,saved=null){
  if(app.standaloneUnifiedBulkBusy?.()){filter.value=source;return false;}
  if(![...filter.options].some(option=>option.value===next)){filter.value=source;return false;}
  const useUnified=next!=='ordinary';
  if(useUnified&&!active&&busy()){filter.value=source;syncBulk();return false;}
  filter.value=next;
  if(active===useUnified){if(active&&source!==next){source=next;unified.changeSource();mainShelf.scrollTop=0;}return true;}
  active=useUnified;source=next;
  nativeList.inert=active;document.body.toggleAttribute('data-standalone-main-active',active);
  mainShelf.hidden=!active;input.hidden=!active;if(toolbar&&header)toolbar.hidden=!active;filter.setAttribute('aria-controls',active?mainShelf.id:nativeList.id);
  const nativeFilters=document.getElementById('library-filter-popover');if(nativeFilters)nativeFilters.open=false;
  const display=document.getElementById('library-display-popover');if(display){display.open=false;display.hidden=!active&&app.state.libraryViewMode!=='shelf';}
  if(active){
   closeWorkspace?.();scope.value='all';unified.resetDetails();unified.prepareView(app.state.libraryViewMode);app.standaloneSetUnifiedQuery(nativeSearch.value||'');
   if(saved)unified.restoreNavigation?.(saved);section.open=true;unified.refresh();mainShelf.scrollTop=0;
  }else{section.open=false;unified.clearNavigation?.();unified.refresh();}
  app.state.libraryTitleJumpClose?.();syncChrome(app);app.state.libraryShuffleControl?.sync();syncBulk();
  return true;
 }
 // The same select is also updated when a saved smart shelf is applied.
 // Read the current control on each source change, rather than caching its
 // pre-smart-shelf value as an input to the next search.
 app.standaloneSelectSource=next=>select(next);
 app.standaloneSyncSource=()=>{if(active&&filter.value!=='ordinary')source=filter.value;};
 filter.addEventListener('change',()=>{if(select(filter.value))app.standaloneCloseUnifiedFilters?.();});
 window.addEventListener('pagehide',event=>{if(!event.persisted)observer.disconnect();});
 const remembered=unified.readNavigation?.();if(remembered)select(remembered.conditions.kind,remembered);else if(initialSource!=='ordinary')select(initialSource);
 return {mainShelf,filter,select,get active(){return active;}};
}
