// Read-only measured leaf layout for a committed TXT chunk. No manifest,
// persistent progress, or fabricated final content identity is introduced.
import {applyReaderTypography} from './scripts/rebuild/features/reader/control-prefs.mjs';
import {resolveReaderPageBoundary} from './scripts/rebuild/features/reader/paged-page-geometry.mjs';

function boundaries(text,start,end){
 const out=[start];for(let i=start;i<end;){const cp=text.codePointAt(i);i+=cp>0xffff?2:1;out.push(Math.min(i,end));}return out;
}
export function validTextBoundary(text,at){return Number.isSafeInteger(at)&&at>=0&&at<=text.length&&!(at>0&&at<text.length&&/[\uD800-\uDBFF]/.test(text[at-1])&&/[\uDC00-\uDFFF]/.test(text[at]));}
// Fit actual wrapped text against a leaf, never estimate by character count.
// Binary search code-point boundaries; verify the returned slice fits.
export function fitTextLeaf(text,start,end,fits,backward=false){
 if(!validTextBoundary(text,start)||!validTextBoundary(text,end)||end<=start)return null;
 const points=boundaries(text,start,end);let lo=1,hi=points.length-1,best=0;
 const slice=n=>backward?text.slice(points[points.length-1-n],end):text.slice(start,points[n]);
 while(lo<=hi){const mid=(lo+hi)>>1;if(fits(slice(mid))){best=mid;lo=mid+1;}else hi=mid-1;}
 if(!best||!fits(slice(best)))return null;
 return backward?{start:points[points.length-1-best],end}:{start,end:points[best]};
}
export function measureTextSpread(text,start,count,fits,limit=text.length,fitLeaf=null){
 if(![1,2].includes(count)||!validTextBoundary(text,start)||!validTextBoundary(text,limit)||start>=limit)return null;
 const leaves=[];let at=start;
 for(let i=0;i<count&&at<limit;i++){const leaf=fitLeaf?fitLeaf(text,at,limit,i):fitTextLeaf(text,at,limit,s=>fits(s,i));if(!leaf||leaf.start!==at||!validTextBoundary(text,leaf.end)||leaf.end<=at||leaf.end>limit)return null;leaves.push(leaf);at=leaf.end;}
 return {start,end:at,leaves};
}
export function previousTextSpread(text,end,count,fits){
 if(![1,2].includes(count)||!validTextBoundary(text,end)||end<=0)return null;
 const result=[];let at=end;for(let i=count-1;i>=0&&at>0;i--){const leaf=fitTextLeaf(text,0,at,s=>fits(s,i),true);if(!leaf)return null;result.unshift(leaf);at=leaf.start;}
 // A partial spread at the beginning is displayed on the left, not the right.
 if(!result.every((leaf,i)=>fits(text.slice(leaf.start,leaf.end),i)))return null;
 return {start:at,end,leaves:result};
}
export function previousTextStart(text,end,count,fits){return previousTextSpread(text,end,count,fits)?.start??null;}

