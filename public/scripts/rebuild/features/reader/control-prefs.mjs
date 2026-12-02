import {ensureFontStylesheetForFamily,resolveActiveFontFamily,fontCssFamily} from '../settings/font-resources.mjs';
const imageDefaults = Object.freeze({
  readerReadingMode: 'scroll',
  readerPageCount: 1,
  readerPageAnimationMs: 300,
  readerSinglePageAnimation: 'slide',
  readerSpreadPageAnimation: 'paper-sweep',
  tapNavEnabled: true,
  tapDirection: 'vertical',
  tapScrollPercent: 90,
  tapAnim: true,
  tapSpeed: 400,
  swipeNav: true,
  swipeThreshold: 50,
  readerBrightnessGesture: true,
  readerAppearanceGestures: false,
  textSelectionMode: false
});

const imagePrefs = new WeakMap();
export const readerControlType = app => app?.state?.current?.novel?.isComic === true ? 'image' : 'text';
export const readerControlEditingType = app => app.state.readerControlEditingType || readerControlType(app);
export const isImageReaderSetting = key => Object.hasOwn(imageDefaults, key)
  && key !== 'readerAppearanceGestures' && key !== 'textSelectionMode';

// Keep text preferences in their existing sharing scopes. Image controls are
// a separate device preference and never inherit later text preference edits.
export function readerControlPrefs(app, type = readerControlType(app)) {
  const prefs = app?.state?.prefs || {};
  if (type !== 'image') return prefs;
  const saved = prefs.imageReaderControls;
  if (!saved || typeof saved !== 'object') return imageDefaults;
  let effective = imagePrefs.get(saved);
  if (!effective) {
    effective = { ...imageDefaults };
    for (const key of Object.keys(saved)) {
      if (isImageReaderSetting(key) && typeof saved[key] === typeof imageDefaults[key]) effective[key] = saved[key];
    }
    imagePrefs.set(saved, effective);
  }
  return effective;
}

