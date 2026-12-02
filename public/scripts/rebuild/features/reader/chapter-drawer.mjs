import {createEl,REBUILD_VERSION} from '../../core/utils.mjs';
import {activateModalFocus} from '../ui/modal-focus-manager.mjs';
import {focusNavigationControl} from '../ui/focus-navigation.mjs';
import {chapterAt} from './chapter-anchors.mjs';
import {loadSharedChapterInfo,offerSharedChapters,publishSharedChapters,sharedChapterAvailable} from './shared-chapters.mjs';
import {trustedChapterIndex} from './chapter-navigation.mjs';
import {normalizeChapterPattern,MAX_CHAPTER_PATTERN_LENGTH} from '../../local/chapter-parser.mjs';
let styleLoad=null;
function styles() {
  if(!styleLoad)styleLoad=new Promise((resolve,reject)=>{
    const link=document.createElement('link');link.rel='stylesheet';
    const core=document.querySelector?.('link[data-app-reader-core]');
    link.href=core ? new URL('deferred/reader-chapters.css',core.href).href : `/styles/deferred/reader-chapters.css?v=${REBUILD_VERSION}`;
    const timer=setTimeout(fail,12000);function fail(){clearTimeout(timer);link.remove();styleLoad=null;reject(new Error('목차 스타일을 불러오지 못했습니다.'));}
    link.onload=()=>{clearTimeout(timer);resolve();};link.onerror=fail;document.head.appendChild(link);
  });return styleLoad;
}
export async function createChapterDrawer(app,{jump,onError,onPositionJump,readPattern,applyPattern}={}) {
  await styles();
  const heading=createEl('h2',{id:'reader-chapter-drawer-title',text:'목차'});
  const count=createEl('span',{class:'reader-chapter-count'});
  const closeButton=createEl('button',{type:'button',class:'reader-chapter-close','aria-label':'목차 닫기',text:'×'});
  const search=createEl('input',{type:'search',placeholder:'EP 번호 또는 화 제목 검색','aria-label':'목차 검색',class:'reader-chapter-search'});
  const hint=createEl('p',{class:'reader-chapter-hint',text:'EP 번호와 제목을 선택해 해당 화의 시작으로 이동합니다.'});
  const list=createEl('div',{class:'reader-chapter-list',role:'list','aria-label':'회차 목록','data-ui-vertical-only':''});
  const back=createEl('button',{type:'button',class:'reader-chapter-more',text:'이전 회차 100개 보기'});
  const more=createEl('button',{type:'button',class:'reader-chapter-more',text:'다음 회차 100개 보기'});
  const error=createEl('p',{class:'reader-chapter-error',role:'alert',hidden:'hidden'});
  const patternToggle=createEl('button',{type:'button',class:'reader-chapter-more','aria-expanded':'false',
    'aria-controls':'reader-chapter-pattern-form',text:'회차 구분 문구'});
  patternToggle.hidden=typeof applyPattern!=='function';
  const patternInput=createEl('textarea',{id:'reader-chapter-pattern',class:'reader-chapter-search',rows:1,
    maxlength:MAX_CHAPTER_PATTERN_LENGTH,autocomplete:'off','aria-describedby':'reader-chapter-pattern-help'});
  const patternHelp=createEl('p',{id:'reader-chapter-pattern-help',class:'reader-chapter-hint',
    text:'이 작품에만 적용되며 이 기기에 저장됩니다. 본문에서 회차 제목으로 쓰인 한 줄을 지정하세요.'});
  const patternExample=createEl('p',{class:'reader-chapter-hint',
    text:'예시  Chapter {number} — {title}  ·  번호 없는 구분 문구는 등장 순서대로 번호를 붙입니다.'});
  const numberExample=createEl('p',{class:'reader-chapter-hint',
    text:'회차 제목이 연속된 숫자만으로 된 경우 {number}를 입력하세요.'});
  const patternSave=createEl('button',{type:'submit',class:'reader-chapter-more',text:'문구 적용'});
  const patternReset=createEl('button',{type:'button',class:'reader-chapter-more',text:'자동 감지로 복원'});
  const patternCancel=createEl('button',{type:'button',class:'reader-chapter-more',text:'취소'});
  const patternForm=createEl('form',{id:'reader-chapter-pattern-form',class:'reader-chapter-pattern-form',hidden:'hidden'},[
    createEl('label',{for:patternInput.id,text:'회차 구분 문구'}),patternInput,patternHelp,patternExample,numberExample,
    createEl('div',{class:'reader-chapter-pagination'},[patternSave,patternReset,patternCancel]),error]);
  const sharedPreview=createEl('button',{type:'button',class:'reader-chapter-more',text:'서버 공유 목차 미리보기',hidden:'hidden'});
  const sharedPublish=createEl('button',{type:'button',class:'reader-chapter-more',text:'현재 목차 서버에 공유',hidden:'hidden'});
  const positionButton=createEl('button',{type:'button',class:'reader-chapter-more reader-chapter-position',text:'진행률·블럭으로 이동'});
  positionButton.hidden=typeof onPositionJump!=='function';
  const dialog=createEl('section',{class:'reader-chapter-drawer',role:'dialog','aria-modal':'true','aria-labelledby':heading.id,
    'data-ui-vertical-navigation':'',tabindex:'-1'},[
    createEl('header',{class:'reader-chapter-head'},[createEl('div',{},[heading,count]),closeButton]),search,hint,list,
    createEl('div',{class:'reader-chapter-pagination'},[back,more]),positionButton,patternToggle,patternForm,sharedPreview,sharedPublish]);
  const overlay=createEl('div',{class:'reader-chapter-overlay',hidden:'hidden'},[dialog]);document.body.appendChild(overlay);
  let deactivate=()=>{},current=null,rows=[],filtered=[],pageStart=0,pageEnd=0,selectedId='',busy=false,disposed=false;
  let patternRequest=null;
  let mounted=new Map(),scrollFrame=0,positionFrame=0,lastScrollTop=0,pendingDirection=0;
  const MAX_ROWS=200,LOAD_ROWS=50;
  function cancelScroll() {if(scrollFrame)cancelAnimationFrame(scrollFrame);if(positionFrame)cancelAnimationFrame(positionFrame);scrollFrame=0;positionFrame=0;pendingDirection=0;}
  function makeRow(row) {
    const button=createEl('button',{type:'button',class:'reader-chapter-item'},[
      createEl('span',{class:'reader-chapter-ep',text:`EP.${row.number}`}),createEl('span',{class:'reader-chapter-name','data-user-content':'',text:row.title})]);
    if(row.id===selectedId)button.setAttribute('aria-current','location');
    button.addEventListener('click',async()=>{
      if(busy || current!==app.state.current)return;busy=true;error.hidden=true;
      list.setAttribute('aria-busy','true');
      try {close();await jump(row.id);}catch(e){onError?.(e);}finally{busy=false;list.removeAttribute('aria-busy');}
    });
    const node=createEl('div',{role:'listitem'},[button]);mounted.set(row.id,node);return node;
  }
  function pagination() {
    back.hidden=pageStart===0;back.onclick=()=>{pageStart=Math.max(0,pageStart-100);render();list.scrollTop=0;lastScrollTop=0;};
    more.hidden=pageEnd>=filtered.length;more.onclick=()=>{pageStart=pageEnd;render();list.scrollTop=0;lastScrollTop=0;};
  }
  function render() {
    if(!current)return;
    cancelScroll();
    const needle=search.value.trim().toLocaleLowerCase('ko');
    filtered=needle?rows.filter(row=>`${row.number} EP.${row.number} ${row.title}`.toLocaleLowerCase('ko').includes(needle)):rows;
    // Keep the current chapter in the first window even deep inside a large book.
    pageStart=Math.min(pageStart,Math.max(0,filtered.length-1));pageEnd=Math.min(filtered.length,pageStart+100);
    const windowRows=filtered.slice(pageStart,pageEnd);
    list.replaceChildren();mounted.clear();
    for(const row of windowRows)list.appendChild(makeRow(row));
    if(!windowRows.length)list.appendChild(createEl('p',{class:'reader-chapter-empty',text:'일치하는 회차가 없습니다.'}));
    pagination();
    count.textContent=`${rows.length.toLocaleString()}화${needle?` · 검색 ${filtered.length.toLocaleString()}개`:''}`;
  }
  function extend(direction) {
    if(!current || current!==app.state.current || busy)return;
    const existing=Array.from(list.children);
    const anchor=existing.find(node=>node.offsetTop+(node.offsetHeight || 48)>list.scrollTop) || existing[0];
    const y=anchor?anchor.offsetTop-list.scrollTop:0;
    if(direction>0 && pageEnd<filtered.length) {
      const end=Math.min(filtered.length,pageEnd+LOAD_ROWS);
      for(let i=pageEnd;i<end;i++)list.appendChild(makeRow(filtered[i]));pageEnd=end;
      while(pageEnd-pageStart>MAX_ROWS) {
        const row=filtered[pageStart++],node=mounted.get(row.id);moveFocusBeforePrune(node,anchor);node?.remove();mounted.delete(row.id);
      }
    } else if(direction<0 && pageStart>0) {
      const start=Math.max(0,pageStart-LOAD_ROWS),first=list.firstChild;
      for(let i=start;i<pageStart;i++)list.insertBefore(makeRow(filtered[i]),first);pageStart=start;
      while(pageEnd-pageStart>MAX_ROWS) {
        const row=filtered[--pageEnd],node=mounted.get(row.id);moveFocusBeforePrune(node,anchor);node?.remove();mounted.delete(row.id);
      }
    }
    if(anchor?.parentElement===list)list.scrollTop=Math.max(0,anchor.offsetTop-y);
    lastScrollTop=list.scrollTop;pagination();
  }
  function moveFocusBeforePrune(node,anchor) {
    if(node?.contains?.(document.activeElement))anchor?.querySelector('button')?.focus?.({preventScroll:true});
  }
  function moveChapterFocus(event) {
    const {active,direction}=event.detail;
    if(!current || current!==app.state.current || busy)return;
    const row=active?.closest('.reader-chapter-item')?.parentElement;
    const sibling=direction>0?'nextElementSibling':'previousElementSibling';
    if(row?.parentElement!==list) {
      const fromSearch=active===search && direction>0;
      const fromFooter=direction<0 && (active===positionButton || active===back || active===more);
      if(!filtered.length || (!fromSearch && !fromFooter))return;
      const top=list.scrollTop,bottom=top+list.clientHeight;
      // Fixed controls border the visible part of the list, not the clipped rows.
      for(let item=fromSearch?list.firstElementChild:list.lastElementChild;item;item=item[sibling]) {
        if(item.offsetTop<bottom && item.offsetTop+item.offsetHeight>top) {
          if(focusNavigationControl(item.firstElementChild))event.preventDefault();
          return;
        }
      }
      return;
    }
    event.preventDefault();
    if(!row[sibling] && (direction>0?pageEnd<filtered.length:pageStart>0))extend(direction);
    focusNavigationControl(row[sibling]?.firstElementChild || (direction<0?search:positionButton));
  }
  function scroll() {
    if(!current)return;
    const top=list.scrollTop,delta=top-lastScrollTop;lastScrollTop=top;
    if(Math.abs(delta)<1)return;pendingDirection=delta>0?1:-1;
    if(scrollFrame)return;
    scrollFrame=requestAnimationFrame(()=>{
      scrollFrame=0;const direction=pendingDirection;pendingDirection=0;
      const threshold=Math.max(96,Math.min(240,list.clientHeight*.35));
      if(direction>0 && list.scrollHeight-list.clientHeight-list.scrollTop<=threshold)extend(1);
      else if(direction<0 && list.scrollTop<=threshold)extend(-1);
    });
  }
  function editPattern(show) {
    patternForm.hidden=!show;
    patternToggle.setAttribute('aria-expanded',String(show));
    if(show)patternInput.focus();
  }
  function setPatternBusy(pending) {
    busy=pending;
    patternSave.disabled=pending;
    patternReset.disabled=pending;
    patternInput.disabled=pending;
    if(pending)patternForm.setAttribute('aria-busy','true');
    else patternForm.removeAttribute('aria-busy');
  }
  function abortPatternRequest() {
    if(!patternRequest)return;
    const request=patternRequest;
    patternRequest=null;
    request.abort();
    setPatternBusy(false);
  }
  function cancelPattern() {
    abortPatternRequest();
    patternInput.value=readPattern?.() || '';
    error.hidden=true;
    editPattern(false);
    patternToggle.focus();
  }
  async function changePattern(value) {
    if(busy || !current || current!==app.state.current)return;
    const active=current;
    const request=new AbortController();
    patternRequest=request;
    error.hidden=true;
    setPatternBusy(true);
    let applied=false;
    try {
      const pattern=normalizeChapterPattern(value);
      applied=await applyPattern(pattern,request.signal);
    } catch(e) {
      if(current===active && !request.signal.aborted){error.textContent=String(e.message || e);error.hidden=false;}
    }
    if(patternRequest!==request)return;
    patternRequest=null;
    setPatternBusy(false);
    if(current!==active)return;
    if(applied)open();
    (patternForm.hidden?patternToggle:patternInput).focus();
  }
  function close() {abortPatternRequest();cancelScroll();deactivate();deactivate=()=>{};overlay.classList.remove('open');overlay.hidden=true;current=null;rows=[];filtered=[];mounted.clear();list.replaceChildren();}
  function open(indexError='') {
    if(disposed)return false;
    const active=app.state.current;if(!active)return false;
    const index=applyPattern?trustedChapterIndex(active):active.internalChapters;
    close();current=active;rows=index?.chapters || [];pageStart=0;search.value='';
    patternInput.value=readPattern?.() || '';
    error.hidden=!indexError;error.textContent=indexError;
    editPattern(false);
    sharedPreview.hidden=sharedPublish.hidden=true;
    if(applyPattern&&typeof app.api?.get==='function'&&!app.api.isLocal)void loadSharedChapterInfo(app,active).then(info=>{if(current!==active||!info)return;sharedPreview.hidden=!sharedChapterAvailable(active,info);sharedPublish.hidden=!info.canPublish||!trustedChapterIndex(active)?.chapterPattern;});
    const address=app.reader.getViewportAddress(),start=index?.chunkBounds[Number(address.chunk || active.chunk)-1]?.[0] || 0;
    selectedId=active.chapterView?.id || chapterAt(index,start+Number(address.charIndex || 0))?.id || '';pageStart=Math.floor(Math.max(0,rows.findIndex(row=>row.id===selectedId))/100)*100;render();
    search.hidden=hint.hidden=!rows.length;
    if(!rows.length)list.firstElementChild.textContent=indexError || '감지된 회차가 없습니다.';
    overlay.hidden=false;overlay.classList.add('open');
    positionFrame=requestAnimationFrame(()=>{positionFrame=0;if(current===active){const selected=list.querySelector('[aria-current]');if(selected)list.scrollTop=Math.max(0,selected.offsetTop-list.clientHeight*.3);lastScrollTop=list.scrollTop;}});
    deactivate=activateModalFocus({overlay,dialog,initialFocus:closeButton,returnFocus:app.els.navInfo,onRequestClose:close,accessibleName:'회차 목차'});
    return true;
  }
  sharedPreview.addEventListener('click',()=>{const active=current;if(!active)return;close();void offerSharedChapters(app,active,{manual:true});});
  sharedPublish.addEventListener('click',()=>{const active=current;if(!active)return;close();void publishSharedChapters(app,active);});
  closeButton.addEventListener('click',close);overlay.addEventListener('click',event=>{if(event.target===overlay)close();});
  patternToggle.addEventListener('click',()=>patternForm.hidden?editPattern(true):cancelPattern());
  patternCancel.addEventListener('click',cancelPattern);
  patternInput.addEventListener('keydown',event=>{
    if(event.key==='Enter' && !event.isComposing && event.keyCode!==229){event.preventDefault();patternForm.requestSubmit();}
  });
  patternForm.addEventListener('submit',event=>{event.preventDefault();void changePattern(patternInput.value);});
  patternReset.addEventListener('click',()=>{void changePattern('');});
  positionButton.addEventListener('click',()=>{close();onPositionJump?.();});
  search.addEventListener('input',()=>{pageStart=0;render();list.scrollTop=0;lastScrollTop=0;});
  list.addEventListener('scroll',scroll,{passive:true});
  dialog.addEventListener('txt-reader:vertical-focus',moveChapterFocus);
  return {open,close,dispose(){disposed=true;close();overlay.remove();}};
}
