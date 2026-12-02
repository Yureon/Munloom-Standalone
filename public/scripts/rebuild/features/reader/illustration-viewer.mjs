import {imageDisplayPrefs, imageWorkProfileKey} from './control-prefs.mjs';
import { REBUILD_VERSION } from '../../core/utils.mjs';
import {offlineIllustrationUrl,restoreOfflineIllustrationUrl} from '../../core/offline-store.mjs';

export const READER_ILLUSTRATION_DIAGNOSTICS_PASS = 'v1039-on-demand-original-image-diagnostics-pass';

// Return only an authenticated illustration URL from the current reader; do
// not turn arbitrary inline images or external URLs into a navigation surface.
export function originalIllustrationUrl(src, base = 'https://reader.invalid/') {
  try {
    const url = new URL(String(src || ''), base);
    const origin = new URL(base).origin;
    if (url.origin !== origin || !/^\/api\/novels\/[^/]+\/illustrations\/(?:0|[1-9]\d{0,5})$/.test(url.pathname)) return '';
    url.searchParams.delete('format');
    url.searchParams.set('w', 'original');
    return url.href;
  } catch { return ''; }
}

// Only upgrade a revision-bound adaptive preview, never local, external or
// original URLs. Select the next useful bucket from physical pixel demand.
export function comicZoomPreviewUrl(src, base, naturalWidth, demand) {
  if(!Number.isFinite(naturalWidth)||naturalWidth<=0||!Number.isFinite(demand)||demand<=naturalWidth*1.1)return '';
  try {
    const url=new URL(src,base);
    if(!originalIllustrationUrl(url.href,base)||url.searchParams.get('format')!=='comic-preview'||! /^[a-f0-9]{64}$/.test(url.searchParams.get('rev')||''))return '';
    const width=Number(url.searchParams.get('w'));
    if(![1200,2048,4096].includes(width)||naturalWidth<width*.95)return '';
    const next=[2048,4096].find(n=>n>width&&n>=demand)|| (width<4096?4096:0);
    if(!next)return '';
    url.searchParams.set('w',String(next));return url.href;
  }catch{return '';}
}
// Stream at most the existing preview output budget. Reject original fallback
// before consuming its body, and cancel the stream on oversize or close.
export async function readComicZoomPreview(response, signal, limit=4*1024*1024) {
  const reject=async()=>{try{await response.body?.cancel();}catch{}return null;};
  if(signal?.aborted||!response.ok||response.headers.get('X-Reader-Illustration-Variant')!=='comic-preview'||response.headers.get('Content-Type')?.split(';')[0]!=='image/webp'||Number(response.headers.get('Content-Length'))>limit||!response.body?.getReader)return reject();
  const reader=response.body.getReader(),parts=[];let total=0,complete=false;
  try{
    while(!signal?.aborted){const {value,done}=await reader.read();if(done){complete=true;break;}total+=value.byteLength;if(total>limit)return null;parts.push(value);}
    return complete&&!signal?.aborted&&total?new Blob(parts,{type:'image/webp'}):null;
  }finally{if(!complete)try{await reader.cancel();}catch{}reader.releaseLock();}
}

