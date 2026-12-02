// Local TXT books are browser-owned. This is a presentation bridge only: never
// register them as server novels (which would route actions to /api/novels).
import {readLocalCatalogSnapshot,deleteLocalBook,updateLocalState,cleanupDeletedLocalProgress,subscribeLocalLibraryChanges} from '../local/library-store.mjs';

import {folderPath} from '../local/catalog.mjs';
import {showLocalBookInfo} from '../local/book-presentation.mjs';
import {createLocalForegroundRefresh} from '../local/foreground-refresh.mjs';
const ROOT_NAME = '로컬 폴더';
const stateByApp = new WeakMap();
const fmt = new Intl.NumberFormat('ko-KR');
const esc = value => String(value ?? '');
const pathParts = book => folderPath(book.folderPath).split('/').filter(Boolean).slice(0, 20);

function stateFor(app) {
  let state = stateByApp.get(app);
  if (!state) {
    state = {books:[], explorerPath:null, treeExpanded:true, treeNode:null, hierarchy:null, revision:0};
    stateByApp.set(app, state);
    const foreground=createLocalForegroundRefresh(async (_catalog,active) => {
      const revision=state.revision, generation=app.state.libraryViewGeneration;
      const snapshot=await readLocalCatalogSnapshot(state.catalogSnapshot);
      if(!active()||revision!==state.revision||generation!==app.state.libraryViewGeneration)return false;
      if(snapshot!==state.catalogSnapshot){
        state.catalogSnapshot=snapshot;
        state.books=snapshot.rows.filter(book=>!book.localDeletedAt&&!book.localHiddenAt);
        state.treeNode=null;
        state.hierarchy=null;
      }
      decorateLocalFolder(app,app.els?.novelList);
      return true;
    },{isEligible:()=>['files','explorer'].includes(app.state.libraryViewMode)});
    state.refresh=options=>{state.revision++;return foreground.request(true,options);};
    state.resume=foreground.resume;
    const startChanges=() => {
      if(state.unsubscribeLocalChanges)return;
      state.unsubscribeLocalChanges=subscribeLocalLibraryChanges(change => {
        if(change.kind==='catalog'){if(change.journal!==1)state.catalogSnapshot=null;void state.refresh();}
      });
    };
    const changed=()=>{void state.refresh();};
    const stopChanges=()=>{state.unsubscribeLocalChanges?.();state.unsubscribeLocalChanges=null;};
    const pagehide=event=>{if(event.persisted)stopChanges();else disposeLocalFolder(app);};
    document.addEventListener('txt-reader:local-catalog-changed',changed);
    window.addEventListener('pagehide',pagehide);
    window.addEventListener('pageshow',startChanges);
    state.dispose=()=>{
      foreground.dispose();
      stopChanges();
      document.removeEventListener('txt-reader:local-catalog-changed',changed);
      window.removeEventListener('pagehide',pagehide);
      window.removeEventListener('pageshow',startChanges);
    };
    startChanges();
  }
  return state;
}

