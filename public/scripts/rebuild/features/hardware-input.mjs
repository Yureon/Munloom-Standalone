import { normalizeGamepadPrefs, pressedGamepadInputs, isLibraryGamepadAction, gamepadDeviceKey } from './settings/gamepad-model.mjs';
import { UI_ACTION_IDS, isUiAction, hardwareNavigationBlocked, gamepadNavigationRoot, createGamepadForegroundPolicy } from './hardware-navigation.mjs';
import { mappedUiAction, repeatableUiAction, changesGamepadContext } from './gamepad-modal-input.mjs';
import {getStorageScopeRevision} from '../core/storage.mjs';
import {stageGamepadHandoff,consumeGamepadHandoff} from './hardware-route-handoff.mjs';
import {gamepadChordPlan,createChordState,chordStatePending,resolveGamepadChords,acknowledgeChordInput,createChordCapture,advanceChordCapture} from './settings/gamepad-chords.mjs';

export function hardwareActionBlocked(app, target=globalThis.document?.activeElement) {
  const doc=globalThis.document;
  return !!(hardwareNavigationBlocked(app) || doc?.body?.classList?.contains('modal-layer-open')
    || doc?.body?.classList?.contains('settings-page-active')
    || doc?.querySelector?.('.reader-jump-overlay.open,.ui-dialog-overlay.open')
    || target?.isContentEditable || target?.closest?.('input,textarea,select,[contenteditable="true"],[role="dialog"]'));
}

