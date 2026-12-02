export const CHAPTER_EDGE_WIDTH_PX = 64;
const INTERACTIVE = 'button,input,select,textarea,a,label,[contenteditable],.reader-jump-panel,.reader-jump-overlay,#chunk-loading';

// Both touch recognition and pointer navigation use this same start boundary.
// Do not decide ownership from the finger's later position or event order.
export function isChapterEdgeGestureStart(reader,event,{supported,blocked}={}) {
  if(!supported?.() || blocked?.() || event.defaultPrevented)return false;
  if(event.target?.closest?.(INTERACTIVE) || event.target?.isContentEditable)return false;
  if(event.touches && event.touches.length!==1)return false;
  const touch=event.touches?.[0] || event,rect=reader.getBoundingClientRect();
  const width=Number(rect.width) || rect.right-rect.left;
  const x=touch.clientX-rect.left,y=touch.clientY;
  return width>0 && x>=0 && x<=Math.min(CHAPTER_EDGE_WIDTH_PX,width/4) && y>=rect.top && y<=rect.bottom;
}

export function installChapterEdgeGesture(reader,{supported,blocked,open,onClaim,onRelease,context}={}) {
  let gesture=null;
  const cancel=()=>{if(gesture?.claimed)onRelease?.();gesture=null;};
  const ownsStart=event=>isChapterEdgeGestureStart(reader,event,{supported,blocked});
  const valid=()=>supported?.() && !blocked?.() && (!context || context()===gesture?.context);
  const start=event=>{
    cancel();if(!ownsStart(event))return;
    const touch=event.touches[0];
    gesture={id:touch.identifier,x:touch.clientX,y:touch.clientY,context:context?.(),claimed:false,dx:0};
  };
  const update=touch=>{
    const dx=touch.clientX-gesture.x,dy=touch.clientY-gesture.y;gesture.dx=dx;
    if(!gesture.claimed) {
      if(Math.abs(dy)>12 && Math.abs(dy)>Math.abs(dx)){cancel();return;}
      if(dx < -12){cancel();return;}
      if(dx>14 && dx>Math.abs(dy)*1.4){gesture.claimed=true;onClaim?.();}
    }
  };
  const consume=event=>{if(event.cancelable)event.preventDefault();event.stopImmediatePropagation?.();};
  const move=event=>{
    if(!gesture)return;if(event.touches?.length!==1 || !valid()){cancel();return;}
    const touch=Array.from(event.touches).find(t=>t.identifier===gesture.id);if(!touch){cancel();return;}
    update(touch);
    if(gesture?.claimed)consume(event);
  };
  const end=event=>{
    if(!gesture)return;
    if(!valid()){cancel();return;}
    if(Array.from(event.touches || []).some(t=>t.identifier===gesture.id))return;
    const touch=Array.from(event.changedTouches || []).find(t=>t.identifier===gesture.id);
    if(touch)update(touch);
    const saved=gesture;cancel();if(!saved?.claimed)return;
    consume(event);
    if(saved.dx>=48)open?.();
  };
  reader.addEventListener('touchstart',start,{capture:true,passive:true});
  reader.addEventListener('touchmove',move,{capture:true,passive:false});
  reader.addEventListener('touchend',end,{capture:true,passive:false});
  reader.addEventListener('touchcancel',cancel,{capture:true,passive:true});
  return {ownsStart,cancel,dispose(){cancel();reader.removeEventListener('touchstart',start,true);reader.removeEventListener('touchmove',move,true);reader.removeEventListener('touchend',end,true);reader.removeEventListener('touchcancel',cancel,true);}};
}
