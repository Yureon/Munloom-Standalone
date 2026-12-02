#!/usr/bin/env python3
"""Real browser; actual virtual-layout and controller modules through import map.
The page/response fixture is synthetic; no authenticated app or physical device.
"""
import base64,json,os,re,shutil,sys,time
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else Path(__file__).resolve().parents[2]
public=root/'public'; r=public/'scripts/rebuild/features/reader'
# Map actual transitive source modules to data URLs. This preserves module
# identity even for cycles and avoids blocked local HTTP navigation.
modules={}; prefix='https://fixture.invalid/'
def load(path):
 path=path.resolve(); name=prefix+path.relative_to(public).as_posix()
 if name in modules:return name
 modules[name]=''; text=path.read_text()
 def rewrite(m):
  dest=(path.parent/m[3]).resolve()
  return m[1]+m[2]+load(dest)+m[2] if dest.is_file() else m[0]
 text=re.sub(r'(\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)([\'\"])(\.{1,2}/[^\'\"\s]+\.mjs)\2',rewrite,text)
 if path.name=='virtual-layout.mjs':text+='\nexport {commitVirtualMeasureUpdates};\n'
 modules[name]='data:text/javascript;base64,'+base64.b64encode(text.encode()).decode()
 return name
entry={k:load(r/(k+'.mjs')) for k in ['virtual-layout','paged-mode','paged-content-cursor','spread-anchor-ownership','coordinates','chunk-window','chapter-measurement-window'] if (r/(k+'.mjs')).exists()}
css=(public/'styles/app.css').read_text().replace("@import url('./control-layout.css');",(public/'styles/control-layout.css').read_text())+(public/'styles/deferred/reader-pages.css').read_text()
html='<script type="importmap">'+json.dumps({'imports':modules})+'</script><style>'+css+'''\nbody{margin:0}#reader{position:relative;display:block;width:100%;height:500px;overflow:hidden}#content{font:18px/30px sans-serif;white-space:pre-wrap;box-sizing:border-box;padding:20px;--rd-pad-h:20;--rd-pad-v:24}#content .reader-vrow{margin:0;padding:0}#reader .reader-illustration img{width:auto;max-width:100%;height:auto}#reader .reader-block-text{text-indent:0}</style><div id="reader"><div id="content"></div></div>'''
results=[]
with sync_playwright() as p:
 engine=os.environ.get('TXT_READER_QA_BROWSER','chromium');assert engine in ('chromium','firefox','webkit')
 kwargs={}
 if engine=='chromium':
  kwargs={'args':['--no-sandbox','--disable-dev-shm-usage']}
  if os.environ.get('CHROMIUM_PATH'):kwargs['executable_path']=os.environ['CHROMIUM_PATH']
 b=getattr(p,engine).launch(**kwargs)
 for width,pages,tail_stress in [(820,2,False),(1180,2,False),(390,1,False),(820,1,False),(1180,1,False),(820,2,True),(390,1,True)]:
  page=b.new_page(viewport={'width':width,'height':700});page.set_content(html + ('<style>:host #reader .reader-page-tail {display:none!important;height:0!important;min-height:0!important;max-height:0!important}</style>' if tail_stress else ''));page.route('**/*',lambda route:route.abort())
  started=time.perf_counter()
  result=page.evaluate(r'''async names=>{
   const l=await import(names['virtual-layout']),p=await import(names['paged-mode']),c=await import(names['paged-content-cursor']),coords=await import(names.coordinates),windowing=await import(names['chunk-window']),scan=await import(names['chapter-measurement-window']);
   const reader=document.querySelector('#reader'),content=document.querySelector('#content'),pages=names.pages,total=24;
   const current={novel:{id:'fixture',isMultiFile:true},episode:{id:'episode'},chunk:total,totalChunks:total,contentHash:'a'.repeat(64)};
   let start=0;const source=new Map(Array.from({length:total},(_,i)=>{const text=('문장 '+i+' 가나다라 소설 본문. ').repeat(14);const entry={chunk:i+1,totalChunks:total,content:text,contentHash:current.contentHash,blocks:[{index:0,start:0,end:text.length,text}],illustrations:[],fileCharStart:start,charStart:start,charEnd:start+text.length};start+=text.length;return [i+1,entry];}));
   const loadedChunks=new Map([[total,source.get(total)]]),calls=[],errors=[],frames=async n=>{for(let i=0;i<n;i++)await new Promise(requestAnimationFrame)};
   const app={state:{current,readerSessionId:1,prefs:{readerReadingMode:'paged',readerPageCount:pages,readerFontSize:18,lineHeight:30/18,width:680,padV:24,padH:20,readerSpreadPageAnimation:'none',readerSinglePageAnimation:'none',showIllustrations:true,preprocess:{}},search:{},loadedChunks},els:{reader,content}};
   coords.applyBlockManifest(app,{novelId:current.novel.id,episodeId:current.episode.id,contentHash:current.contentHash,totalChunks:total,totalChars:start,chunks:[...source.values()].map(e=>({chunk:e.chunk,blockStart:e.chunk-1,blockCount:1,charStart:e.charStart,charEnd:e.charEnd}))});
   let ctrl;
   ctrl=p.createReaderPageController(app,{readMeasurementChunk:async(chunk,{valid})=>{if(!valid())return null;calls.push(chunk);return source.get(chunk);},stageMeasurementTerminal:async(entries,{valid,restore})=>{for(const e of [...entries].reverse()){if(!valid())return false;if(!loadedChunks.has(e.chunk)){loadedChunks.set(e.chunk,e);l.rebuildVirtualRows(app,'prepend',e.chunk,{incrementalLayout:false});if(!restore())return false;}}return true;},chapterPagination:()=>({first:1,last:total,origin:0}),prepareFrame:({force}={})=>l.renderVirtual(app,{force:force===true}),relayout:()=>l.invalidateVirtualLayout(app),beforeAnchorRestore(){},onError:e=>errors.push(String(e))});app.readerPages=ctrl;ctrl.setEnabled(true);l.rebuildVirtualRows(app,'replace',total,{});await frames(8);
   const inset=()=>parseFloat(reader.style.getPropertyValue('--reader-page-inset-top'))||0,cur=()=>c.capturePageContentCursor(content,reader,inset());
   const before=cur(),top=reader.scrollTop;
   const scope={current,session:1,chapter:current.chapterView,hash:current.contentHash,layout:'fixture',origin:0,first:1,last:total};
   // In the shadow root, a hostile inherited rule must not collapse the
   // private scroll cushion. Inspect real DOM geometry before scanning.
   const probe=scan.createChapterMeasurementWindow(app,{insetTop:inset(),insetBottom:inset(),pages});
   let cushion=null;
   if(probe){try{for(const [chunk,entry] of source){if(chunk>4)break;probe.loaded.set(chunk,entry);}probe.render();const tail=probe.reader.querySelector('.reader-page-tail');cushion={height:tail.getBoundingClientRect().height,clientHeight:probe.reader.clientHeight,scrollHeight:probe.reader.scrollHeight,contentHeight:probe.content.getBoundingClientRect().height,display:getComputedStyle(tail).display};}finally{probe.dispose();}}
   const failedOnce=new Set();const result=await scan.scanIndependentChapter(app,scope,{insetTop:inset(),insetBottom:inset(),pages,read:async chunk=>{calls.push(chunk);if(chunk===3&&!failedOnce.has(chunk)){failedOnce.add(chunk);return null;}return source.get(chunk);}});
   const after=cur(),afterTop=reader.scrollTop,unchanged=before?.rowId===after?.rowId&&before?.fileChar===after?.fileChar&&top===afterTop&&loadedChunks.size===1;
   const checkpoint=result.index?.checkpointBefore(result.index.last())||{ordinal:0,cursor:result.index?.first()};
   const replay=result.index?await scan.scanIndependentChapter(app,scope,{insetTop:inset(),insetBottom:inset(),pages,checkpoint,target:result.index.last(),read:async chunk=>source.get(chunk)}):null;
   const expectedPrevious=result.index?.previous(result.index.last());
   const bad=result.index?await scan.scanIndependentChapter(app,scope,{insetTop:inset(),insetBottom:inset(),pages,read:async chunk=>({...source.get(chunk),contentHash:"wrong"})}):null;
   const abort=new AbortController();
   const cancelled=result.index?await scan.scanIndependentChapter(app,scope,{insetTop:inset(),insetBottom:inset(),pages,signal:abort.signal,read:async chunk=>{abort.abort();return source.get(chunk);}}):null;
   const clean=reader.scrollTop===top&&loadedChunks.size===1&&document.querySelectorAll("[data-reader-measurement-host]").length===0;
   const replayEqual=replay?.previous?.fileChar===expectedPrevious?.fileChar&&replay?.previous?.rowId===expectedPrevious?.rowId;
   calls.length=0;
   const prepared=await ctrl.prepareIndependentChapterEnd();const staged=cur(),stagedSame=before?.rowId===staged?.rowId&&before?.fileChar===staged?.fileChar;
   const aligned=prepared&&ctrl.alignEnd();await frames(3);const alignedCursor=cur(),diag=ctrl.getContentCursorDiagnostics().chapterIndex;
   // Rebuild the same source from its actual origin, and turn through it.
   ctrl.cancel();loadedChunks.clear();for(const [chunk,entry] of source)loadedChunks.set(chunk,entry);l.rebuildVirtualRows(app,'replace',1,{});reader.scrollTop=0;l.renderVirtual(app,{force:true});ctrl.refresh();await frames(8);
   let turns=0;while(!ctrl.isAtEnd()&&turns<30){if(!await ctrl.turn(1,'page-button'))break;turns++;await frames(3);}
   const sequence=cur(),sequenceEnd=ctrl.isAtEnd();
   ctrl.dispose();return {cushion,tailStress:names.tailStress,sequence,sequenceEnd,turns,width:names.width,pages,clean,badRejected:bad?bad.index===null:null,cancelledRejected:cancelled?cancelled.index===null:null,replayEqual,replayStatus:replay?.stats.status,stats:result.stats,last:result.index?.last(),before,after,top,afterTop,unchanged,prepared,stagedSame,aligned,alignedCursor,diag,calls,errors};
  }''',{**entry,'width':width,'pages':pages,'tailStress':tail_stress});result['elapsedMs']=round((time.perf_counter()-started)*1000,2);result['browser']=engine;print(json.dumps(result),flush=True);results.append(result);page.close()
 b.close()

for result in results:
 assert result['cushion'] and result['cushion']['display']=='block' and abs(result['cushion']['height']-result['cushion']['clientHeight'])<1 and result['cushion']['scrollHeight']>=result['cushion']['contentHeight']+result['cushion']['height']-2, result
 assert result["unchanged"] and result["stagedSame"] and not result["errors"], result
 assert result["stats"]["readRetries"]==1 and result["stats"]["status"]=="complete" and result["prepared"] and result["aligned"] and result["diag"]["complete"] and result["replayEqual"] and result["clean"] and result["badRejected"] and result["cancelledRejected"], result
 assert result["sequenceEnd"] and result["sequence"]["fileChar"]==result["last"]["fileChar"], result
 # Text positions depend on the browser and fonts. Compare the exact cursor
 # to the live turn sequence in the same browser and layout.
 for key in ('fileChar','rowId'):
  assert result["last"][key]==result["alignedCursor"][key]==result["sequence"][key], result
print(json.dumps({"pass":"independent-measurement-v1222-same-version","spreadCases":2,"singleCases":3,"checkpointReplayCases":len(results),"shadowTailStressCases":2,"browser":engine}))