export function installHardwareInput(app, dispatch, env=globalThis) {
  app.hardwareInput?.dispose();
  const libraryNavigation=app.libraryGamepadNavigation;
  const win=env.window || env,doc=env.document,nav=env.navigator;
  let ticking=false,frame=0,timer=0,pollTimer=0,retry=0,missingReads=0,generation=0,disposed=false,baseline=true,lastRead=-Infinity,lastPhysicalInput=-Infinity,capture=null,previous=new Map(),published=null,lastNavigationRoot=null;
  const foreground=createGamepadForegroundPolicy(doc,nav);
  let pageActive=true,windowActive=foreground.hasFocus();
  let resumeTimer=0,resumeGeneration=0;
  let pads=[],statusPads=[],error='';
  let handoff=app.isLibraryProfile?null:consumeGamepadHandoff(win);
  const handoffScope=getStorageScopeRevision();
  const identityOf=pad=>String(pad.index)+':'+String(pad.id);
  const priorFor=pad=>handoff?.pads.find(p=>p.identity===identityOf(pad)&&p.key===gamepadDeviceKey(pad));
  let mapLibraryMode=app.isLibraryProfile,mapRef=null,normalizedPrefs=null,mapCache={},deviceMapCache=new Map();
  let readerMapped=false,uiMapped=false,libraryCache={},libraryMapCache={},libraryMapped=false,libraryCommonMapped=false;
  const physicalPrevious=new Map(),chordStates=new Map(),held=new Map(),queued=new Map(),repeating=new Set(['libraryLeft','libraryRight','libraryUp','libraryDown']);
  const supported=typeof nav?.getGamepads==='function' && env.isSecureContext!==false;
  function readPads(){
    if(!supported)return [];
    try { error='';return Array.from(nav.getGamepads() || []).filter(p=>p?.connected!==false && p).slice(0,16); }
    catch {error='브라우저에서 게임패드 접근을 허용하지 않습니다.';return [];}
  }
  function readCurrent(disconnected=false){
    pads=readPads();
    if(pads.length){statusPads=pads;missingReads=0;retry=0;}
    else if(disconnected || ++missingReads>=3)statusPads=[];
  }
  const padMapping=()=>statusPads.some(p=>p.mapping!=='standard')?'unknown':'standard';
  const hasBindings=()=>{mappings();return app.isLibraryProfile?libraryCommonMapped||libraryMapped||uiMapped:readerMapped||uiMapped;};
  const status=()=>({supported,enabled:app.state.prefs.gamepad?.enabled===true,connected:statusPads.length,
    names:statusPads.map(p=>String(p.id||'게임패드').slice(0,100)),devices:statusPads.map(p=>({index:p.index,key:gamepadDeviceKey(p),name:String(p.id||'게임패드').slice(0,100),buttons:p.buttons?.length||0,axes:p.axes?.length||0})),mapping:padMapping(),hasBindings:hasBindings(),error});
  function announce(){
    const enabled=app.state.prefs.gamepad?.enabled===true;
    if(published && published.hasBindings===hasBindings() && published.mapping===padMapping() && published.enabled===enabled && published.error===error && published.names.length===statusPads.length
      && statusPads.every((p,i)=>published.names[i]===String(p.id||'게임패드').slice(0,100) && published.devices?.[i]?.key===gamepadDeviceKey(p) && published.devices?.[i]?.index===p.index))return;
    published=status();win.dispatchEvent?.(new env.CustomEvent('txt-reader:gamepad-status',{detail:published}));
  }
  const active=()=>!disposed && pageActive && windowActive && supported && app.state.prefs.gamepad?.enabled===true && !doc.hidden && foreground.hasFocus();
  const mappings=()=>{
    if(mapRef!==app.state.prefs.gamepad||mapLibraryMode!==app.isLibraryProfile){mapLibraryMode=app.isLibraryProfile;mapRef=app.state.prefs.gamepad;deviceMapCache.clear();const prefs=normalizedPrefs=normalizeGamepadPrefs(mapRef);mapCache=prefs.mappings;libraryCache=prefs.libraryMappings;libraryMapCache={...libraryCache,...Object.fromEntries(Object.entries(mapCache).filter(([id])=>isUiAction(id)||["settingsOpen","themeToggle","bookmarksOpen"].includes(id)))};libraryCommonMapped=["settingsOpen","themeToggle","bookmarksOpen"].some(id=>mapCache[id]?.length);libraryMapped=Object.values(libraryCache).some(bindings=>bindings.length);readerMapped=Object.keys(mapCache).some(id=>!isUiAction(id)&&mapCache[id].length);uiMapped=UI_ACTION_IDS.some(id=>mapCache[id]?.length);
      // Discovery must continue when a saved controller has assignments even if
      // the legacy/default map is empty.
      for(const profile of Object.values(prefs.deviceProfiles)){
        if(UI_ACTION_IDS.some(id=>profile.mappings[id]?.length))uiMapped=true;
        if(['settingsOpen','themeToggle','bookmarksOpen'].some(id=>profile.mappings[id]?.length))libraryCommonMapped=true;
        if(Object.entries(profile.mappings).some(([id,keys])=>!isUiAction(id)&&keys.length))readerMapped=true;
        if(Object.values(profile.libraryMappings).some(keys=>keys.length))libraryMapped=true;
      }
    }
    return app.isLibraryProfile?libraryMapCache:mapCache;
  };
  const mapForPad=pad=>{
    const key=gamepadDeviceKey(pad);
    if(deviceMapCache.has(key))return deviceMapCache.get(key);
    const profile=normalizedPrefs.deviceProfiles[key]||normalizedPrefs;
    const result=app.isLibraryProfile?{...profile.libraryMappings,...Object.fromEntries(Object.entries(profile.mappings).filter(([id])=>isUiAction(id)||['settingsOpen','themeToggle','bookmarksOpen'].includes(id)))}:profile.mappings;
    deviceMapCache.set(key,result);return result;
  };
  const shouldPoll=()=>{if(!active())return false;if(capture)return true;mappings();return ((uiMapped||(app.isLibraryProfile&&libraryMapped))&&!hardwareNavigationBlocked(app)) || ((app.isLibraryProfile?libraryCommonMapped:readerMapped)&&!hardwareActionBlocked(app));};
  function stop(){generation++;if(frame)env.cancelAnimationFrame(frame);if(timer)(env.clearTimeout||clearTimeout)(timer);if(pollTimer)(env.clearTimeout||clearTimeout)(pollTimer);frame=0;timer=0;pollTimer=0;previous.clear();physicalPrevious.clear();chordStates.clear();held.clear();queued.clear();lastNavigationRoot=null;baseline=true;lastRead=-Infinity;lastPhysicalInput=-Infinity;}
  function prime({allowHandoff=false}={}){
    // A known controller on the preceding shelf is not a newly connected pad.
    // Keep its old held keys suppressed but let the first newly exposed key act.
    const useHandoff=allowHandoff&&app.state.current&&handoff&&handoffScope===getStorageScopeRevision()&&Date.now()<=handoff.expires&&!hardwareNavigationBlocked(app);
    previous=new Map(pads.map(pad=>[identityOf(pad),useHandoff&&priorFor(pad)?new Set(priorFor(pad).held):pressedGamepadInputs(pad,undefined,true)]));
    if(pads.length&&allowHandoff&&app.state.current)handoff=null;physicalPrevious.clear();chordStates.clear();for(const[id,inputs]of previous)physicalPrevious.set(id,inputs);if(capture?.chord){capture.chordState=createChordCapture();for(const[id,inputs]of physicalPrevious)advanceChordCapture(capture.chordState,id,inputs);}baseline=false;
  }
  // Avoid a permanent 60/120 Hz animation-frame chain while a connected pad is idle.
  // Wake immediately after a connect/refresh; after each sample use a bounded
  // timer and one rAF. The fallback retains the legacy loop in restricted hosts.
  function schedule(delay=0){
    if(frame || pollTimer)return;
    const token=generation;
    const next=()=>{if(token!==generation)return;frame=env.requestAnimationFrame(time=>tick(time,token));};
    if(delay>0 && typeof env.setTimeout==='function'){
      pollTimer=env.setTimeout(()=>{if(token!==generation)return;pollTimer=0;next();},delay);
      pollTimer?.unref?.();
    }else next();
  }
  function discover(){
    if(timer || !shouldPoll())return;
    const token=generation,delay=handoff&&Date.now()<=handoff.expires?33:Math.min(5000,250*2**Math.min(retry++,5));
    timer=(env.setTimeout||setTimeout)(()=>{
      if(token!==generation)return;
      timer=0;if(!shouldPoll())return;
      readCurrent();announce();prime({allowHandoff:true});
      if(pads.length)schedule();else discover();
    },delay);
    timer?.unref?.();
  }
  function policyChanged(){
    if(!shouldPoll()){stop();return;}
    if(ticking)return;
    if(!frame && !timer && !pollTimer){readCurrent();announce();prime({allowHandoff:true});if(pads.length){if(app.state.current)handoff=null;schedule();}else discover();}
  }
  function cancelResume(){resumeGeneration++;if(resumeTimer)(env.clearTimeout||clearTimeout)(resumeTimer);resumeTimer=0;}
  function resumeForeground(){
    if(disposed)return;
    if(doc.hidden || !pageActive){handoff=null;if(doc.hidden)foreground.suspend();cancelResume();stop();return;}
    foreground.resume();
    if(active() && (ticking || frame || timer || pollTimer))return;
    cancelResume();
    windowActive=foreground.hasFocus();refresh();
    mappings();
    if(windowActive || disposed || !supported || app.state.prefs.gamepad?.enabled!==true || (!capture&&!(app.isLibraryProfile?libraryCommonMapped||libraryMapped:readerMapped)&&!uiMapped))return;
    const token=resumeGeneration,delays=[25,75,200,500,1000,2000];let attempt=0;
    const probe=()=>{
      if(token!==resumeGeneration)return;
      resumeTimer=0;
      if(disposed || doc.hidden || !pageActive || app.state.prefs.gamepad?.enabled!==true)return;
      if(foreground.hasFocus()){windowActive=true;refresh();return;}
      if(attempt<delays.length)resumeTimer=(env.setTimeout||setTimeout)(probe,delays[attempt++]);
    };
    resumeTimer=(env.setTimeout||setTimeout)(probe,delays[attempt++]);
  }
  function interaction(){if(!disposed && pageActive && !doc.hidden && !windowActive && foreground.hasFocus()){cancelResume();windowActive=true;refresh();}}
  function refresh(event){
    if(disposed)return;
    if(event?.type==='gamepaddisconnected')handoff=null;
    if(app.state.prefs.gamepad?.enabled!==true)cancelResume();
    stop();retry=0;mapRef=null;
    // Focus/visibility suspension is not a physical disconnect.
    if(active())readCurrent(event?.type==='gamepaddisconnected');
    else if(app.state.prefs.gamepad?.enabled!==true){pads=[];statusPads=[];}
    announce();
    if(shouldPoll()){prime({allowHandoff:event?.type!=='gamepaddisconnected'});if(pads.length){if(event?.type!=='gamepadconnected'&&app.state.current)handoff=null;schedule();}else discover();}
  }
  function tick(time,token){
    if(token!==generation)return;
    ticking=true;try{
    frame=0;if(!shouldPoll()){stop();return;}
    if(time-lastRead>=33){
      lastRead=time;readCurrent();announce();
      const next=new Map(),physicalNext=new Map(),liveKeys=new Set();let emitted=false,emittedAction='',transitioned=false;
      mappings();
      // A neutral sample needs no layout/style queries. Resolve the live modal
      // once, just before processing the first actionable pad in this sample.
      let modalContext=false,contextResolved=false,inputContext=null;
      for(const pad of pads){
        const identity=String(pad.index)+':'+String(pad.id),old=previous.get(identity),physicalOld=physicalPrevious.get(identity);
        const physical=pressedGamepadInputs(pad,physicalOld,!physicalOld);physicalNext.set(identity,physical);
        if(physical.size)lastPhysicalInput=time;
        if(capture?.chord){
          const request=capture;
          if(!request.deviceKey||request.deviceKey===gamepadDeviceKey(pad)){
            const result=advanceChordCapture(request.chordState,identity,physical),preview=request.chordState.binding,invalid=request.chordState.invalid;
            if(preview!==request.preview||invalid!==request.invalid){request.preview=preview;request.invalid=invalid;try{request.onProgress?.(preview,invalid);}catch{}}
            if(token!==generation)return;
            if(result!==null){
              if(result){capture=null;request.callback(result);if(token!==generation)return;emitted=true;emittedAction='__capture__';transitioned=true;}
              else{request.chordState=createChordCapture();advanceChordCapture(request.chordState,identity,physical);}
            }
          }
          for(const input of physical)liveKeys.add(identity+'|'+input);next.set(identity,new Set(physical));continue;
        }
        if(baseline||!old){for(const input of physical)liveKeys.add(identity+'|'+input);next.set(identity,physical);continue;}
        let state=chordStates.get(identity);
        if(!physical.size&&!chordStatePending(state)){next.set(identity,new Set());chordStates.delete(identity);continue;}
        if(!contextResolved){const root=capture?null:gamepadNavigationRoot(doc);modalContext=!!(root&&root!==doc.body);contextResolved=true;inputContext={root,current:app.state.current,session:app.state.readerSessionId,scope:getStorageScopeRevision(),capture};if(root!==lastNavigationRoot){held.clear();lastNavigationRoot=root;}}
        const map=mapForPad(pad),plan=gamepadChordPlan(map,modalContext?'ui':'reader');
        let inputs=physical;
        if(!capture&&(plan.hasChords||state)){if(!state){state=createChordState(physicalOld);chordStates.set(identity,state);}inputs=resolveGamepadChords(plan,physical,state,inputContext,physicalOld);}
        for(const input of inputs)liveKeys.add(identity+'|'+input);
        const acknowledged=new Set();
        for(const input of inputs){
          const heldKey=identity+'|'+input,repeat=held.get(heldKey);
          const pending=queued.get(heldKey);
          if(pending&&(pending.root!==inputContext.root||pending.current!==inputContext.current||pending.session!==inputContext.session||pending.scope!==inputContext.scope||pending.capture!==inputContext.capture)){queued.delete(heldKey);acknowledged.add(input);continue;}
          const modalAction=modalContext?mappedUiAction(input,map):'';
          const mayRepeat=!!(repeat && time>=repeat.due && !hardwareNavigationBlocked(app) && ((modalAction && repeatableUiAction(modalAction)) || (app.isLibraryProfile && !capture && !hardwareActionBlocked(app))));
          if(old.has(input)&&!mayRepeat){acknowledged.add(input);continue;}
          const action=capture
            ? (!capture.deviceKey || capture.deviceKey===gamepadDeviceKey(pad) ? '__capture__' : '')
            : modalContext
              // A dialog is exclusively navigated by the user's UI shortcuts.
              // Non-UI bindings must never click through to reader/library actions.
              ? (!hardwareNavigationBlocked(app) ? modalAction : '')
              : Object.keys(map).find(id=>!isUiAction(id)&&map[id].includes(input) && (isLibraryGamepadAction(id)?!hardwareNavigationBlocked(app):!hardwareActionBlocked(app)));
          if(action&&(transitioned||action===emittedAction)){queued.delete(heldKey);acknowledged.add(input);continue;}
          if(!emitted && action){
            queued.delete(heldKey);
            if(capture){const callback=capture.callback;capture=null;callback(input);if(token!==generation)return;}
            else {const age=repeat?time-repeat.started:0,steps=modalAction&&(action==='uiIncrease'||action==='uiDecrease')?(age>=3000?10:age>=1000?5:1):1;Promise.resolve(dispatch(action,{deviceKey:gamepadDeviceKey(pad),mapping:pad.mapping,steps})).catch(()=>{});if(token!==generation)return;if(repeating.has(action)||(modalAction && repeatableUiAction(action)))held.set(heldKey,{due:time+(repeat?140:350),started:repeat?.started??time});}
            acknowledged.add(input);emitted=true;emittedAction=action;transitioned=changesGamepadContext(action);
          }else if(action){
            if(!queued.has(heldKey))queued.set(heldKey,inputContext);
          }else if(!action){
            queued.delete(heldKey);acknowledged.add(input);
          }
          // Different actions may wait one sample only in the same context.
          // Alias presses and transition intents never click through a new UI.
          // Saving a binding may synchronously refresh input from inside this tick.
          // That refresh owns its own baseline and frame; never append a second chain.
          if(token!==generation)return;
        }
        for(const input of acknowledged)acknowledgeChordInput(state,input);
        if(!physical.size&&!chordStatePending(state))chordStates.delete(identity);
        next.set(identity,acknowledged);
      }
      for(const records of [held,queued])for(const key of records.keys())if(!liveKeys.has(key))records.delete(key);
      for(const id of chordStates.keys())if(!physicalNext.has(id))chordStates.delete(id);
      physicalPrevious.clear();for(const[id,inputs]of physicalNext)physicalPrevious.set(id,inputs);
      previous=next;baseline=false;
    }
    if(pads.length && shouldPoll()){
      // 20ms + the next display frame while interacting, 45ms + frame when
      // idle. This removes idle per-frame DOM work without a long key latency.
      schedule(time-lastPhysicalInput<=500?20:45);
    }else {stop();discover();}
    }finally{ticking=false;}
  }
  const listeners=[];
  function on(target,type,handler){target?.addEventListener(type,handler);listeners.push(()=>target?.removeEventListener(type,handler));}
  for(const type of ['gamepadconnected','gamepaddisconnected','txt-reader:hardware-prefs'])on(win,type,refresh);
  on(win,'focus',resumeForeground);on(win,'blur',()=>{handoff=null;foreground.blur();cancelResume();windowActive=false;stop();});
  on(win,'pageshow',()=>{pageActive=true;resumeForeground();});on(win,'pagehide',()=>{foreground.suspend();cancelResume();pageActive=false;windowActive=false;stop();});
  on(doc,'visibilitychange',resumeForeground);
  on(doc,'focusin',()=>{interaction();policyChanged();});on(doc,'focusout',policyChanged);
  on(doc,'pointerdown',()=>{doc.body?.classList.remove('gamepad-navigation-active');interaction();});on(doc,'keydown',()=>{doc.body?.classList.remove('gamepad-navigation-active');interaction();});
  const observer=env.MutationObserver && doc.body?new env.MutationObserver(policyChanged):null;
  observer?.observe(doc.body,{attributes:true,attributeFilter:['class']});
  const api={status,refresh,reconcile:policyChanged,stageReaderHandoff(novelId){
    if(!app.isLibraryProfile||!active())return false;
    const snapshot=readPads();
    return stageGamepadHandoff(win,novelId,snapshot.map(pad=>({identity:identityOf(pad),key:gamepadDeviceKey(pad),held:[...pressedGamepadInputs(pad,undefined,true)]})));
  },capture(callback,options={}){const request={callback,deviceKey:options.deviceKey||'',chord:options.chord===true,onProgress:options.onProgress,chordState:createChordCapture()};capture=request;refresh();return()=>{if(capture===request){capture=null;policyChanged();}};},
    dispose(){disposed=true;capture=null;observer?.disconnect();cancelResume();stop();libraryNavigation?.dispose();listeners.splice(0).forEach(fn=>fn());if(app.hardwareInput===api)delete app.hardwareInput;}};
  app.hardwareInput=api;refresh();return api;
}