// Active inline zoom only. The caller owns lifecycle; no observer/timer except
// request timeout. Preserve the original displayed URL for clean cancellation.
export function createInlineComicPreviewUpgrade(app,image,isCurrent){
  const doc=image.ownerDocument,win=doc.defaultView,base=doc.location.href;
  const original=image.getAttribute('src')||'',initial=image.currentSrc||image.src;
  let preview=initial,installed='',pending=null,disposed=false,oldRatio=image.style.aspectRatio;
  const attempts=new Set(),initialWidth=image.naturalWidth,initialHeight=image.naturalHeight;
  const current=app.state.current,session=app.state.readerSessionId,chapter=current?.chapterView,api=app.api,identity=api?.sessionIdentity;
  const valid=()=>!disposed&&isCurrent()&&image.isConnected&&app.api===api&&api?.sessionIdentity===identity&&!api?.sessionChanged&&app.state.current===current&&app.state.readerSessionId===session&&current?.chapterView===chapter&&imageDisplayPrefs(app).imageAdaptive;
  function clear(){
    if(disposed)return;disposed=true;pending?.abort();
    if(installed){if(image.getAttribute('src')===installed)image.setAttribute('src',original);URL.revokeObjectURL(installed);installed='';}
    if(image.dataset.comicZoomOriginalSrc!==undefined){delete image.dataset.comicZoomOriginalSrc;delete image.dataset.comicZoomOriginalAspect;image.style.aspectRatio=oldRatio;}
  }
  async function upgrade(ratio){
    if(!valid()||pending||attempts.size>=2||api?.isLocal||win?.navigator?.onLine===false||ratio<1.12||image.dataset.readerImagePreview!=='1'||!initialWidth||!initialHeight)return false;
    // Split leaves occupy half the source; require twice the horizontal pixels.
    const half=!!(image.dataset.comicLogicalSide||image.dataset.comicHalf);
    const demand=image.offsetWidth*ratio*(win?.devicePixelRatio||1)*(half?2:1);
    const url=comicZoomPreviewUrl(preview,base,image.naturalWidth,demand);
    if(!url||attempts.has(url))return false;
    const parsed=new URL(url),path=parsed.pathname;
    if(parsed.searchParams.get('rev')!==current?.contentHash||!path.startsWith(`/api/novels/${encodeURIComponent(current?.novel?.id)}/illustrations/`))return false;
    attempts.add(url);const controller=new AbortController();pending=controller;let candidate='';
    const timeout=setTimeout(()=>controller.abort(),8000);
    try{
      const response=await win.fetch(url,{credentials:'same-origin',cache:'no-store',signal:controller.signal,redirect:'error'});
      const blob=await readComicZoomPreview(response,controller.signal);
      if(!blob||!valid()||controller.signal.aborted)return false;
      candidate=URL.createObjectURL(blob);const decoded=doc.createElement('img');decoded.src=candidate;
      await decoded.decode();
      if(!valid()||controller.signal.aborted||image.getAttribute('src')!==(installed||original)||decoded.naturalWidth<=image.naturalWidth||!decoded.naturalHeight||decoded.naturalWidth*decoded.naturalHeight>8*1024*1024||Math.abs(decoded.naturalWidth/decoded.naturalHeight-initialWidth/initialHeight)>.015)return false;
      // For unsplit scroll rows preserve the old intrinsic aspect ratio;
      // split leaves already reserve their own CSS ratio.
      image.dataset.comicZoomOriginalSrc=original;image.dataset.comicZoomOriginalAspect=oldRatio;
      if(!half)image.style.aspectRatio=`${initialWidth} / ${initialHeight}`;
      const previous=installed;installed=candidate;candidate='';preview=url;image.src=installed;
      if(previous)URL.revokeObjectURL(previous);return true;
    }catch{return false;}
    finally{clearTimeout(timeout);if(candidate)URL.revokeObjectURL(candidate);if(pending===controller)pending=null;}
  }
  return {upgrade,clear};
}

export function illustrationPixelReport({ width, height, displayedWidth, displayedHeight, dpr = 1 } = {}) {
  const positive = v => Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0;
  const w = positive(width), h = positive(height), cssW = positive(displayedWidth), cssH = positive(displayedHeight);
  const ratio = positive(dpr) || 1;
  const effective = w && cssW ? +(cssW * ratio / w).toFixed(2) : null;
  return {
    sourceWidth:w, sourceHeight:h,
    displayedCssWidth:cssW, displayedCssHeight:cssH,
    devicePixelRatio:ratio, physicalPixelDemand:Math.round(cssW * ratio),
    upsampleFactor:effective,
    insufficientResolution:effective !== null ? effective > 1.05 : null
  };
}

let stylesPromise;
function ensureStyles(doc, local) {
  if (!stylesPromise) stylesPromise = new Promise((resolve, reject) => {
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = local
      ? new URL('../../../../styles/deferred/reader-illustration-viewer.css', import.meta.url).href
      : `/styles/deferred/reader-illustration-viewer.css?v=${REBUILD_VERSION}`;
    const timer = setTimeout(() => fail(new Error('삽화 확대 스타일을 불러오지 못했습니다.')), 12000);
    function fail(error) { clearTimeout(timer); link.remove(); stylesPromise = null; reject(error); }
    link.onload = () => { clearTimeout(timer); resolve(); };
    link.onerror = () => fail(new Error('삽화 확대 스타일을 불러오지 못했습니다.'));
    doc.head.appendChild(link);
  });
  return stylesPromise;
}

