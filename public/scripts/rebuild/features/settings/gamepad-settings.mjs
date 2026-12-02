import { createEl } from '../../core/utils.mjs';
import { bindingControls, cancelBindingRemoval } from './binding-controls.mjs';
import { persistPrefs } from '../../state/app-state.mjs';
import { captureSyncContext } from '../sync/sync-context.mjs';
import { createEditorConfirmations } from './editor-confirmations.mjs';
import { ALL_GAMEPAD_ACTIONS, isLibraryGamepadAction, libraryMappingGroup,gamepadActionContext } from './gamepad-model.mjs';
import { normalizeGamepadPrefs, formatGamepadBinding, saveGamepadDeviceProfile, sharedGamepadBindings } from './gamepad-model.mjs';
import { setHardwareRecording } from './recording-state.mjs';

export function bindGamepadSettings(app,{on,applyPrefs,onBegin}) {
  const recordingOwner={kind:'gamepad'};
  const panel=app.els.shortcutPanel,list=panel?.querySelector('#gamepad-mapping-list');
  if(!list)return{close(){},render(){}};
  const toggle=panel.querySelector('#gamepad-enabled'),info=panel.querySelector('#gamepad-status');
  const cancelButton=panel.querySelector('#gamepad-cancel'),reset=panel.querySelector('#gamepad-reset');
  const bindingMode=panel.querySelector('#gamepad-binding-mode');
  const deviceSelect=panel.querySelector('#gamepad-device-select'),deviceHint=panel.querySelector('#gamepad-device-hint'),deviceDelete=panel.querySelector('#gamepad-device-delete');
  let selectedDevice='',selectedName='',knownConnected='';
  const currentPrefs=()=>{
    const root=normalizeGamepadPrefs(app.state.prefs.gamepad);
    const profile=selectedDevice&&root.deviceProfiles[selectedDevice];
    return profile?normalizeGamepadPrefs({...profile,enabled:root.enabled}):root;
  };
  const storeSelected=changed=>saveGamepadDeviceProfile(app.state.prefs.gamepad,selectedDevice,selectedName,changed);
  function chooseDevice(){
    const state=app.hardwareInput?.status(),devices=state?.devices||[];
    const signature=JSON.stringify(devices.map(d=>d.key));
    // A newly attached controller becomes the editing target automatically.
    if(signature!==knownConnected){const before=new Set(knownConnected?JSON.parse(knownConnected):[]);knownConnected=signature;if(devices.length){const chosen=devices.find(d=>!before.has(d.key))||devices.find(d=>d.key===selectedDevice)||devices[0];selectedDevice=chosen.key;selectedName=chosen.name;}}
    const root=normalizeGamepadPrefs(app.state.prefs.gamepad);
    const options=[{key:'',name:'기본값 (새 게임패드)'}],seen=new Set(['']);
    for(const item of devices){if(!seen.has(item.key)){seen.add(item.key);options.push({key:item.key,name:`연결됨 · ${item.name} (${item.buttons}버튼 / ${item.axes}축)`});}}
    for(const [key,profile] of Object.entries(root.deviceProfiles)){if(!seen.has(key)){seen.add(key);options.push({key,name:`저장됨 · ${profile.name}`});}}
    if(selectedDevice&&!seen.has(selectedDevice))selectedDevice='';
    deviceSelect?.replaceChildren(...options.map(opt=>createEl('option',{value:opt.key,text:opt.name})));
    if(deviceSelect)deviceSelect.value=selectedDevice;
    if(deviceDelete)deviceDelete.hidden=!(selectedDevice&&root.deviceProfiles[selectedDevice]);
    selectedName=devices.find(item=>item.key===selectedDevice)?.name||root.deviceProfiles[selectedDevice]?.name||'';
    if(deviceHint)deviceHint.textContent=selectedDevice?'이 게임패드 모델의 할당만 변경합니다. 같은 모델은 같은 프로필을 사용합니다.':'미등록 게임패드는 기본값을 사용합니다. 연결 후 별도 프로필이 자동으로 선택됩니다.';
  }
  const format=binding=>formatGamepadBinding(binding,{mapping:app.hardwareInput?.status().mapping});
  let cancelCapture=null,timer=0,recording='',revision=0,disposed=false;
  let recordingIndex=-1,recordingPreview='';
  const waiting=()=>recordingPreview||(bindingMode?.value==='chord'?'조합 입력 대기…':'버튼·스틱 입력 대기…');
  const confirmations=createEditorConfirmations(app);
  const visible=()=>panel.classList.contains('open') && !panel.querySelector('#gamepad-settings')?.hidden;
  const mappingSignature=()=>JSON.stringify([selectedDevice,normalizeGamepadPrefs(app.state.prefs.gamepad)]);
  function stop(){confirmations.cancel();revision++;cancelCapture?.();cancelCapture=null;clearTimeout(timer);timer=0;recording='';recordingPreview='';setHardwareRecording(app,recordingOwner,false);if(!cancelButton.hidden)cancelButton.hidden=true;}
  function status(force=false){
    if(!force && !visible())return;
    const state=app.hardwareInput?.status();toggle.disabled=!state?.supported;
    toggle.checked=app.state.prefs.gamepad?.enabled===true;
    info.textContent=!state?.supported?'이 브라우저에서는 게임패드를 사용할 수 없습니다. HTTPS로 접속하거나 연결한 키보드를 사용하세요.':state.error || (!toggle.checked?'게임패드 사용을 켜고 원하는 버튼을 지정하세요.':state.connected?`연결됨: ${state.names.join(', ')}`:'연결 대기 중 · 게임패드의 버튼을 한 번 눌러 주세요.');
  }
  function save(value,rerender=true){app.state.prefs.gamepad=storeSelected(value);app.state.prefs.gamepadBindings=sharedGamepadBindings(app.state.prefs.gamepad);persistPrefs(app.state);if(applyPrefs)applyPrefs(app);else app.hardwareInput?.refresh();if(rerender)render();}
  function render(force=false){
    if(disposed || (!force && !visible()))return;
    const scroll=panel.querySelector('.shortcut-panel-body'),top=scroll.scrollTop;
    chooseDevice();status(true);list.replaceChildren();
    const prefs=currentPrefs();
    const context=captureSyncContext(app);
    cancelBindingRemoval(panel);
    for(const action of ALL_GAMEPAD_ACTIONS){
      if(action.id==='uiNext')list.append(createEl('h3',{class:'hardware-section-title',text:'화면 조작'}));
      if(action.id==='libraryLeft')list.append(createEl('h3',{class:'hardware-section-title',text:'서재 탐색'}),createEl('p',{class:'shortcut-panel-help',text:'방향키·스틱으로 책 사이를 이동합니다. 선택 실행으로 열고, 책 메뉴·작품 검색·구역 이동을 바로 사용할 수 있습니다. 리더와 별도로 지정합니다.'}));
      const controls=bindingControls({id:action.id,kind:isLibraryGamepadAction(action.id)?'libraryGamepad':'gamepad',values:libraryMappingGroup(prefs,action.id)[action.id],format,recordingIndex:recording===action.id?recordingIndex:null,waiting:waiting(),onEdit:index=>begin(action.id,index),onRemove:(index,value)=>{if(disposed || !visible() || panel.closest('[inert]'))return;stop();const next=currentPrefs();if(!context.isCurrent() || libraryMappingGroup(next,action.id)[action.id][index]!==value){render();focus(action.id);return;}libraryMappingGroup(next,action.id)[action.id].splice(index,1);save(next);focus(action.id);}});
      const describesAdjustment=action.id==='uiIncrease'||action.id==='uiDecrease';
      list.append(createEl('div',{class:'sc-row gamepad-row hardware-action-row',role:'group','aria-label':action.label},[
        createEl('div',{class:'sc-meta'},[
          createEl('div',{class:'sc-label',text:action.label}),
          describesAdjustment?createEl('div',{class:'sc-desc',text:action.desc}):null
        ]),controls
      ]));
    }
    scroll.scrollTop=top;
  }
  const focus=(id,index=null)=>{const kind=isLibraryGamepadAction(id)?'library-gamepad':'gamepad';list.querySelector(index===-1?`[data-${kind}-add="${id}"]`:index!==null?`[data-${kind}-action="${id}"][data-${kind}-index="${index}"]`:`[data-${kind}-action="${id}"],[data-${kind}-add="${id}"]`)?.focus({preventScroll:true});};
  async function assign(id,index,binding,token,context,startedSignature){
    if(disposed || token!==revision || !context.isCurrent() || startedSignature!==mappingSignature() || !panel.classList.contains('open') || panel.closest('[inert]')){
      if(!disposed && token===revision){stop();render();}return;
    }
    stop();const guard=revision;
    const next=currentPrefs(),signature=JSON.stringify(next);
    if(libraryMappingGroup(next,id)[id].includes(binding)){render();focus(id);return;}
    const conflict=ALL_GAMEPAD_ACTIONS.find(a=>a.id!==id && gamepadActionContext(a.id)===gamepadActionContext(id) && libraryMappingGroup(next,a.id)[a.id].includes(binding));
    if(conflict){
      const confirmed=await confirmations.show({title:'게임패드 버튼 재할당',message:`${format(binding)}은(는) “${conflict.label}”에서 사용 중입니다. 새 동작으로 옮길까요?`,confirmLabel:'재할당',returnFocus:panel});
      if(!confirmed || disposed || revision!==guard || !context.isCurrent() || JSON.stringify(currentPrefs())!==signature || !panel.classList.contains('open')){render();return;}
      libraryMappingGroup(next,conflict.id)[conflict.id]=libraryMappingGroup(next,conflict.id)[conflict.id].filter(value=>value!==binding);
    }
    if(index<0)libraryMappingGroup(next,id)[id].push(binding);else libraryMappingGroup(next,id)[id][index]=binding;
    save(next);focus(id);
  }
  function begin(id,index=-1){
    if(disposed || !visible() || panel.closest('[inert]') || !app.hardwareInput?.status().supported)return;
    stop();recording=id;recordingIndex=index;setHardwareRecording(app,recordingOwner,true);onBegin?.();
    if(!app.state.prefs.gamepad?.enabled)save({...currentPrefs(),enabled:true},false);
    cancelButton.hidden=false;
    const token=revision,context=captureSyncContext(app),startedSignature=mappingSignature();
    cancelCapture=app.hardwareInput.capture(binding=>{void assign(id,index,binding,token,context,startedSignature);},{deviceKey:selectedDevice,chord:bindingMode?.value==='chord',onProgress:(binding,invalid)=>{
      if(disposed||token!==revision||!visible()||!context.isCurrent()||startedSignature!==mappingSignature())return;
      recordingPreview=invalid?'최대 8개의 입력을 조합할 수 있습니다.':binding?format(binding):'';
      const button=list.querySelector('.sc-key-btn.recording');if(button)button.textContent=waiting();
    }});
    timer=setTimeout(()=>{
      if(disposed || token!==revision)return;
      const current=context.isCurrent() && startedSignature===mappingSignature();
      stop();render();if(current && visible())info.textContent='입력 대기 시간이 끝났습니다. 지정 버튼을 다시 눌러 주세요.';
    },30000);
    render();focus(id,index);
  }
  on(toggle,'change',()=>{stop();app.state.prefs.gamepad=normalizeGamepadPrefs({...app.state.prefs.gamepad,enabled:toggle.checked});persistPrefs(app.state);if(applyPrefs)applyPrefs(app);else app.hardwareInput?.refresh();render();});
  on(deviceSelect,'change',()=>{stop();selectedDevice=deviceSelect.value;knownConnected=JSON.stringify((app.hardwareInput?.status()?.devices||[]).map(d=>d.key));render(true);});
  on(bindingMode,'change',()=>{stop();render();});
  on(cancelButton,'click',()=>{stop();render();});
  on(deviceDelete,'click',async()=>{
    if(!visible()||!selectedDevice||!normalizeGamepadPrefs(app.state.prefs.gamepad).deviceProfiles[selectedDevice])return;
    stop();const key=selectedDevice,context=captureSyncContext(app),signature=mappingSignature();
    const yes=await confirmations.show({title:'게임패드 프로필 삭제',message:'이 게임패드에 저장된 버튼 설정을 삭제하고 기본값을 적용할까요?',confirmLabel:'프로필 삭제',danger:true,returnFocus:deviceDelete});
    if(!yes||!context.isCurrent()||key!==selectedDevice||signature!==mappingSignature()||!visible())return;
    const next=normalizeGamepadPrefs(app.state.prefs.gamepad);delete next.deviceProfiles[key];
    app.state.prefs.gamepad=normalizeGamepadPrefs(next);app.state.prefs.gamepadBindings=sharedGamepadBindings(app.state.prefs.gamepad);persistPrefs(app.state);if(applyPrefs)applyPrefs(app);else app.hardwareInput?.refresh();render();
  });
  on(reset,'click',async()=>{
    if(disposed || !visible() || confirmations.pending || panel.closest('[inert]'))return;
    const wasRecording=!!recording;
    stop();if(wasRecording)render();const token=revision,context=captureSyncContext(app),signature=mappingSignature();
    const yes=await confirmations.show({title:'게임패드 기본값 복원',message:'선택한 게임패드 프로필의 버튼을 기본값으로 복원할까요?',confirmLabel:'복원',returnFocus:reset});
    if(yes && !disposed && token===revision && context.isCurrent() && signature===mappingSignature() && panel.classList.contains('open'))save({enabled:app.state.prefs.gamepad?.enabled,mappings:{},libraryMappings:{}});
  });
  on(window,'txt-reader:gamepad-status',()=>{if(!recording&&visible())render();else status();});
  on(window,'keydown',event=>{if(recording && event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();stop();render();}}, {capture:true});
  on(window,'blur',()=>{if(recording){stop();render();}});
  on(document,'visibilitychange',()=>{if(document.hidden && recording){stop();render();}});
  const observer=new MutationObserver(()=>{if(!panel.classList.contains('open'))stop();});
  observer.observe(panel,{attributes:true,attributeFilter:['class']});
  return{render,clearSelected(){stop();save({...currentPrefs(),mappings:Object.fromEntries(Object.keys(currentPrefs().mappings).map(id=>[id,[]])),libraryMappings:Object.fromEntries(Object.keys(currentPrefs().libraryMappings).map(id=>[id,[]]))});},close(){stop();},cancelConfirmation(){if(confirmations.pending)stop();},dispose(){disposed=true;observer.disconnect();stop();}};
}
