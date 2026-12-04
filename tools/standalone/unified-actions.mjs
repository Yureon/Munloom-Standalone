// Use the actual native list action shell and focus manager. Projection buttons
// have no native IDs and never populate libraryActionTarget with an external ID.
import {closeListActionSheet} from './scripts/rebuild/features/library-list-actions.mjs';
import {activateModalFocus} from './scripts/rebuild/features/ui/modal-focus-manager.mjs';
import {button,labelText} from './source-ui.mjs';
export function unifiedActionItems(row,actions){
 return [
  {key:'open',label:row.kind==='remote-index'?'폴더로 이동':'열기',run:actions.read},
  {key:'favorite',label:row.favorite?'즐겨찾기 해제':'즐겨찾기 추가',run:actions.favorite},
  {key:'info',label:'작품 정보',run:actions.info},
  {key:'copy',label:'일반 서재에 복사',run:actions.copy},
 ].filter(item=>typeof item.run==='function');
}
export function closeUnifiedActionSheet(app){if(app?.state?.standaloneListActionCleanup)closeListActionSheet(app);}
export function openUnifiedActionSheet(app,row,actions,opener,current=()=>true){
 const {listActionOverlay:overlay,listActionSheet:sheet,listActionTitle:title,listActionSub:sub}=app.els||{};
 if(!overlay||!sheet||!title||!sub||!opener?.isConnected||!current())return false;
 const items=unifiedActionItems(row,actions);if(!items.length)return false;
 closeListActionSheet(app);
 const panel=document.createElement('div');panel.className='las-actions';panel.dataset.unifiedActions='true';
 const scroll=document.createElement('div');scroll.className='las-actions-scroll';
 const footer=document.createElement('div');footer.className='las-actions-critical';
 let used=false;const close=()=>closeListActionSheet(app);
 for(const item of items){const b=button(item.label,undefined,()=>{if(used)return;used=true;const valid=current()&&opener.isConnected;close();if(valid)void item.run(b);});b.className='las-btn';b.dataset.unifiedAction=item.key;scroll.append(b);}
 const cancel=button('취소',undefined,close);cancel.className='las-btn';cancel.dataset.unifiedAction='cancel';footer.append(cancel);panel.append(scroll,footer);
 // Preserve native title/subtitle and localization markers for the next open.
 const previous=[title,sub].map(el=>({el,text:el.textContent,had:el.hasAttribute('data-user-content')}));
 for(const el of [title,sub])el.dataset.userContent='';title.textContent=row.title||'';sub.textContent=actions.source||'';
 sheet.append(panel);sheet.dataset.standaloneProjection='true';app.state.libraryActionTarget=null;
 app.state.standaloneListActionCleanup=()=>{panel.remove();delete sheet.dataset.standaloneProjection;for(const {el,text,had} of previous){el.textContent=text;if(!had)el.removeAttribute('data-user-content');}};
 overlay.classList.add('open');app.state.libraryListActionDeactivateFocus=activateModalFocus({overlay,dialog:sheet,initialFocus:()=>scroll.querySelector('button'),returnFocus:opener,onRequestClose:close});return true;
}
