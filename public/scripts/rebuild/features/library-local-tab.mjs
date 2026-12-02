import {createEl} from '../core/utils.mjs';
import {toast} from './ui/notifications.mjs';
import {watchLocalAppStatus} from '../core/offline-shell.mjs';
import {readLocalCatalogSnapshot,subscribeLocalLibraryChanges} from '../local/library-store.mjs';
import {createLocalCatalogSelection} from '../local/catalog.mjs';
import {localCoverRenderer,showLocalBookInfo} from '../local/book-presentation.mjs';
import {createLocalForegroundRefresh} from '../local/foreground-refresh.mjs';
import {clearLibraryBulkSelectionState} from './library-bulk-selection.mjs';

const PAGE_SIZE=120;

function localCard(book){
  const title=book.title||book.fileName||'TXT';
  const letter=createEl('span',{class:'library-shelf-cover-letter',text:title.trim().slice(0,1)||'T','aria-hidden':'true'});
  const cover=book.hasLocalCover
    ? createEl('img',{class:'library-shelf-cover-image',alt:'',hidden:true,decoding:'async',dataset:{localCoverId:book.id,...(book.localCoverKey&&book.localCoverKey!==book.id?{localCoverKey:book.localCoverKey}:{})}})
    : null;
  const open=createEl('a',{
    class:'library-shelf-open-btn',
    href:'/local-reader.html?novelId='+encodeURIComponent(book.id)+'&from=server-library&returnView=shelf&returnLocal=1'
  },[
    createEl('span',{class:'library-shelf-cover'},[letter,cover]),
    createEl('span',{class:'library-shelf-card-copy'},[
      createEl('span',{class:'library-shelf-card-title',text:title,title,'data-user-content':''}),
      createEl('span',{class:'library-shelf-card-meta'},[
        book.author?createEl('span',{text:book.author+' · ','data-user-content':''}):null,
        createEl('span',{text:book.isComic?book.comicExtension==='zip'?'ZIP':'CBZ':book.sourceExtension?.toUpperCase()||'로컬 TXT'})
      ])
    ])
  ]);
  const info=createEl('button',{class:'library-action-btn library-shelf-menu-btn',type:'button',title:'작품 정보','aria-label':'작품 정보','aria-haspopup':'dialog',text:'⋯'});
  info.addEventListener('click',()=>void showLocalBookInfo(book));
  return createEl('article',{class:'library-shelf-card novel-item',role:'listitem',dataset:{novelId:book.id}},[open,info]);
}

// Reuse only when membership and order are unchanged. Event closures and
// cover resources for changed headers must be replaced together.
export function reconcileLocalTabCards(grid,previous,next,covers){
  if(!grid||previous.length!==next.length||grid.children.length!==next.length||
     !previous.every((book,i)=>book.id===next[i].id&&grid.children[i].dataset.novelId===book.id))return false;
  for(let i=0;i<next.length;i++)if(previous[i]!==next[i]){
    const old=grid.children[i],card=localCard(next[i]);
    const focused=old.contains(document.activeElement),menu=document.activeElement?.classList.contains('library-shelf-menu-btn');
    covers.remove([old]);old.replaceWith(card);covers.append([card]);
    if(focused)card.querySelector(menu?'.library-shelf-menu-btn':'.library-shelf-open-btn')?.focus({preventScroll:true});
  }
  return true;
}