function bookHref(book,inExplorer) {return '/local-reader.html?novelId=' + encodeURIComponent(book.id)+'&from=server-library&returnView='+(inExplorer?'explorer':'files');}
function treeNode() {return {folders:new Map(), books:[], count:0};}
export function buildLocalFolderHierarchy(books) {
  const root=treeNode();
  for (const book of books) {
    let node=root;node.count++;
    for (const part of pathParts(book)) {
      if (!node.folders.has(part)) node.folders.set(part,treeNode());
      node=node.folders.get(part);node.count++;
    }
    node.books.push(book);
  }
  return root;
}
function create(tag,cls,text) {
  const element=document.createElement(tag);
  if(cls)element.className=cls;
  if(text!==undefined)element.textContent=esc(text);
  return element;
}
// Shared confirmation for local TXT in mixed tree/explorer views. The file is
// deleted from IndexedDB only; server library deletion endpoints are never used.
export function withoutDeletedLocalBookState(current,id) {
  const recent={...(current.recent||{})};delete recent[id];
  return {...current,recent,favorites:(current.favorites||[]).filter(value=>value!==id)};
}
function localDeleteDialog() {
  let dialog=document.getElementById('library-local-file-delete-dialog');
  if(dialog)return dialog;
  dialog=create('dialog','library-local-delete-dialog');
  dialog.id='library-local-file-delete-dialog';
  const form=create('form');form.method='dialog';
  form.append(create('h2','', '로컬 작품 삭제'),create('p','library-local-delete-name'),create('p','library-local-delete-note','이 브라우저에 저장된 TXT 본문이 삭제됩니다. 원본 파일은 유지됩니다.'));
  const actions=create('div','library-local-delete-actions');
  const cancel=create('button','library-local-delete-cancel','취소');cancel.value='cancel';cancel.type='submit';
  const remove=create('button','library-local-delete-confirm','삭제');remove.value='delete';remove.type='submit';
  actions.append(cancel,remove);form.append(actions);dialog.append(form);
  document.body.append(dialog);
  return dialog;
}
async function requestLocalDeletion(app,book) {
  const dialog=localDeleteDialog();
  if(dialog.open)return;
  dialog.querySelector('.library-local-delete-name').textContent=book.title || book.fileName || 'TXT';
  dialog.querySelector('.library-local-delete-note').textContent='이 브라우저에 저장된 TXT 본문이 삭제됩니다. 원본 파일은 유지됩니다.';
  dialog.returnValue='cancel';
  const chosen=await new Promise(resolve=>{
    dialog.addEventListener('close',()=>resolve(dialog.returnValue==='delete'),{once:true});
    dialog.showModal();
  });
  if(!chosen)return;
  dialog.querySelector('.library-local-delete-note').textContent='이 브라우저에 저장된 TXT 본문이 삭제됩니다. 원본 파일은 유지됩니다.';
  try {
    await deleteLocalBook(book.id);
    await cleanupDeletedLocalProgress(book.id);
    await updateLocalState('local-shelf.v2',current=>withoutDeletedLocalBookState(current,book.id));
    document.dispatchEvent(new Event('txt-reader:local-catalog-changed'));
  } catch(error) {
    // Retain the dialog to report the failure without an unthemed alert.
    dialog.querySelector('.library-local-delete-note').textContent='삭제 실패: '+String(error?.message||error);
    dialog.showModal();
  }
}
function localRemoveButton(app,book) {
  const button=create('button','library-local-file-remove','삭제');
  button.type='button';button.title=(book.title||'로컬 TXT')+' 삭제';
  button.setAttribute('aria-label',button.title);
  button.addEventListener('click',event=>{
    event.preventDefault();event.stopPropagation();
    void requestLocalDeletion(app,book);
  });
  return button;
}
function fileLink(app,book, inExplorer=false) {
  const wrap=create('div', inExplorer?'library-explorer-novel-entry local-server-file':'novel-item local-server-file');
  const link=create('a','library-row-open-btn novel-open-btn local-server-open');
  link.href=bookHref(book,inExplorer);
  const title=create('span','novel-title',book.title || book.fileName || 'TXT');
  const format=book.isComic?(book.comicExtension==='zip'?'ZIP':'CBZ'):String(book.sourceExtension||'TXT').toUpperCase();
  const meta=create('span','novel-meta',`${format} · 로컬 · ${(Number(book.size || 0)/1024/1024).toFixed(1)} MB`);
  link.append(title,meta);
  const info=create('button','library-local-file-info','작품 정보');
  info.type='button';
  info.setAttribute('aria-haspopup','dialog');
  info.addEventListener('click',()=>void showLocalBookInfo(book));
  wrap.append(link,info,localRemoveButton(app,book));
  return wrap;
}
function appendTree(app,node,parent,depth=0) {
  for(const [name,child] of [...node.folders].sort((a,b)=>a[0].localeCompare(b[0],'ko'))) {
    const details=create('details','local-server-branch');details.open=depth<1;
    const summary=create('summary','local-server-subfolder',`▸ ${name} (${fmt.format(child.count)})`);
    const box=create('div','local-server-children');appendTree(app,child,box,depth+1);
    details.append(summary,box);parent.append(details);
  }
  for(const book of [...node.books].sort((a,b)=>String(a.title||a.fileName||'').localeCompare(String(b.title||b.fileName||''),'ko')))parent.append(fileLink(app,book));
}
function localHierarchy(state) {
  return state.hierarchy ||= buildLocalFolderHierarchy(state.books);
}