let opened = null;
const rememberedZoom = new WeakMap();
export function comicSplitOrder(direction){return direction==='rtl'?['right','left']:['left','right'];}
export async function openIllustrationViewer(app, inlineImage, {initialZoom=0, useDisplayed=false}={}) {
  const doc = inlineImage?.ownerDocument;
  const current = app?.state?.current;
  if (!doc || !inlineImage?.isConnected || !current) return false;
  const session = app.state.readerSessionId, chapterView = current.chapterView;
  const base = doc.baseURI;
  const source = inlineImage.dataset?.readerImageSource || inlineImage.currentSrc || inlineImage.src;
  const local = app.api?.isLocal && source.startsWith(`blob:${doc.location.origin}/`);
  const originalUrl = local ? source : originalIllustrationUrl(source, base);
  const comic=current.novel?.isComic===true;
  const prefs=comic?imageDisplayPrefs(app):null;
  // Only the already loaded, authorized image can be used by the pinch entry.
  const displayed=inlineImage.currentSrc||inlineImage.src;
  const displayUrl=useDisplayed&&comic&&inlineImage.complete&&inlineImage.naturalWidth&&(displayed.startsWith(`blob:${doc.location.origin}/`)||originalIllustrationUrl(displayed,base)) ? displayed : '';
  const viewUrl=displayUrl||originalUrl;
  if (!originalUrl) return false;
  const blocked = () => doc.body?.classList?.contains('modal-layer-open') ||
    doc.body?.classList?.contains('settings-page-active') || !!doc.querySelector('dialog[open]');
  if (opened || doc.hidden || blocked()) return false;
  const inlineRect = inlineImage.getBoundingClientRect();
  const dpr = Number(doc.defaultView?.devicePixelRatio) || 1;
  const inline = illustrationPixelReport({width:inlineImage.naturalWidth,height:inlineImage.naturalHeight,
    displayedWidth:inlineRect.width,displayedHeight:inlineRect.height,dpr});
  const token = {};
  const releaseLocalImage=local?app.api?.pinComicImage?.(source):null;
  let closeDialog;
  function cancel() {
    if (opened !== token) return;
    opened = null;
    doc.removeEventListener('visibilitychange',visibility);
    doc.defaultView?.removeEventListener('pagehide',cancel);
    if (app.closeIllustrationViewer === cancel) delete app.closeIllustrationViewer;
    closeDialog?.();
    releaseLocalImage?.();
  }
  function visibility() { if (doc.hidden) cancel(); }
  opened = token; // Prevent double opens during stylesheet loading.
  app.closeIllustrationViewer = cancel;
  doc.addEventListener('visibilitychange',visibility);
  doc.defaultView?.addEventListener('pagehide',cancel,{once:true});
  try { await Promise.all([ensureStyles(doc,local),local || displayUrl ? null : restoreOfflineIllustrationUrl(originalUrl)]); }
  catch { cancel(); return false; }
  if (opened !== token || doc.hidden || blocked() || !inlineImage.isConnected || app.state.current !== current
      || app.state.readerSessionId !== session || current.chapterView !== chapterView) { cancel(); return false; }
  const node = (tag, className, text) => {
    const el = doc.createElement(tag);
    if (className) el.className = className;
    if (text != null) el.textContent = text;
    return el;
  };
  const overlay = node('div', 'reader-image-viewer');
  overlay.setAttribute('role', 'presentation');
  const dialog = node('section','reader-image-viewer-dialog');
  dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-label','삽화 원본 보기');
  const header = node('header','reader-image-viewer-header');
  const heading = node('strong','', displayUrl?'이미지 확대':'삽화 원본');
  const fit = node('button','','화면 맞춤'); fit.type = 'button';
  const actual = node('button','',displayUrl?'표시 픽셀 1:1':'원본 픽셀 1:1'); actual.type = 'button';
  const zoomOut = node('button','','−'); zoomOut.type='button';zoomOut.setAttribute('aria-label','축소');
  const zoomIn = node('button','','+'); zoomIn.type='button';zoomIn.setAttribute('aria-label','확대');
  const closeButton = node('button','','닫기'); closeButton.type = 'button';
  closeButton.setAttribute('aria-label','삽화 원본 보기 닫기');
  const stage = node('div','reader-image-viewer-stage');
  const image = node('img','reader-image-viewer-image');
  image.alt = inlineImage.alt || '삽화 원본';image.decoding = 'async';image.loading = 'eager';
  const info = node('p','reader-image-viewer-info',displayUrl?'이미지 불러오는 중…':'원본 이미지 불러오는 중…');
  info.setAttribute('role','status');
  stage.append(image);
  header.append(heading,fit,actual,zoomOut,zoomIn,closeButton);
  // Wide scans may be read one half at a time without inventing a new logical
  // page ID. Keep the original viewer whole by default, even for wide images.
  const splitButton=node('button','','양면 스캔 분할');splitButton.type='button';splitButton.hidden=true;
  const halfButton=node('button','','반쪽 전환');halfButton.type='button';halfButton.hidden=true;
  if(comic){header.insertBefore(splitButton,closeButton);header.insertBefore(halfButton,closeButton);}
  const frame=node('div','reader-image-viewer-half-frame');
  let half='', splitWidth=0;
  const order=comicSplitOrder(prefs?.imageDirection);
  const workKey=imageWorkProfileKey(app);
  const remember=ratio=>{if(prefs?.imageRememberZoom&&workKey&&Number.isFinite(ratio))rememberedZoom.set(app,{key:workKey,session,ratio:Math.max(.5,Math.min(4,ratio))});};
  if(!prefs?.imageRememberZoom)rememberedZoom.delete(app);
  function fitWidth(){const box=stage.getBoundingClientRect();return Math.min(box.width*(half?2:1),box.height*image.naturalWidth/image.naturalHeight,image.naturalWidth);}
  function setHalfWidth(width){if(half){splitWidth=width;frame.style.width=`${width/2}px`;image.style.setProperty('--reader-image-native-width',`${width}px`);image.classList.add('reader-image-viewer-native-pixel');frame.dataset.half=half;}}
  function changeHalf(next){
    half=next;halfButton.hidden=!half;splitButton.setAttribute('aria-pressed',String(!!half));
    if(half){if(!frame.isConnected){stage.append(frame);frame.append(image);}setHalfWidth(fitWidth());}
    else{stage.append(image);frame.remove();image.classList.remove('reader-image-viewer-native-pixel');}
    stage.scrollTop=0;stage.scrollLeft=0;
  }
  splitButton.addEventListener('click',()=>changeHalf(half?'':order[0]));
  halfButton.addEventListener('click',()=>{if(half){half=half===order[0]?order[1]:order[0];setHalfWidth(splitWidth);}});
  dialog.append(header,stage,info);overlay.append(dialog);
  let closed = false;
  let upgradeRequest=null, upgradeBlob='', previewUrl=displayUrl;
  const attempted=new Set();
  // No new requests for local/offline or ordinary original-viewer entry.
  // At most two increasing resolution buckets per viewer; the current image remains visible
  // until a decoded larger preview is ready. Preserve the current CSS zoom.
  async function upgradeZoomPreview(){
    if(closed||upgradeRequest||attempted.size>=2||!previewUrl||!prefs?.imageAdaptive||local||doc.defaultView?.navigator?.onLine===false)return;
    const url=comicZoomPreviewUrl(previewUrl,base,image.naturalWidth,image.getBoundingClientRect().width*dpr);
    if(!url||attempted.has(url))return;
    attempted.add(url);
    const controller=new AbortController();upgradeRequest=controller;
    const timeout=setTimeout(()=>controller.abort(),8000);
    let candidate='';
    const valid=()=>!closed&&!controller.signal.aborted&&opened===token&&app.state.current===current&&app.state.readerSessionId===session&&current.chapterView===chapterView;
    try{
      const response=await doc.defaultView.fetch(url,{credentials:'same-origin',cache:'no-store',signal:controller.signal,redirect:'error'});
      const blob=await readComicZoomPreview(response,controller.signal);
      if(!blob||!valid())return;
      candidate=URL.createObjectURL(blob);
      const decoded=doc.createElement('img');decoded.src=candidate;
      await decoded.decode();
      if(!valid()||decoded.naturalWidth<=image.naturalWidth||!decoded.naturalHeight||Math.abs(decoded.naturalWidth/decoded.naturalHeight-image.naturalWidth/image.naturalHeight)>.015||decoded.naturalWidth*decoded.naturalHeight>8*1024*1024)return;
      const width=image.getBoundingClientRect().width;
      if(!width||!image.classList.contains('reader-image-viewer-native-pixel'))return;
      image.style.setProperty('--reader-image-native-width',`${width}px`);
      const previousBlob=upgradeBlob;image.src=candidate;upgradeBlob=candidate;previewUrl=url;candidate='';
      if(previousBlob)URL.revokeObjectURL(previousBlob);
      // Existing status text is kept in sync with the upgraded pixel dimensions.
      info.textContent=`${decoded.naturalWidth}×${decoded.naturalHeight}px · ${Math.round(width)} CSS px · DPR ${dpr}`;
    }catch{/* Stay on the already decoded image. */}
    finally{clearTimeout(timeout);if(candidate)URL.revokeObjectURL(candidate);if(upgradeRequest===controller)upgradeRequest=null;}
  }
  const originalFocus = doc.activeElement;
  closeDialog = () => {
    closed = true;
    upgradeRequest?.abort();
    if(upgradeBlob)URL.revokeObjectURL(upgradeBlob);
    image.removeAttribute('src');
    overlay.remove();
    app.api?.sweepComicImages?.();
    doc.removeEventListener('keydown',keydown,true);
    doc.body?.classList?.remove('modal-layer-open');
    if (originalFocus?.isConnected) originalFocus.focus?.({preventScroll:true});
  };
  function keydown(event) {
    if (event.key !== 'Escape') return;
    event.preventDefault();event.stopImmediatePropagation?.();cancel();
  }
  overlay.addEventListener('click',event=>{if (event.target === overlay) cancel();});
  closeButton.addEventListener('click',cancel);
  fit.addEventListener('click',()=>{if(half)setHalfWidth(fitWidth());else image.classList.remove('reader-image-viewer-native-pixel');remember(1);stage.scrollTop=0;stage.scrollLeft=0;});
  // Zoom only in the explicitly opened original viewer. The browser handles
  // native one-finger scrolling; no new image URLs or bitmap copies.
  function zoomWidth(width,x,y) {
    if(!image.naturalWidth||!image.naturalHeight||!Number.isFinite(width))return;
    const bounds=stage.getBoundingClientRect(),before=image.getBoundingClientRect();
    if(!before.width||!before.height||!bounds.width||!bounds.height)return;
    x=Number.isFinite(x)?x:bounds.left+bounds.width/2;
    y=Number.isFinite(y)?y:bounds.top+bounds.height/2;
    const u=Math.max(0,Math.min(1,(x-before.left)/before.width)),v=Math.max(0,Math.min(1,(y-before.top)/before.height));
    const fitted=fitWidth();
    const min=Math.max(1,fitted/2),max=Math.max(min,Math.min(32768,Math.max(fitted,image.naturalWidth/dpr)*4));
    const nextWidth=Math.max(min,Math.min(max,width));
    image.style.setProperty('--reader-image-native-width',`${nextWidth}px`);
    if(half)setHalfWidth(nextWidth);
    remember(nextWidth/fitted);
    image.classList.add('reader-image-viewer-native-pixel');
    const after=image.getBoundingClientRect();stage.scrollLeft+=after.left+u*after.width-x;stage.scrollTop+=after.top+v*after.height-y;
  }
  actual.addEventListener('click',()=>{
    const width=image.naturalWidth;if(!width)return;
    image.style.setProperty('--reader-image-native-width',`${Math.max(1,width/dpr)}px`);
    if(half)setHalfWidth(Math.max(1,width/dpr));remember(Math.max(1,width/dpr)/fitWidth());
    image.classList.add('reader-image-viewer-native-pixel');
  });
  zoomOut.addEventListener('click',()=>zoomWidth(image.getBoundingClientRect().width/1.25));
  zoomIn.addEventListener('click',()=>{zoomWidth(image.getBoundingClientRect().width*1.25);void upgradeZoomPreview();});
  let pinch=null;
  const pair=touches=>{const [a,b]=touches;return {distance:Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY),x:(a.clientX+b.clientX)/2,y:(a.clientY+b.clientY)/2};};
  stage.addEventListener('touchstart',event=>{
    if(event.touches.length!==2){pinch=null;return;}
    const p=pair(event.touches);if(p.distance<1||!image.naturalWidth)return;
    if(event.cancelable)event.preventDefault();pinch={distance:p.distance,width:image.getBoundingClientRect().width};
  },{passive:false});
  stage.addEventListener('touchmove',event=>{
    if(!pinch||event.touches.length!==2)return;
    if(event.cancelable)event.preventDefault();const p=pair(event.touches);
    zoomWidth(pinch.width*p.distance/pinch.distance,p.x,p.y);
  },{passive:false});
  stage.addEventListener('touchend',()=>{if(pinch)void upgradeZoomPreview();pinch=null;},{passive:true});
  stage.addEventListener('touchcancel',()=>{pinch=null;},{passive:true});
  doc.body.append(overlay);
  doc.body.classList.add('modal-layer-open');
  doc.addEventListener('keydown',keydown,true);
  closeButton.focus({preventScroll:true});
  const start = doc.defaultView?.performance?.now?.() ?? 0;
  image.addEventListener('load',()=>{
    if (closed) return;
    splitButton.hidden=!comic || image.naturalWidth/image.naturalHeight<1.2;
    const previousZoom=rememberedZoom.get(app);
    const ratio=initialZoom>0?Math.max(1,Math.min(4,initialZoom)):prefs?.imageRememberZoom&&previousZoom?.key===workKey&&previousZoom.session===session?previousZoom.ratio:1;
    if(comic&&ratio!==1){zoomWidth(fitWidth()*ratio);if(initialZoom>0)void upgradeZoomPreview();}
    const report = illustrationPixelReport({width:image.naturalWidth,height:image.naturalHeight,
      displayedWidth:inlineRect.width,displayedHeight:inlineRect.height,dpr});
    const elapsed = Math.max(0,(doc.defaultView?.performance?.now?.() ?? start)-start);
    const scale = report.upsampleFactor;
    const explanation = report.insufficientResolution
      ? `현재 표시에서는 가로 기준 약 ${scale}배 확대됩니다. 원본 해상도를 높이지 않는 한 세부 묘사를 복구할 수 없습니다.`
      : '현재 표시 크기를 채울 만큼의 원본 픽셀이 있습니다.';
    info.textContent = `${displayUrl?'표시 이미지':'원본'} ${report.sourceWidth}×${report.sourceHeight}px · 화면 표시 ${Math.round(inlineRect.width)}×${Math.round(inlineRect.height)} CSS px · DPR ${dpr} · ${explanation}`;
    // Record a bounded, URL-free snapshot only when a user explicitly opens
    // the viewer; never poll or observe images during normal reading.
    const win = doc.defaultView;
    const previous = win.__TXT_READER_IMAGE_DIAGNOSTICS__;
    const history = Array.isArray(previous?.history) ? previous.history.slice(-11) : [];
    const resource = win.performance?.getEntriesByName?.(originalUrl, 'resource')?.at(-1);
    const entry = {pass:READER_ILLUSTRATION_DIAGNOSTICS_PASS,original:report,inline,
      // Includes request, cache, and image load; this is NOT a GPU decode-time measurement.
      loadElapsedMs:Math.round(elapsed),
      resourceDurationMs:resource?Math.round(resource.duration):null,
      transferredBytes:resource?Number(resource.transferSize)||0:null,
      decodedBodyBytes:resource?Number(resource.decodedBodySize)||0:null};
    history.push(entry);
    win.__TXT_READER_IMAGE_DIAGNOSTICS__ = {last:entry,history};
  },{once:true});
  image.addEventListener('error',()=>{if (!closed) info.textContent=displayUrl?'이미지를 불러오지 못했습니다.':'원본 이미지를 불러오지 못했습니다. 네트워크 상태를 확인해 주세요.';},{once:true});
  image.src = displayUrl || offlineIllustrationUrl(viewUrl) || viewUrl; // Only after explicit click.
  return true;
}
