// Use the actual native list action shell and focus manager. Projection buttons
// have no native IDs and never populate libraryActionTarget with an external ID.
import {closeListActionSheet} from './scripts/rebuild/features/library-list-actions.mjs';
import {activateModalFocus} from './scripts/rebuild/features/ui/modal-focus-manager.mjs';
import {setSiteLanguageText} from './scripts/rebuild/features/settings/site-language-runtime.mjs';
function actionButton(label,run){const b=document.createElement('button');b.type='button';setSiteLanguageText(b,label);b.onclick=run;return b;}
export function unifiedActionItems(row,actions){
 return [
  {key:'open',label:row.kind==='remote-index'?'폴더로 이동':'열기',run:actions.read},
  {key:'favorite',label:row.favorite?'즐겨찾기 해제':'즐겨찾기 추가',run:actions.favorite},
  {key:'info',label:'작품 정보',run:actions.info},
  {key:'rename',label:'이름 변경',run:row.kind==='ordinary'?actions.rename:null},
  {key:'move',label:'이동',run:row.kind==='ordinary'?actions.move:null},
  {key:'copy',label:'일반 서재에 복사',run:actions.copy},
  {key:'stored-copy',label:'기기 저장본 열기',run:row.kind==='remote'&&row.hasStoredCopy?actions.storedCopy:null},
  {key:'remove',label:row.kind==='ordinary'?'휴지통으로 이동':row.kind==='opfs'?'보관본 삭제':'연결 기록 제거',run:['ordinary','linked','opfs','remote'].includes(row.kind)?actions.remove:null,danger:true},
 ].filter(item=>typeof item.run==='function');
}
// The same action list can be hosted inside a native dialog without trying to
// place a body-level overlay above the browser's top layer.
export function createUnifiedActionPanel(items,{onSelect,onCancel}){
 const panel=document.createElement('div');panel.className='las-actions';panel.dataset.unifiedActions='true';
 const scroll=document.createElement('div');scroll.className='las-actions-scroll';
 const footer=document.createElement('div');footer.className='las-actions-critical';
 let used=false;
 for(const item of items){const b=actionButton(item.label,()=>{if(used)return;used=true;onSelect(item,b);});b.className='las-btn';b.classList.toggle('danger',!!item.danger);b.dataset.unifiedAction=item.key;(item.danger?footer:scroll).append(b);}
 const cancel=actionButton('취소',()=>{if(used)return;used=true;onCancel();});cancel.className='las-btn';cancel.dataset.unifiedAction='cancel';footer.append(cancel);panel.append(scroll,footer);return panel;
}
export function closeUnifiedActionSheet(app){if(app?.state?.standaloneListActionCleanup)closeListActionSheet(app);}
export function openUnifiedActionSheet(app,row,actions,opener,current=()=>true){
 const {listActionOverlay:overlay,listActionSheet:sheet,listActionTitle:title,listActionSub:sub}=app.els||{};
 if(!overlay||!sheet||!title||!sub||!opener?.isConnected||!current())return false;
 const items=unifiedActionItems(row,actions);if(!items.length)return false;
 closeListActionSheet(app);
 const close=()=>closeListActionSheet(app);
 const panel=createUnifiedActionPanel(items,{onCancel:close,onSelect:(item,b)=>{const valid=current()&&opener.isConnected;close();if(valid)void item.run(b);}});
 // Preserve native title/subtitle and localization markers for the next open.
 const previous=[title,sub].map(el=>({el,text:el.textContent,had:el.hasAttribute('data-user-content')}));
 for(const el of [title,sub])el.dataset.userContent='';title.textContent=row.title||'';sub.textContent=actions.source||'';
 sheet.append(panel);sheet.dataset.standaloneProjection='true';app.state.libraryActionTarget=null;
 app.state.standaloneListActionCleanup=()=>{panel.remove();delete sheet.dataset.standaloneProjection;for(const {el,text,had} of previous){el.textContent=text;if(!had)el.removeAttribute('data-user-content');}};
 overlay.classList.add('open');app.state.libraryListActionDeactivateFocus=activateModalFocus({overlay,dialog:sheet,initialFocus:()=>panel.querySelector('button'),returnFocus:opener,onRequestClose:close});return true;
}
