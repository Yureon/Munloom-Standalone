import {renderVirtualRow} from './virtual-row-renderer.mjs';
import {buildChapterViewRows} from './chapter-view.mjs';
import {decorateRowsWithGlobalBlocks} from './coordinates.mjs';
import {rebuildVirtualRowIndexes} from './virtual-row-index-utils.mjs';
import {capturePageContentCursor,comparePageContentCursor,resolvePageContentCursorScrollTop} from './paged-content-cursor.mjs';
import {createChapterSpreadIndex,measureChapterSpread} from './chapter-spread-index.mjs';
import {chapterEdgeCoverage,stampPageBoundary,CHAPTER_SCAN_MAX_CHUNKS,CHAPTER_SCAN_MAX_CHARS} from './chapter-pagination-budget.mjs';

export const CHAPTER_INDEPENDENT_SCAN_PASS='chapter-independent-scan-v1222-same-version';
// Bound both resident source and explicit-intent total work. No background
// traversal, no timers except yielding/cancel deadline of an explicit scan.
export const CHAPTER_INDEPENDENT_LIMITS=Object.freeze({chunks:256,chars:8_000_000,pages:8192,rows:2048,ms:90000});
const same=(a,b)=>!!a&&!!b&&a.rowId===b.rowId&&comparePageContentCursor(a,b)===0;
const close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=0.6;
const geometryProps=['font-family','font-size','font-weight','font-style','font-stretch','line-height','letter-spacing','word-spacing','text-indent','white-space','word-break','overflow-wrap','text-align','direction','writing-mode','font-kerning','font-feature-settings','font-variation-settings','text-transform','text-rendering','tab-size'];
const layoutProps=['box-sizing','width','max-width','min-width','padding-top','padding-bottom','padding-left','padding-right','margin-top','margin-bottom','margin-left','margin-right','border-top-width','border-bottom-width','border-left-width','border-right-width'];
function copyProperties(win,source,target,props){const style=win.getComputedStyle(source);for(const prop of props)target.style.setProperty(prop,style.getPropertyValue(prop),'important');for(let i=0;i<style.length;i++){const k=style[i];if(k.startsWith('--'))target.style.setProperty(k,style.getPropertyValue(k));}}
function set(el,values){for(const [k,v] of Object.entries(values))el.style.setProperty(k,v,'important');}
// Copy same-origin, active CSS rules into a shadow root, not the live reader.
// Imports must be readable; reject a missing/unsupported sheet rather than
// guess the geometry. Ignore font-face/keyframe rules: the existing document
// already owns the font and the probe never animates. No CSS URL is evaluated
// by a new <link> or by an image src in the probe.
function sheetText(doc){
 const visited=new Set();
 function rules(sheet,depth=0){
  if(!sheet||depth>8||visited.has(sheet))throw Error('measurement stylesheet unavailable');
  if(sheet.disabled)return '';
  visited.add(sheet);let text='';
  try{
   for(const rule of sheet.cssRules){
    if(rule.type===3){const child=rules(rule.styleSheet,depth+1),media=rule.media?.mediaText;if(rule.layerName!=null||rule.supportsText)throw Error('conditional stylesheet import');text+=media&&media!=='all'?`@media ${media}{${child}}`:child;}
    else if(rule.type===5||rule.type===7||rule.type===10||rule.type===11)continue;
    else text+=rule.cssText+'\n';
   }
   const media=sheet.media?.mediaText;return media&&media!=='all'?`@media ${media}{${text}}`:text;
  }finally{visited.delete(sheet);}
 }
 return [...doc.styleSheets,...(doc.adoptedStyleSheets||[])].filter(s=>!/^https:\/\/fonts\.googleapis\.com\/css(?:2)?(?:[?]|$)/i.test(s.href||'')).map(s=>rules(s)).join('\n');
}
const measurementStyleCache=new WeakMap();
function measurementStyle(doc,win){
 const text=sheetText(doc),cached=measurementStyleCache.get(doc);
 if(cached?.text===text)return cached.style;
 const style=new win.CSSStyleSheet();style.replaceSync(text);
 measurementStyleCache.set(doc,{text,style});return style;
}
function witnessGeometry(win,original,copy){
 const a=original.getBoundingClientRect(),b=copy.getBoundingClientRect();
 if(!close(a.width,b.width)||!close(a.height,b.height))return false;
 const aStyle=win.getComputedStyle(original),bStyle=win.getComputedStyle(copy);
 for(const p of ['margin-top','margin-bottom','padding-top','padding-bottom'])if(aStyle.getPropertyValue(p)!==bStyle.getPropertyValue(p))return false;
 const ta=original.querySelector('.reader-block-text'),tb=copy.querySelector('.reader-block-text');
 if(!ta||!tb)return !ta&&!tb;
 if(ta.textContent!==tb.textContent)return false;
 const styleA=win.getComputedStyle(ta),styleB=win.getComputedStyle(tb);
 if(geometryProps.some(p=>styleA.getPropertyValue(p)!==styleB.getPropertyValue(p)))return false;
 const range=original.ownerDocument.createRange();
 const boxes=node=>{const base=node.getBoundingClientRect();range.selectNodeContents(node);return Array.from(range.getClientRects(),r=>[r.top-base.top,r.left-base.left,r.width,r.height]);};
 const ax=boxes(ta),bx=boxes(tb);return ax.length===bx.length&&ax.every((r,i)=>r.every((n,k)=>close(n,bx[i][k])));
}
export function measurementPlainRowKey(row){
 return JSON.stringify([row.type,row.id,row.chunk,row.title,row.text,row.chapterBody,row.chapterStart,row.blockIndex,row.globalBlockIndex,row.globalBlockEstimated,row.fileCharStart,row.fileCharEnd,row.chapterFileCharStart,row.start]);
}
export function createChapterMeasurementWindow(app,{insetTop=0,insetBottom=0,pages=2}={}){
 const liveReader=app.els.reader,liveContent=app.els.content,doc=liveReader.ownerDocument,win=doc.defaultView;
 if(!win.CSSStyleSheet||!doc.body||doc.hidden||doc.fonts?.status==='loading'||!liveReader.clientHeight||!liveReader.clientWidth)return null;
 const host=doc.createElement('div');host.setAttribute('data-reader-measurement-host','');host.setAttribute('aria-hidden','true');host.setAttribute('inert','');host.setAttribute('data-i18n-skip','');
 set(host,{position:'fixed',left:'0px',top:'0px',width:`${liveReader.clientWidth}px`,height:`${liveReader.clientHeight}px`,visibility:'visible',opacity:'0','pointer-events':'none','z-index':'-2147483647',contain:'strict',overflow:'hidden'});
 try{
  const shadow=host.attachShadow({mode:'closed'});shadow.adoptedStyleSheets=[measurementStyle(doc,win)];
  // Mirror ancestry for body/profile/fullscreen selectors, but do not copy
  // live siblings, interactive elements, or source images. IDs are scoped to
  // the shadow tree and cannot collide with getElementById in the real app.
  let parent=shadow;const ancestry=[];
  for(let p=liveReader.parentElement;p;p=p.parentElement)ancestry.unshift(p);
  for(const original of ancestry){const copy=original.cloneNode(false);copy.removeAttribute('hidden');set(copy,{display:'contents',visibility:'visible',position:'static',transform:'none'});parent.append(copy);parent=copy;}
  const reader=liveReader.cloneNode(false),content=liveContent.cloneNode(false);
  copyProperties(win,liveReader,reader,geometryProps);copyProperties(win,liveContent,content,[...geometryProps,...layoutProps]);
  set(reader,{display:'block',position:'relative',margin:'0',width:`${liveReader.getBoundingClientRect().width}px`,height:`${liveReader.getBoundingClientRect().height}px`,'box-sizing':'border-box',overflow:'hidden','overflow-anchor':'none','scroll-behavior':'auto','scroll-snap-type':'none',visibility:'visible',transform:'none',filter:'none'});
  set(content,{display:'block',height:'auto','min-height':'0','clip-path':'none',visibility:'visible'});
  // The probe owns its scroll extent. Do not depend on an adopted sheet
  // resolving the live reader class or custom properties in a shadow tree.
  // The empty tail must reserve a full viewport, but never enter #content
  // or the source-row geometry used for canonical page boundaries.
  reader.style.setProperty('--reader-page-height',`${liveReader.clientHeight}px`);reader.style.setProperty('--reader-page-inset-top',`${insetTop}px`);
  const tail=doc.createElement('div');tail.className='reader-page-tail';tail.setAttribute('aria-hidden','true');
  const tailHeight=`${liveReader.clientHeight}px`;
  set(tail,{display:'block',position:'static',width:'1px',height:tailHeight,'min-height':tailHeight,'max-height':tailHeight,margin:'0',padding:'0',border:'0','box-sizing':'border-box',flex:'none',contain:'none','overflow-anchor':'none','pointer-events':'none'});
  reader.append(content,tail);parent.append(reader);doc.body.append(host);
  const loaded=new Map(),probeApp={state:{...app.state,loadedChunks:loaded},els:{reader,content}};
  let v={rows:[],rowIndexById:new Map()},disposed=false,mountedRows=new Map(),placement=null;
  const dispose=()=>{disposed=true;loaded.clear();mountedRows.clear();content.replaceChildren();host.remove();};
  const render=()=>{
   if(disposed)throw Error('measurement disposed');
   const rows=decorateRowsWithGlobalBlocks(probeApp,[...loaded.values()].sort((a,b)=>a.chunk-b.chunk).flatMap(entry=>buildChapterViewRows(probeApp.state.current,entry,{measurementOnly:true})));
   if(rows.some(r=>r.illustrations?.some(x=>!Number.isSafeInteger(x.width)||!Number.isSafeInteger(x.height)||x.width<1||x.height<1||x.width>32768||x.height>32768||x.width*x.height>80_000_000)))throw Error('image dimensions unavailable');
   if(rows.length>CHAPTER_INDEPENDENT_LIMITS.rows||rows.some(r=>r.type==='body'&&r.globalBlockEstimated!==false&&!Number.isSafeInteger(r.chapterFileCharStart)))throw Error('measurement row budget or coordinates');
   v={rows};rebuildVirtualRowIndexes(v);
   // Reuse only plain unannotated rows with exact render inputs. Image
   // dimensions can be learned during a scan, so always rebuild image rows.
   const next=new Map(),allowReuse=!probeApp.state.bookmarks?.length&&!probeApp.state.search?.highlights;
   const nodes=rows.map(row=>{
    const key=allowReuse&&!row.illustrations?.length?measurementPlainRowKey(row):null;
    const old=mountedRows.get(row.id);
    const node=key!==null&&old?.key===key?old.node:renderVirtualRow(probeApp,row,{measurementOnly:true,sourceApp:app});
    next.set(row.id,{key,node});return node;
   });
   // Keep already-correct siblings attached: only insert/move changed rows.
   let cursor=content.firstChild;
   for(const node of nodes){if(node===cursor)cursor=cursor.nextSibling;else content.insertBefore(node,cursor);}
   while(cursor){const nextSibling=cursor.nextSibling;cursor.remove();cursor=nextSibling;}
   mountedRows=next;
  };
  // Independent geometry is admitted only if a real mounted source witness
  // can be reproduced with the current CSS/fonts and width. No source/scroll
  // change is made in the live window, including on rejection.
  const mounted=[...liveContent.querySelectorAll('.reader-vrow-body[data-virtual-id]')].filter(n=>n.getBoundingClientRect().height>0);
  const byId=app.state.readerVirtual?.rowIndexById,liveRows=app.state.readerVirtual?.rows;
  const witnesses=mounted.slice(0,3).map(n=>[n,liveRows?.[byId?.get(n.dataset.virtualId)]]).filter(([,r])=>r?.type==='body');
  if(!witnesses.length||reader.clientWidth!==liveReader.clientWidth||reader.clientHeight!==liveReader.clientHeight||content.clientWidth!==liveContent.clientWidth){dispose();return null;}
  for(const [node,row] of witnesses){const copy=renderVirtualRow(app,row,{measurementOnly:true,sourceApp:app});content.append(copy);if(!witnessGeometry(win,node,copy)){dispose();return null;}copy.remove();}
  return {loaded,reader,content,render,dispose,get state(){return v;},get placement(){return placement;},place(cursor){
   const top=cursor?resolvePageContentCursorScrollTop(content,reader,cursor,insetTop):0;
   placement=null;
   if(!Number.isFinite(top))return null;
   reader.scrollTop=Math.max(0,top);
   const maxTop=Math.max(0,reader.scrollHeight-reader.clientHeight);
   placement={requestedTop:top,maxTop,clamped:top>maxTop+1,tailHeight:tail.getBoundingClientRect().height,tailDisplay:win.getComputedStyle(tail).display,contentHeight:content.getBoundingClientRect().height};
   let observed=capturePageContentCursor(content,reader,insetTop);
   if(!cursor||same(observed,cursor))return observed;
   // Native engines can quantize fractional scroll positions differently.
   // Try only a bounded pixel neighbourhood, and accept ONLY an exact
   // source identity (row, UTF-16 coordinate, phase and image order).
   // Never move the live reader or relax the source-boundary gate.
   const tried=new Set([reader.scrollTop]);
   for(const delta of [-0.5,0.5,-1,1]){
    reader.scrollTop=Math.max(0,top+delta);
    if(tried.has(reader.scrollTop))continue;
    tried.add(reader.scrollTop);
    observed=capturePageContentCursor(content,reader,insetTop);
    if(same(observed,cursor))return observed;
   }
   reader.scrollTop=Math.max(0,top);
   return capturePageContentCursor(content,reader,insetTop);
  },sample(scope){return measureChapterSpread(content,reader,{insetTop,insetBottom,first:scope.first,last:scope.last,loadedChunks:loaded,pages});}};
 }catch{host.remove();return null;}
}
// Adapter owns the payload acquisition (cache or API). The measurement job
// reads one chunk at a time, checks identity after every await, and publishes
// no partial index. No scrollTop, loadedChunks, reader progress or live DOM
// changes during the scan. A failed admission simply keeps the old fallback.
export async function scanIndependentChapter(app,scope,{read,valid=()=>true,insetTop=0,insetBottom=0,signal,pages=2,checkpoint=null,target=null,onProgress,limits=CHAPTER_INDEPENDENT_LIMITS}={}){
 const stats={pass:CHAPTER_INDEPENDENT_SCAN_PASS,status:'unavailable',chunks:0,chars:0,pages:0,peakChunks:0,peakChars:0,readRetries:0,clampRecoveries:0};
 const reject=reason=>({index:null,stats:{...stats,status:reason}});
 if(!scope?.hash||typeof read!=='function'||!valid()||signal?.aborted||(!checkpoint&&scope.last-scope.first+1>limits.chunks)||![1,2].includes(pages))return reject('admission rejected');
 if(checkpoint&&(!target||!Number.isSafeInteger(checkpoint.cursor?.sourceChunk)||checkpoint.cursor.sourceChunk<scope.first||checkpoint.cursor.sourceChunk>scope.last||comparePageContentCursor(checkpoint.cursor,target)!==-1))return reject('checkpoint rejected');
 const window=createChapterMeasurementWindow(app,{insetTop,insetBottom,pages});if(!window)return reject('geometry witness unavailable');
 const index=createChapterSpreadIndex();index.ensure(scope);
 const started=performance.now(),alive=()=>valid()&&!signal?.aborted&&!app.els.reader.ownerDocument.hidden&&app.els.reader.ownerDocument.fonts?.status!=='loading'&&performance.now()-started<limits.ms;
 let next=checkpoint?Math.max(scope.first,checkpoint.cursor.sourceChunk-1):scope.first,cursor=checkpoint?.cursor||null,dirty=true,residentChars=0,lastYield=started;
 async function append(){
  if(!alive()||next>scope.last||stats.chunks>=limits.chunks||window.loaded.size>=CHAPTER_SCAN_MAX_CHUNKS)return false;
  const chunk=next,meta=app.state.readerCoordinates?.manifestByChunk?.get(chunk);
  if(!meta?.exact||!Number.isSafeInteger(meta.charStart)||!Number.isSafeInteger(meta.charEnd)||meta.charEnd<meta.charStart||residentChars+meta.charEnd-meta.charStart>CHAPTER_SCAN_MAX_CHARS)return false;
  // A transient missing response must not discard an otherwise exact scan.
  // Retry only missing/temporary transport failures, never a mismatched
  // content hash or coordinates, and cap the entire scan's retry budget.
  let entry;
  for(;;){
   try{entry=await read(chunk,{signal});}catch(error){
    const status=Number(error?.status||error?.statusCode||0);
    if(error?.name==='AbortError'||!alive()||!(error instanceof TypeError||[408,429,502,503,504].includes(status)))throw error;
   }
   if(entry||!alive()||stats.readRetries>=2)break;
   stats.readRetries++;
  }
  if(!alive()||!entry||entry.chunk!==chunk||entry.contentHash!==scope.hash||entry.totalChunks!==scope.current.totalChunks||entry.fileCharStart!==meta.charStart||typeof entry.content!=='string'||entry.content.length!==meta.charEnd-meta.charStart)return false;
  const n=entry.content.length;if(n>CHAPTER_SCAN_MAX_CHARS||residentChars+n>CHAPTER_SCAN_MAX_CHARS||stats.chars+n>limits.chars)return false;
  window.loaded.set(chunk,entry);residentChars+=n;next++;stats.chunks++;stats.chars+=n;stats.peakChunks=Math.max(stats.peakChunks,window.loaded.size);stats.peakChars=Math.max(stats.peakChars,residentChars);dirty=true;onProgress?.({chunks:stats.chunks,totalChunks:scope.last-scope.first+1});return true;
 }
 try{
  if(!await append())return reject('origin load rejected');
  while(checkpoint&&next<=checkpoint.cursor.sourceChunk){if(!await append())return reject('checkpoint source unavailable');}
  while(alive()&&stats.pages<limits.pages){
   if(dirty){window.render();dirty=false;}
   const observed=window.place(cursor);
   if(!cursor){const first=window.state.rows.find(r=>r.type==='body');cursor=stampPageBoundary(scope,window.state,observed);if(!cursor||cursor.rowId!==first?.id||cursor.sourceChunk!==scope.first||!index.seed(cursor))return reject('origin unresolved');}
   else if(!same(observed,cursor)){
    // If a verified source cursor cannot be reached only because the
    // native scroll extent is too short, extend the bounded source window
    // and retry the same cursor. No index edge is invented or relaxed.
    const placement=window.placement;
    if(placement?.clamped&&next<=scope.last&&await append()){stats.clampRecoveries++;continue;}
    stats.cursorFailure={expected:cursor,observed:observed||null,scrollTop:window.reader.scrollTop,scrollHeight:window.reader.scrollHeight,clientHeight:window.reader.clientHeight,insetTop,placement};
    return reject('measurement cursor unresolved');
   }
   const {start,plan,terminal}=window.sample(scope);
   if(!same(start,cursor))return reject('measurement start changed');
   if(terminal&&!target){const last=window.state.rows.findLast(r=>r.type==='body');if(last&&Number(last.chunk)===scope.last&&chapterEdgeCoverage(scope,window.state,window.loaded,cursor,{rowId:last.id,fileChar:last.fileCharEnd})==='verified'&&index.finish(cursor)){stats.status='complete';return {index,stats,entries:[...window.loaded.values()].filter(e=>e.chunk>=cursor.sourceChunk)};}return reject('terminal coverage unresolved');}
   // At the end of a partial window the geometry can invent an apparent
   // boundary. Fetch more lookahead before accepting any edge near its tail.
   const tailRow=window.content.lastElementChild,tailRect=tailRow?.getBoundingClientRect();
   const edge=window.reader.getBoundingClientRect().top+(plan?.nextTop-window.reader.scrollTop)+insetTop;
   const enough=next>scope.last||plan?.ok&&tailRect?.bottom>edge+1&&!(plan.end?.rowId===tailRow.dataset.virtualId&&plan.end?.kind==='row-end');
   const end=plan?.ok&&stampPageBoundary(scope,window.state,plan.end);
   if(!enough||!end||!same(plan.start,cursor)||chapterEdgeCoverage(scope,window.state,window.loaded,cursor,end)!=='verified'){
    if(!await append())return reject('lookahead or edge unresolved');continue;
   }
   if(target){
    if(same(end,target)){stats.status='checkpoint replay complete';return {index:null,stats,previous:cursor};}
    if(comparePageContentCursor(end,target)!==-1)return reject('checkpoint target not on forward boundary');
   }else if(!index.record(cursor,end))return reject('index rejected');
   cursor=end;stats.pages++;
   // Keep the cursor's chunk and at most one preceding chunk (for the real
   // preceding paragraph margin / heading). Remove old payloads and DOM.
   for(const [chunk,entry] of window.loaded){if(chunk>=cursor.sourceChunk-1)break;window.loaded.delete(chunk);residentChars-=entry.content.length;dirty=true;}
   if(stats.pages%24===0||performance.now()-lastYield>=24){await new Promise(resolve=>setTimeout(resolve,0));lastYield=performance.now();}
  }
  return reject(alive()?'page budget':'cancelled or deadline');
 }catch(error){return reject(String(error?.message||error));}finally{window.dispose();}
}
