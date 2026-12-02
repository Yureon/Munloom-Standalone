import {findShortcutAction} from './scripts/rebuild/features/settings/shortcut-match.mjs';
import {readerTapZone,readerSwipeDirection,readerPageActionDirection} from './reader-page-input.mjs';
const actions=['readerNext','readerPageNext','readerPrev','readerPagePrev'];
const modified=e=>e.altKey||e.ctrlKey||e.metaKey||e.shiftKey;
export function provisionalPointerDirection({dx,dy,duration,x,width,prefs={}}){
 if(prefs.textSelectionMode===true||!(width>0)||![dx,dy,duration,x,width].every(Number.isFinite)||duration<0)return 0;
 const swipe=prefs.swipeNav===false?0:readerSwipeDirection({dx,dy,duration,threshold:prefs.swipeThreshold??50});
 if(swipe)return swipe;
 // A disabled swipe, drag, long press or cancelled touch is never a tap.
 if(prefs.tapNavEnabled===false||duration>350||Math.hypot(dx,dy)>10||x<0||x>width)return 0;
 const zone=readerTapZone(x/width);return zone==='top'?-1:zone==='bottom'?1:0;
}
// Each surface has a single owner. No secondary gamepad polling loop: the
// generated hardware-input adapter delivers the user's existing mapped action.
export function installProvisionalInput(surface,{active,prefs,turn,paged,now=()=>performance.now()}){
 const doc=surface.ownerDocument,win=doc.defaultView;const controller=new AbortController(),options={signal:controller.signal};
 let pointer=null,lastKey=-Infinity;surface.dataset.provisionalInput='true';
 const allowed=()=>active()&&!doc.hidden;
 function selected(){const selection=doc.getSelection?.();return !!(selection&&!selection.isCollapsed&&(surface.contains(selection.anchorNode)||surface.contains(selection.focusNode)));}
 const move=dir=>!!dir&&allowed()&&turn(dir)!==false;
 surface.addEventListener('keydown',event=>{
  if(!allowed()||event.defaultPrevented||event.isComposing||event.keyCode===229||event.target!==surface)return;
  const action=findShortcutAction({state:{prefs:prefs()||{}}},actions,event),dir=readerPageActionDirection(action);
  if(!dir)return;
  event.preventDefault();event.stopPropagation();if(event.repeat&&now()-lastKey<200)return;
  lastKey=now();move(dir);
 },options);
 surface.addEventListener('munloom:preview-page-action',event=>{
  if(!allowed()||doc.activeElement!==surface||event.target!==surface)return;
  const dir=readerPageActionDirection(event.detail?.action);if(!dir)return;
  // Consume even at the boundary: never fall through into the hidden reader.
  event.preventDefault();move(dir);
 },options);
 surface.addEventListener('pointerdown',event=>{
  pointer=null;if(!allowed()||!paged()||event.defaultPrevented||!event.isPrimary||event.button!==0||modified(event)||prefs()?.textSelectionMode===true)return;
  pointer={id:event.pointerId,x:event.clientX,y:event.clientY,time:now()};
 },options);
 surface.addEventListener('pointerup',event=>{
  const start=pointer;pointer=null;if(!start||start.id!==event.pointerId||!allowed()||!paged()||event.defaultPrevented||modified(event)||selected())return;
  const rect=surface.getBoundingClientRect();const dir=provisionalPointerDirection({dx:event.clientX-start.x,dy:event.clientY-start.y,duration:now()-start.time,x:event.clientX-rect.left,width:rect.width,prefs:prefs()||{}});
  if(dir){event.preventDefault();surface.focus({preventScroll:true});move(dir);}
 },options);
 const reset=()=>{pointer=null;lastKey=-Infinity;};
 for(const type of ['pointercancel','lostpointercapture','pointerleave','blur'])surface.addEventListener(type,reset,options);
 doc.addEventListener('visibilitychange',reset,options);win.addEventListener('pagehide',reset,options);
 return ()=>{controller.abort();reset();delete surface.dataset.provisionalInput;};
}
