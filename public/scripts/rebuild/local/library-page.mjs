import { installStandaloneGamepadNavigation } from '../features/metadata-gamepad.mjs';
import { installStandaloneKeyboardNavigation } from '../features/keyboard-modal-input.mjs';
import {installLocalFontControls} from './font-controls.mjs';
import {importLocalFile,readLocalCatalogSnapshot,deleteLocalBook,loadLocalState,updateLocalState,cleanupDeletedLocalProgress,subscribeLocalLibraryChanges} from './library-store.mjs';
import {localStorageCapacity,requestLocalPersistence} from './storage-capacity.mjs';
import {readLocalUiSettings,saveLocalUiSettings,clampCardWidth,LOCAL_UI_SETTINGS_KEY} from './library-ui-settings.mjs';
import '../../local-appearance-boot.js';
import {localCoverRenderer,showLocalBookInfo} from './book-presentation.mjs';
import {installLocalLibraryLayout} from './library-layout.mjs';
import {exportLocalTxt} from './txt-export.mjs';
installStandaloneGamepadNavigation();
if(location.pathname==='/local-library.html')installStandaloneKeyboardNavigation();
const mounts=new WeakMap();
let actionMenuSequence=0;
const SHELF_STATE='local-shelf.v2';
const LOCAL_FOLDER='로컬 폴더';
const EXPLORER_LOCAL_ROOT='@local-root';
const VALID_SCOPES=new Set(['all','favorites','recent']);
const VALID_SORTS=new Set(['added','title','recent','size']);
const nf=new Intl.NumberFormat('ko-KR');
const size=bytes=>bytes<1024*1024?(bytes/1024).toFixed(1)+' KB':bytes<1024**3?(bytes/1024**2).toFixed(1)+' MiB':(bytes/1024**3).toFixed(2)+' GiB';
// In selection mode a book link is a selection control, never a navigation.
// Calling preventDefault() in a second click listener does not prevent the
// first listener from running. Keep the decision in a single listener.
export function localBookLinkAction(event, selectionMode){
 if(selectionMode){event.preventDefault();return 'select';}
 if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return 'native';
 event.preventDefault();return 'read';
}
// Update only mounted selection controls; do not rebuild hundreds of cards or
// discard their cover object URLs for one selected item.
export function syncLocalSelectionChoices(grid, selectedBooks){
 for(const choice of grid.querySelectorAll('.local-selection-choice')){
  const selected=selectedBooks.has(choice.dataset.localSelectId);
  choice.setAttribute('aria-pressed',String(selected));
  choice.textContent=selected?'✓ 선택됨':'○ 선택';
 }
}
export function mountLocalLibrary(root=document,{embedded=false,initialView='shelf',onViewChange=()=>{},onCount=()=>{}}={}){
 const previous=mounts.get(root),element=root.querySelector('#local-library');if(previous?.element===element)return previous;previous?.dispose?.();
 let disposed=false;const globalDisposers=[];const globalOn=(target,type,handler)=>{target.addEventListener(type,handler);globalDisposers.push(()=>target.removeEventListener(type,handler));};
 const $=id=>root.querySelector('#'+id)||(embedded&&['local-delete-dialog','local-query'].includes(id)?document.getElementById(id):null);
 const required=['local-add-files','local-files','local-folder-files','local-add-folder','local-books','local-delete-dialog','local-drop-zone','local-query','local-sort','local-retry-app','local-message','local-empty','local-count','local-storage','local-all-count','local-favorites-count','local-recent-count','local-pathbar'];
 const missing=required.filter(id=>!$(id));
 if(missing.length)throw new Error('로컬 서재 UI 구성 요소 누락: '+missing.join(', '));
 $('local-delete-name')?.setAttribute('data-user-content','');
 const layout=installLocalLibraryLayout(root,{embedded});let latestCapacity=null;
 const VIEW_KEY='txt-reader.localLibraryView.v1';
 const validView=mode=>['shelf','files','explorer'].includes(mode)?mode:'shelf';
 let view=embedded?validView(initialView):'shelf',explorerPath='',books=[],busy=false,pendingDelete=[],selectionMode=false,selectedBooks=new Set(),scope='all',sort='added',shelf={favorites:[],recent:{}},progress={},visibleCards=240;
 const settingsDialog=embedded?document.getElementById('local-settings-dialog'):root.querySelector('#local-settings-dialog');
 // The offline-language override belongs to this browser, even when the
 // local shelf is opened as a tab of the authenticated server library.
 const languageSection=document.createElement('div');languageSection.className='local-settings-field';
 const languageLabel=document.createElement('label');languageLabel.textContent='오프라인 앱 언어';languageLabel.htmlFor='local-offline-language';
 const offlineSelect=document.createElement('select');offlineSelect.id='local-offline-language';
 const offlineLanguages=[['follow','최근 로그인 사용자 / 서버 기본값'],['auto','브라우저 언어'],['ko','한국어'],['en','English'],['site:ja','日本語'],['site:zh-cn','简体中文'],['site:zh-tw','繁體中文'],['site:es','Español'],['site:fr','Français'],['site:de','Deutsch'],['site:pt-br','Português'],['site:ru','Русский'],['site:vi','Tiếng Việt'],['site:id','Bahasa Indonesia'],['site:ar','العربية'],['site:cs','Čeština'],['site:el','Ελληνικά'],['site:hi','हिन्दी'],['site:it','Italiano'],['site:ms','Bahasa Melayu'],['site:nl','Nederlands'],['site:pl','Polski'],['site:ro','Română'],['site:sv','Svenska'],['site:th','ไทย'],['site:tr','Türkçe'],['site:uk','Українська']];
 for(const [value,label] of offlineLanguages){const option=document.createElement('option');option.value=value;option.textContent=label;offlineSelect.append(option);}
 try{const current=localStorage.getItem('txtReaderOfflineLanguage')||'follow';if(!offlineLanguages.some(([value])=>value===current)){const option=document.createElement('option');option.value=current;option.textContent=current;offlineSelect.append(option);}offlineSelect.value=current;}catch{}
 const languageHelp=document.createElement('p');languageHelp.textContent='이 브라우저에서 오프라인 서재·리더에만 적용합니다. 변경 후 오프라인 화면을 다시 불러옵니다.';
 languageSection.append(languageLabel,offlineSelect,languageHelp);
 settingsDialog?.querySelector('form .dialog-actions')?.before(languageSection);
 offlineSelect.addEventListener('change',()=>{try{localStorage.setItem('txtReaderOfflineLanguage',offlineSelect.value);}catch{}if(!embedded)location.reload();else message('오프라인 언어를 저장했습니다. 독립 로컬 서재를 다시 열면 적용됩니다.');});
 const settingsTrigger=root.querySelector('#local-settings-trigger');
 const cardSlider=settingsDialog?.querySelector('#local-card-size');
 const cardOutput=settingsDialog?.querySelector('#local-card-size-value');
 const cardContainer=embedded?root.querySelector('#local-library'):root.querySelector('#local-library');
 const fallbackCardWidth=160;
 const localPresets={small:128,default:160,large:208},presetButtons=[];
 function previewCardWidth(value){
  const width=clampCardWidth(value,fallbackCardWidth);
  cardContainer?.style.setProperty('--local-card-width',width+'px');
  if(cardSlider)cardSlider.value=String(width);
  if(cardOutput)cardOutput.textContent=width+'px 기준';
  presetButtons.forEach(button=>button.setAttribute('aria-pressed',String(localPresets[button.dataset.localCardPreset]===width)));
 }
 function applyCardWidth(){previewCardWidth(readLocalUiSettings().cardWidth??fallbackCardWidth);}
 if(cardSlider){
  const group=document.createElement('div');group.className='local-card-presets';group.setAttribute('role','group');group.setAttribute('aria-label','로컬 카드 크기 프리셋');
  for(const [key,label] of [['small','작게'],['default','기본'],['large','크게']]){const button=document.createElement('button');button.type='button';button.textContent=label;button.dataset.localCardPreset=key;presetButtons.push(button);group.append(button);button.addEventListener('click',()=>{previewCardWidth(localPresets[key]);if(!saveLocalUiSettings(localPresets[key]))message('카드 크기를 저장할 수 없습니다. 브라우저 저장소 권한을 확인해 주세요.',true);});}
  cardSlider.before(group);
 }
 applyCardWidth();
 const fontControls=installLocalFontControls(root,settingsDialog,{embedded,applyAppearance});
 if(settingsTrigger&&settingsDialog){settingsTrigger.addEventListener('click',()=>{applyCardWidth();void fontControls.refresh();settingsDialog.showModal();});}

 if(cardSlider)cardSlider.addEventListener('input',()=>previewCardWidth(cardSlider.value));
 if(cardSlider)cardSlider.addEventListener('change',()=>{previewCardWidth(cardSlider.value);if(!saveLocalUiSettings(clampCardWidth(cardSlider.value,fallbackCardWidth)))message('카드 크기를 저장할 수 없습니다. 브라우저 저장소 권한을 확인해 주세요.',true);});
 // Controls are shared by the standalone shelf and the embedded local tab.
 const selectionBar=document.createElement('div');selectionBar.className='local-bulk-bar';selectionBar.hidden=true;
 const toggleSelect=document.createElement('button');toggleSelect.type='button';toggleSelect.textContent='여러 항목 선택';toggleSelect.className='local-bulk-toggle';
 const selectAll=document.createElement('button');selectAll.type='button';selectAll.textContent='표시 항목 전체 선택';
 const deleteSelected=document.createElement('button');deleteSelected.type='button';deleteSelected.className='danger';deleteSelected.textContent='선택 삭제';
 const stopSelect=document.createElement('button');stopSelect.type='button';stopSelect.textContent='선택 종료';
 const selectionCount=document.createElement('span');selectionCount.className='local-bulk-count';
 selectionBar.append(selectionCount,selectAll,deleteSelected,stopSelect);
 const controls=root.querySelector('.local-shelf-controls');controls?.append(toggleSelect,selectionBar);
 function updateSelectionControls(){selectionBar.hidden=!selectionMode;toggleSelect.hidden=selectionMode;selectionCount.textContent=selectedBooks.size+'권 선택';deleteSelected.disabled=!selectedBooks.size||busy;}
 function syncSelection(){syncLocalSelectionChoices($('local-books'),selectedBooks);updateSelectionControls();}
 function toggleSelectedBook(id){if(selectedBooks.has(id))selectedBooks.delete(id);else selectedBooks.add(id);syncSelection();}
 toggleSelect.addEventListener('click',()=>{selectionMode=true;selectedBooks.clear();render();});
 stopSelect.addEventListener('click',()=>{selectionMode=false;selectedBooks.clear();render();});
 selectAll.addEventListener('click',()=>{for(const b of visibleBooks())selectedBooks.add(b.id);syncSelection();});
 deleteSelected.addEventListener('click',()=>{if(!selectedBooks.size)return;pendingDelete=[...selectedBooks];$('local-delete-name').textContent=pendingDelete.length+'권';$('local-delete-dialog').returnValue='cancel';$('local-delete-dialog').showModal();});
 globalOn($('local-delete-dialog'),'cancel',()=>{$('local-delete-dialog').returnValue='cancel';});
 async function saveTxt(book){if(busy||disposed)return;busy=true;const controller=new AbortController();exportAbort=controller;
  try{message('TXT 추출 중 · '+book.title);const result=await exportLocalTxt(book.id,{book,signal:controller.signal});if(result&&!result.cancelled)message('TXT 추출 완료 · '+result.filename);else message('TXT 추출 취소');}
  catch(error){if(controller.signal.aborted||error.name==='AbortError')message('TXT 추출 취소');else message('TXT 추출 실패 · '+error.message,true);}
  finally{if(exportAbort===controller)exportAbort=null;busy=false;if(!disposed)updateSelectionControls();}
 }
 const covers=localCoverRenderer();let importAbort=null,exportAbort=null;
 let actionDialog=null,actionBook=null,actionTrigger=null;
 function closeBookActions(restoreFocus=true){
  const trigger=actionTrigger;actionBook=null;actionTrigger=null;
  trigger?.setAttribute('aria-expanded','false');
  if(actionDialog?.open)actionDialog.close();
  if(restoreFocus&&trigger?.isConnected)trigger.focus({preventScroll:true});
 }
 function openBookActions(book,trigger){
  if(disposed)return;
  if(!actionDialog){
   const dialog=document.createElement('dialog');actionDialog=dialog;
   dialog.id='local-book-actions-dialog-'+(++actionMenuSequence);dialog.className='local-book-actions-dialog';
   dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');
   const heading=document.createElement('div');heading.className='local-action-heading';
   const title=document.createElement('h2');title.dataset.userContent='';title.id=dialog.id+'-title';dialog.setAttribute('aria-labelledby',title.id);
   const close=document.createElement('button');close.type='button';close.className='local-action-close';close.textContent='×';close.setAttribute('aria-label','메뉴 닫기');close.addEventListener('click',()=>closeBookActions());heading.append(title,close);
   const list=document.createElement('div');list.className='local-action-list';
   for(const [kind,label,icon,cls]of [['info','작품 정보 · 메타데이터','ⓘ','local-action-info'],['export','TXT 추출','↓','local-txt-export'],['delete','삭제','⌫','local-delete']]){
    const button=document.createElement('button');button.type='button';button.className=cls;
    const symbol=document.createElement('span');symbol.className='local-action-icon';symbol.setAttribute('aria-hidden','true');symbol.textContent=icon;
    const text=document.createElement('span');text.textContent=label;button.append(symbol,text);
    button.addEventListener('click',()=>{
     const selected=actionBook;if(!selected||disposed)return;closeBookActions(kind==='export');
     if(kind==='info')void showLocalBookInfo(selected);
     else if(kind==='export')void saveTxt(selected);
     else{pendingDelete=[selected.id];$('local-delete-name').textContent=selected.title;$('local-delete-dialog').returnValue='cancel';$('local-delete-dialog').showModal();}
    });list.append(button);
   }
   dialog.append(heading,list);document.body.append(dialog);
   dialog.addEventListener('close',()=>{if(!dialog.open)closeBookActions();});
   dialog.addEventListener('cancel',event=>{event.preventDefault();closeBookActions();});
   dialog.addEventListener('click',event=>{if(event.target!==dialog)return;const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)closeBookActions();});
   dialog.addEventListener('keydown',event=>{
    if(event.defaultPrevented)return;
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeBookActions();return;}
    if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
    event.preventDefault();event.stopPropagation();const buttons=[...dialog.querySelectorAll('button:not(:disabled)')],index=buttons.indexOf(document.activeElement);
    const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(index+(event.key==='ArrowUp'?-1:1)+buttons.length)%buttons.length;buttons[next]?.focus();
   });
  }
  closeBookActions(false);actionBook=book;actionTrigger=trigger;
  actionDialog.querySelector('h2').textContent=book.title;trigger.setAttribute('aria-controls',actionDialog.id);trigger.setAttribute('aria-expanded','true');
  actionDialog.showModal();const anchor=trigger.getBoundingClientRect(),r=actionDialog.getBoundingClientRect(),gap=12;
  actionDialog.style.setProperty('left',Math.max(gap,Math.min(innerWidth-r.width-gap,anchor.right-r.width))+'px','important');
  actionDialog.style.setProperty('top',Math.max(gap,Math.min(innerHeight-r.height-gap,anchor.bottom+r.height+8<=innerHeight?anchor.bottom+8:anchor.top-r.height-8))+'px','important');
  actionDialog.querySelector('.local-action-info').focus({preventScroll:true});
 }
 globalDisposers.push(()=>{closeBookActions(false);actionDialog?.remove();actionDialog=null;});
 globalOn(window,'resize',()=>closeBookActions());
 globalOn(window,'pagehide',()=>{closeBookActions(false);importAbort?.abort();exportAbort?.abort();covers.clear();});
 const favorites=()=>new Set(shelf.favorites||[]);
 function savedProgress(){
  try{const raw=localStorage.getItem('txt-reader.rebuild.scope.!device-local-library-v1!.progress');
   const parsed=JSON.parse(raw||'null');return parsed&&typeof parsed==='object'?parsed:{};
  }catch{return {};}
 }
 function readingSnapshot(id){return progress.byNovel?.[id]||(progress.lastRead?.novelId===id?progress.lastRead:null);}
 function readingPercent(snapshot){
  if(!snapshot)return null;
  const explicit=Number(snapshot.documentRatio);
  if(Number.isFinite(explicit))return Math.round(Math.max(0,Math.min(1,explicit))*100);
  return Math.round(Math.max(0,Math.min(1,((Number(snapshot.chunk)||1)-1+(Number(snapshot.ratio)||0))/Math.max(1,Number(snapshot.totalChunks)||1)))*100);
 }
 function message(text,error=false){if(disposed)return;$('local-message').textContent=text;$('local-message').dataset.error=String(error);}
 // StorageManager measures the whole origin, not just this reader's IndexedDB.
 // Never claim the reported difference is a guaranteed writable capacity.
 let capacityRequest,capacityDirty=false;
 function updateCapacity(){
  if(disposed)return Promise.resolve();capacityDirty=true;
  if(!capacityRequest)capacityRequest=(async()=>{
   do{capacityDirty=false;
    const capacity=await localStorageCapacity();if(disposed)return;
    // A write/return event arrived during this estimate. Re-read once rather
    // than painting an outdated sample or running estimates in parallel.
    if(capacityDirty)continue;
    const status=$('local-quota'),button=$('local-persist');if(!status)return;
    latestCapacity=capacity;layout.update(capacity,books.reduce((n,b)=>n+(Number(b.storedBytes)||0),0));
    status.textContent=capacity.quota===null||capacity.usage===null
     ?'브라우저 저장 공간 정보는 이 환경에서 제공되지 않습니다.'
     :'이 사이트 사용량 '+size(capacity.usage)+' / 할당량 약 '+size(capacity.quota)+' (여유 추정 '+size(capacity.available)+')';
    if(capacity.persistent===true){const protectedNote=document.createElement('span');protectedNote.textContent=' · 저장 데이터 보호 승인됨';status.append(protectedNote);}
    if(button){button.hidden=!capacity.canRequestPersistence||capacity.persistent===true;button.disabled=false;}
   }while(capacityDirty&&!disposed);
  })().finally(()=>{capacityRequest=null;});return capacityRequest;
 }
 function bookCard(book,isFavorite,openedAt){
  const article=document.createElement('article');article.className='local-book';article.dataset.novelId=book.id;
  const href='/local-reader.html?novelId='+encodeURIComponent(book.id)+(embedded?'&from=server-library&returnView=shelf&returnLocal=1':'');
  const link=document.createElement('a');link.className='local-read';link.href=href;link.setAttribute('aria-label',book.title+' 읽기');
  link.addEventListener('click',async event=>{
   const action=localBookLinkAction(event,selectionMode);
   if(action==='select'){toggleSelectedBook(book.id);return;}
   if(action==='native')return;
   try{await updateLocalState(SHELF_STATE,current=>({...current,recent:{...(current.recent||{}),[book.id]:Date.now()}}));}catch{}
   if(!disposed)location.assign(href);
  });
  const cover=document.createElement('span');cover.className='local-cover';
  let hash=0;for(const char of book.title)hash=(hash*31+char.charCodeAt(0))|0;
  cover.style.setProperty('--cover-hue',String(Math.abs(hash)%360));
  const glyph=document.createElement('span');glyph.className='local-cover-letter';glyph.dataset.userContent='';glyph.textContent=Array.from(book.title.trim())[0]||'T';
  const marker=document.createElement('span');marker.className='local-cover-type';marker.textContent='TXT · 로컬';cover.append(glyph,marker);
  const copy=document.createElement('span');copy.className='local-card-copy';
  const title=document.createElement('span');title.className='local-book-title';title.dataset.userContent='';title.title=book.title;title.textContent=book.title;
  const snapshot=readingSnapshot(book.id),percent=readingPercent(snapshot);
  if(percent!==null){const bar=document.createElement('span');bar.className='local-cover-progress';const fill=document.createElement('span');fill.style.width=percent+'%';bar.append(fill);cover.append(bar);}
  const meta=document.createElement('span');meta.className='local-book-meta';meta.textContent=size(book.size)+' · '+(percent!==null?'진행 '+percent+'%':book.encoding.toUpperCase())+(openedAt?' · 최근 열람':'');
  if(book.hasLocalCover){const image=document.createElement('img');image.className='local-cover-image';image.dataset.localCoverId=book.id;if(book.localCoverKey&&book.localCoverKey!==book.id)image.dataset.localCoverKey=book.localCoverKey;image.alt='';image.decoding='async';cover.append(image);}
  const author=document.createElement('span');author.className='local-book-author';author.dataset.userContent='';author.textContent=book.author||'';
  copy.append(title,author,meta);link.append(cover,copy);
  const actions=document.createElement('div');actions.className='local-book-actions';
  const fav=document.createElement('button');fav.type='button';fav.className='local-favorite';fav.textContent=isFavorite?'★':'☆';fav.setAttribute('aria-pressed',String(isFavorite));fav.setAttribute('aria-label',book.title+(isFavorite?' 즐겨찾기 해제':' 즐겨찾기 등록'));fav.title=fav.getAttribute('aria-label');
  fav.addEventListener('click',async()=>{fav.disabled=true;try{
   const next=await updateLocalState(SHELF_STATE,current=>{const favs=new Set(current.favorites||[]);if(favs.has(book.id))favs.delete(book.id);else favs.add(book.id);return{...current,favorites:[...favs]};});
   if(disposed)return;shelf=next;
   // Favorites-only filtering changes the rows, so it still needs render().
   if(scope==='favorites'){render();return;}
   if(!fav.isConnected)return; // A concurrent refresh already replaced this card.
   const nextFavs=new Set(next.favorites||[]),isFav=nextFavs.has(book.id);
   fav.textContent=isFav?'★':'☆';fav.setAttribute('aria-pressed',String(isFav));
   fav.setAttribute('aria-label',book.title+(isFav?' 즐겨찾기 해제':' 즐겨찾기 등록'));
   fav.title=fav.getAttribute('aria-label');
   $('local-favorites-count').textContent=nf.format(books.filter(item=>nextFavs.has(item.id)).length);
   fav.disabled=false;
  }catch(error){message(error.message,true);fav.disabled=false;}});
  if(selectionMode){
   const choice=document.createElement('button');choice.type='button';choice.className='local-selection-choice';choice.dataset.localSelectId=book.id;choice.setAttribute('aria-pressed',String(selectedBooks.has(book.id)));choice.textContent=selectedBooks.has(book.id)?'✓ 선택됨':'○ 선택';choice.addEventListener('click',()=>toggleSelectedBook(book.id));article.append(choice);
  }
  const menu=document.createElement('button');menu.type='button';menu.className='local-book-info';menu.textContent='⋯';menu.title='작품 메뉴';menu.setAttribute('aria-label',book.title+' 메뉴');menu.setAttribute('aria-haspopup','dialog');menu.setAttribute('aria-expanded','false');menu.addEventListener('click',()=>openBookActions(book,menu));
  actions.append(fav,menu);article.append(link,actions);return article;
 }
 function normalizeFolder(book){return String(book.folderPath||'').split('/').filter(part=>part&&part!=='.'&&part!=='..').slice(0,20).join('/');}
 function fileRow(book,fav,openedAt,explorer=false){
  const card=bookCard(book,fav,openedAt),row=document.createElement('div');
  row.className=explorer?'local-explorer-row local-explorer-file':'local-tree-file';
  const link=card.querySelector('.local-read'),actions=card.querySelector('.local-book-actions');
  link.replaceChildren();link.className='local-file-link';link.dataset.userContent='';link.textContent=book.title+'.txt';link.title=book.title;
  actions.className='local-file-commands';
  const symbol=document.createElement('span');symbol.className='local-file-symbol';symbol.textContent='▤';symbol.setAttribute('aria-hidden','true');
  const meta=document.createElement('span');meta.className='local-file-meta';meta.textContent=size(book.size);
  const label=document.createElement('span');label.className='local-explorer-name';label.append(symbol,link);
  row.append(explorer?label:symbol);
  if(!explorer)row.append(link);
  row.append(meta,actions);if(selectionMode){const choice=card.querySelector('.local-selection-choice');if(choice)row.append(choice);}
  return row;
 }
 function folderTree(list,fav,recent){
  const rootNode={name:LOCAL_FOLDER,children:new Map(),files:[],count:0};
  for(const book of list){let node=rootNode;node.count++;
   for(const part of normalizeFolder(book).split('/').filter(Boolean)){
    if(!node.children.has(part))node.children.set(part,{name:part,children:new Map(),files:[],count:0});
    node=node.children.get(part);node.count++;
   }node.files.push(book);
  }
  const makeNode=(node,depth=0)=>{
   const details=document.createElement('details');details.className='local-tree-folder';details.open=depth<=1;
   const summary=document.createElement('summary'),icon=document.createElement('span'),name=document.createElement('span'),count=document.createElement('span');
   icon.className='local-folder-icon';icon.textContent='▣';name.textContent=node.name;if(depth>0)name.dataset.userContent='';count.className='local-folder-count';count.textContent=nf.format(node.count)+'권';
   summary.append(icon,name,count);
   const children=document.createElement('div');children.className='local-tree-children';
   for(const folder of [...node.children.values()].sort((a,b)=>a.name.localeCompare(b.name,'ko')))children.append(makeNode(folder,depth+1));
   for(const book of node.files)children.append(fileRow(book,fav.has(book.id),recent[book.id]));
   details.append(summary,children);return details;
  };
  $('local-books').append(makeNode(rootNode));
 }
 function renderExplorer(list,fav,recent,query){
  const folders=new Set(),files=[];
  const insideLocal=explorerPath===EXPLORER_LOCAL_ROOT||explorerPath.startsWith(EXPLORER_LOCAL_ROOT+'/');
  const folderPath=insideLocal?explorerPath.slice(EXPLORER_LOCAL_ROOT.length).replace(/^\//,''):'';
  for(const book of list){const folder=normalizeFolder(book);
   if(query){files.push(book);continue;}
   if(folder===folderPath)files.push(book);
   else if(folder.startsWith(folderPath?folderPath+'/':'')){
    const remainder=folder.slice(folderPath?folderPath.length+1:0).split('/')[0];if(remainder)folders.add(remainder);
   }
  }
  const bar=$('local-pathbar');bar.hidden=false;bar.replaceChildren();
  const parts=folderPath?folderPath.split('/'):[];
  const crumb=(name,path)=>{const button=document.createElement('button');button.type='button';button.className='local-crumb';if(path.startsWith(EXPLORER_LOCAL_ROOT+'/'))button.dataset.userContent='';button.textContent=name;button.addEventListener('click',()=>{explorerPath=path;render();});return button;};
  bar.append(crumb('최상위 폴더',''));
  if(insideLocal||query){const sep=document.createElement('span');sep.className='local-path-divider';sep.textContent='›';bar.append(sep,crumb(LOCAL_FOLDER,EXPLORER_LOCAL_ROOT));}
  let built=EXPLORER_LOCAL_ROOT;for(const part of parts){built+='/'+part;const sep=document.createElement('span');sep.className='local-path-divider';sep.textContent='›';bar.append(sep,crumb(part,built));}
  if(query){const sep=document.createElement('span');sep.className='local-path-divider';sep.textContent='›';bar.append(sep,document.createTextNode('검색 결과'));}
  const header=document.createElement('div');header.className='local-explorer-header';for(const title of ['이름','크기','작업']){const cell=document.createElement('span');cell.textContent=title;header.append(cell);} $('local-books').append(header);
  if(!insideLocal&&!query){
   const button=document.createElement('button');button.type='button';button.className='local-explorer-row local-explorer-folder';
   const icon=document.createElement('span');icon.className='local-file-symbol';icon.textContent='▣';icon.setAttribute('aria-hidden','true');
   const name=document.createElement('span');name.className='local-explorer-name';name.append(icon,document.createTextNode(' '+LOCAL_FOLDER));
   const kind=document.createElement('span');kind.className='local-explorer-size';kind.textContent=nf.format(list.length)+'권';
   button.append(name,kind);button.addEventListener('click',()=>{explorerPath=EXPLORER_LOCAL_ROOT;render();});$('local-books').append(button);
   return 1;
  }
  for(const folder of [...folders].sort((a,b)=>a.localeCompare(b,'ko'))){
   const nextPath=EXPLORER_LOCAL_ROOT+(folderPath?'/'+folderPath:'')+'/'+folder;
   const button=document.createElement('button');button.type='button';button.className='local-explorer-row';
   const icon=document.createElement('span');icon.className='local-file-symbol';icon.textContent='▣';icon.setAttribute('aria-hidden','true');
   const name=document.createElement('span');name.className='local-explorer-name';name.dataset.userContent='';name.append(icon,document.createTextNode(' '+folder));
   const kind=document.createElement('span');kind.className='local-explorer-size';kind.textContent='폴더';
   button.append(name,kind);button.addEventListener('click',()=>{explorerPath=nextPath;render();});$('local-books').append(button);
  }
  for(const book of files)$('local-books').append(fileRow(book,fav.has(book.id),recent[book.id],true));
  return folders.size+files.length;
 }
 function setView(next){
  // The independent/offline library is deliberately card-only. Server library
  // may present the same local files in its native tree/explorer view.
  const selected=embedded?validView(next):'shelf';
  if(selected!==view&&selected==='explorer')explorerPath='';
  view=selected;visibleCards=240;
  if(embedded){try{localStorage.setItem(VIEW_KEY,view);}catch{}}
  onViewChange(view);render();}
 function render(){if(disposed)return;closeBookActions(false);
  if(embedded&&root.hidden){onCount(books.length);return;}
  const query=$('local-query').value.trim().toLocaleLowerCase(),fav=favorites(),recent={...(shelf.recent||{})};
  for(const [id,snap] of Object.entries(progress.byNovel||{}))if(Number(snap?.ts)>Number(recent[id]||0))recent[id]=Number(snap.ts);
  if(progress.lastRead?.novelId&&Number(progress.lastRead.ts)>Number(recent[progress.lastRead.novelId]||0))recent[progress.lastRead.novelId]=Number(progress.lastRead.ts);
  const candidates=books.filter(book=>[book.title,book.author,...(book.tags||[])].filter(Boolean).join(' ').toLocaleLowerCase().includes(query)&& (scope==='all'||(scope==='favorites'?fav.has(book.id):!!recent[book.id])));
  candidates.sort((a,b)=>{
   if(sort==='title')return a.title.localeCompare(b.title,'ko');
   if(sort==='size')return b.size-a.size||a.title.localeCompare(b.title,'ko');
   if(sort==='recent')return (recent[b.id]||0)-(recent[a.id]||0)||b.addedAt-a.addedAt;
   return b.addedAt-a.addedAt||a.title.localeCompare(b.title,'ko');
  });
  $('local-books').replaceChildren();$('local-count').textContent=nf.format(books.length)+'권';$('local-storage').textContent='로컬 TXT 원문 기준 약 '+size(books.reduce((n,book)=>n+(Number(book.storedBytes)||0),0))+' · 브라우저 사용량과 별도';
  $('local-all-count').textContent=nf.format(books.length);$('local-favorites-count').textContent=nf.format(books.filter(book=>fav.has(book.id)).length);$('local-recent-count').textContent=nf.format(books.filter(book=>!!recent[book.id]).length);onCount(books.length);
  for(const tab of root.querySelectorAll('.local-scope')){const active=tab.dataset.scope===scope;tab.classList.toggle('active',active);tab.setAttribute('aria-selected',String(active));tab.tabIndex=active?0:-1;}
  const grid=$('local-books');grid.dataset.view=view;
  for(const button of root.querySelectorAll('[data-local-view]')){button.hidden=!embedded;const active=button.dataset.localView===view;button.classList.toggle('active',active);button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;}
  $('local-pathbar').hidden=view!=='explorer';
  lastVisibleBooks=candidates;updateSelectionControls();
  const shown=view==='files'?(candidates.length?(folderTree(candidates,fav,recent),candidates.length):0):view==='explorer'?renderExplorer(candidates,fav,recent,query):candidates.length;
  $('local-empty').hidden=shown>0;
  $('local-empty').textContent=query?'검색 결과가 없습니다.':scope==='favorites'?'즐겨찾기로 표시한 작품이 없습니다.':scope==='recent'?'이 기기에서 읽은 작품이 없습니다.':'아직 등록된 작품이 없습니다. TXT 파일을 추가해 보세요.';
  // Bound card DOM creation for large local collections. The complete set
  // remains searchable/sortable without allocating thousands of cover nodes.
  if(view==='shelf')for(const book of candidates.slice(0,visibleCards))$('local-books').append(bookCard(book,fav.has(book.id),recent[book.id]));
  const more=$('local-load-more');
  if(more){more.hidden=view!=='shelf'||candidates.length<=visibleCards;more.textContent='더 보기 ('+nf.format(Math.min(240,Math.max(0,candidates.length-visibleCards)))+'권)';}

  covers.mount($('local-books'));layout.update(latestCapacity,books.reduce((n,b)=>n+(Number(b.storedBytes)||0),0));
 }
 let lastVisibleBooks=[];function visibleBooks(){return lastVisibleBooks;}
 let refreshRequest,refreshDirty=false,catalogSnapshot=null;
 function refresh(){
  if(disposed)return Promise.resolve();refreshDirty=true;
  if(!refreshRequest)refreshRequest=(async()=>{
   do{refreshDirty=false;const [value,prefs]=await Promise.all([readLocalCatalogSnapshot(catalogSnapshot),loadLocalState(SHELF_STATE)]);if(disposed)return;
    // Coalescing must retain invalidations that arrive after the read began.
    if(refreshDirty)continue;catalogSnapshot=value;books=value.rows.filter(book=>!book.localDeletedAt);shelf=prefs||{favorites:[],recent:{}};progress=savedProgress();render();
   }while(refreshDirty&&!disposed);
  })().finally(()=>{refreshRequest=null;if(refreshDirty&&!disposed)void refresh();});return refreshRequest;
 }
 async function addFiles(files){
  if(busy||!files?.length)return;busy=true;importAbort=new AbortController();for(const id of ['local-add-files','local-add-folder','local-files','local-folder-files'])$(id).disabled=true;let added=0,duplicates=0;const failures=[];
  try{
   const batch=Array.from(files).slice(0,100);if(files.length>100)failures.push('한 번에 100개까지 추가할 수 있습니다. 나머지 파일은 다시 선택해 주세요.');
   for(const [index,file] of batch.entries()){
    if(importAbort.signal.aborted)break;
    message('파일 추가 중 '+(index+1)+'/'+batch.length+' · '+file.name);
    try{
     let lastUpdate=0;
     const result=await importLocalFile(file,$('local-encoding').value,{signal:importAbort.signal,onProgress:(done,total)=>{
      if(done!==total&&Date.now()-lastUpdate<350)return;lastUpdate=Date.now();
      message('파일 추가 중 '+(index+1)+'/'+batch.length+' · '+file.name+' ('+Math.round(done/Math.max(1,total)*100)+'%)');
     }});
     result.duplicate?duplicates++:added++;
    }catch(error){failures.push(file.name+': '+error.message);}
   }
   await refresh();await updateCapacity();message('추가 '+added+'권'+(duplicates?' · 중복 '+duplicates+'권 제외':'')+(failures.length?'\n'+failures.slice(0,5).join('\n')+(failures.length>5?'\n외 '+(failures.length-5)+'건':''):''),failures.length>0);
  }finally{busy=false;importAbort=null;if(disposed)return;for(const id of ['local-add-files','local-add-folder','local-files','local-folder-files'])$(id).disabled=false;$('local-files').value='';$('local-folder-files').value='';}
 }
 $('local-add-files').addEventListener('click',()=>$('local-files').click());
 $('local-add-folder').addEventListener('click',()=>$('local-folder-files').click());
 $('local-folder-files').addEventListener('change',()=>addFiles($('local-folder-files').files).catch(error=>message(error.message,true)));
 for(const button of root.querySelectorAll('[data-local-view]'))button.addEventListener('click',()=>setView(button.dataset.localView));
 $('local-files').addEventListener('change',()=>addFiles($('local-files').files).catch(error=>message(error.message,true)));
 $('local-query').addEventListener('input',()=>{visibleCards=240;render();});
 for(const tab of root.querySelectorAll('.local-scope'))tab.addEventListener('click',()=>{if(VALID_SCOPES.has(tab.dataset.scope)){scope=tab.dataset.scope;visibleCards=240;render();}});
 $('local-sort').addEventListener('change',()=>{sort=VALID_SORTS.has($('local-sort').value)?$('local-sort').value:'added';visibleCards=240;render();});
 const drop=$('local-drop-zone');drop.addEventListener('dragover',event=>{event.preventDefault();event.stopPropagation();drop.classList.add('is-dragging');});drop.addEventListener('dragleave',()=>drop.classList.remove('is-dragging'));drop.addEventListener('drop',event=>{event.preventDefault();event.stopPropagation();drop.classList.remove('is-dragging');addFiles(event.dataTransfer.files).catch(error=>message(error.message,true));});
 if($('local-load-more'))$('local-load-more').addEventListener('click',()=>{visibleCards+=240;render();});
 $('local-delete-dialog').addEventListener('close',async()=>{
  const ids=pendingDelete;pendingDelete=[];
  if($('local-delete-dialog').returnValue!=='delete'||!ids.length)return;
  if(busy){message('다른 저장 작업이 진행 중입니다.',true);return;}
  busy=true;let removed=0;const failures=[],successfulIds=[];
  try{
   for(const id of ids){try{await deleteLocalBook(id);await cleanupDeletedLocalProgress(id);selectedBooks.delete(id);successfulIds.push(id);removed++;}catch(error){failures.push(error.message);}}
   if(removed){const removedIds=new Set(successfulIds);shelf=await updateLocalState(SHELF_STATE,current=>{const recent={...(current.recent||{})};for(const id of removedIds)delete recent[id];return{...current,recent,favorites:(current.favorites||[]).filter(id=>!removedIds.has(id))};});}
   await refresh();await updateCapacity();message('로컬 작품 '+removed+'권 삭제'+(failures.length?' · 실패 '+failures.length+': '+failures[0]:''),!!failures.length);
  }catch(error){message(error.message,true);}finally{busy=false;updateSelectionControls();}
 });
 globalOn(document,'txt-reader:local-catalog-changed',()=>{refresh().then(updateCapacity).catch(error=>message(error.message,true));});
 // Other tabs may change the catalog or shelf without hiding this one.
 // Hidden documents already recheck on visibilitychange; avoid background IO.
 globalDisposers.push(subscribeLocalLibraryChanges(change=>{
  if(change.kind==='catalog'&&change.journal!==1){catalogSnapshot=null;refreshDirty=true;}
  if(disposed||document.hidden)return;
  refresh().then(()=>{if(change.kind==='catalog')return updateCapacity();}).catch(error=>message(error.message,true));
 }));
 globalOn(window,'pageshow',event=>{if(event.persisted){refresh().catch(error=>message(error.message,true));updateCapacity();}});
 globalOn(document,'visibilitychange',()=>{if(document.hidden){closeBookActions(false);covers.clear();}if(!document.hidden&&(!embedded||!root.hidden)){applyAppearance();void fontControls.refresh();refresh().catch(error=>message(error.message,true));}});
 globalOn(window,'storage',event=>{if(event.key===LOCAL_UI_SETTINGS_KEY)applyCardWidth();if(!embedded&&['txt-reader.localAppearanceHistory.v1','txt-reader.localAppearanceMode.v1','txt-reader.rebuild.scope.!device-local-library-v1!.prefs'].includes(event.key))applyAppearance();});
 let statusPending=false,statusPort=null,statusTimer=null;
 function finishStatus(){clearTimeout(statusTimer);statusTimer=null;statusPort?.close();statusPort=null;statusPending=false;if(!disposed)$('local-retry-app').disabled=false;}
 async function appStatus(retry=false){
  if(embedded||disposed||statusPending)return;
  if(!navigator.serviceWorker){$('local-offline-status').textContent='오프라인 앱은 HTTPS 또는 localhost에서 사용할 수 있습니다.';return;}
  statusPending=true;$('local-retry-app').disabled=true;
  try{
   const registration=await navigator.serviceWorker.getRegistration();if(disposed){finishStatus();return;}
   const worker=navigator.serviceWorker.controller||registration?.active;
   if(!worker){$('local-offline-status').textContent='오프라인 앱이 아직 설치되지 않았습니다. 온라인에서 다시 방문해 주세요.';$('local-retry-app').hidden=false;finishStatus();return;}
   const channel=new MessageChannel();statusPort=channel.port1;
   statusTimer=setTimeout(()=>{finishStatus();if(disposed)return;$('local-offline-status').textContent='오프라인 앱 준비를 완료하지 못했습니다. 온라인에서 다시 시도해 주세요.';$('local-retry-app').hidden=false;},90000);
   channel.port1.onmessage=event=>{finishStatus();if(disposed)return;$('local-retry-app').hidden=!!event.data.ready;$('local-offline-status').textContent=event.data.ready?'오프라인에서 로컬 서재와 리더를 사용할 수 있습니다.':event.data.libraryReady?'파일 추가는 오프라인에서 가능합니다. 리더 앱은 온라인에서 추가 준비해 주세요.':event.data.error||'오프라인 앱 준비 중입니다. 온라인 연결을 유지해 주세요.';};
   worker.postMessage({type:retry||navigator.onLine?'TXT_READER_PREPARE_LOCAL_APP':'TXT_READER_LOCAL_APP_STATUS'},[channel.port2]);
  }catch{finishStatus();if(!disposed)$('local-offline-status').textContent='온라인에서 다시 열어 오프라인 앱 준비를 완료해 주세요.';}
 }
 function applyAppearance(){if(embedded)return;const state=globalThis.TxtReaderLocalAppearance.apply();if($('local-appearance-mode'))$('local-appearance-mode').value=state.mode;if($('local-appearance-status'))$('local-appearance-status').textContent=state.source==='account'?'마지막 로그인 계정의 테마와 글꼴을 참고합니다.':state.hasHistory?'로컬 리더에서 선택한 화면 모양을 사용합니다.':'이 기기의 기본 화면 모양을 사용합니다.';}
 if($('local-appearance-mode'))$('local-appearance-mode').addEventListener('change',()=>{globalThis.TxtReaderLocalAppearance.setMode($('local-appearance-mode').value);applyAppearance();});
 applyAppearance();refresh().catch(error=>message(error.message,true));updateCapacity();appStatus();
 if($('local-persist'))$('local-persist').addEventListener('click',async()=>{
  const button=$('local-persist');button.disabled=true;
  const result=await requestLocalPersistence();
  message(!result.supported?'이 브라우저는 영구 저장 요청을 지원하지 않습니다.':result.granted
   ?'브라우저가 저장 데이터 보호를 승인했습니다.':
   '브라우저가 저장 데이터 보호 요청을 승인하지 않았습니다. 브라우저 정책에 따라 데이터를 정리할 수 있으니 중요한 TXT는 원본을 보관하세요.',!result.granted);
  await updateCapacity();
 });
 $('local-retry-app').addEventListener('click',()=>appStatus(true));
 const controller={element,refresh:()=>Promise.all([refresh(),fontControls.refresh()]),setView,get view(){return view;},dispose(){if(disposed)return;disposed=true;finishStatus();importAbort?.abort();exportAbort?.abort();covers.clear();fontControls.dispose?.();globalDisposers.splice(0).forEach(stop=>stop());if(mounts.get(root)===controller)mounts.delete(root);}};mounts.set(root,controller);return controller;
}
if(globalThis.document?.querySelector('script[type="module"][src*="/local/library-page.mjs"]') && globalThis.document?.querySelector('#local-library'))mountLocalLibrary();
