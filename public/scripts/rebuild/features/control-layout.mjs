import {makeDefaultToolbar} from './control-layout-defaults.mjs';
import {ensureDeferredUi} from '../core/feature-fragments.mjs';
import {toast} from './ui/notifications.mjs';
import {createToolbarMenu} from './control-toolbar-menu.mjs';
import {createControlLayoutSync} from './control-layout-sync.mjs';
import {loadLocal} from '../core/storage.mjs';
import {readLocalControlLayout} from '../local/control-layout-bridge.mjs';
import {LAYOUT_PROFILES,MAX_LAYOUT_ROWS,layoutProfile,normalizeControlLayout,resolveControlSlots,makeToolbarPreset,makeActionPreset} from './control-layout-model.mjs';
const KEY='controlLayout.v1';
const LOCAL_LIBRARY_UNAVAILABLE=new Set(['library-metadata-page-link','library-personal-trash-btn','library-logout-btn']);
const MANDATORY=new Set(['reader-toolbar-menu-btn','library-toolbar-menu-btn','list-action-cancel']);
const make=(tag,cls,text)=>{const node=document.createElement(tag);if(cls)node.className=cls;if(text)node.textContent=text;return node;};
const entryLabel=node=>node?.id==='toolbar-title'?'파일명':node?.getAttribute('aria-label')||node?.title||node?.textContent.trim()||node?.id||'';
const shortLabels={'toolbar-title':'파일명','reader-toolbar-menu-btn':'메뉴','library-toolbar-menu-btn':'메뉴','library-adult-toggle':'성인 표시','library-shortcut-btn':'단축키','library-settings-page-btn':'환경설정','library-local-page-link':'로컬 서재','library-metadata-page-link':'메타데이터','library-server-page-link':'서버 서재','library-personal-trash-btn':'내 휴지통','library-trash-btn':'파일 휴지통','library-logout-btn':'로그아웃','menu-btn':'서재','settings-btn':'설정','novel-search-btn':'검색','offline-ready-btn':'다운로드','bookmark-btn':'북마크','fs-btn':'전체 화면','theme-toggle-btn':'테마','reader-shortcut-quick-btn':'단축키','reader-chapter-toolbar-btn':'화 목차'};
export function installControlLayout(app){
 if(app.controlLayout)return app.controlLayout;
 const layoutLabels={...shortLabels,...(app.isLocalLibrary?{'library-local-page-link':'파일 추가','library-trash-btn':'휴지통'}:{})};
 const readerBar=document.querySelector('#toolbar .toolbar-bar'),libraryActions=document.querySelector('.library-header-actions');
 if(!readerBar&&!libraryActions)return;
 let readerActions=null;
 if(readerBar){readerBar.dataset.controlHeader='true';readerActions=make('div','control-toolbar-actions');for(const node of [...readerBar.querySelectorAll('button[id],a[id],#toolbar-title')])readerActions.append(node);readerBar.append(readerActions);}
 const groups={reader:readerActions,library:libraryActions},menus={};let disposed=false,openingEditor=false;
 libraryActions?.closest('.sb-header-row')?.setAttribute('data-control-header','true');
 for(const kind of ['reader','library'])if(groups[kind])menus[kind]=createToolbarMenu(groups[kind],kind,{async edit(){if(disposed||openingEditor)return;openingEditor=true;try{await ensureDeferredUi(app,'settings');if(!disposed){dialogProfile=activeProfile;openDialog('toolbar');}}catch(error){if(!disposed)toast(app,'error','상단바 편집 열기 실패',error.message||String(error));}finally{openingEditor=false;}}});

 const sheet=document.getElementById('list-action-sheet'),excluded=new Set(['library-header-more-btn','sidebar-close-btn']);
 const buttons={};
 for(const kind of ['reader','library']){
  const root=groups[kind];
  buttons[kind]=root?[...root.querySelectorAll('button[id],a[id],#toolbar-title')].filter(node=>!excluded.has(node.id)):[];
  if(app.isLocalLibrary){
   for(const node of buttons[kind])if(node.id==='offline-ready-btn'||(kind==='library'&&LOCAL_LIBRARY_UNAVAILABLE.has(node.id)))node.hidden=true;
   if(kind==='library')buttons[kind]=buttons[kind].filter(node=>!LOCAL_LIBRARY_UNAVAILABLE.has(node.id));
  }
  if(root){root.dataset.slotLayout='true';for(const node of buttons[kind])if(node.parentElement!==root)root.append(node);}
  menus[kind]?.update(buttons[kind]);
 }
 const sheetButtons=sheet?[...sheet.querySelectorAll('.las-actions .las-btn[id]')]:[];
 const subButtons=sheet?[...sheet.querySelectorAll('.las-submenu-actions .las-btn[id]')]:[];

 let model=normalizeControlLayout(app.isLocalLibrary?readLocalControlLayout(loadLocal(KEY,null)):loadLocal(KEY,null)),activeProfile=layoutProfile(window.innerWidth),resizeFrame=0,dialog=null,dialogProfile=activeProfile;
 function entries(kind,profileId=activeProfile){
  let profile=model[kind].profiles[profileId];const all=buttons[kind];if(profile.preset==='default'){const next=makeDefaultToolbar(kind,all.filter(node=>!node.hidden).map(node=>node.id),profile.columns);for(const node of all)if(!next.buttons.some(item=>item.id===node.id))next.buttons.push({id:node.id,visible:false,slot:null,span:kind==='library'&&node.id!=='library-shortcut-btn'&&node.id!=='library-toolbar-menu-btn'?2:1});if(JSON.stringify(next)!==JSON.stringify(profile)){profile=next;model[kind].profiles[profileId]=profile;}}const known=new Map(profile.buttons.map(item=>[item.id,item]));
  const existing=profile.buttons.filter(item=>all.some(node=>node.id===item.id));
  for(const node of all)if(!known.has(node.id)){const item={id:node.id,visible:profile.preset==='default'?false:true,slot:null,span:node.id==='toolbar-title'?Math.min(4,profile.columns):kind==='library'&&node.id!=='library-shortcut-btn'&&node.id!=='library-toolbar-menu-btn'?2:1};if(node===menus[kind]?.button)existing.unshift(item);else existing.push(item);}
  for(const item of existing)if(MANDATORY.has(item.id))item.visible=true;
  profile.buttons=existing;return existing;
 }
 function css(node,key,value){if(node.style.getPropertyValue(key)!==value)node.style.setProperty(key,value);}
 function visibility(node,hidden){const owned=node.dataset.controlHidden==='true',value=String(hidden);if(node.dataset.controlHidden!==value)node.dataset.controlHidden=value;if(hidden){if(node.style.getPropertyValue('display')!=='none'||node.style.getPropertyPriority('display')!=='important')node.style.setProperty('display','none','important');}else if(owned)node.style.removeProperty('display');}
 function applyToolbar(kind){
  const root=groups[kind];if(!root)return;
  const items=entries(kind),profile=model[kind].profiles[activeProfile],available=items.filter(item=>!document.getElementById(item.id)?.hidden);
  const placements=resolveControlSlots(available,profile.columns),positions=new Map(placements.map(item=>[item.id,item]));
  css(root,'--control-columns',String(profile.columns));if(root.dataset.controlProfile!==activeProfile)root.dataset.controlProfile=activeProfile;
  // Keep the actual node order aligned with the visible grid for keyboard navigation.
  const sorted=[...items].sort((a,b)=>(positions.get(a.id)?.slot??Infinity)-(positions.get(b.id)?.slot??Infinity));
  for(const item of sorted){const node=buttons[kind].find(node=>node.id===item.id),place=positions.get(item.id);visibility(node,item.visible===false);const slot=String(place?.slot||''),span=String(place?.span||item.span);if(node.dataset.controlSlot!==slot)node.dataset.controlSlot=slot;if(node.dataset.controlSpan!==span)node.dataset.controlSpan=span;css(node,'--control-row',String(place?.row||1));css(node,'--control-column',String(place?.column||1));css(node,'--control-span',String(place?.span||1));}
  const current=[...root.children].filter(node=>buttons[kind].includes(node));if(current.some((node,index)=>node.id!==sorted[index]?.id)){const focused=root.contains(document.activeElement)?document.activeElement:null;for(const item of sorted)root.append(buttons[kind].find(node=>node.id===item.id));if(focused&&document.activeElement!==focused)focused.focus({preventScroll:true});}
  menus[kind]?.update(buttons[kind]);
 }
 function sheetEntries(nodes){const known=new Map(model.sheet.buttons.map(item=>[item.id,item]));return nodes.map(node=>known.get(node.id)||{id:node.id,visible:true}).sort((a,b)=>{const x=model.sheet.buttons.indexOf(a),y=model.sheet.buttons.indexOf(b);if(MANDATORY.has(a.id))return 1;if(MANDATORY.has(b.id))return -1;return(x<0?999:x)-(y<0?999:y);});}
 function applySheet(){
  if(!sheet)return;delete sheet.dataset.sheetPosition;
  for(const key of ['--sheet-layout-width','--sheet-layout-target','--sheet-layout-mobile-submenu'])sheet.style.removeProperty(key);
  const scroll=sheet.querySelector('.las-actions-scroll');
  const arrange=(parent,nodes)=>{if(!parent)return;const current=[...parent.children].filter(node=>nodes.includes(node));if(current.length!==nodes.length||current.some((node,index)=>node!==nodes[index]))for(const node of nodes)parent.append(node);};
  const actions=sheetEntries(sheetButtons).map(item=>{const node=sheetButtons.find(node=>node.id===item.id);visibility(node,!MANDATORY.has(item.id)&&item.visible===false);return node;});arrange(scroll,actions.filter(node=>node.id!=='list-action-cancel'));
  const sub=sheetEntries(subButtons).map(item=>{const node=subButtons.find(node=>node.id===item.id);visibility(node,item.visible===false);return node;});arrange(sub[0]?.parentElement,sub);
 }
 function apply(){applyToolbar('reader');applyToolbar('library');applySheet();}
 let refreshDialog=null,syncStatus='서버 설정 확인 중…';
 function updateStatus(value){syncStatus=value;const node=dialog?.querySelector('[data-layout-sync-status]');if(node)node.textContent=value;}
 function save(kind,profile=dialogProfile,keepDefault=false){if(kind!=='sheet'&&!keepDefault)model[kind].profiles[profile].preset='custom';apply();sync.changed(model,kind,profile);}
 apply();
 const sync=createControlLayoutSync(app,{apply(value){const previous=model,before=JSON.stringify(model);model=value;apply();if(before===JSON.stringify(model))model=previous;else refreshDialog?.();},status:updateStatus});
 // Permission/feature availability is independent of user visibility. Repack only
 // when the native hidden state changes, never on our own grid/style mutations.
 const toolbarButtons=new Set([...buttons.reader,...buttons.library]);
 let availabilityChanged=false;
 const observer=new MutationObserver(()=>{
  availabilityChanged=true;
  scheduleApply();
 });
 for(const button of toolbarButtons)observer.observe(button,{attributeFilter:['hidden']});
 function scheduleApply(){
  if(resizeFrame || (!availabilityChanged && layoutProfile(window.innerWidth)===activeProfile))return;
  resizeFrame=requestAnimationFrame(()=>{
   resizeFrame=0;
   const profile=layoutProfile(window.innerWidth),profileChanged=profile!==activeProfile;
   if(!availabilityChanged&&!profileChanged)return;
   availabilityChanged=false;
   const before=refreshDialog&&!profileChanged?JSON.stringify(model):null;
   activeProfile=profile;
   applyToolbar('reader');
   applyToolbar('library');
   if(profileChanged||(before!==null&&before!==JSON.stringify(model)))refreshDialog?.();
  });
 }
 window.addEventListener('resize',scheduleApply);
 function select(values,current,label,onChange){const input=make('select','control-layout-select');input.setAttribute('aria-label',label);for(const [value,text] of values)input.append(new Option(text,String(value)));input.value=String(current);input.addEventListener('change',()=>onChange(input.value));return input;}
 function presetGroup(choices,choose){const group=make('div','control-layout-presets');group.setAttribute('role','group');group.setAttribute('aria-label','배치 프리셋');for(const [id,label] of choices){const button=make('button','',label);button.type='button';button.dataset.controlPreset=id;button.setAttribute('aria-label',label+' 프리셋 적용');button.addEventListener('click',()=>choose(id));group.append(button);}return group;}
 function closeDialog(){refreshDialog=null;dialog?.close();dialog?.remove();dialog=null;}
 function openDialog(section){
  if(!['toolbar','sheet'].includes(section)||dialog)return;
  dialog=make('dialog','control-layout-dialog');dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeDialog();}});dialog.setAttribute('aria-labelledby','control-layout-title');
  const header=make('div','control-layout-head'),heading=make('div','control-layout-heading'),title=make('h2','',section==='toolbar'?'상단바 슬롯 배치':'액션창 편집');title.id='control-layout-title';
  heading.append(title,make('p','',section==='toolbar'?'화면 폭에 맞춰 버튼을 배치합니다. 표시를 끈 버튼은 메뉴에서 사용할 수 있고, 메뉴 버튼은 항상 표시됩니다.':'액션의 순서와 표시 여부를 변경합니다. 권한에 따른 제한은 유지됩니다.'));
  const dismiss=make('button','control-layout-dismiss','✕');dismiss.type='button';dismiss.setAttribute('aria-label','배치 설정 닫기');dismiss.addEventListener('click',closeDialog);header.append(heading,dismiss);dialog.append(header);
  const syncLabel=make('p','control-layout-caption',syncStatus);syncLabel.dataset.layoutSyncStatus='true';syncLabel.setAttribute('role','status');dialog.append(syncLabel);
  const body=make('div','control-layout-body');dialog.append(body);
  function renderBody(){
   const focused=body.contains(document.activeElement)?document.activeElement.getAttribute('aria-label'):null,scroll=body.scrollTop;
   body.replaceChildren();
   if(section==='toolbar'){
    const profileRow=make('label','control-layout-option');profileRow.append(make('span','','화면 크기'),select(LAYOUT_PROFILES.map(profile=>[profile.id,profile.label+' · '+profile.range]),dialogProfile,'편집할 화면 크기',value=>{dialogProfile=value;renderBody();}));body.append(profileRow);
    body.append(make('p','control-layout-caption',`현재 화면: ${window.innerWidth}px · ${LAYOUT_PROFILES.find(profile=>profile.id===activeProfile).label}. ${app.isLocalLibrary?'':'화면 크기별 배치를 같은 계정에서 공유합니다.'}`));
    for(const kind of ['reader','library']){
     if(!buttons[kind].length)continue;
     const field=make('fieldset','control-layout-field');field.dataset.layoutKind=kind;field.append(make('legend','',kind==='reader'?'리더 상단 버튼':'서재 상단 버튼'));
     if(app.isLocalLibrary)field.append(make('p','control-layout-caption',kind==='library'?'로컬 서재 배치는 이 기기에만 저장됩니다.':'마지막으로 동기화한 버튼 배치를 사용합니다. 오프라인 변경은 다음 로그인에서 동기화됩니다.'));
     const items=entries(kind,dialogProfile),profile=model[kind].profiles[dialogProfile],recommended=LAYOUT_PROFILES.find(p=>p.id===dialogProfile).columns;
     field.append(presetGroup([['default','기본 · 한 줄'],['compact','간결하게'],['wide','넓게']],name=>{model[kind].profiles[dialogProfile]=makeToolbarPreset(kind,name,buttons[kind].map(node=>node.id),recommended);save(kind,dialogProfile,name==='default');renderBody();}));
     const columns=make('label','control-layout-option');columns.append(make('span','',`한 줄 슬롯 · 권장 ${recommended}칸`),select(Array.from({length:recommended-3},(_,i)=>[i+4,(i+4)+'칸']),profile.columns,kind+' 한 줄 슬롯 수',value=>{profile.columns=Number(value);save(kind);renderBody();}));field.append(columns);
     field.append(make('p','control-layout-caption','버튼을 선택한 뒤 빈 슬롯을 누르거나 끌어 놓으세요. 목록에서도 위치와 너비를 지정할 수 있습니다.'));
     const preview=make('div','control-slot-preview');preview.style.setProperty('--preview-columns',profile.columns);preview.setAttribute('aria-label',kind==='reader'?'리더 슬롯 미리보기':'서재 슬롯 미리보기');
     const placements=resolveControlSlots(items,profile.columns),highest=Math.max(profile.columns,...placements.map(p=>p.slot+p.span-1)),rows=Math.min(MAX_LAYOUT_ROWS,Math.ceil(highest/profile.columns)+1),occupied=new Map();
     for(const placed of placements)for(let n=placed.slot;n<placed.slot+placed.span;n++)occupied.set(n,placed);
     let selected=items.find(item=>item.visible!==false)?.id;
     const selection=make('p','control-layout-caption');selection.setAttribute('aria-live','polite');
     const choose=id=>{selected=id;const node=buttons[kind].find(node=>node.id===id);selection.textContent='선택: '+entryLabel(node);preview.querySelectorAll('[data-button-id]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.buttonId===id)));};
     const place=(id,slot)=>{const item=items.find(item=>item.id===id);if(!item)return;item.slot=slot;item.visible=true;const resolved=resolveControlSlots([item,...items.filter(other=>other!==item)],profile.columns);for(const position of resolved){const saved=items.find(candidate=>candidate.id===position.id);saved.slot=position.slot;saved.span=position.span;}save(kind);renderBody();};
     for(let slot=1;slot<=rows*profile.columns;slot++){
      const placed=occupied.get(slot);if(placed&&placed.slot!==slot)continue;
      const tile=make('button',placed?'control-slot-tile is-filled':'control-slot-tile',placed?entryLabel(buttons[kind].find(node=>node.id===placed.id)):String(slot));tile.type='button';tile.dataset.slot=String(slot);tile.style.gridColumn=((slot-1)%profile.columns+1)+' / span '+(placed?.span||1);tile.style.gridRow=String(Math.floor((slot-1)/profile.columns)+1);
      if(placed){tile.textContent='';tile.append(make('span','control-slot-label',layoutLabels[placed.id]||entryLabel(buttons[kind].find(node=>node.id===placed.id))));}
      tile.setAttribute('aria-label',placed?`${entryLabel(buttons[kind].find(node=>node.id===placed.id))} · ${slot}번 슬롯 · ${placed.span}칸`:`${slot}번 슬롯에 선택한 버튼 배치`);
      if(placed){tile.dataset.buttonId=placed.id;tile.draggable=true;tile.addEventListener('dragstart',event=>{event.dataTransfer.setData('text/plain',placed.id);choose(placed.id);});}
      tile.addEventListener('click',()=>placed?choose(placed.id):place(selected,slot));tile.addEventListener('dragover',event=>event.preventDefault());tile.addEventListener('drop',event=>{event.preventDefault();place(event.dataTransfer.getData('text/plain'),slot);});preview.append(tile);
     }
     field.append(preview,selection);if(selected)choose(selected);
     const list=make('div','control-layout-list');
     for(const item of items){const row=make('div','control-layout-item control-slot-item');row.dataset.buttonId=item.id;const node=buttons[kind].find(node=>node.id===item.id),label=entryLabel(node),tools=make('div','control-layout-tools');row.append(make('span','control-layout-item-label',label));
      const check=make('input');check.type='checkbox';check.checked=item.visible!==false;check.disabled=MANDATORY.has(item.id);check.setAttribute('aria-label',label+' 표시');check.addEventListener('change',()=>{item.visible=check.checked;save(kind);renderBody();});const visible=make('label','control-layout-visible');visible.append(check,make('span','','표시'));tools.append(visible);
      const position=placements.find(p=>p.id===item.id)?.slot||item.slot||1;
      tools.append(select(Array.from({length:profile.columns*rows},(_,i)=>[i+1,(i+1)+'번']),position,label+' 시작 슬롯',value=>place(item.id,Number(value))),select(Array.from({length:item.id==='toolbar-title'?profile.columns:4},(_,i)=>i+1).map(n=>[n,n+'칸']),item.span,label+' 너비',value=>{item.span=Number(value);place(item.id,position);}));row.append(tools);list.append(row);
     }
     field.append(list);body.append(field);
    }
   }
   if(section==='sheet'&&!sheet)body.append(make('p','control-layout-caption','액션창은 서재에서 사용할 수 있습니다. 서재에서 다시 열어 설정해 주세요.'));
   if(section==='sheet'&&sheet){
    body.append(presetGroup([['default','기본'],['reading','읽기 중심'],['files','파일 관리']],name=>{model.sheet=makeActionPreset(name,sheetButtons.map(node=>node.id),subButtons.map(node=>node.id));save('sheet');renderBody();}));
    for(const [label,nodes] of [['작품 액션',sheetButtons],['중복·판본 관리',subButtons]]){
     const field=make('fieldset','control-layout-field');field.append(make('legend','',label));const items=sheetEntries(nodes),list=make('div','control-layout-list');
     const commit=()=>{const ids=new Set(items.map(item=>item.id));model.sheet.buttons=[...model.sheet.buttons.filter(item=>!ids.has(item.id)),...items];save('sheet');renderBody();};
     items.forEach((item,index)=>{const node=nodes.find(node=>node.id===item.id),row=make('div','control-layout-item'),name=entryLabel(node),tools=make('div','control-layout-tools');row.dataset.actionId=item.id;row.append(make('span','control-layout-item-label',name));const visible=make('input');visible.type='checkbox';visible.checked=item.visible!==false;visible.disabled=MANDATORY.has(item.id);visible.setAttribute('aria-label',name+' 표시');visible.addEventListener('change',()=>{item.visible=visible.checked;commit();});tools.append(visible);
      for(const [symbol,delta] of [['↑',-1],['↓',1]]){const button=make('button','control-layout-move',symbol);button.type='button';button.setAttribute('aria-label',name+(delta<0?' 위로':' 아래로'));button.disabled=MANDATORY.has(item.id)||index+delta<0||index+delta>=items.length||MANDATORY.has(items[index+delta]?.id);button.addEventListener('click',()=>{[items[index],items[index+delta]]=[items[index+delta],items[index]];commit();});tools.append(button);}row.append(tools);list.append(row);});field.append(list);body.append(field);
    }
   }
   if(focused)[...body.querySelectorAll('[aria-label]')].find(node=>node.getAttribute('aria-label')===focused)?.focus({preventScroll:true});body.scrollTop=scroll;
  }
  refreshDialog=renderBody;renderBody();
  const footer=make('div','control-layout-footer'),reset=make('button','control-layout-reset','기본값 복원'),close=make('button','control-layout-done','완료');reset.type=close.type='button';reset.addEventListener('click',()=>{if(section==='toolbar'){for(const kind of ['reader','library']){if(!buttons[kind].length)continue;model[kind].profiles[dialogProfile]=normalizeControlLayout(null)[kind].profiles[dialogProfile];save(kind,dialogProfile,true);}}else{model.sheet={buttons:[]};save('sheet');}dialog.close();dialog.remove();dialog=null;openDialog(section);});close.addEventListener('click',closeDialog);footer.append(reset,close);dialog.append(footer);
  document.body.append(dialog);const opened=dialog;opened.addEventListener('close',()=>{opened.remove();if(dialog===opened){dialog=null;refreshDialog=null;}},{once:true});opened.showModal();
 }
 const onLauncher=event=>{const trigger=event.target?.closest?.('[data-layout-editor]');if(!trigger)return;event.preventDefault();dialogProfile=activeProfile;openDialog(trigger.dataset.layoutEditor);};document.addEventListener('click',onLauncher);
 app.controlLayout={apply,receiveShared:sync.receiveShared,stageOfflineResolution:sync.stageOfflineResolution,dispose(){disposed=true;sync.dispose();closeDialog();document.removeEventListener('click',onLauncher);observer.disconnect();window.removeEventListener('resize',scheduleApply);if(resizeFrame)cancelAnimationFrame(resizeFrame);for(const menu of Object.values(menus))menu.dispose();if(readerActions){for(const node of [...readerActions.children])readerBar.append(node);readerActions.remove();delete readerBar.dataset.controlHeader;}libraryActions?.closest('.sb-header-row')?.removeAttribute('data-control-header');}};return app.controlLayout;
}