export function createProvisionalLayout(doc,getPrefs){
 const viewport=doc.createElement('div');viewport.className='standalone-provisional-pages';viewport.hidden=true;viewport.tabIndex=0;viewport.dataset.userContent='';
 const leaves=[0,1].map(()=>{const el=doc.createElement('div');el.className='standalone-provisional-leaf';el.dataset.userContent='';viewport.append(el);return el;});
 const measure=doc.createElement('div');measure.className='standalone-provisional-leaf standalone-provisional-measure';measure.setAttribute('aria-hidden','true');measure.dataset.userContent='';viewport.append(measure);
 let count=1,current=null;
 function style(){
  const prefs=getPrefs()||{};for(const content of [...leaves,measure])applyReaderTypography({els:{content},state:{prefs}},{loadFont:false});
  const color=typeof prefs.readerText==='string'?prefs.readerText:'';const bg=typeof prefs.readerBg==='string'?prefs.readerBg:'';
  for(const el of leaves){el.style.color=color;el.style.backgroundColor=bg;}
 }
 function fits(text,i){
  const leaf=leaves[i],rect=leaf.getBoundingClientRect();if(rect.width<16||rect.height<16)return false;
  measure.style.width=`${rect.width}px`;measure.style.height=`${rect.height}px`;measure.textContent=text;
  return measure.scrollHeight<=measure.clientHeight&&measure.scrollWidth<=measure.clientWidth;
 }
 // Share the canonical line-edge calculation, measuring the intact suffix
 // instead of re-wrapping each binary-search candidate. Never consume part of
 // a line that the canonical geometry puts on the following leaf.
 function canonicalForwardLeaf(text,start,end,i){
  const suffix=text.slice(start,end);
  if(fits(suffix,i))return {start,end};
  const rect=measure.getBoundingClientRect(),css=doc.defaultView.getComputedStyle(measure);
  const top=rect.top+measure.clientTop+(parseFloat(css.paddingTop)||0),height=measure.clientHeight-(parseFloat(css.paddingTop)||0)-(parseFloat(css.paddingBottom)||0);
  if(height<1)return null;
  const points=boundaries(suffix,0,suffix.length);
  let cap=height;
  for(let attempt=0;attempt<3;attempt++){
   // fits() may have replaced the measuring node; use fresh source geometry.
   measure.textContent=suffix;const node=measure.firstChild;
   if(node?.nodeType!==3||node.data!==suffix)return null;
   const range=doc.createRange();range.selectNodeContents(node);
   const boxes=Array.from(range.getClientRects()).filter(r=>r.height>0).map(r=>({top:r.top-top,bottom:r.bottom-top}));
   if(!boxes.length)return null;
   const edge=resolveReaderPageBoundary(boxes,cap);
   cap=Math.min(cap,cap-edge.clip,edge.next);
   // Search code-point boundaries in the original, unbroken layout.
   let lo=1,hi=points.length-1,best=0;range.setStart(node,0);
   while(lo<=hi){const mid=(lo+hi)>>1;range.setEnd(node,points[mid]);const r=range.getBoundingClientRect();if(r.bottom-top<=cap+0.5){best=mid;lo=mid+1;}else hi=mid-1;}
   if(!best)return null;
   const at=points[best];
   if(fits(suffix.slice(0,at),i))return {start,end:start+at};
   // A trailing newline or line-box rounding can add an empty line in the
   // actual leaf. Back off by one complete measured line, not a guessed glyph.
   cap-=Math.max(1,parseFloat(css.lineHeight)||parseFloat(css.fontSize)||16);
   if(cap<=0)return null;
  }
  return null;
 }

 function setup(n){count=n;viewport.dataset.pages=String(n);leaves[1].hidden=n!==2;style();
  // HTML details uses a UA content wrapper; flex sizing of its descendants
  // is not portable. Derive the real remaining viewport height instead.
  const panel=viewport.closest('.standalone-text-scan');if(panel){const rect=panel.getBoundingClientRect(),css=doc.defaultView.getComputedStyle(panel);
   viewport.style.height=`${Math.max(0,Math.floor(rect.bottom-viewport.getBoundingClientRect().top-(parseFloat(css.paddingBottom)||0)-(parseFloat(css.borderBottomWidth)||0)))}px`;
  }
 }
 function paint(page,spread){if(!spread)return null;
  for(let i=0;i<2;i++){const leaf=spread.leaves[i];leaves[i].textContent=leaf?page.text.slice(leaf.start,leaf.end):'';}
  // Measure actual painted leaves as well as the isolated sizing surface.
  if(leaves.some(el=>!el.hidden&&(el.scrollHeight>el.clientHeight||el.scrollWidth>el.clientWidth)))return null;
  current={chunk:page.chunk,...spread};viewport.dataset.pageStart=String(spread.start);viewport.dataset.pageEnd=String(spread.end);viewport.dataset.chunk=String(page.chunk);return current;
 }
 function show(page,n,start=0,limit=page.text.length){
  if(![1,2].includes(n))return null;viewport.hidden=false;setup(n);
  try{return paint(page,measureTextSpread(page.text,start,n,fits,limit,canonicalForwardLeaf));}finally{measure.textContent='';}
 }
 function previous(page,n,end){if(![1,2].includes(n))return null;viewport.hidden=false;setup(n);try{return paint(page,previousTextSpread(page.text,end,n,fits));}finally{measure.textContent='';}}
 function hide(){viewport.hidden=true;viewport.style.height='';current=null;delete viewport.dataset.pageStart;delete viewport.dataset.pageEnd;delete viewport.dataset.chunk;for(const leaf of [...leaves,measure])leaf.textContent='';}
 return {viewport,show,previous,hide,get current(){return current;},get count(){return count;}};
}
