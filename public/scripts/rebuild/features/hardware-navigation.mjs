import {visibleControl,focusControls,topNativeDialog,focusNavigationControl,horizontalFocusTarget,verticalFocusTarget,settingNavigationControls} from './ui/focus-navigation.mjs';
export const UI_ACTION_IDS=Object.freeze(['uiNext','uiPrev','uiActivate','uiBack','uiIncrease','uiDecrease','uiScrollDown','uiScrollUp']);
export const isUiAction=id=>UI_ACTION_IDS.includes(id);
export function hardwareNavigationBlocked(app){return !!(globalThis.document?.hidden || app.state?.hardwareRecording || app.state?.hardwareReaderOpening>0);}
// iPadOS (including desktop-class Safari) can leave document.hasFocus()
// false after returning to a visible app. Only relax the DOM focus check
// after a real page suspension, never on an ordinary window blur or cold load.
export function createGamepadForegroundPolicy(doc,nav){
  const ua=String(nav?.userAgent||'');
  const ipad=/\biPad\b/i.test(ua)||((nav?.platform==='MacIntel'||/Macintosh/i.test(ua))&&Number(nav?.maxTouchPoints)>1);
  let suspended=false,visibleResume=false;
  return {
    suspend(){suspended=true;visibleResume=false;},
    blur(){visibleResume=false;},
    resume(){if(suspended&&!doc.hidden){suspended=false;visibleResume=ipad;}},
    hasFocus(){return visibleResume||doc.hasFocus?.()!==false;}
  };
}
const visible=visibleControl;
export function gamepadNavigationRoot(doc=globalThis.document){
  if(!doc?.body)return null;
  const native=topNativeDialog(doc);if(native)return native;
  // The focus manager marks inactive nested dialogs inert. When focus is briefly
  // outside the new dialog (before its rAF focus), use the visually top layer.
  const dialogs=Array.from((doc.querySelectorAll?.('dialog[open],[role="dialog"][aria-modal="true"]') || [])).filter(visible);
  if(dialogs.length){
    const order=new Map(dialogs.map((node,i)=>[node,i]));
    dialogs.sort((a,b)=>{
      const layer=node=>{let z=0;for(let p=node;p&&p!==doc.body;p=p.parentElement)z=Math.max(z,Number.parseInt(getComputedStyle(p).zIndex,10)||0);return z;};
      const az=layer(a),bz=layer(b);
      return bz-az || order.get(b)-order.get(a);
    });
    return dialogs[0];
  }
  if(doc.body.classList.contains('settings-page-active')){
    return doc.getElementById('settings-panel') || doc.getElementById('settingsPanel') || doc.body;
  }
  return doc.body;
}
export function hasGamepadModalContext(doc=globalThis.document){
  const root=gamepadNavigationRoot(doc);
  return !!(root && root!==doc.body);
}
function navigationRoot(doc){return gamepadNavigationRoot(doc);}
const controls=root=>focusControls(root,{roving:true});
export function dispatchUiAction(app,action,{steps=1,sequential=false}={}){
  if(!isUiAction(action) || hardwareNavigationBlocked(app))return false;
  const doc=document,root=navigationRoot(doc),active=root.contains(doc.activeElement)?doc.activeElement:null;
  doc.body?.classList.add('gamepad-navigation-active');
  if(action==='uiNext' || action==='uiPrev'){
    const direction=action==='uiNext'?1:-1;
    // Scrolling lists can resolve neighbors in list order, including rows
    // outside the current render window, before the dialog's spatial fallback.
    const list=!sequential && active?.closest?.('[data-ui-vertical-navigation]');
    if(list && !list.dispatchEvent(new CustomEvent('txt-reader:vertical-focus',{
      cancelable:true,detail:{active,direction}
    })))return true;
    const items=sequential?controls(root):settingNavigationControls(root);if(!items.length)return false;
    if(!sequential && active!==root && typeof active?.getBoundingClientRect==='function'){
      // A directional move stops at the visual edge. DOM order can wrap or
      // run in the opposite direction to the way the controls are displayed.
      return focusNavigationControl(verticalFocusTarget(items,active,direction));
    }
    const index=items.indexOf(active);
    const next=index<0?(direction>0?0:items.length-1):(index+direction+items.length)%items.length;
    return focusNavigationControl(items[next]);
  }
  if(action==='uiBack'){
    const details=active?.closest('details[open]');
    if(details){details.open=false;Array.from(details.children).find(child=>child.tagName==='SUMMARY')?.focus({preventScroll:true});return true;}
    // Use the existing close path so nested dialogs, cancellation and focus agree.
    const event=new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true});
    (active || root).dispatchEvent(event);
    if(!event.defaultPrevented && root.matches?.('dialog[open]')){
      // Synthetic Escape has no native default action. Keep cancel handlers
      // cancellable and never reuse an earlier confirmation's returnValue.
      if(typeof root.requestClose==='function')root.requestClose('');
      else if(root.dispatchEvent(new Event('cancel',{cancelable:true}))&&root.open)root.close('');
    }else if(!event.defaultPrevented && root.id==='settings-panel')root.querySelector('#settings-close')?.click();
    else if(!event.defaultPrevented && root!==doc.body){
      // Non-native dialogs without a modal-focus handler: choose only an
      // explicitly labelled close/cancel control. Never trigger primary actions.
      const cancel=Array.from(root.querySelectorAll('button')).find(node=>visible(node)&&!node.disabled&&(
        /^(?:닫기|취소|뒤로|close|cancel|back|×|✕)$/i.test((node.textContent||'').trim()) ||
        /^(?:닫기|취소|close|cancel)/i.test((node.getAttribute('aria-label')||'').trim())
      ));
      cancel?.click();
    }
    return root!==doc.body || !!details;
  }
  if(action==='uiScrollDown'||action==='uiScrollUp'){
    if(root===doc.body)return false;
    const canScroll=node=>node.scrollHeight>node.clientHeight+1&&/auto|scroll/.test(getComputedStyle(node).overflowY);
    let scroller=active;
    while(scroller&&scroller!==root&&!canScroll(scroller))scroller=scroller.parentElement;
    if(!scroller||!canScroll(scroller)){
      scroller=canScroll(root)?root:Array.from(root.querySelectorAll('*')).find(canScroll);
    }
    if(!scroller)return false;
    const before=scroller.scrollTop;
    const direction=action==='uiScrollDown'?1:-1;
    scroller.scrollBy({top:direction*Math.max(40,scroller.clientHeight*.8),behavior:'instant'});
    return scroller.scrollTop!==before;
  }
  if(!active || !visible(active)){
    if(action==='uiActivate'){
      const first=controls(root)[0];
      if(first){first.focus({preventScroll:true});first.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});return true;}
    }
    return false;
  }
  if(action==='uiActivate'){
    if(active.matches('select,textarea,input:not([type="button"]):not([type="submit"]):not([type="checkbox"]):not([type="radio"]):not([type="file"])')){active.focus();return true;}
    active.click();return true;
  }
  const direction=action==='uiIncrease'?1:-1;
  steps=Math.max(1,Math.min(10,Math.floor(Number(steps)||1)));
  const stepper=active.closest?.('.font-stepper');
  if(stepper){const buttons=Array.from(stepper.querySelectorAll('button')).filter(visible),button=direction>0?buttons.at(-1):buttons[0];if(!button)return false;button.click();return true;}
  if(active.matches('select')){
    const options=Array.from(active.options);let index=active.selectedIndex;
    for(let n=0;n<steps;n++){let next=index+direction;while(next>=0&&next<options.length&&(options[next].disabled||options[next].hidden||options[next].parentElement?.disabled||options[next].parentElement?.hidden))next+=direction;if(next<0||next>=options.length)break;index=next;}
    if(index===active.selectedIndex)return false;active.selectedIndex=index;
  }else if(active.matches('input[type="range"],input[type="number"]')){
    const before=active.value;
    try{direction>0?active.stepUp(steps):active.stepDown(steps);}catch{return false;}
    if(active.value===before)return false;
  }else if(active.matches('input[type="checkbox"]')){
    const checked=direction>0;if(active.checked===checked)return false;active.checked=checked;
  }else if(active.getAttribute('role')==='tab'){
    active.dispatchEvent(new KeyboardEvent('keydown',{key:direction>0?'ArrowRight':'ArrowLeft',bubbles:true,cancelable:true}));return true;
  }else{
    if(root!==doc.body&&!active.matches('textarea,[contenteditable="true"]')&&!active.closest?.('[data-ui-vertical-only]')){
      const items=controls(root),next=horizontalFocusTarget(items,active,direction);
      if(next)return focusNavigationControl(next);
      // A single-column dialog still has a predictable sequential fallback.
      if(!/auto|scroll/.test(getComputedStyle(active).overflowY)){const i=items.indexOf(active),target=items[i+direction];return target?focusNavigationControl(target):false;}
    }
    return false;
  }
  active.dispatchEvent(new Event('input',{bubbles:true}));active.dispatchEvent(new Event('change',{bubbles:true}));return true;
}