export function installLocalLibraryTab(app,on,onChange){
  if(app.isLocalLibrary)return {open(){},close(){}};
  const {libraryLocalPanel:panel,libraryScopeLocal:tab,libraryScopeLocalCount:count,novelList,search}=app.els;
  if(!panel||!tab||!novelList||!search)return {open(){},close(){}};
  const covers=localCoverRenderer(),selection=createLocalCatalogSelection();
  const serverTabs=[app.els.libraryScopeAll,app.els.libraryScopeFavorites,app.els.libraryScopeRecent];
  const importButton=createEl('button',{id:'library-local-import-btn',class:'library-filter-trigger',type:'button','aria-haspopup':'dialog',text:'로컬 파일 가져오기'});
  const toolbar=createEl('div',{class:'library-local-panel-toolbar'},importButton);
  const results=createEl('div',{class:'library-local-panel-results'});
  let books=null,catalogSnapshot=null,renderedBooks=[],renderedMatches=[],legacyEpoch=0,refresh,unsubscribe,stopPreparation,scrollTop=0,query='',limit=PAGE_SIZE,composing=false;
  let importer;
  async function openImport(files){
    const activeRefresh=refresh;
    if(!activeRefresh)return;
    try{
      const {createLocalImportDialog}=await import('../local/import-dialog.mjs');
      if(refresh!==activeRefresh)return;
      importer??=createLocalImportDialog({
        refresh:()=>activeRefresh.request(true,{immediate:true}),
        isDisposed:()=>refresh!==activeRefresh
      });
      importer.open(importButton,files);
    }catch(error){
      if(refresh===activeRefresh)toast(app,'error','작업 실패',error.message);
    }
  }
  on(importButton,'click',()=>void openImport());
  on(panel,'dragover',event=>{
    if(app.state.libraryLocalOpen&&event.dataTransfer?.types.includes('Files'))event.preventDefault();
  });
  on(panel,'drop',event=>{
    if(!app.state.libraryLocalOpen||!event.dataTransfer?.files.length)return;
    event.preventDefault();
    void openImport(Array.from(event.dataTransfer.files));
  });
  app.state.libraryLocalOpen=false;
  if(count)count.hidden=true;

  function sync(){
    if(app.librarySmartShelves)return app.librarySmartShelves.sync();
    const active=app.state.libraryLocalOpen;
    for(const button of [...serverTabs,tab]){
      if(!button)continue;
      const selected=active?button===tab:button.dataset.libraryScope===app.state.libraryShelfScope;
      button.classList.toggle('active',selected);
      button.setAttribute('aria-selected',String(selected));
      button.tabIndex=selected?0:-1;
    }
  }

  function render(){
    if(!books)return;
    const params=new URLSearchParams();
    if(query)params.set('q',query);
    const matches=selection.select(catalogSnapshot||{rows:books},params,{});renderedMatches=matches;
    if(!matches.length){
      covers.clear();renderedBooks=[];
      const message=createEl('p',{class:'library-local-panel-message',role:'status',text:query?'검색 결과가 없습니다.':'아직 등록된 작품이 없습니다.'});
      results.replaceChildren(message);
      return;
    }
    const visibleBooks=matches.slice(0,limit),existing=results.querySelector('#local-books');
    if(Boolean(results.querySelector('.library-shelf-load-more'))===(matches.length>limit)&&
       reconcileLocalTabCards(existing,renderedBooks,visibleBooks,covers)){
      renderedBooks=visibleBooks;return;
    }
    const grid=createEl('div',{id:'local-books',class:'library-shelf-grid',role:'list'},visibleBooks.map(localCard));
    renderedBooks=visibleBooks;
    results.replaceChildren(grid);
    if(matches.length>limit){
      const more=createEl('button',{class:'library-shelf-load-more',type:'button',text:'더 보기'});
      more.addEventListener('click',()=>{
        const added=renderedMatches.slice(limit,limit+PAGE_SIZE),cards=added.map(localCard);
        if(!cards.length)return;
        limit+=PAGE_SIZE;renderedBooks.push(...added);
        grid.append(...cards);
        covers.append(cards);
        if(limit>=renderedMatches.length)more.remove();
        cards[0].querySelector('.library-shelf-open-btn')?.focus({preventScroll:true});
      });
      results.append(more);
    }
    covers.mount(grid);
  }

  function setUrl(active){
    const url=new URL(location.href);
    if(active)url.searchParams.set('local','1');
    else url.searchParams.delete('local');
    if(url.href!==location.href)history.replaceState(history.state,'',url);
  }

  function open(){
    if(app.state.libraryViewMode!=='shelf'||app.state.libraryLocalOpen||app.state.libraryBulkSelectionBusy)return;
    app.library?.cancelPendingRender?.();
    if(app.state.libraryBulkSelectionMode)clearLibraryBulkSelectionState(app,{reason:'local-tab'});
    for(const popover of [app.els.libraryFilterPopover,app.els.libraryDisplayPopover])if(popover?.open)popover.open=false;
    scrollTop=novelList.scrollTop;
    app.state.libraryLocalOpen=true;
    void import('../local/illustrated-preset-sync.mjs').then(m=>m.warmIllustratedPresets()).catch(()=>{});
    document.body.classList.add('library-local-open');
    novelList.hidden=true;
    panel.hidden=false;
    search.value=query;
    if(app.els.searchHistoryBox)app.els.searchHistoryBox.hidden=true;
    search.setAttribute('aria-expanded','false');
    sync();
    setUrl(true);
    onChange();
    // The inline tab may be the first visit to device-local content.
    stopPreparation=watchLocalAppStatus(status=>{
      const ready=status?.ready===true&&status?.libraryReady===true;
      document.documentElement.dataset.localAppReady=String(ready);
      if(ready){stopPreparation?.();stopPreparation=null;}
    });
    results.replaceChildren(createEl('p',{class:'library-local-panel-message',role:'status',text:'불러오는 중…'}));
    panel.replaceChildren(toolbar,results);
    refresh=createLocalForegroundRefresh(async(_catalog,active)=>{
      const epoch=legacyEpoch,snapshot=await readLocalCatalogSnapshot(catalogSnapshot);
      if(!active()||epoch!==legacyEpoch)return false;
      if(snapshot===catalogSnapshot&&books&&renderedBooks.length)return true;
      catalogSnapshot=snapshot;
      books=snapshot.rows.filter(book=>!book.localDeletedAt&&!book.localHiddenAt);
      if(count){count.textContent=books.length.toLocaleString('ko-KR');count.hidden=false;}
      render();
      return true;
    },{onError:()=>{
      if(!books)results.replaceChildren(createEl('p',{class:'library-local-panel-message',role:'status',text:'로컬 작품 정보를 불러오지 못했습니다.'}));
    }});
    unsubscribe=subscribeLocalLibraryChanges(change=>{if(change.kind==='catalog'){if(change.journal!==1){catalogSnapshot=null;selection.clear();legacyEpoch++;}void refresh?.request();}});
    return refresh.request(true,{immediate:true});
  }

  function close({updateUrl=true,notify=true}={}){
    if(!app.state.libraryLocalOpen)return false;
    unsubscribe?.();unsubscribe=null;
    refresh?.dispose();refresh=null;
    importer?.close();importer=null;
    stopPreparation?.();stopPreparation=null;
    covers.clear();selection.clear();books=null;catalogSnapshot=null;renderedBooks=[];renderedMatches=[];limit=PAGE_SIZE;
    panel.replaceChildren();panel.hidden=true;
    if(count)count.hidden=true;
    app.state.libraryLocalOpen=false;
    document.body.classList.remove('library-local-open');
    novelList.hidden=false;
    novelList.scrollTop=scrollTop;
    search.value=app.state.libraryFilter||'';
    sync();
    if(updateUrl)setUrl(false);
    if(notify)onChange();
    return true;
  }

  const searchLocal=event=>{
    if(!app.state.libraryLocalOpen||composing||event.isComposing||query===search.value)return;
    query=search.value;limit=PAGE_SIZE;
    panel.scrollTop=0;
    render();
  };
  on(search,'compositionstart',()=>{composing=true;});
  on(search,'compositionend',event=>{composing=false;searchLocal(event);});
  on(search,'input',searchLocal);
  on(search,'search',searchLocal);
  on(document,'txt-reader:local-catalog-changed',()=>refresh?.request());
  on(window,'pagehide',()=>{covers.clear();renderedBooks=[];});
  return app.localLibraryTab={open,close,sync,get searchQuery(){return query;},dispose(){close({updateUrl:false,notify:false});delete app.localLibraryTab;}};
}
