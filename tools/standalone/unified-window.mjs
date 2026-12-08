// Card shelves have variable-height rows. Use bounded, bidirectional pages and
// the common shelf's measured DOM anchor, not the fixed-height file-tree model.
import {captureShelfScrollView,restoreShelfScrollView} from './scripts/rebuild/features/library-shelf-scroll-view.mjs';
import {getLibraryShelfNextLoadDistance,getLibraryShelfPreviousLoadDistance} from './scripts/rebuild/features/library-shelf-render-runtime.mjs';
import {renderUnifiedBatches} from './unified-filters.mjs';
import {button,labelAttr} from './source-ui.mjs';
export const UNIFIED_PAGE_SIZE=48, UNIFIED_WINDOW_PAGES=3;
const cardSelector='.standalone-unified-entry[data-unified-id]';
const cardIdentity=card=>JSON.stringify([card.dataset.unifiedKind,card.dataset.unifiedId]);
const anchorOptions={cardSelector,cardIdentity,preferAnchor:true};
export const captureUnifiedScroll=box=>box?captureShelfScrollView(box,[],anchorOptions):null;
export const restoreUnifiedScroll=(box,snapshot)=>restoreShelfScrollView(box,snapshot,anchorOptions);
export function preserveUnifiedScroll(box,change){
 const anchor=box?.scrollTop>0?captureShelfScrollView(box,[],anchorOptions):null;change();
 if(anchor)restoreShelfScrollView(box,anchor,anchorOptions);
}
export function planUnifiedWindow({start,end,total,pageSize=UNIFIED_PAGE_SIZE,maxPages=UNIFIED_WINDOW_PAGES},direction){
 if(!Number.isSafeInteger(total)||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||!Number.isSafeInteger(pageSize)||!Number.isSafeInteger(maxPages)||pageSize<1||maxPages<2||start<0||end<=start||end>total||start%pageSize||end!==total&&end%pageSize||end-start>pageSize*maxPages)return null;
 if(direction==='next'&&end<total){const nextEnd=Math.min(total,end+pageSize),nextStart=Math.max(start,Math.ceil((nextEnd-pageSize*maxPages)/pageSize)*pageSize);return {start:nextStart,end:nextEnd,offset:end,count:nextEnd-end,dropStart:nextStart-start,dropEnd:0};}
 if(direction==='previous'&&start>0){const nextStart=Math.max(0,start-pageSize),nextEnd=Math.min(end,nextStart+pageSize*maxPages);return {start:nextStart,end:nextEnd,offset:nextStart,count:start-nextStart,dropStart:0,dropEnd:end-nextEnd};}
 return null;
}
// Page eviction normally removes a complete grid. Release covers first, then
// detach that grid once instead of removing each mounted card individually.
// Unexpected/partial pages retain the conservative per-card path.
export function pruneUnifiedWindowCards(results,remove){
 const wanted=new Set(remove),parents=new Set(remove.map(card=>card.parentElement));
 let pages=0,cards=0;
 for(const page of parents){
  if(page?.parentElement===results&&page.dataset?.unifiedPageOffset!==undefined&&page.childElementCount&&[...page.children].every(card=>wanted.has(card))){
   for(const card of page.children)wanted.delete(card);page.remove();pages++;
  }
 }
 for(const card of wanted){card.remove();cards++;}
 for(const page of results.querySelectorAll('[data-unified-page-offset]'))if(!page.childElementCount)page.remove();
 return {pages,cards};
}
// Measure the selected branch, not later sibling folders, when results are inline.
export function unifiedWindowDistances(box,results){
 if(!results.closest('.standalone-tree-file-branch'))return {nextDistance:getLibraryShelfNextLoadDistance(box),previousDistance:getLibraryShelfPreviousLoadDistance(box)};
 const rect=results.getBoundingClientRect(),top=box.getBoundingClientRect().top+box.clientTop,bottom=top+box.clientHeight;
 if(rect.bottom<top||rect.top>bottom)return {nextDistance:Infinity,previousDistance:Infinity};
 return {nextDistance:Math.max(0,rect.bottom-bottom),previousDistance:Math.max(0,top-rect.top)};
}
// The only live DOM mutations are synchronous commits. Build an incoming page
// off-DOM, verify that it still belongs to the same query, and only then prune.
export function installUnifiedWindow({box,results,paging,status,total,offset,count,fetchPage,make,covers,current,onRange,onError=()=>{}}){
 let start=offset,end=offset+count,disposed=false,busy=false,frame=0,lastTop=box.scrollTop;
 const active=()=>!disposed&&current()&&box.isConnected;
 const previousNav=document.createElement('nav');previousNav.className='standalone-unified-previous';labelAttr(previousNav,'aria-label','이전');
 const previous=button('이전','Previous',()=>void move('previous',true));previous.dataset.unifiedPage='previous';previousNav.append(previous);results.prepend(previousNav);
 const next=button('다음','Next',()=>void move('next',true));next.dataset.unifiedPage='next';paging.replaceChildren(next);
 const cards=()=>[...results.querySelectorAll(cardSelector)];
 // Separate page grids prevent a prepend/prune from moving a retained card to
 // another row when the responsive column count does not divide 48.
 const makePage=(items,at)=>{const page=document.createElement('div');page.className='standalone-unified-window-page';if(results.dataset.unifiedView!=='files')page.classList.add('library-shelf-grid');page.dataset.unifiedPageOffset=String(at);page.setAttribute('role','presentation');page.append(...items);return page;};
 const initial=cards();results.dataset.unifiedWindow=`${start}:${end}`;
 for(let i=0;i<initial.length;i+=UNIFIED_PAGE_SIZE)results.append(makePage(initial.slice(i,i+UNIFIED_PAGE_SIZE),start+i));
 const setPosition=(card,i)=>{card.setAttribute('aria-posinset',String(i+1));card.setAttribute('aria-setsize',String(total));};
 cards().forEach((card,i)=>setPosition(card,start+i));
 function chrome(){previousNav.hidden=start===0;paging.hidden=end>=total;previous.disabled=next.disabled=busy;results.dataset.unifiedWindow=`${start}:${end}`;onRange(start,end);}
 async function move(direction,manual=false){
  if(!active()||busy||document.hidden)return false;
  const plan=planUnifiedWindow({start,end,total},direction);if(!plan)return false;
  busy=true;previous.disabled=next.disabled=true;const incoming=[];
  try{
   const page=fetchPage(plan.offset);if(page.offset!==plan.offset||page.total!==total||page.rows.length!==plan.count)throw Error('Unified page changed');
   const completed=await renderUnifiedBatches(page.rows,{current:active,make,append:batch=>incoming.push(...batch)});
   if(!completed||!active())return false;
   const old=cards();if(old.length!==end-start)throw Error('Unified window changed');
   const remove=plan.dropStart?old.slice(0,plan.dropStart):plan.dropEnd?old.slice(-plan.dropEnd):[];
   const anchor=captureShelfScrollView(box,remove.map(cardIdentity),anchorOptions);
   const focused=document.activeElement,evictFocus=remove.some(card=>card.contains(focused));
   covers.remove(remove);pruneUnifiedWindowCards(results,remove);
   incoming.forEach((card,i)=>setPosition(card,plan.offset+i));
   const newPage=makePage(incoming,plan.offset);
   if(direction==='previous')previousNav.after(newPage);else results.append(newPage);
   start=plan.start;end=plan.end;chrome();
   if(!document.hidden)covers.append(incoming);
   if(manual){const first=incoming[0];const target=first?.querySelector('[data-unified-open]')||first;target?.focus({preventScroll:true});first?.scrollIntoView({block:'start',inline:'nearest'});}
   else{if(evictFocus)status.focus({preventScroll:true});restoreShelfScrollView(box,anchor,anchorOptions);}
   lastTop=box.scrollTop;return true;
  }catch(error){if(active())onError(error);return false;}finally{busy=false;if(active()){previous.disabled=next.disabled=false;lastTop=box.scrollTop;}}
 }
 function scroll(){if(frame||!active()||document.hidden)return;frame=requestAnimationFrame(()=>{frame=0;if(!active()||document.hidden)return;const top=box.scrollTop,delta=top-lastTop;lastTop=top;if(busy||Math.abs(delta)<1)return;const threshold=Math.max(240,box.clientHeight*.6);const {nextDistance,previousDistance}=unifiedWindowDistances(box,results);
 if(delta>0&&nextDistance<=threshold)void move('next');else if(delta<0&&previousDistance<=threshold)void move('previous');});}
 box.addEventListener('scroll',scroll,{passive:true});chrome();
 return {move,syncScroll(){lastTop=box.scrollTop;},dispose(){disposed=true;box.removeEventListener('scroll',scroll);if(frame)cancelAnimationFrame(frame);frame=0;delete results.dataset.unifiedWindow;previousNav.remove();},get range(){return {start,end,total};}};
}