// Independent image appearance snapshots the legacy shared values on the first
// image edit. Existing users see exactly their previous appearance until then.
const IMAGE_APPEARANCE_RANGES = Object.freeze({width:[320,1400,680],padH:[0,120,28],padV:[0,160,40],brightness:[50,130,100],readerIllustrationWidthPercent:[25,100,100]});
export const isImageAppearanceSetting = key => key==='readerBg'||Object.hasOwn(IMAGE_APPEARANCE_RANGES,key);
export function normalizeImageAppearance(input, fallback={}) {
  const out={};
  for(const [key,[min,max,def]] of Object.entries(IMAGE_APPEARANCE_RANGES)){
    const raw=Number.isFinite(input?.[key])?input[key]:Number.isFinite(fallback?.[key])?fallback[key]:def;
    out[key]=key==='width'&&raw>=9999?9999:Math.max(min,Math.min(max,key==='readerIllustrationWidthPercent'?Math.round(raw/5)*5:raw));
  }
  const valid=color=>typeof color==='string'&&color.length<=120&&/^(#[0-9a-f]{3,8}|rgba?\([0-9.,% +\-\/]+\)|hsla?\([0-9.,% +\-\/]+\)|[a-z]{3,30})$/i.test(color);
  out.readerBg=valid(input?.readerBg)?input.readerBg:valid(fallback.readerBg)?fallback.readerBg:'#fbf7f0';
  return out;
}
export function readerAppearancePrefs(app,type=readerControlType(app)) {
  const p=app?.state?.prefs||{};
  return type==='image'?normalizeImageAppearance(p.imageReaderControls?.imageAppearance,p):p;
}
export function patchReaderAppearance(app,patch,type=readerControlType(app)) {
  const p=app.state.prefs;
  if(type!=='image'){Object.assign(p,patch);return;}
  const imagePatch={},common={};
  for(const [key,value] of Object.entries(patch))(isImageAppearanceSetting(key)?imagePatch:common)[key]=value;
  Object.assign(p,common);
  if(Object.keys(imagePatch).length)p.imageReaderControls={...p.imageReaderControls,imageAppearance:normalizeImageAppearance({...readerAppearancePrefs(app,'image'),...imagePatch},p)};
}
// Apply the same typography at initial open and settings hydration. Never
// interpret the legacy fontSize key as readerFontSize (different scopes).
export function applyReaderTypography(app){
 const content=app.els?.content,p=app.state?.prefs;if(!content||!p)return;
 const family=resolveActiveFontFamily(p);
 ensureFontStylesheetForFamily(family);
 const size=Number(p.readerFontSize),line=Number(p.lineHeight);
 content.style.fontSize=`${Math.max(10,Math.min(40,Number.isFinite(size)&&size>0?size:18))}px`;
 content.style.lineHeight=String(Math.max(1.2,Math.min(3.5,Number.isFinite(line)&&line>0?line:2.1)));
 content.style.fontFamily=fontCssFamily(family);
}
export function applyReaderAppearance(app) {
  const doc=app.els?.reader?.ownerDocument||globalThis.document;
  if(!doc?.documentElement)return;
  const p=readerAppearancePrefs(app),style=doc.documentElement.style;
  const brightness=Math.max(50,Math.min(130,Number(p.brightness)||100));
  style.setProperty('--brightness',String(brightness));
  style.setProperty('--reader-brightness-filter',brightness===100?'none':`brightness(${brightness/100})`);
  style.setProperty('--rd-pad-h',String(Math.max(0,Math.min(120,Number(p.padH)||0))));
  style.setProperty('--rd-pad-v',String(Math.max(0,Math.min(160,Number(p.padV)||0))));
  // Preserve the legacy shared palette outside the reader; override only
  // the active reading surface for the independent image profile.
  if(app.state?.prefs?.readerBg)style.setProperty('--reader-bg',app.state.prefs.readerBg);
  if(p.readerBg)app.els.reader?.style.setProperty('--reader-bg',p.readerBg);
  const width=Number(p.width)||680;
  if(app.els.content)app.els.content.style.maxWidth=width>=9999?'none':`${Math.max(320,Math.min(1400,width))}px`;
  app.els.reader?.style.setProperty('--reader-illustration-width',`${Math.max(25,Math.min(100,Number(p.readerIllustrationWidthPercent)||100))}%`);
}

// Device-only comic presentation. Missing fields are neutral for existing users.
export const IMAGE_DISPLAY_DEFAULTS = Object.freeze({
  imageInvert:false, imageBrightness:100, imageContrast:100, imageGamma:100,
  imageSaturation:100, imageSepia:0, imageWarmth:0, imageSharpness:0, imageFit:'default', imageDirection:'ltr', imageCropEnabled:false, imageAutoCrop:false, imageRememberZoom:false, imageAdaptive:false, imageSplit:false, imageInlineZoom:false,
  imageCropTop:0, imageCropRight:0, imageCropBottom:0, imageCropLeft:0
});
export const IMAGE_DISPLAY_RANGES = Object.freeze({
  imageBrightness:[50,150], imageContrast:[50,200], imageGamma:[50,200],
  imageSaturation:[0,200], imageSepia:[0,100], imageWarmth:[-100,100], imageSharpness:[0,100], imageCropTop:[0,40], imageCropRight:[0,40],
  imageCropBottom:[0,40], imageCropLeft:[0,40]
});
export function normalizeImageDisplayPrefs(input) {
  const result = {...IMAGE_DISPLAY_DEFAULTS};
  for (const [key, value] of Object.entries(result)) {
    const raw = input?.[key];
    if (typeof value === 'boolean') result[key] = raw === true;
    else if (typeof value === 'string') {
      if ((key === 'imageFit' ? ['default','screen','native'] : ['ltr','rtl']).includes(raw)) result[key] = raw;
    } else if (typeof raw === 'number' && Number.isFinite(raw)) {
      const [min,max] = IMAGE_DISPLAY_RANGES[key];
      result[key] = Math.max(min,Math.min(max,Math.round(raw)));
    }
  }
  return result;
}
// Bounded per-device overrides. Key by actual source namespace + novel ID,
// not title/alias; profiles never change the source or filechar identity.
export function imageWorkProfileKey(app) {
  const novel=app?.state?.current?.novel;
  if(novel?.isComic!==true || typeof novel.id!=='string' || !novel.id || novel.id.length>200 || /[\u0000-\u001f]/.test(novel.id))return '';
  return `${app.api?.isLocal || app.isLocalLibrary ? 'local' : 'server'}:${novel.id}`;
}
export function normalizeImageWorkProfiles(input) {
  if(!Array.isArray(input))return [];
  const seen=new Set(),out=[];
  for(const entry of input.slice(-32).reverse()) {
    if(!Array.isArray(entry)||typeof entry[0]!=='string'||! /^(?:local|server):[^\u0000-\u001f]{1,200}$/.test(entry[0])||seen.has(entry[0])||!entry[1]||typeof entry[1]!=='object'||Array.isArray(entry[1]))continue;
    seen.add(entry[0]);out.push([entry[0],normalizeImageDisplayPrefs(entry[1])]);
  }
  return out.reverse();
}
export function imageDisplayPrefs(app, {work=true} = {}) {
  const controls=app?.state?.prefs?.imageReaderControls;
  const key=work&&imageWorkProfileKey(app);
  let override;
  if(key&&Array.isArray(controls?.imageWorkProfiles)){const entries=controls.imageWorkProfiles;for(let i=entries.length-1;i>=Math.max(0,entries.length-32);i--){const v=entries[i];if(Array.isArray(v)&&v[0]===key&&v[1]&&typeof v[1]==='object'&&!Array.isArray(v[1])){override=v[1];break;}}}
  return normalizeImageDisplayPrefs(override || controls);
}
export function hasImageWorkProfile(app) {
  const key=imageWorkProfileKey(app);
  return !!key && normalizeImageWorkProfiles(app.state.prefs?.imageReaderControls?.imageWorkProfiles).some(v=>v[0]===key);
}
export function setImageWorkProfile(app, enabled) {
  const key=imageWorkProfileKey(app);if(!key)return false;
  const p=app.state.prefs, controls=p.imageReaderControls||{};
  const entries=normalizeImageWorkProfiles(controls.imageWorkProfiles).filter(v=>v[0]!==key);
  if(enabled)entries.push([key,imageDisplayPrefs(app)]);
  p.imageReaderControls={...controls,imageWorkProfiles:entries.slice(-32)};return true;
}
export function patchImageDisplayPrefs(app, patch, {work=true}={}) {
  const p=app.state.prefs, controls=p.imageReaderControls||{};
  const key=work&&imageWorkProfileKey(app);
  const entries=key?normalizeImageWorkProfiles(controls.imageWorkProfiles):[];
  const entry=entries.find(v=>v[0]===key);
  if(entry){
    const next=normalizeImageDisplayPrefs({...entry[1],...patch});
    p.imageReaderControls={...controls,imageWorkProfiles:[...entries.filter(v=>v[0]!==key),[key,next]].slice(-32)};
  }else p.imageReaderControls={...controls,...normalizeImageDisplayPrefs({...controls,...patch})};
}
export function imageHorizontalDirection(app, direction) {
  return readerControlType(app)==='image'&&imageDisplayPrefs(app).imageDirection==='rtl' ? -direction : direction;
}
// Detect a conservative contiguous near-white / near-black border on a
// bounded thumbnail. Mixed-color edges or blank images remain untouched.
export function detectImageMargins(data,width,height) {
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<16||height<16||width*height>65536||data?.length!==width*height*4)return null;
  function line(axis,index,color) {
    const n=axis==='x'?height:width;let hits=0;
    for(let k=0;k<n;k++){
      const pos=(axis==='x'?k*width+index:index*width+k)*4;
      const r=data[pos],g=data[pos+1],b=data[pos+2],a=data[pos+3];
      if(a<16 || (color==='white'?Math.min(r,g,b)>=242:Math.max(r,g,b)<=13))hits++;
    }
    return hits/n>=.995;
  }
  function edge(axis,reverse) {
    const n=axis==='x'?width:height,at=i=>reverse?n-1-i:i;
    const color=line(axis,at(0),'white')?'white':line(axis,at(0),'black')?'black':null;
    if(!color)return 0;
    let i=0;while(i<n&&line(axis,at(i),color))i++;
    if(i>=n*.4)return 0; // no reliable content boundary within allowed crop
    return Math.max(0,Math.floor((i-2)*100/n)); // retain a safety margin
  }
  const result={imageCropTop:edge('y',false),imageCropRight:edge('x',true),imageCropBottom:edge('y',true),imageCropLeft:edge('x',false)};
  return Object.values(result).some(Boolean)?result:null;
}
// Auto trim keeps the physical page and row box unchanged. Paged leaves may
// refit the detected region within their fixed figure; scroll rows keep masks.
const autoCropSessions = new WeakMap();
export function comicAutoCropForImage(app,image) {
  if(readerControlType(app)!=='image' || !imageDisplayPrefs(app).imageAutoCrop || (image?.dataset?.comicLogicalSide||image?.dataset?.comicZoomOriginalSrc!==undefined) || !image?.closest?.('.reader-comic-page') || !image.complete || !image.naturalWidth || !image.naturalHeight)return false;
  const current=app.state.current, session=app.state.readerSessionId;
  let state=autoCropSessions.get(app);
  if(!state || state.current!==current || state.session!==session){state={current,session,cache:new Map()};autoCropSessions.set(app,state);}
  // Use actual decoded source (including Blob identity), not a bare page number.
  const source=image.currentSrc || image.src;
  if(!source)return false;
  const key=source+'|'+image.naturalWidth+'x'+image.naturalHeight;
  let inset=state.cache.get(key);
  if(inset===undefined){
    inset='none';
    let canvas;
    try{
      canvas=image.ownerDocument.createElement('canvas');const scale=Math.min(1,256/Math.max(image.naturalWidth,image.naturalHeight));
      canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      ctx.drawImage(image,0,0,canvas.width,canvas.height);
      const crop=detectImageMargins(ctx.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height);
      if(crop)inset=imageCropInset({...crop,imageCropEnabled:true});
    }catch{/* Tainted or unavailable image: show entire page. */}
    finally{if(canvas)canvas.width=canvas.height=1;}
  }
  state.cache.delete(key);state.cache.set(key,inset);
  if(state.cache.size>128)state.cache.delete(state.cache.keys().next().value);
  if(image.style.getPropertyValue('--reader-comic-auto-inset')!==inset)image.style.setProperty('--reader-comic-auto-inset',inset);
  if(image.dataset) {
    if(inset==='none'){
      if(image.dataset.comicAutoRefit)delete image.dataset.comicAutoRefit;
      for(const name of ['--reader-comic-source-ratio','--reader-comic-source-width','--reader-comic-source-aspect'])if(image.style.getPropertyValue(name))image.style.removeProperty(name);
    }else{
      const ratio=`${image.naturalWidth} / ${image.naturalHeight}`;
      for(const [name,value] of [['--reader-comic-source-ratio',ratio],['--reader-comic-source-width',`${image.naturalWidth}px`],['--reader-comic-source-aspect',String(image.naturalWidth/image.naturalHeight)]])if(image.style.getPropertyValue(name)!==value)image.style.setProperty(name,value);
      if(image.dataset.comicAutoRefit!=='1')image.dataset.comicAutoRefit='1';
    }
  }
  return true;
}
export function refreshComicAutoCrop(app) {
  if(readerControlType(app)!=='image'||!imageDisplayPrefs(app).imageAutoCrop)return;
  for(const image of app.els?.reader?.querySelectorAll?.('.reader-comic-page img')||[])comicAutoCropForImage(app,image);
}
// A logical cursor augments, never replaces, the existing physical progress.
// Only canonical comic IDs and revision-bound halves may be persisted.
export function normalizeComicHalfCursor(value) {
  if(!value || typeof value!=='object' || Array.isArray(value) ||
     typeof value.id!=='string' || !/^cbz-page-[0-9]{1,10}$/.test(value.id) ||
     typeof value.contentHash!=='string' || !/^[a-f0-9]{64}$/.test(value.contentHash) ||
     !['left','right'].includes(value.side))return null;
  return {id:value.id,contentHash:value.contentHash,side:value.side};
}
// Logical half navigation leaves the physical page ID/fileChar unchanged.
// Scope is current episode + reader session. A remounted page inherits its
// current half by stable illustration ID; other pages start at the first half.
export function createComicHalfNavigator(app, {reader=app.els.reader,content=app.els.content}={}) {
  let state=null,painted=null;
  function clearPaint(){if(painted){delete painted.dataset.comicHalf;painted=null;}}
  function reset(){clearPaint();state=null;}
  function eligible(){return readerControlType(app)==='image'&&readerControlPrefs(app).readerReadingMode==='paged'&&Number(readerControlPrefs(app).readerPageCount)===1&&imageDisplayPrefs(app).imageSplit&&reader.ownerDocument?.defaultView?.CSS?.supports('object-view-box','inset(1%)');}
  function sync(entry=null){
    if(!eligible()){reset();return null;}
    const current=app.state.current,session=app.state.readerSessionId,chapter=current.chapterView;
    const viewport=reader.getBoundingClientRect();let selected=null,best=0;
    for(const figure of content.querySelectorAll('.reader-comic-page[data-illustration-id]')){
      const box=figure.getBoundingClientRect(),height=Math.max(0,Math.min(box.bottom,viewport.bottom)-Math.max(box.top,viewport.top));
      if(height>best&&height>=Math.min(box.height,viewport.height)*.85){selected=figure;best=height;}
    }
    const image=selected?.querySelector('img'),id=selected?.dataset.illustrationId;
    if(!id||!image){reset();return null;}
    const direction=imageDisplayPrefs(app).imageDirection;
    const same=state&&state.current===current&&state.session===session&&state.chapter===chapter&&state.id===id&&state.direction===direction;
    const restore=normalizeComicHalfCursor(entry);
    const matchingRestore=restore&&restore.id===id&&restore.contentHash===current.contentHash;
    const index=entry==='last'?1:entry==='first'?0:matchingRestore?Number((restore.side==='right')!==(direction==='rtl')):same?state.index:0;
    const row=selected.closest?.('.reader-vrow');
    state={current,session,chapter,id,index,direction,restorePending:!!matchingRestore||(entry==null&&same&&state.restorePending===true),chunk:row?.dataset.chunk?Number(row.dataset.chunk):NaN,block:row?.dataset.block!==undefined&&row.dataset.block!==''?Number(row.dataset.block):NaN};
    if(!image.complete||!image.naturalHeight){clearPaint();return null;}
    const w=Number(image.getAttribute?.('width')),h=Number(image.getAttribute?.('height'));
    const declared=Number.isSafeInteger(w)&&Number.isSafeInteger(h)&&w>0&&h>0&&w<=32768&&h<=32768&&w*h<=80_000_000;
    if((declared?w/h:image.naturalWidth/image.naturalHeight)<1.2){reset();return null;}
    if(painted!==image)clearPaint();
    state.restorePending=false;painted=image;const half=(direction==='rtl')===(index===0)?'right':'left';
    if(image.dataset.comicHalf!==half)image.dataset.comicHalf=half;
    return state;
  }
  function step(direction){
    const current=sync();if(!current)return false;
    const index=current.index+(direction<0?-1:1);if(index<0||index>1)return false;
    current.index=index;
    painted.dataset.comicHalf=(current.direction==='rtl')===(index===0)?'right':'left';
    return true;
  }
  // Restore only into the physical page selected by the normal open path.
  // An undecoded matching page keeps its logical state until its load event.
  function restore(value){
    const cursor=normalizeComicHalfCursor(value);
    if(!cursor||cursor.contentHash!==app.state.current?.contentHash)return false;
    sync(cursor);
    return !!state&&state.id===cursor.id;
  }
  function sameContext(){return eligible()&&state&&state.current===app.state.current&&state.session===app.state.readerSessionId&&state.chapter===app.state.current?.chapterView;}
  function active(){return sameContext()&&painted&&painted.isConnected!==false;}
  function capture(address){
    if(!sameContext()||(!active()&&!state.restorePending)||!address||!Number.isSafeInteger(state.chunk)||!Number.isSafeInteger(state.block)||
       address.chunk!==state.chunk||address.blockIndex!==state.block)return null;
    return normalizeComicHalfCursor({id:state.id,contentHash:state.current.contentHash,side:(state.direction==='rtl')===(state.index===0)?'right':'left'});
  }
  return {sync,step,reset,restore,capture,canStep:dir=>!!active()&&(dir<0?state.index===1:state.index===0),diagnostics:()=>active()?{id:state.id,index:state.index,direction:state.direction}:null};
}
export function createComicZoomMemory(app) {
  let saved=null;
  const enabled=()=>app.state.current?.novel?.isComic===true&&imageDisplayPrefs(app).imageInlineZoom&&imageDisplayPrefs(app).imageRememberZoom;
  const read=()=>{
    if(!enabled()||saved?.current!==app.state.current||saved?.session!==app.state.readerSessionId||saved?.chapter!==app.state.current?.chapterView){saved=null;return 1;}
    return saved.ratio;
  };
  return {read,remember(ratio){if(!enabled()||!Number.isFinite(ratio)||ratio<1.12){saved=null;return;}saved={current:app.state.current,session:app.state.readerSessionId,chapter:app.state.current?.chapterView,ratio:Math.min(4,ratio)};},clear(){saved=null;}};
}
export function comicPanOrigin(start, delta, size, scale) {
  return Math.max(0,Math.min(100,start-(Number.isFinite(delta)&&size>0&&scale>1?delta*100/(size*(scale-1)):0)));
}
// Transient paint-only pinch preview. Never modify measured page dimensions,
// persisted zoom, source data or the position anchor. Cleanup is explicit.
export function setComicPinchPreview(image, ratio, x=50, y=50) {
  if(!image?.style||!image.classList)return;
  const figure=image.closest?.('.reader-comic-page');
  if(!figure)return;
  if(!Number.isFinite(ratio)||ratio<=1){
    image.classList.remove('reader-comic-pinch-preview');figure.classList.remove('reader-comic-pinch-frame');
    for(const name of ['--reader-pinch-scale','--reader-pinch-origin'])image.style.removeProperty(name);
    return;
  }
  const pct=n=>Math.max(0,Math.min(100,Number.isFinite(n)?n:50));
  image.style.setProperty('--reader-pinch-scale',String(Math.min(4,ratio)));
  image.style.setProperty('--reader-pinch-origin',`${pct(x)}% ${pct(y)}%`);
  figure.classList.add('reader-comic-pinch-frame');image.classList.add('reader-comic-pinch-preview');
}
export function sampleCurrentComicPage(app,canvas) {
  const reader=app.els?.reader,content=app.els?.content;
  if(readerControlType(app)!=='image'||!reader||!content||!canvas)return null;
  const box=reader.getBoundingClientRect();let chosen=null,best=0;
  for(const image of content.querySelectorAll('.reader-comic-page img')){
    if(!image.complete||!image.naturalWidth||!image.naturalHeight)continue;
    const r=image.getBoundingClientRect(),area=Math.max(0,Math.min(box.bottom,r.bottom)-Math.max(box.top,r.top))*Math.max(0,Math.min(box.right,r.right)-Math.max(box.left,r.left));
    if(area>best){best=area;chosen=image;}
  }
  if(!chosen)return null;
  const scale=Math.min(1,256/Math.max(chosen.naturalWidth,chosen.naturalHeight));
  canvas.width=Math.max(1,Math.round(chosen.naturalWidth*scale));canvas.height=Math.max(1,Math.round(chosen.naturalHeight*scale));
  try{const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)return null;ctx.drawImage(chosen,0,0,canvas.width,canvas.height);return {data:ctx.getImageData(0,0,canvas.width,canvas.height).data,width:canvas.width,height:canvas.height};}catch{return null;}
}
export function imageDisplayFilter(p, gammaId = '') {
  const parts = [];
  if (p.imageInvert) parts.push('invert(1)');
  if (p.imageBrightness !== 100) parts.push(`brightness(${p.imageBrightness / 100})`);
  if (p.imageContrast !== 100) parts.push(`contrast(${p.imageContrast / 100})`);
  if ((p.imageGamma !== 100 || p.imageWarmth || p.imageSharpness) && gammaId) parts.push(`url(#${gammaId})`);
  if (p.imageSaturation !== 100) parts.push(`saturate(${p.imageSaturation / 100})`);
  if (p.imageSepia > 0) parts.push(`sepia(${p.imageSepia / 100})`);
  return parts.join(' ') || 'none';
}
export function imageCropInset(p) {
  const edges = [p.imageCropTop,p.imageCropRight,p.imageCropBottom,p.imageCropLeft];
  return p.imageCropEnabled && edges.some(Boolean) ? `inset(${edges.map(n=>`${n}%`).join(' ')})` : 'none';
}
const gammaNodes = new WeakMap();
const appliedImageDisplay = new WeakMap();
const gammaId = 'txt-reader-comic-gamma-v1190';
function updateGamma(reader, p) {
  const gamma=p.imageGamma,warmth=p.imageWarmth,sharpness=p.imageSharpness;
  let node = gammaNodes.get(reader);
  if (gamma === 100 && !warmth && !sharpness) {
    if (node) { node.svg.remove(); gammaNodes.delete(reader); }
    return '';
  }
  if (!node) {
    const doc = reader.ownerDocument;
    const create = tag => doc.createElementNS('http://www.w3.org/2000/svg',tag);
    const svg = create('svg'), defs = create('defs'), filter = create('filter'), transfer = create('feComponentTransfer');
    svg.setAttribute('width','0');svg.setAttribute('height','0');svg.setAttribute('aria-hidden','true');
    svg.classList.add('reader-image-filter-defs');
    filter.setAttribute('id',gammaId);filter.setAttribute('color-interpolation-filters','sRGB');
    filter.setAttribute('x','0%');filter.setAttribute('y','0%');filter.setAttribute('width','100%');filter.setAttribute('height','100%');
    const channels = ['R','G','B'].map(c=>{
      const el = create(`feFunc${c}`);el.setAttribute('type','gamma');el.setAttribute('amplitude','1');el.setAttribute('offset','0');transfer.append(el);return el;
    });
    filter.append(transfer);defs.append(filter);svg.append(defs);reader.append(svg);
    node = {svg,filter,channels,gamma:null,warmth:null,sharpness:null,convolve:null};gammaNodes.set(reader,node);
  }
  if (node.gamma !== gamma) {
    for (const channel of node.channels) channel.setAttribute('exponent',String(100/gamma));
    node.gamma = gamma;
  }
  if (node.warmth !== warmth) {
    // A relative RGB balance, not a calibrated Kelvin conversion. No gain
    // above one, so white highlights do not clip due to this operation.
    const amount=Math.abs(warmth)/100, gains=warmth>=0?[1,1-.08*amount,1-.30*amount]:[1-.30*amount,1-.08*amount,1];
    node.channels.forEach((channel,i)=>channel.setAttribute('amplitude',String(gains[i])));node.warmth=warmth;
  }
  if(node.sharpness!==sharpness){
    if(!sharpness){node.convolve?.remove();node.convolve=null;}
    else{
      if(!node.convolve){const el=reader.ownerDocument.createElementNS('http://www.w3.org/2000/svg','feConvolveMatrix');el.setAttribute('order','3');el.setAttribute('divisor','1');el.setAttribute('edgeMode','duplicate');el.setAttribute('preserveAlpha','true');node.filter.append(el);node.convolve=el;}
      const k=sharpness/400;node.convolve.setAttribute('kernelMatrix',`0 ${-k} 0 ${-k} ${1+4*k} ${-k} 0 ${-k} 0`);
    }
    node.sharpness=sharpness;
  }
  return gammaId;
}
// Inherit the same variables in canonical rows, projected leaves and turn snapshots.
// No per-image listeners, bitmap copies, animation loop or network requests.
export function applyImageReaderDisplay(app, {relayout=true} = {}) {
  const reader = app?.els?.reader;
  if (!reader?.style) return;
  const active = readerControlType(app) === 'image';
  const p = active ? imageDisplayPrefs(app) : IMAGE_DISPLAY_DEFAULTS;
  const crop = imageCropInset(p);
  const prior = appliedImageDisplay.get(reader);
  const signature = JSON.stringify(p);
  if (prior?.signature === signature) return;
  const change = () => {
    app.clearComicInlineZoom?.();
    const filter = imageDisplayFilter(p,updateGamma(reader,p));
    if (prior?.filter !== filter) reader.style.setProperty('--reader-comic-filter',filter);
    if (prior?.crop !== crop) reader.style.setProperty('--reader-comic-crop',crop);
    if(reader.dataset){reader.dataset.comicFit=p.imageFit;reader.dataset.comicDirection=p.imageDirection;reader.dataset.comicAutoCrop=active&&p.imageAutoCrop?'1':'0';reader.dataset.comicSplit=active&&p.imageSplit?'1':'0';reader.dataset.comicInlineZoom=active&&p.imageInlineZoom?'1':'0';}
    appliedImageDisplay.set(reader,{signature,filter,crop,fit:p.imageFit,direction:p.imageDirection,autoCrop:p.imageAutoCrop,split:p.imageSplit});
    if(p.imageAutoCrop && !prior?.autoCrop)refreshComicAutoCrop(app);
  };
  // Crop changes can change the intrinsic height on object-view-box browsers.
  // Capture before the CSS write; do not invalidate for color-only changes.
  if (relayout && active && prior && (prior.crop !== crop || prior.fit !== p.imageFit || prior.direction !== p.imageDirection || prior.autoCrop !== p.imageAutoCrop || prior.split !== p.imageSplit) && app.reader?.applyImageCropLayout) app.reader.applyImageCropLayout(change);
  else change();
}
