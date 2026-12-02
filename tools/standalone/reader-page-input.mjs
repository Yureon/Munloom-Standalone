// Pure direction rules shared with the Standalone build of the canonical reader.
export function readerTapZone(ratio){return ratio<1/3?'top':ratio>2/3?'bottom':'middle';}
export function readerSwipeDirection({dx=0,dy=0,duration=0,threshold=50}={}){
 const limit=Math.max(24,Math.min(100,Number(threshold)));
 return (!duration||duration<900)&&Math.abs(dx)>=limit&&Math.abs(dx)>=Math.abs(dy)*1.35?(dx<0?1:-1):0;
}
export const readerPageActionDirection=action=>['readerNext','readerPageNext'].includes(action)?1:['readerPrev','readerPagePrev'].includes(action)?-1:0;
