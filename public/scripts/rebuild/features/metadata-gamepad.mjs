import { pressedGamepadInputs, normalizeGamepadPrefs, gamepadDeviceKey } from './settings/gamepad-model.mjs';
import { getScopedStorageKey, getStorageScope } from '../core/storage.mjs';
import { dispatchUiAction, UI_ACTION_IDS, createGamepadForegroundPolicy } from './hardware-navigation.mjs';
import {gamepadNavigationRoot} from './hardware-navigation.mjs';
import {createLibraryGamepadNavigation} from './library-gamepad-navigation.mjs';
import {isLibraryGamepadAction} from './settings/gamepad-model.mjs';
import { mappedUiAction, repeatableUiAction, changesGamepadContext } from './gamepad-modal-input.mjs';
import {gamepadChordPlan,createChordState,chordStatePending,resolveGamepadChords,acknowledgeChordInput} from './settings/gamepad-chords.mjs';

export const METADATA_GAMEPAD_PASS = 'v1117-standalone-mapped-gamepad-pass';

// Read the most recently active account's *device-local* button assignments.
// Only the independent offline shelf uses this fallback; metadata injects its
// authenticated account preferences after the theme/session bootstrap.
export function readOfflineGamepadPrefs(storage=globalThis.localStorage){
  try{
    const scope=storage?.getItem('txt-reader.rebuild.activeThemeScope');
    if(scope){
      const saved=JSON.parse(storage.getItem(getScopedStorageKey('prefs',scope))||'null');
      if(saved?.gamepad)return saved.gamepad;
    }
  }catch{}
  // Preserve the independent offline shelf's former opt-in-free behavior when
  // no previous account binding exists; never override an explicit disable.
  return {enabled:true};
}

