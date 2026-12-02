import { readerControlPrefs } from './control-prefs.mjs';
import {animateReaderPageTurn,resolveReaderPageAnimationDuration,resolveReaderPageAnimationStyle} from './paged-page-animation.mjs';

// Chapter/episode navigation rebuilds canonical rows and cancels page-controller
// intents. Keep one bounded visual snapshot outside that lifecycle, owned here.
export async function animateReaderNavigation(app,direction,move) {
  app.state.readerNavigationAnimation?.cancel();
  const reader=app.els.reader,doc=reader.ownerDocument,win=doc.defaultView;
  if(!resolveReaderPageAnimationDuration(readerControlPrefs(app),Number(readerControlPrefs(app).readerPageCount)===2?2:1))return move();
  const before=app.state.current,session=app.state.readerSessionId,chapter=before?.chapterView,scrollTop=reader.scrollTop;
  const width=reader.clientWidth,height=reader.clientHeight,count=Number(readerControlPrefs(app).readerPageCount||1);
  const intent={};app.state.readerNavigationAnimationIntent=intent;
  let cancelled=false,done=false,started=false,moveStarted=false,root=null,animation=null,frame=0,settled=null,stop;
  const stopped=new Promise(resolve=>{stop=resolve;});
  const wait=work=>Promise.race([Promise.resolve(work),stopped]);
  const cleanup=()=>{
    if(done)return;done=true;stop();
    if(frame)win.cancelAnimationFrame(frame);frame=0;settled?.();settled=null;
    for(const event of ['pointerdown','touchstart','wheel','keydown','pagehide','resize','orientationchange'])win.removeEventListener(event,cancel,true);
    doc.removeEventListener('visibilitychange',visibility);
    root?.remove();if(app.state.readerNavigationAnimationIntent===intent)app.state.readerNavigationAnimationIntent=null;
    if(app.state.readerNavigationAnimation===handle)app.state.readerNavigationAnimation=null;
  };
  const cancel=()=>{if(done)return;cancelled=true;animation?.cancel();cleanup();};
  const handle={cancel};app.state.readerNavigationAnimation=handle;
  const visibility=()=>{if(doc.hidden)cancel();};
  for(const event of ['pointerdown','touchstart','wheel','keydown','pagehide','resize','orientationchange'])win.addEventListener(event,cancel,{capture:true,passive:true});
  doc.addEventListener('visibilitychange',visibility);
  const valid=()=>!done&&!cancelled&&!doc.hidden&&app.state.readerNavigationAnimation===handle&&app.state.readerNavigationAnimationIntent===intent&&
    readerControlPrefs(app).readerReadingMode==='paged'&&!!before&&app.state.current?.novel?.id===before.novel?.id&&
    Number(readerControlPrefs(app).readerPageCount||1)===count&&Math.abs(reader.clientWidth-width)<1&&Math.abs(reader.clientHeight-height)<1&&
    !doc.body.classList.contains('modal-layer-open')&&!doc.body.classList.contains('settings-page-active');
  const validBeforeMove=()=>valid()&&app.state.current===before&&app.state.readerSessionId===session&&before.chapterView===chapter&&Math.abs(reader.scrollTop-scrollTop)<=1;
  const capture=()=>{
    const work=Promise.resolve().then(()=>done?null:app.readerPages?.captureSnapshot?.());
    // Release the caller on cancellation and dispose a projection arriving later.
    work.then(snapshot=>{if(done)snapshot?.root.remove();},()=>{});
    return wait(work);
  };
  try {
    if(!validBeforeMove())return false;
    const snapshot=await capture();root=snapshot?.root || null;
    if(!validBeforeMove())return false;
    if(!snapshot){moveStarted=true;return await move();}
    if(snapshot.count!==count||snapshot.novelId!==before.novel?.id||Math.abs(snapshot.width-width)>=1||Math.abs(snapshot.height-height)>=1)return false;
    Object.assign(root.style,{position:'fixed',left:`${snapshot.left}px`,top:`${snapshot.top}px`,zIndex:'12'});
    doc.body.appendChild(root);
    moveStarted=true;
    const moved=await move();
    if(!valid()||moved===false||(app.state.current===before&&app.state.current?.chapterView===chapter&&Math.abs(reader.scrollTop-scrollTop)<1))return moved;
    // The chapter anchor guard settles virtual row measurements over eight frames.
    await new Promise(resolve=>{settled=resolve;let n=0;const tick=()=>{frame=0;if(!valid()||++n===8){settled=null;resolve();}else frame=win.requestAnimationFrame(tick);};frame=win.requestAnimationFrame(tick);});
    if(!valid())return moved;
    if((await wait(app.readerPages.settleLayout?.()))===false || !valid())return moved;
    const incoming=await capture();
    if(!incoming||!valid()){incoming?.root.remove();return moved;}
    const duration=resolveReaderPageAnimationDuration(readerControlPrefs(app),Number(readerControlPrefs(app).readerPageCount)===2?2:1);
    app.state.lastReaderNavigationAnimation={phase:'started',duration,count:snapshot.count,fromChapter:chapter?.id||null,toChapter:app.state.current?.chapterView?.id||null};
    started=true;
    animation=animateReaderPageTurn(root,incoming.root,{direction,width:snapshot.width,count:snapshot.count,duration,style:resolveReaderPageAnimationStyle(readerControlPrefs(app),snapshot.count),onFinish:cleanup});
    return moved;
  } catch(error) {
    if(!moveStarted&&!validBeforeMove())return false;
    throw error;
  } finally {if(!started)cleanup();}
}