function treeFolder(app,books, state) {
  const wrapper=create('section','local-server-folder');wrapper.dataset.localServerFolder='tree';
  const details=create('details','local-server-root');details.open=state.treeExpanded;
  details.addEventListener('toggle',()=>{state.treeExpanded=details.open;});
  const summary=create('summary','cat-header local-server-header');
  summary.append(create('span','local-server-caret','▾'),create('span','folder-title',ROOT_NAME),create('span','local-server-count',fmt.format(books.length)+'권'));
  const body=create('div','cat-body local-server-children');
  if(!books.length)body.append(create('p','local-server-empty','저장된 로컬 TXT가 없습니다. 카드형의 로컬 서재에서 추가할 수 있습니다.'));
  appendTree(app,localHierarchy(state),body);
  details.append(summary,body);wrapper.append(details);
  return wrapper;
}
function explorerFolderCard(books) {
  const card=create('article','library-explorer-folder-card local-server-folder-card');
  const button=create('button','library-explorer-folder-open');button.type='button';button.dataset.localExplorerOpen='';
  const icon=create('span','library-explorer-folder-icon','📁');icon.setAttribute('aria-hidden','true');
  const copy=create('span','library-explorer-folder-copy');copy.append(create('strong','',ROOT_NAME),create('small','',`현재 기기 · ${fmt.format(Array.isArray(books)?books.length:Number(books)||0)}권`));
  button.append(icon,copy);card.append(button);return card;
}
function localBreadcrumb(path, state, redraw) {
  const nav=create('nav','library-explorer-breadcrumb');nav.setAttribute('aria-label','로컬 탐색 경로');
  const root=create('button','','라이브러리');root.type='button';root.addEventListener('click',()=>{state.explorerPath=null;redraw();});nav.append(root);
  const parts=[ROOT_NAME,...path];
  parts.forEach((part,i)=>{
    nav.append(create('span','','›'));
    const item=create('button','',part);item.type='button';item.addEventListener('click',()=>{state.explorerPath=path.slice(0,i);redraw();});nav.append(item);
  });
  return nav;
}
function showLocalExplorer(app,box,state,workspace) {
  const allTree=localHierarchy(state);
  let node=allTree;
  const actual=[];
  for(const part of (state.explorerPath||[])){
    const next=node.folders.get(part);
    if(!next)break;
    actual.push(part);node=next;
  }
  state.explorerPath=actual;
  const redraw=()=>{
    if(state.explorerPath===null)app.library?.render?.({source:'local-explorer-return',followActive:false});
    else decorateLocalFolder(app,box);
  };
  const toolbar=create('header','library-explorer-toolbar');
  toolbar.append(localBreadcrumb(actual,state,redraw),create('div','library-explorer-folder-summary',`로컬 TXT · ${fmt.format(node.count)}권`));
  const content=create('div','library-explorer-content');
  const folders=[...node.folders].sort((a,b)=>a[0].localeCompare(b[0],'ko'));
  if(folders.length){
    const grid=create('div','library-explorer-folder-grid');
    for(const [name,child] of folders){
      const card=explorerFolderCard(child.count);
      card.querySelector('.library-explorer-folder-copy strong').textContent=name;
      card.querySelector('button').addEventListener('click',()=>{state.explorerPath=[...actual,name];redraw();});
      grid.append(card);
    }
    content.append(grid);
  }
  if(node.books.length){const list=create('div','library-explorer-novel-list');list.setAttribute('role','list');for(const book of [...node.books].sort((a,b)=>String(a.title||a.fileName||'').localeCompare(String(b.title||b.fileName||''),'ko')))list.append(fileLink(app,book,true));content.append(list);}
  if(!folders.length&&!node.books.length)content.append(create('div','library-explorer-empty','이 폴더에는 TXT가 없습니다. 카드형 로컬 서재에서 TXT를 추가할 수 있습니다.'));
  workspace.replaceChildren(toolbar,content);
}
export function decorateLocalFolder(app, box) {
  // Device-only views already contain these books in the common catalog.
  // Adding the server's device-folder bridge duplicates rows and gives its
  // links a misleading server-library return destination.
  if(!box||!app?.state||app.isLocalLibrary)return;
  const mode=app.state.libraryViewMode;
  if(mode==='shelf')return;
  const state=stateFor(app);
  if(!state.started){
    state.started=true;
    state.viewGeneration=app.state.libraryViewGeneration;
    void state.refresh({immediate:true});
  }else if(state.viewGeneration!==app.state.libraryViewGeneration){
    state.viewGeneration=app.state.libraryViewGeneration;
    state.resume(true);
  }
  if(mode==='files') {
    // Virtual tree scroll updates can redraw the server rows many times a
    // second. Reattach the same local subtree rather than rebuilding up to
    // 1,000 device TXT rows for each scroll frame.
    if(!state.treeNode)state.treeNode=treeFolder(app,state.books,state);
    if(box.firstElementChild===state.treeNode)return;
    box.querySelectorAll('[data-local-server-folder]').forEach(node=>node.remove());
    box.prepend(state.treeNode);
    return;
  }
  if(mode!=='explorer')return;
  const shell=box.querySelector('.library-explorer-shell');
  if(!shell)return;
  const tree=shell.querySelector('.library-explorer-nav-tree'),workspace=shell.querySelector('.library-explorer-workspace');
  if(!tree||!workspace)return;
  let nav=tree.querySelector('[data-local-explorer-open]');
  if(!nav){
    nav=create('button','library-explorer-nav-item local-server-nav');
    nav.type='button';nav.dataset.localExplorerOpen='';nav.setAttribute('role','treeitem');nav.setAttribute('aria-level','1');
    nav.append(create('span','library-explorer-nav-icon','📁'),create('span','library-explorer-nav-label',ROOT_NAME),create('span','library-explorer-nav-count',String(state.books.length)));
    nav.querySelector('.library-explorer-nav-icon').setAttribute('aria-hidden','true');
    nav.addEventListener('click',()=>{state.explorerPath=[];decorateLocalFolder(app,box);});
    tree.append(nav);
  }
  nav.classList.toggle('active',state.explorerPath!==null);
  nav.querySelector('.library-explorer-nav-count').textContent=String(state.books.length);
  const mobile=shell.querySelector('.library-explorer-mobile-nav-copy strong');
  if(state.explorerPath!==null){
    if(mobile)mobile.textContent=ROOT_NAME;
    showLocalExplorer(app,box,state,workspace);
    return;
  }
  // Preserve server folder cards and file rows. Add local folder at root only.
  if(String(app.state.libraryExplorerPath||'')!=='')return;
  const content=workspace.querySelector('.library-explorer-content');if(!content)return;
  let grid=content.querySelector('.library-explorer-folder-grid');
  if(!grid){grid=create('div','library-explorer-folder-grid');content.insertBefore(grid,content.firstElementChild?.classList.contains('library-root-dropzone')?content.firstElementChild.nextSibling:content.firstElementChild);}
  const existing=grid.querySelector('.local-server-folder-card');
  if(!existing){
    const card=explorerFolderCard(state.books);
    card.querySelector('button').addEventListener('click',()=>{state.explorerPath=[];decorateLocalFolder(app,box);});
    grid.prepend(card);
  }else existing.querySelector('small').textContent=`현재 기기 · ${fmt.format(state.books.length)}권`;
  const empty=content.querySelector('.library-explorer-empty');if(empty)empty.remove();
}
export function resetLocalExplorerOnServerNavigation(app) {
  if(stateByApp.has(app)) stateByApp.get(app).explorerPath=null;
}
export function refreshLocalFolder(app) { return stateFor(app).refresh(); }
export function disposeLocalFolder(app) {
  const state=stateByApp.get(app);
  if(!state)return;
  stateByApp.delete(app);
  state.dispose();
}