// A single lightweight controller is installed only on standalone pages.
export function installStandaloneGamepadNavigation(options={},env=globalThis){
  const doc=env.document,win=env.window||env,nav=env.navigator;
  if(!doc?.body || (doc.body.dataset.clientProfile!=='metadata' && win.location?.pathname!=='/local-library.html'))return()=>{};
  const foreground=createGamepadForegroundPolicy(doc,nav);
  let lastNavigationRoot=null,pageActive=true,disposed=false,connected=false,pending=0,frame=0,at=0,lastPhysicalInput=-Infinity,prior=new Map(),physicalPrevious=new Map(),chordStates=new Map(),held=new Map(),queued=new Map(),missing=0,generation=0,retryTimer=0,retry=0,resumeTimer=0,resumeGeneration=0,windowActive=foreground.hasFocus();
  const localShelf=win.location?.pathname==='/local-library.html';
  const localApp={isLibraryProfile:true,state:{prefs:{}},els:{novelList:doc.getElementById?.('local-books')}};
  const libraryNavigation=localShelf?createLibraryGamepadNavigation(localApp):null;
  if(typeof nav?.getGamepads!=='function'||env.isSecureContext===false)return()=>libraryNavigation?.dispose();
  let prefs=normalizeGamepadPrefs(),prefsSignature='',mappings=prefs.mappings,uiMapped=false,padMappings=new Map();
  const source=typeof options.getGamepadPrefs==='function' ? options.getGamepadPrefs : ()=>readOfflineGamepadPrefs(env.localStorage);
  function syncPrefs(){
    // Re-evaluate only on connection, focus, storage, or explicit refresh—not
    // during every gamepad frame (localStorage reads can block the main thread).
    let next;try{next=normalizeGamepadPrefs(source());}catch{next=normalizeGamepadPrefs();}
    const signature=JSON.stringify(next);if(signature===prefsSignature)return false;
    prefsSignature=signature;prefs=next;
    mappings=prefs.mappings;localApp.state.prefs.gamepad=prefs;padMappings.clear();
    uiMapped=(localShelf&&Object.values(prefs.libraryMappings).some(keys=>keys.length))||UI_ACTION_IDS.some(action=>mappings[action]?.length>0)||Object.values(prefs.deviceProfiles).some(profile=>UI_ACTION_IDS.some(id=>profile.mappings[id]?.length>0)||(localShelf&&Object.values(profile.libraryMappings).some(keys=>keys.length)));
    return true;
  }
  const cancel=()=>{generation++;lastNavigationRoot=null;if(retryTimer)env.clearTimeout(retryTimer);retryTimer=0;if(frame)env.cancelAnimationFrame(frame);frame=0;if(pending)env.clearTimeout(pending);pending=0;prior.clear();physicalPrevious.clear();chordStates.clear();held.clear();queued.clear();};
  const enabled=()=>!disposed&&pageActive&&prefs.enabled&&uiMapped&&windowActive&&!doc.hidden&&foreground.hasFocus();
  function pads(){try{return Array.from(nav.getGamepads()||[]).filter(p=>p&&p.connected!==false).slice(0,8);}catch{return [];}}
  function prime(items){prior=new Map(items.map(p=>[`${p.index}:${p.id}`,pressedGamepadInputs(p,undefined,true)]));physicalPrevious.clear();chordStates.clear();for(const[id,inputs]of prior)physicalPrevious.set(id,inputs);}
  function schedule(){
    if(!enabled()||!connected||pending||frame)return;
    const token=generation,delay=at-lastPhysicalInput<=500?25:55;
    pending=env.setTimeout(()=>{if(token!==generation)return;pending=0;if(enabled()&&connected)frame=env.requestAnimationFrame(time=>tick(time,token));},delay);pending?.unref?.();
  }
  // Some browsers briefly return an empty list without a disconnect/connect
  // pair. Discover slowly while foregrounded and never re-read preferences here.
  function retryDiscovery(){
    if(!enabled()||retryTimer||connected)return;
    const token=generation,delay=Math.min(5000,250*2**Math.min(retry++,5));
    retryTimer=env.setTimeout(()=>{if(token!==generation)return;retryTimer=0;if(!enabled())return;const items=pads();connected=items.length>0;missing=0;prime(items);if(connected){retry=0;schedule();}else retryDiscovery();},delay);retryTimer?.unref?.();
  }
  function tick(time,token){
    if(token!==generation)return;
    frame=0;
    if(!enabled()||!connected){cancel();return;}
    if(time-at<30){schedule();return;}at=time;
    const items=pads();
    if(!items.length){if(++missing>=3){connected=false;cancel();retry=0;retryDiscovery();return;}schedule();return;}
    missing=0;
    const next=new Map(),physicalNext=new Map(),liveKeys=new Set();let emitted=false,emittedAction='',transitioned=false;
    let modal=false,contextResolved=false,inputRoot=null;
    for(const pad of items){
      const identity=`${pad.index}:${pad.id}`,old=prior.get(identity),physicalOld=physicalPrevious.get(identity);
      const physical=pressedGamepadInputs(pad,physicalOld,!physicalOld);physicalNext.set(identity,physical);
      if(physical.size)lastPhysicalInput=time;
      if(!old){for(const input of physical)liveKeys.add(identity+'|'+input);next.set(identity,physical);continue;}
      let state=chordStates.get(identity);
      if(!physical.size&&!chordStatePending(state)){next.set(identity,new Set());chordStates.delete(identity);continue;}
      if(!contextResolved){const root=inputRoot=gamepadNavigationRoot(doc);modal=!!(root&&root!==doc.body);contextResolved=true;if(root!==lastNavigationRoot){held.clear();lastNavigationRoot=root;}}
      const key=gamepadDeviceKey(pad);
      if(!padMappings.has(key)){const profile=prefs.deviceProfiles[key]||prefs;padMappings.set(key,localShelf?{...profile.libraryMappings,...Object.fromEntries(Object.entries(profile.mappings).filter(([id])=>UI_ACTION_IDS.includes(id)))}:profile.mappings);}
      const padMap=padMappings.get(key),plan=gamepadChordPlan(padMap,localShelf&&!modal?'reader':'ui');
      let inputs=physical;
      if(plan.hasChords||state){if(!state){state=createChordState(physicalOld);chordStates.set(identity,state);}inputs=resolveGamepadChords(plan,physical,state,{root:inputRoot},physicalOld);}
      for(const input of inputs)liveKeys.add(identity+'|'+input);
      const processed=new Set();
      for(const input of inputs){
        const heldKey=identity+'|'+input,repeat=held.get(heldKey);
        if(queued.has(heldKey)&&queued.get(heldKey)!==inputRoot){queued.delete(heldKey);processed.add(input);continue;}
        const action=localShelf&&!modal?Object.keys(padMap).find(id=>isLibraryGamepadAction(id)&&padMap[id]?.includes(input))||'':mappedUiAction(input,padMap);
        const repeating=repeatableUiAction(action)||['libraryLeft','libraryRight','libraryUp','libraryDown'].includes(action);
        if(old.has(input)&&!(repeating&&repeat&&time>=repeat.due)){processed.add(input);continue;}
        if(action&&(transitioned||action===emittedAction)){queued.delete(heldKey);processed.add(input);continue;}
        if(!emitted&&action){
          queued.delete(heldKey);
          // dispatchUiAction selects the top-most live modal, falling back to
          // the metadata document. Neither background overlays nor dialogs
          // hidden by the modal focus manager can receive gamepad actions.
          const age=repeat?time-repeat.started:0,steps=action==='uiIncrease'||action==='uiDecrease'?(age>=3000?10:age>=1000?5:1):1;
          const handled=isLibraryGamepadAction(action)?libraryNavigation?.dispatch(action,{deviceKey:key,mapping:pad.mapping}):dispatchUiAction({state:{}},action,{steps});
          // A change/focus handler may refresh or dispose this controller. The
          // replacement owns its baseline and scheduled work.
          if(token!==generation)return;
          if(handled){
            emitted=true;emittedAction=action;transitioned=changesGamepadContext(action);
            if(repeating)held.set(heldKey,{due:time+(repeat?140:350),started:repeat?.started??time});
          }
          processed.add(input);
        }else if(action){if(!queued.has(heldKey))queued.set(heldKey,inputRoot);}
        else{queued.delete(heldKey);processed.add(input);}
      }
      for(const input of processed)acknowledgeChordInput(state,input);
      if(!physical.size&&!chordStatePending(state))chordStates.delete(identity);
      next.set(identity,processed);
    }
    for(const records of [held,queued])for(const key of records.keys())if(!liveKeys.has(key))records.delete(key);
    for(const id of chordStates.keys())if(!physicalNext.has(id))chordStates.delete(id);
    physicalPrevious.clear();for(const[id,inputs]of physicalNext)physicalPrevious.set(id,inputs);
    prior=next;schedule();
  }
  function cancelResume(){resumeGeneration++;if(resumeTimer)env.clearTimeout(resumeTimer);resumeTimer=0;}
  function discover(options){
    if(disposed)return;
    cancelResume();cancel();lastPhysicalInput=-Infinity;if(options?.prefsPrepared!==true&&!syncPrefs())padMappings.clear();retry=0;
    if(!enabled())return;
    const items=pads();connected=items.length>0;missing=0;prime(items);if(connected)schedule();else retryDiscovery();
  }
  function resumeForeground(){
    if(disposed)return;
    if(doc.hidden||!pageActive){if(doc.hidden)foreground.suspend();cancelResume();cancel();return;}
    foreground.resume();
    if(enabled()&&(pending||frame||retryTimer))return;
    windowActive=foreground.hasFocus();discover();
    if(windowActive||!prefs.enabled||!uiMapped)return;
    // A pageshow/visibility event can precede actual focus. These probes are
    // bounded; later user interaction can also recover without a window event.
    const token=resumeGeneration,delays=[25,75,200,500,1000,2000];let attempt=0;
    function probe(){if(token!==resumeGeneration)return;resumeTimer=0;if(disposed||doc.hidden||!pageActive||!prefs.enabled)return;if(foreground.hasFocus()){windowActive=true;discover();return;}if(attempt<delays.length)resumeTimer=env.setTimeout(probe,delays[attempt++]);}
    resumeTimer=env.setTimeout(probe,delays[attempt++]);
  }
  function interaction(){if(!disposed&&pageActive&&!doc.hidden&&!windowActive&&foreground.hasFocus()){windowActive=true;discover();}}
  const clearMode=()=>doc.body.classList.remove('gamepad-navigation-active');
  const pointer=()=>{clearMode();interaction();},keyboard=()=>{clearMode();interaction();};
  const storageChanged=event=>{
    if(disposed)return;
    if(!event.key||event.key==='txt-reader.rebuild.activeThemeScope'){discover();return;}
    let scope;try{scope=localShelf?env.localStorage?.getItem('txt-reader.rebuild.activeThemeScope'):getStorageScope();}catch{}
    if(scope&&event.key===getScopedStorageKey('prefs',scope)&&syncPrefs())discover({prefsPrepared:true});
  };
  const blur=()=>{foreground.blur();cancelResume();windowActive=false;cancel();};
  const pageShow=()=>{pageActive=true;resumeForeground();},pageHide=()=>{foreground.suspend();pageActive=false;windowActive=false;cancelResume();cancel();};
  win.addEventListener('storage',storageChanged);
  win.addEventListener('gamepadconnected',discover);
  win.addEventListener('gamepaddisconnected',discover);
  win.addEventListener('focus',resumeForeground);
  win.addEventListener('blur',blur);
  win.addEventListener('pageshow',pageShow);
  win.addEventListener('pagehide',pageHide);
  doc.addEventListener('visibilitychange',resumeForeground);
  doc.addEventListener('focusin',interaction);
  doc.addEventListener('pointerdown',pointer,{passive:true});
  doc.addEventListener('keydown',keyboard);
  resumeForeground();
  const dispose=()=>{disposed=true;libraryNavigation?.dispose();cancelResume();cancel();clearMode();win.removeEventListener('storage',storageChanged);win.removeEventListener('gamepadconnected',discover);win.removeEventListener('gamepaddisconnected',discover);win.removeEventListener('focus',resumeForeground);win.removeEventListener('blur',blur);win.removeEventListener('pageshow',pageShow);win.removeEventListener('pagehide',pageHide);doc.removeEventListener('visibilitychange',resumeForeground);doc.removeEventListener('focusin',interaction);doc.removeEventListener('pointerdown',pointer);doc.removeEventListener('keydown',keyboard);};
  dispose.refresh=discover;
  return dispose;
}

export const installMetadataGamepadNavigation = installStandaloneGamepadNavigation;
