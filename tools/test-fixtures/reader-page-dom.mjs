import { createReaderPageController } from '../../public/scripts/rebuild/features/reader/paged-mode.mjs';

// Minimal DOM with deterministic glyph geometry, not a browser rendering claim.
export function fixture(width,height,{length=100000,lineHeight=32,top=0,extend=async()=>{},pageCount=1,footer=height,createController=createReaderPageController}={}) {
  const listeners=new Map(),frames=new Map(),classes=new Set(),properties=new Map(),overlays=[];
  const metrics={probes:0,rects:0,moves:0,extensions:0,boundaries:0,errors:[],animations:[],animationTimings:[],captures:[],relayouts:[]};
  let seq=0,y=top,time=1000;
  const columnWidth=()=>classes.has('reader-spread') ? width/2 : width;
  const perLine=()=>Math.max(4,Math.floor((columnWidth()-Math.min(48,columnWidth()*.16))/18));
  const doc={hidden:false,body:{classList:{contains:key=>classes.has(key)}},querySelector:()=>null};
  function element() {
    const attributes=new Map(),children=[];
    return {className:'',children,attributes,style:{setProperty(){},getPropertyValue(){return '';},removeProperty(){}},dataset:{},
      setAttribute:(key,value)=>attributes.set(key,value),removeAttribute:key=>attributes.delete(key),querySelectorAll:()=>[],
      appendChild(node){node.parentElement=this;children.push(node);if(node.className==='reader-page-transition')overlays.push(node);return node;},
      insertBefore(node,before){node.parentElement=this;children.splice(Math.max(0,children.indexOf(before)),0,node);return node;},
      replaceChildren(...nodes){for(const node of [...children])node.remove?.();children.length=0;for(const node of nodes)this.appendChild(node);},
      remove(){const list=this.parentElement?.children;if(list){const index=list.indexOf(this);if(index>=0)list.splice(index,1);}const index=overlays.indexOf(this);if(index>=0)overlays.splice(index,1);},
      animate(keyframes,timing){metrics.animations.push(keyframes);metrics.animationTimings.push(timing);return {finished:new Promise(()=>{}),cancel(){}};}};
  }
  const node={length,textContent:'가나다🙂'.repeat(Math.ceil(length/5)).slice(0,length)};
  const row={ownerDocument:doc,dataset:{virtualId:'row-1',fileCharExact:'1',fileCharStart:'0',fileCharEnd:String(length)},querySelector:()=>({}),querySelectorAll:()=>[],cloneNode:()=>({...element(),source:node}),
    getBoundingClientRect:()=>({left:34,top:20+24-y,bottom:20+24-y+Math.ceil(length/perLine())*lineHeight,width:columnWidth()-48,height:Math.ceil(length/perLine())*lineHeight})};
  const reader={...element(),ownerDocument:doc,clientWidth:width,clientHeight:height,hidden:false,
    style:{display:'block',setProperty:(key,value)=>properties.set(key,value),getPropertyValue:key=>properties.get(key)||'',removeProperty:key=>properties.delete(key)},
    classList:{toggle:(key,on)=>on?classes.add(key):classes.delete(key),contains:key=>classes.has(key),add:key=>classes.add(key),remove:key=>classes.delete(key)},
    getBoundingClientRect:()=>({left:10,right:10+width,top:20,bottom:20+height,width,height}),
    addEventListener:(key,fn)=>listeners.set(key,fn),removeEventListener:key=>listeners.delete(key)};
  Object.defineProperty(reader,'scrollHeight',{get:()=>Math.max(height,24+Math.ceil(length/perLine())*lineHeight+footer)+(classes.has('reader-paged') ? height : 0)});
  Object.defineProperty(reader,'scrollTop',{get:()=>y,set:value=>{y=Math.max(0,Math.min(reader.scrollHeight-height,value));}});
  doc.defaultView={requestAnimationFrame:fn=>{const id=++seq;frames.set(id,fn);return id;},cancelAnimationFrame:id=>frames.delete(id),
    performance:{now:()=>time},matchMedia:()=>({matches:false}),getComputedStyle:()=>({fontFamily:'serif',fontSize:'18px',lineHeight:'32px',letterSpacing:'0px',filter:'none',color:'#111',textAlign:'start'})};
  doc.createElement=element;
  // Projections are cloned in an inert document in the production reader.
  // This fixture has no resource loader; preserve the same detached clone API.
  doc.implementation={createHTMLDocument:()=>({importNode:(source,deep)=>source.cloneNode(deep)})};
  doc.createTreeWalker=()=>{let done=false;return {nextNode(){if(done)return null;done=true;return node;}};};
  doc.createRange=()=>{
    let start=0,end=1;
    const rect=line=>({top:20+24+line*lineHeight-y,bottom:20+24+line*lineHeight-y+20,height:20,left:34,width:100});
    return {selectNodeContents(){start=0;end=length;},setStart:(_node,value)=>{start=value;},setEnd:(_node,value)=>{end=value;},getBoundingClientRect(){metrics.probes++;const first=rect(Math.floor(start/perLine())),last=rect(Math.floor(Math.max(start,end-1)/perLine()));return {...first,bottom:last.bottom,height:last.bottom-first.top};},
      getClientRects(){const boxes=[];for(let line=Math.floor(start/perLine());line<=Math.floor(Math.max(start,end-1)/perLine());line++)boxes.push(rect(line));metrics.rects+=boxes.length;return boxes;}};
  };
  const content={...element(),classList:{contains:key=>classes.has(key),add:key=>classes.add(key),remove:key=>classes.delete(key)},querySelectorAll:selector=>selector?.includes('reader-illustration')?[]:[row],getBoundingClientRect:()=>({top:20-y,left:10,width:columnWidth()}),addEventListener(){},removeEventListener(){}};
  reader.appendChild(content);
  const app={state:{current:{novel:{id:'fixture'},chunk:1,totalChunks:1},readerSessionId:1,prefs:{readerReadingMode:'paged',readerPageCount:pageCount,readerFontSize:18,lineHeight:lineHeight/18,tapAnim:true,tapSpeed:200,tapScrollPercent:30},loadedChunks:new Map([[1,{}]])},els:{reader,content}};
  const controller=createController(app,{
    capture:(anchor,{columnsChanged})=>{metrics.captures.push(anchor);return {anchor,columnsChanged,scrollTop:y};},
    relayout:saved=>{metrics.relayouts.push(saved);if(saved)y=saved.columnsChanged && saved.anchor ? Math.max(0,24+Math.floor(saved.anchor.offset/perLine())*lineHeight-36) : saved.scrollTop;},
    extend:async()=>{metrics.extensions++;await extend();},beforeMove:()=>{},onMove:()=>{metrics.moves++;},onBoundary:()=>{metrics.boundaries++;},onError:error=>metrics.errors.push(error)});
  function frame(){const callbacks=[...frames.values()];frames.clear();time+=16;callbacks.forEach(fn=>fn(time));}
  async function settle(promise){for(let i=0;i<8;i++){await Promise.resolve();frame();}return promise;}
  controller.setEnabled(true);frame();
  return {app,doc,reader,controller,metrics,classes,listeners,overlays,frame,settle,setTime:value=>{time=value;},properties,columnWidth,perLine};
}
