import { readerControlPrefs,readerAppearancePrefs,readerControlType } from './control-prefs.mjs';
export function illustrationPixelRatio(app) {
  const ratio=Number(app?.els?.reader?.ownerDocument?.defaultView?.devicePixelRatio ?? globalThis.window?.devicePixelRatio ?? 1);
  return Number.isFinite(ratio) && ratio>0?ratio:1;
}
export function illustrationRequestWidth(app) {
  const controls = readerControlPrefs(app);
  const prefs=readerAppearancePrefs(app),contentWidth=Number(app?.els?.content?.clientWidth);
  const columns=controls.readerReadingMode==='paged' && Number(controls.readerPageCount)===2?2:1;
  const viewport=Number(app?.els?.reader?.clientWidth) || 680;
  const available=contentWidth>0?contentWidth:Math.min(Number(prefs.width) || 680,viewport/columns);
  const fraction=readerControlType(app)==='image'?(Number(prefs.readerIllustrationWidthPercent)||100)/100:1;
  const width=Math.max(1,available-2*(Number(prefs.padH) || 0))*fraction*illustrationPixelRatio(app);
  return width<=1200?1200:width<=2048?2048:4096;
}
export function capIllustrationResolution(image) {
  if(!image?.style)return;
  // Display size follows the text column. DPR only selects the fetched variant.
  image.style.width='var(--reader-illustration-width, 100%)';
  image.style.maxWidth='100%';
  image.style.height='auto';
}

// Freeze unknown-size reservations for the active chapter. Learn dimensions
// for a subsequent entry, without changing the active page during decode.
const spreadSizeStates=new WeakMap();
const SPREAD_SIZE_LIMIT=128;
export const SPREAD_ILLUSTRATION_SIZE_PASS='spread-illustration-size-v1208';
export function validIllustrationDimensions(width,height){
  const w=Number(width),h=Number(height);
  return Number.isSafeInteger(w)&&Number.isSafeInteger(h)&&w>0&&h>0&&w<=32768&&h<=32768&&w*h<=80_000_000?{width:w,height:h}:null;
}
function spreadSizeState(app){
  const current=app?.state?.current;
  if(!current)return null;
  const book=JSON.stringify([current.novel?.id,current.contentHash]);
  const session=app.state.readerSessionId,chapter=current.chapterView,episode=current.episode;
  let state=spreadSizeStates.get(app);
  if(!state||state.book!==book){state={book,scope:{current,session,chapter,episode},learned:new Map(),snapshot:new Map()};spreadSizeStates.set(app,state);}
  else if(state.scope.current!==current||state.scope.session!==session||state.scope.chapter!==chapter||state.scope.episode!==episode){state.scope={current,session,chapter,episode};state.snapshot=new Map(state.learned);}
  return state;
}
function sizeKey(image){
  const src=String(image?.src||'');
  return src.startsWith('blob:')||/[?&]rev=[a-f0-9]{64}(?:&|$)/i.test(src)?src:null;
}
export function spreadIllustrationDimensions(app,image){
  const state=spreadSizeState(app),known=validIllustrationDimensions(image?.width,image?.height);
  if(known)return known;
  const key=sizeKey(image);return key?state?.snapshot.get(key)||null:null;
}
export function learnSpreadIllustrationDimensions(app,source,width,height,scope){
  const state=spreadSizeState(app),key=sizeKey({src:source}),size=validIllustrationDimensions(width,height);
  if(!state||!key||!size||!scope||scope.state!==state||scope.scope!==state.scope||state.learned.has(key))return false;
  if(state.learned.size>=SPREAD_SIZE_LIMIT)state.learned.delete(state.learned.keys().next().value);
  state.learned.set(key,size);return true;
}
export function captureSpreadIllustrationSizeScope(app){const state=spreadSizeState(app);return state?{state,scope:state.scope}:null;}
export function estimateSpreadIllustrationHeight(app,image,availableWidth,viewport,inset,percent){
  const size=spreadIllustrationDimensions(app,image),cap=Math.max(1,viewport-2*inset-27);
  return (size?Math.min(cap,Math.max(1,availableWidth)*Math.max(25,Math.min(100,Number(percent)||100))/100*size.height/size.width):cap)+24;
}
