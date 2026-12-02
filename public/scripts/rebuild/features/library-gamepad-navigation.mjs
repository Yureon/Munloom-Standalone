import {dispatchUiAction,hardwareNavigationBlocked} from './hardware-navigation.mjs';
import {LIBRARY_GAMEPAD_ACTIONS,isLibraryGamepadAction,normalizeGamepadPrefs,formatGamepadBinding} from './settings/gamepad-model.mjs';
import {findShortcutAction,shortcutFromEvent} from './settings/shortcut-match.mjs';
import {normalizeShortcutMap} from './settings/shortcut-model.mjs';
import {getStorageScope} from '../core/storage.mjs';

const directions={libraryLeft:[-1,0],libraryRight:[1,0],libraryUp:[0,-1],libraryDown:[0,1]};
const libraryKeyboardNavigationIds=LIBRARY_GAMEPAD_ACTIONS.map(({id})=>id);
const dialogActions={libraryLeft:'uiDecrease',libraryRight:'uiIncrease',libraryUp:'uiPrev',libraryDown:'uiNext',
  libraryActivate:'uiActivate',libraryBack:'uiBack',libraryRegionPrev:'uiPrev',libraryRegionNext:'uiNext'};
const usable=node=>!!(node?.isConnected&&!node.closest('[hidden],[inert],[aria-hidden="true"]')&&!node.matches(':disabled,[aria-disabled="true"]')&&node.getClientRects().length);
export function nearestLibraryBook(items,current,direction,columnX=null){
  const [dx,dy]=direction,a=current.rect,ax=!dx&&Number.isFinite(columnX)?columnX:a.left+a.width/2,ay=a.top+a.height/2;
  let best=null,bestScore=Infinity;
  for(const item of items){
    if(item===current)continue;
    const r=item.rect,x=r.left+r.width/2-ax,y=r.top+r.height/2-ay;
    const along=dx?x*dx:y*dy,cross=Math.abs(dx?y:x);
    if(along<2)continue;
    const aligned=cross<(dx?Math.min(a.height,r.height):Math.min(a.width,r.width))*.65;
    const score=along+cross*2+(aligned?0:100000);
    if(score<bestScore){bestScore=score;best=item;}
  }return best;
}
export function createLibraryGamepadNavigation(app){
  let inputDeviceKey='',inputMapping,selectedId='',mode=false,disposed=false,frame=0,generation=0,selected=null,hint=null,observer=null,observedRoot=null;
  let hintPrefsRef,hintPrefs=null,hintDeviceKey='',hintMapping,hintBindings='';
  const doc=document;
  const primary='.library-shelf-open-btn,.library-row-open-btn,.library-explorer-folder-open,.folder-toggle-btn,.local-read,.local-file-link';
  let inputSource='gamepad',columnX=null,keyboardIntent=false,restoreTimer=0,restorePending=false,lastKeyboardMove=-Infinity;
  // Login uses a release-specific alias; the reader returns to /library.html.
  // Use one session key for both while retaining the local shelf namespace.
  const focusPath=/^\/library(?:-rebuild-v\d+)?\.html$/.test(location.pathname)?'/library.html':location.pathname;
  const focusKey=()=>`txt-reader.library-input.v1137.${app.state.userId||getStorageScope()}.${focusPath}`;
  let remembered=null;try{const raw=sessionStorage.getItem(focusKey());if(raw&&raw.length<32768){const value=JSON.parse(raw);if(value.id&&Date.now()-value.at<7200000&&value.at<=Date.now()+30000)remembered=value;}}catch{}
  restorePending=!!remembered&&(new URLSearchParams(location.search).get('from')?.includes('reader')||/\/(site|mobile|local-reader)\.html/.test(doc.referrer||''));
  function rememberPosition(){if(!mode||!selectedId)return;try{sessionStorage.setItem(focusKey(),JSON.stringify({id:selectedId,source:inputSource,at:Date.now()}));}catch{}}
  const listRoot=()=>{const local=doc.getElementById?.('library-local-panel');return local&&!local.hidden?local.querySelector('#local-books')||local:app.els.novelList;};
  function clear(keepMode=false){
    selected?.classList.remove('library-gamepad-selected');selected=null;
    if(!keepMode&&doc.body.classList.contains('library-gamepad-mode'))doc.body.classList.remove('library-gamepad-mode');if(hint&&!hint.hidden)hint.hidden=true;
  }
  function suspend(){generation++;if(frame)cancelAnimationFrame(frame);frame=0;stopRestore();mode=false;clear();observer?.disconnect();observedRoot=null;}
  function cards(){
    return Array.from(listRoot()?.querySelectorAll(primary)||[]).filter(usable).map(button=>{
      const card=button.closest('.library-shelf-card,.novel-item,.ep-item,.library-explorer-folder-card,.cat-header,.local-book,.local-explorer-row,.local-tree-file')||button;
      let id=Object.hasOwn(button.dataset,'libraryExplorerFolder')?'folder:'+button.dataset.libraryExplorerFolder:Object.hasOwn(button.dataset,'folderKey')?'folder:'+button.dataset.folderKey:card.dataset.novelId||card.dataset.libraryOpenNovel||button.href||button.getAttribute('aria-label')||button.textContent;
      const episode=button.dataset.episodeId||card.dataset.episodeId||card.dataset.epId;if(episode)id=JSON.stringify([id,episode]);
      // Opening a book/menu, restoring focus or switching regions only needs
      // identity. Measure geometry on demand within this one navigation pass;
      // never retain it across a scroll, resize or shelf replacement.
      let rect;
      return{card,button,id,get rect(){return rect??=card.getBoundingClientRect();}};
    });
  }
  function updateHint(card){
    if(!hint){hint=doc.createElement('div');hint.className='library-gamepad-hint';hint.setAttribute('role','status');hint.setAttribute('aria-live','polite');doc.body.append(hint);}
    const title=card?.dataset.bulkSelectionTitle||card?.querySelector('.library-shelf-open-btn,.library-row-open-btn,.local-read,.local-file-link')?.getAttribute('aria-label')||'서재 탐색';
    if(inputSource==='keyboard'){
      const map=normalizeShortcutMap(app.state.prefs.shortcuts);
      const keys=[Object.keys(directions).map(id=>map[id][0]).filter(Boolean).join(' / '),map.libraryActivate[0],map.libraryMenu[0]].filter(Boolean);
      const text=[title,...keys].join(' · ');
      if(hint.textContent!==text)hint.textContent=text;
      hint.hidden=false;
      return;
    }
    const raw=app.state.prefs.gamepad;
    if(!hintPrefs||hintPrefsRef!==raw){hintPrefsRef=raw;hintPrefs=normalizeGamepadPrefs(raw);hintDeviceKey='';hintMapping=undefined;hintBindings='';}
    const root=hintPrefs,status=inputDeviceKey?null:app.hardwareInput?.status(),deviceKey=inputDeviceKey||status?.devices?.[0]?.key||'';
    const prefs=deviceKey&&root.deviceProfiles[deviceKey]?root.deviceProfiles[deviceKey]:root;
    const mapping=inputMapping||status?.mapping;
    if(!hintBindings||hintDeviceKey!==deviceKey||hintMapping!==mapping){
      hintDeviceKey=deviceKey;hintMapping=mapping;
      const binding=id=>(prefs.libraryMappings[id]||[]).map(value=>formatGamepadBinding(value,{mapping})).join(' / ');
      hintBindings=[binding('libraryActivate'),binding('libraryMenu'),binding('libraryRegionNext')];
    }
    const text=title+' · 방향: 책 이동 · '+hintBindings[0]+' 열기 · '+hintBindings[1]+' 메뉴 · '+hintBindings[2]+' 구역';
    if(hint.textContent!==text)hint.textContent=text;
    if(hint.hidden)hint.hidden=false;
  }
  function begin(){
    mode=true;if(!doc.body.classList.contains('library-gamepad-mode'))doc.body.classList.add('library-gamepad-mode');
    if(!observer&&globalThis.MutationObserver)observer=new MutationObserver(()=>{
      if(!mode||!selected||selected.isConnected||frame||disposed)return;
      const token=generation;
      frame=requestAnimationFrame(()=>{frame=0;if(token!==generation||!mode||!app.isLibraryProfile||obscured())return;
        // Reuse the book identity after shelf refresh or virtual row replacement.
        if(selected&&!selected.isConnected){const found=cards().find(item=>item.id===selectedId);if(found)focus(found,false);}
      });
    });
    const root=listRoot();if(root&&root!==observedRoot){observer?.disconnect();observedRoot=root;observer?.observe(root,{childList:true,subtree:true});}
  }
  function focus(item,scroll=true){
    if(!item)return false;begin();if(selected!==item.card){selected?.classList.remove('library-gamepad-selected');selected=item.card;selected.classList.add('library-gamepad-selected');}
    selectedId=item.id;
    item.button.focus({preventScroll:true});if(scroll)item.button.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
    updateHint(item.card);return true;
  }
  function obscured(){return doc.body.classList.contains('modal-layer-open')||doc.body.classList.contains('settings-page-active')||Array.from(doc.querySelectorAll('dialog[open],[role="dialog"][aria-modal="true"],details.library-filter-popover[open]')).some(usable);}
  function current(items){const target=app.state.libraryNavigationTarget,targetId=target?.episodeId?JSON.stringify([target.novelId,target.episodeId]):target?.novelId;return items.find(item=>item.button===doc.activeElement||item.card.contains(doc.activeElement))||items.find(item=>item.id===(selectedId||targetId||remembered?.id));}
  function scrollMore(direction,anchor){
    let scroller=listRoot();
    while(scroller&&scroller!==doc.body&&!(scroller.scrollHeight>scroller.clientHeight+1&&/auto|scroll/.test(getComputedStyle(scroller).overflowY)))scroller=scroller.parentElement;
    scroller=scroller&&scroller!==doc.body?scroller:doc.scrollingElement;
    if(!scroller)return;
    const before=scroller.scrollTop;scroller.scrollBy({top:direction[1]*Math.max(80,scroller.clientHeight*.7),behavior:'instant'});
    if(before===scroller.scrollTop)return;
    const token=++generation;let attempts=0;
    const retry=()=>{frame=0;if(disposed||token!==generation||!mode||!app.isLibraryProfile||obscured())return;
      const items=cards(),matched=current(items),origin=matched||anchor,next=nearestLibraryBook(items,origin,direction,columnX);
      if(next){focus(next);return;}if(++attempts<3)frame=requestAnimationFrame(retry);
    };
    if(frame)cancelAnimationFrame(frame);frame=requestAnimationFrame(retry);
  }
  function regions(direction){
    const items=cards(),book=current(items)||items[0];
    const choices=[(doc.getElementById('search')||doc.getElementById('local-query')),doc.querySelector('#library-scope-tabs button[aria-selected="true"]'),doc.getElementById('library-local-import-btn'),book?.button,doc.querySelector('#library-view-tabs button[aria-selected="true"]'),doc.getElementById('library-toolbar-menu-btn')||doc.getElementById('library-settings-page-btn')||doc.getElementById('local-settings-trigger')].filter(usable);
    if(!choices.length)return false;
    let index=choices.findIndex(node=>node===doc.activeElement||node.contains(doc.activeElement)||(node===book?.button&&listRoot()?.contains(doc.activeElement))||node.closest('[role="tablist"]')?.contains(doc.activeElement));
    const node=choices[index<0?(direction>0?0:choices.length-1):(index+direction+choices.length)%choices.length];
    if(node===book?.button)return focus(book);
    begin();clear(true);node.focus({preventScroll:true});node.scrollIntoView({block:'nearest',behavior:'instant'});return true;
  }
  function dispatch(action,input={}){
    inputSource=input.source||'gamepad';
    if(inputSource==='gamepad')keyboardIntent=false;
    if(input.deviceKey){inputDeviceKey=input.deviceKey;inputMapping=input.mapping;}
    if(!isLibraryGamepadAction(action)||!app.isLibraryProfile||disposed||hardwareNavigationBlocked(app))return false;
    generation++;if(frame)cancelAnimationFrame(frame);frame=0;
    if(obscured()){
      clear(true);
      const adjusting=doc.activeElement?.matches('select,input[type="range"],input[type="number"],[role="tab"]');
      const id=!adjusting&&action==='libraryLeft'?'uiPrev':!adjusting&&action==='libraryRight'?'uiNext':dialogActions[action];
      const handled=id?dispatchUiAction(app,id):false;
      if(handled&&action==='libraryBack'&&!obscured()){const items=cards();focus(current(items),false);}
      return handled;
    }
    if(action==='libraryBack'){suspend();return dispatchUiAction(app,'uiBack');}
    if(action==='libraryRegionNext'||action==='libraryRegionPrev')return regions(action==='libraryRegionNext'?1:-1);
    if(action==='librarySearch'){begin();clear(true);(doc.getElementById('search')||doc.getElementById('local-query'))?.focus();return true;}
    // Adjust controls in toolbar regions without moving the shelf behind them.
    if(usable(doc.activeElement)&&doc.activeElement!==doc.body&&!listRoot()?.contains(doc.activeElement)){
      if(action==='libraryActivate')return dispatchUiAction(app,'uiActivate');
      if(directions[action]){
        const adjusting=doc.activeElement?.matches('select,input[type="range"],input[type="number"],[role="tab"]');
        return dispatchUiAction(app,adjusting?dialogActions[action]:['libraryLeft','libraryUp'].includes(action)?'uiPrev':'uiNext');
      }
    }
    const items=cards(),chosen=current(items);
    if(directions[action]){
      if(!items.length)return dispatchUiAction(app,dialogActions[action]);
      if(!chosen)return focus(items[0]);
      const vector=directions[action];
      // Single-column mobile shelves and the end of a grid row use reading
      // order for horizontal movement instead of leaving the pad stuck.
      if(vector[0]||columnX===null)columnX=chosen.rect.left+chosen.rect.width/2;
      const next=nearestLibraryBook(items,chosen,vector,columnX)|| (vector[0]?items[items.indexOf(chosen)+vector[0]]:null);
      if(next&&vector[0])columnX=next.rect.left+next.rect.width/2;
      if(next)return focus(next);
      if(directions[action][1])scrollMore(directions[action],chosen);
      return true;
    }
    if(action==='libraryActivate'){
      if(chosen){focus(chosen);rememberPosition();chosen.button.click();clear();return true;}
      if(items.length)return focus(items[0]);
      return dispatchUiAction(app,'uiActivate');
    }
    if(action==='libraryMenu'){
      const item=chosen||items[0];if(!item)return false;focus(item);const menu=item.card.querySelector('.library-shelf-menu-btn,.novel-action-btn,.episode-action-btn,.folder-action-btn,.library-explorer-folder-action,.local-book-info,.library-local-file-info');if(!menu)return false;menu.click();return true;
    }return false;
  }
  const pointer=()=>{suspend();try{sessionStorage.removeItem(focusKey());}catch{}},visibility=()=>{if(doc.hidden){rememberPosition();suspend();}};
  function keyboard(event){
    if(event.isTrusted===false)return;
    if(event.isComposing||event.keyCode===229||event.defaultPrevented||app.state.libraryBulkSelectionMode||hardwareNavigationBlocked(app)){suspend();return;}
    if(event.target?.isContentEditable||event.target?.closest?.('input,textarea,select,[contenteditable="true"],[role="textbox"],[role="combobox"]'))return;
    if(obscured())return;
    keyboardIntent=true;
    const target=event.target?.closest?.(primary),key=shortcutFromEvent(event);
    const action=findShortcutAction(app,libraryKeyboardNavigationIds,event);
    const nativeControl=event.target?.closest?.('button,a,summary,[role="tab"],[role="button"]');
    if(directions[action]&&nativeControl&&!target&&/^Arrow/.test(key))return;
    if(action==='libraryActivate'&&nativeControl&&!target&&['Enter','Space'].includes(key))return;
    if(action){
      if(event.repeat&&(!directions[action]||performance.now()-lastKeyboardMove<80)){event.preventDefault();return;}
      if(directions[action])lastKeyboardMove=performance.now();
      if(dispatch(action,{source:'keyboard'})){event.preventDefault();return;}
    }
    if(target&&listRoot()?.contains(target)&&['Enter','Space'].includes(key)){
      inputSource='keyboard';
      const item=cards().find(item=>item.button===target);
      if(item){focus(item,false);rememberPosition();}
      return;
    }
    suspend();keyboardIntent=true;
  }
  function focused(event){if(!keyboardIntent||!event.target?.matches?.(primary)||selected?.contains(event.target)||obscured())return;const item=cards().find(item=>item.button===event.target);if(item){inputSource='keyboard';focus(item,false);}}
  function clicked(event){if(mode&&event.target?.closest?.(primary))rememberPosition();}
  const leave=()=>rememberPosition();
  // One bounded observer restores the last keyboard/pad choice after reader
  // return. It stops on success, user input, timeout or disposal; no idle loop.
  let returnObserver=null,restoreFrame=0;
  function stopRestore(){restorePending=false;clearTimeout(restoreTimer);restoreTimer=0;if(restoreFrame)cancelAnimationFrame(restoreFrame);restoreFrame=0;returnObserver?.disconnect();returnObserver=null;}
  function restore(){
    if(!restorePending||disposed)return;
    if(obscured()||doc.activeElement?.matches('input,textarea,select'))return;
    const item=current(cards());if(!item)return;
    inputSource=remembered?.source==='keyboard'?'keyboard':'gamepad';stopRestore();focus(item,false);
  }
  if(restorePending){if(globalThis.MutationObserver){returnObserver=new MutationObserver(()=>{if(restorePending&&!restoreFrame)restoreFrame=requestAnimationFrame(()=>{restoreFrame=0;restore();});});returnObserver.observe(doc.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class','hidden']});}restoreTimer=setTimeout(stopRestore,5000);queueMicrotask(restore);}
  const prefsChanged=()=>{hintPrefs=null;if(app.state.prefs.gamepad?.enabled!==true)suspend();};
  doc.addEventListener('pointerdown',pointer,{passive:true});doc.addEventListener('keydown',keyboard);doc.addEventListener('focusin',focused);doc.addEventListener('click',clicked);doc.addEventListener('visibilitychange',visibility);globalThis.window?.addEventListener('pagehide',leave);globalThis.window?.addEventListener('txt-reader:hardware-prefs',prefsChanged);
  return{dispatch,dispose(){disposed=true;stopRestore();suspend();hint?.remove();doc.removeEventListener('pointerdown',pointer);doc.removeEventListener('keydown',keyboard);doc.removeEventListener('focusin',focused);doc.removeEventListener('click',clicked);doc.removeEventListener('visibilitychange',visibility);globalThis.window?.removeEventListener('pagehide',leave);globalThis.window?.removeEventListener('txt-reader:hardware-prefs',prefsChanged);}};
}
