// Executed by the static browser harness; fixture does not write catalog data.
async function stage64WindowFixture({installUnifiedWindow,renderUnifiedCard,preserveUnifiedScroll}){
 const ensure=(value,message)=>{if(!value)throw Error('Stage64: '+message);};
 const host=document.createElement('section');host.className='standalone-main-shelf';host.style.cssText='position:fixed;z-index:99999;inset:0;height:100%;max-height:100%;overflow:auto;scroll-behavior:auto;overflow-anchor:none;background:var(--bg,#fff);display:block;';
 const results=document.createElement('div');results.className='standalone-unified-results library-shelf-grid';const status=document.createElement('p');status.tabIndex=-1;const paging=document.createElement('nav');paging.className='standalone-unified-paging';host.append(status,results,paging);document.body.append(host);
 const prior=document.activeElement,rows=Array.from({length:251},(_,i)=>({kind:i%2?'opfs':'linked',id:'row-'+i,title:'Book '+i,author:'Author',tags:['test'],at:i%3?1700000000000:0}));let current=true,peak=0,removed=0,windowed;
 const make=row=>renderUnifiedCard(row,{source:row.kind,read:()=>{},favorite:()=>{},menu:()=>{},progress:0});
 const cards=()=>[...results.querySelectorAll('[data-unified-id]')];const rect=el=>el.getBoundingClientRect().top-host.getBoundingClientRect().top;
 const covers={append:()=>{},remove:list=>{removed+=list.length;}};
 const twoFrames=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 try{
  results.append(...rows.slice(0,48).map(make));windowed=installUnifiedWindow({box:host,results,paging,status,total:rows.length,offset:0,count:48,fetchPage:offset=>({offset,total:rows.length,rows:rows.slice(offset,offset+48)}),make,covers,current:()=>current,onRange:(start,end)=>{status.textContent=`${start}:${end}`;peak=Math.max(peak,cards().length);},onError:error=>{throw error;}});
  ensure(cards().length===48,'initial limit');
  const cardStyle=getComputedStyle(cards()[0].querySelector('.library-shelf-card'));ensure(cardStyle.contentVisibility==='visible','bounded cards must use exact layout');ensure(cardStyle.containIntrinsicSize==='none','no estimated card height');ensure(await windowed.move('next'),'next page');ensure(await windowed.move('next'),'second next');ensure(cards().length===144,'three-page cap');
  // Place a retained card at the top before eviction. Its exact Y must survive
  // removal of the first page, including variable-height card footers.
  const evicted=results.querySelector('[data-unified-page-offset="0"]'),evictedCards=[...evicted.children];const anchor=cards()[100];host.scrollTop+=rect(anchor)-8;await twoFrames();const before=rect(anchor);ensure(await windowed.move('next'),'evict first page');await twoFrames();const delta=Math.abs(rect(anchor)-before);ensure(delta<=3,'forward anchor delta '+delta);ensure(cards().length===144&&cards()[0].dataset.unifiedId==='row-48','bounded forward');ensure(!evicted.isConnected&&evicted.childElementCount===48&&evictedCards.every(card=>!card.isConnected&&card.parentElement===evicted),'whole-page detach');
  // A retained card in the next window stays at the same location on prepend.
  const backAnchor=cards()[24];host.scrollTop+=rect(backAnchor)-8;await twoFrames();const backBefore=rect(backAnchor);ensure(await windowed.move('previous'),'prepend');await twoFrames();const backDelta=Math.abs(rect(backAnchor)-backBefore);ensure(backDelta<=3,'reverse anchor delta '+backDelta);ensure(cards()[0].dataset.unifiedId==='row-0','reverse recovered');
  // Scroll input, not a synthetic direct call, triggers the next window.
  // Start from a measured non-edge position after the prior programmatic
  // restoration has settled. WebKit can deliver scroll events after the
  // animation frame that initiated the change. Require an actual position
  // change, then wait for the real scroll listener (no manual move fallback).
  const geometry=()=>({top:host.scrollTop,height:host.clientHeight,scrollHeight:host.scrollHeight,range:windowed.range,hidden:document.hidden});
  const waitUntil=async(predicate,message)=>{const until=performance.now()+6000;while(!predicate()&&performance.now()<until)await new Promise(resolve=>setTimeout(resolve,25));ensure(predicate(),message+' '+JSON.stringify(geometry()));};
  const middle=Math.floor((host.scrollHeight-host.clientHeight)/2);
  host.scrollTop=middle;await waitUntil(()=>Math.abs(host.scrollTop-middle)<=2,'middle scroll');await twoFrames();
  ensure(windowed.range.end===144,'unexpected page before edge '+JSON.stringify(geometry()));
  windowed.syncScroll();const beforeEdge=host.scrollTop;
  // Follow the *current* bottom, not a scrollHeight captured before layout.
  // Fonts or responsive wrapping can still change heights independently of
  // content-visibility. Reissue a real scroll only if the viewport is no
  // longer within the production edge threshold. Never call move() here.
  const nearEdge=()=>host.scrollHeight-host.clientHeight-host.scrollTop<=Math.max(240,host.clientHeight*.6);
  const edgeSamples=[];const deadline=performance.now()+6000;
  host.scrollTop=host.scrollHeight;
  while(windowed.range.end===144&&performance.now()<deadline){
   await twoFrames();
   if(windowed.range.end!==144)break;
   if(!nearEdge()){edgeSamples.push(geometry());host.scrollTop=host.scrollHeight;}
   await new Promise(resolve=>setTimeout(resolve,25));
  }
  ensure(windowed.range.end===192,'automatic next '+JSON.stringify({geometry:geometry(),beforeEdge,edgeSamples:edgeSamples.slice(-8)}));
  // User-operated buttons still work when the scroll position is at an edge.
  ensure(await windowed.move('next',true),'manual next');ensure(cards().some(card=>card.dataset.unifiedId==='row-192'),'manual new page');
  const stale=windowed.move('next');current=false;const count=cards().length;ensure(await stale===false,'stale render result');ensure(cards().length===count,'stale page detached');
  ensure(!results.querySelector('[data-novel-id],[data-library-shelf-action]'),'no native mutation identifiers');ensure(peak===144&&removed>=48,'peak and cover release');
  ensure(host.scrollWidth<=host.clientWidth+2,'horizontal overflow');
  return {peakMounted:peak,forwardAnchorDelta:delta,reverseAnchorDelta:backDelta,autoNext:true,exactCardLayout:true,wholePageDetach:true,edgeRetargets:edgeSamples.length,staleCancelled:true,removed};
 }finally{current=false;windowed?.dispose();host.remove();if(prior?.isConnected)prior.focus({preventScroll:true});}
}
