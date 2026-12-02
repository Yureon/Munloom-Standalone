import {loadComicPageIndex,comicLogicalPageAt,comicSplitEnabled} from './comic-logical-pages.mjs';
import { clamp, createEl } from '../../core/utils.mjs';
import { toast } from '../ui.mjs';
import { getViewportAddress } from './virtual-layout.mjs';
import { addressToDocumentRatio, estimateTotalBlocks, ensureCoordinateState, hasBlockManifest, resolveGlobalBlock } from './coordinates.mjs';
import { activateModalFocus } from '../ui/modal-focus-manager.mjs';
import {trustedChapterIndex} from './chapter-navigation.mjs';

export const READER_JUMP_MODAL_FOCUS_PASS = 'v736-reader-jump-modal-focus-pass';
export const READER_JUMP_POSITION_MODE_PASS = 'v744-reader-jump-position-mode-pass';
export const READER_JUMP_INPUT_VALIDATION_PASS = 'v747-reader-jump-input-validation-pass';

export async function withPreviewDeadline(parent, work, ms=8000) {
  const controller=new AbortController();const abort=()=>controller.abort(parent?.reason);
  if(parent?.aborted)abort();else parent?.addEventListener('abort',abort,{once:true});
  let timer,listener;
  try { return await Promise.race([Promise.resolve().then(()=>{controller.signal.throwIfAborted();return work(controller.signal);}),new Promise((_,reject)=>{listener=()=>reject(controller.signal.reason);controller.signal.addEventListener('abort',listener,{once:true});if(controller.signal.aborted)listener();timer=setTimeout(()=>controller.abort(new Error('Preview timeout')),ms);})]); }
  finally{clearTimeout(timer);controller.signal.removeEventListener('abort',listener);parent?.removeEventListener('abort',abort);}
}

export function installJumpPanel(app, { goBlock, goPercent, goEpisode } = {}) {
  const overlay = document.getElementById('chunk-jumper-overlay');
  const panel = document.getElementById('chunk-jumper-panel');
  const slider = document.getElementById('chunk-slider');
  const percentInput = document.getElementById('chunk-input');
  const cancel = document.getElementById('chunk-cancel');
  const go = document.getElementById('chunk-go');
  if (!overlay || !panel || !slider || !percentInput || !cancel || !go || typeof goBlock !== 'function' || typeof goPercent !== 'function') return;
  app.jumpPanelCleanup?.();
  const disposers = [];
  const on = (target, type, handler, options) => {
    if (!target) return;
    target.addEventListener(type, handler, options);
    disposers.push(() => target.removeEventListener(type, handler, options));
  };
  app.jumpPanelCleanup = () => { disposers.splice(0).forEach(dispose => dispose()); if(app.reader?.openPositionJump===open)delete app.reader.openPositionJump; };

  normalizePanel(panel, percentInput);
  const previews=document.createElement('div');previews.className='reader-comic-jump-previews';previews.hidden=true;
  const previewButton=document.createElement('button');previewButton.type='button';previewButton.textContent='페이지 탐색';previewButton.className='setting-action-btn';
  const indexStatus=document.createElement('div');indexStatus.setAttribute('aria-live','polite');indexStatus.className='setting-help tight';previews.append(indexStatus);
  const previewList=document.createElement('div');previewList.className='reader-comic-jump-preview-list';previews.append(previewButton,previewList);go.parentElement?.before(previews);
  disposers.push(()=>previews.remove());
  const range=document.createElement('div');range.className='reader-comic-jump-range';range.hidden=true;
  const previous=document.createElement('button'),next=document.createElement('button'),startPage=document.createElement('input'),fetchPreviews=document.createElement('button');
  for(const button of [previous,next,fetchPreviews])button.type='button';
  previous.textContent='◀';next.textContent='▶';previous.setAttribute('aria-label','이전 페이지 묶음');next.setAttribute('aria-label','다음 페이지 묶음');
  const showSplit=document.createElement('button');
  showSplit.type='button';showSplit.textContent='분할 페이지 번호 보기';showSplit.hidden=true;
  previews.insertBefore(showSplit,previewList);
  startPage.type='number';startPage.min='1';startPage.setAttribute('aria-label','미리보기 시작 페이지');fetchPreviews.textContent='미리보기 불러오기';range.append(previous,startPage,next,fetchPreviews);previews.insertBefore(range,previewList);
  let previewRequest=null,indexRequest=null,previewStart=0,previewContext=null;
  function stopPreview(){indexRequest?.abort();indexRequest=null;previewRequest?.abort();previewRequest=null;previewContext=null;showSplit.hidden=true;fetchPreviews.disabled=false;range.hidden=true;indexStatus.textContent='';previewList.replaceChildren();}
  disposers.push(stopPreview);
  on(document,'visibilitychange',()=>{if(document.hidden)stopPreview();});on(globalThis,'pagehide',stopPreview);
  const previewCurrent=ctx=>!!ctx&&app.state.current===ctx.current&&app.state.readerSessionId===ctx.session&&ctx.current.chapterView===ctx.chapterView;
  function drawThumbnail(button,image){
    const canvas=document.createElement('canvas'),fullWidth=image.naturalWidth||image.width,h=image.naturalHeight||image.height,side=button.dataset.comicSide,w=side?fullWidth/2:fullWidth,scale=Math.min(1,96/Math.max(w,h));
    if(!w||!h)return;canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
    try{canvas.getContext('2d').drawImage(image,side==='right'?w:0,0,w,h,0,0,canvas.width,canvas.height);}catch{return;}
    canvas.setAttribute('aria-hidden','true');button.querySelector('canvas')?.remove();button.prepend(canvas);
  }
  function addPage(block,current,image,leaf=null){
    const ctx={current,session:app.state.readerSessionId,chapterView:current.chapterView};const button=document.createElement('button');button.type='button';button.dataset.comicBlock=String(block);
    if(leaf?.side)button.dataset.comicSide=leaf.side;
    const caption=document.createElement('span');caption.textContent=leaf?`#${leaf.number} · ${block+1}${leaf.side==='left'?'L':leaf.side==='right'?'R':''}`:`#${block+1}`;button.append(caption);if(image)drawThumbnail(button,image);
    button.addEventListener('click',()=>{
      if(!previewCurrent(ctx))return;
      const target=resolveGlobalBlock(app,block);close();
      // Reuse the transactional physical-open + revision-bound half restore.
      // No ambiguous post-jump timer racing with a newer navigation.
      if(leaf?.cursor&&target.exact)void app.reader.openNovel(current.novel,{chunk:target.chunk,globalBlockIndex:block,blockIndex:target.blockIndex,charIndex:target.blockIndex*3,align:'start',comicHalfCursor:leaf.cursor});
      else void goBlock(block,{align:'start'});
    },{once:true});previewList.append(button);
  }
  function renderRange(first){
    previewRequest?.abort();previewRequest=null;previewList.replaceChildren();const ctx=previewContext;
    if(!previewCurrent(ctx))return;
    previewStart=Math.max(0,Math.min(Math.floor((ctx.count-1)/12)*12,Math.floor((Number(first)||0)/12)*12));
    startPage.value=String(previewStart+1);startPage.max=String(ctx.count);previous.disabled=previewStart===0;next.disabled=previewStart+12>=ctx.count;
    fetchPreviews.disabled=false;
    const center=ctx.index?.leaves[previewStart+5]?.block??ctx.index?.leaves[previewStart]?.block??previewStart+5;
    const loaded=new Map(loadedComicJumpPages(app.els.content,center).map(p=>[p.block,p.image]));
    for(let n=previewStart;n<Math.min(ctx.count,previewStart+12);n++){const leaf=ctx.index?.leaves[n],block=leaf?.block??n;addPage(block,ctx.current,loaded.get(block),leaf);}

  }
  on(previewButton,'click',async()=>{
    const current=app.state.current;if(current?.novel?.isComic!==true)return;
    stopPreview();
    const request=new AbortController(),session=app.state.readerSessionId,chapterView=current.chapterView;
    indexRequest=request;
    const ownsRequest=()=>indexRequest===request&&!request.signal.aborted&&previewCurrent({current,session,chapterView})&&panel.classList.contains('open');
    try{
      const currentBlock=getViewportAddress(app).globalBlockIndex;
      for(const {image,block} of loadedComicJumpPages(app.els.content,currentBlock))addPage(block,current,image);
      if(!hasBlockManifest(app))await app.reader?.ensureBlockManifest?.({signal:request.signal}).catch(()=>null);
      if(!ownsRequest())return;
      const count=exactComicPageCount(app);
      if(!count){
        if(!previewList.children.length)indexStatus.textContent='미리 볼 수 있는 페이지가 없습니다.';
        return;
      }
      const revision=ensureCoordinateState(app).manifest.contentHash;
      const ctx=previewContext={current,session,chapterView,count,revision,index:null};
      range.hidden=false;
      renderRange(Number(getViewportAddress(app).globalBlockIndex)||0);
      if(!comicSplitEnabled(app))return;
      indexStatus.textContent='원본 페이지 표시 · 분할 페이지 번호 계산 중';
      let index=null;
      try{
        index=await loadComicPageIndex(app,count,revision,{signal:request.signal,onProgress:(n,total)=>{
          if(ownsRequest())indexStatus.textContent=`원본 페이지 표시 · 분할 페이지 번호 계산 중 ${n}/${total}`;
        }});
      }catch{}
      if(!ownsRequest())return;
      if(index){ctx.splitIndex=index;ctx.originalCount=count;showSplit.textContent='분할 페이지 번호 보기';showSplit.hidden=false;indexStatus.textContent='분할 페이지 번호 준비됨';}
      else indexStatus.textContent='분할 페이지 번호를 계산하지 못했습니다. 원본 페이지로 이동할 수 있습니다.';
      app.reader?.updateProgress?.();
    }finally{if(indexRequest===request)indexRequest=null;}
  });
  on(showSplit,'click',()=>{
    const ctx=previewContext;
    if(!previewCurrent(ctx)||!ctx.splitIndex)return;
    const address=getViewportAddress(app),half=app.readerPages?.captureComicHalf?.(address);
    const currentBlock=address.globalBlockIndex;
    const physicalStart=ctx.index?.leaves[previewStart]?.block??previewStart;
    const physicalEnd=ctx.index?.leaves[Math.min(ctx.count-1,previewStart+11)]?.block??previewStart+11;
    const block=currentBlock>=physicalStart&&currentBlock<=physicalEnd?currentBlock:physicalStart;
    if(ctx.index){ctx.index=null;ctx.count=ctx.originalCount;indexStatus.textContent='원본 페이지 표시';showSplit.textContent='분할 페이지 번호 보기';renderRange(block);startPage.focus({preventScroll:true});return;}
    const selectedHalf=currentBlock===block?half:null;
    ctx.index=ctx.splitIndex;
    ctx.count=ctx.index.leaves.length;
    indexStatus.textContent='분할 페이지 번호';
    showSplit.textContent='원본 페이지 보기';
    renderRange((comicLogicalPageAt(ctx.index,block,selectedHalf)?.number??1)-1);
    startPage.focus({preventScroll:true});
  });
  on(previous,'click',()=>renderRange(previewStart-12));on(next,'click',()=>renderRange(previewStart+12));on(startPage,'change',()=>renderRange(Number(startPage.value)-1));
  on(fetchPreviews,'click',async()=>{
    const ctx=previewContext;if(!previewCurrent(ctx)||previewRequest)return;
    const controller=new AbortController();previewRequest=controller;fetchPreviews.disabled=true;
    try{
      for(const button of previewList.querySelectorAll('button[data-comic-block]')){
        if(controller.signal.aborted||!previewCurrent(ctx)||!button.isConnected)break;
        if(button.querySelector('canvas'))continue;
        let blob=null;
        try{
          const index=Number(button.dataset.comicBlock);
          blob=await withPreviewDeadline(controller.signal,async signal=>{
          if(app.api?.isLocal)return app.api.comicPreview?.(ctx.current.novel.id,index,ctx.revision,signal);
          else if(globalThis.navigator?.onLine!==false&&/^[a-f0-9]{64}$/.test(ctx.revision)){
            const response=await fetch(`/api/novels/${encodeURIComponent(ctx.current.novel.id)}/illustrations/${index}?rev=${ctx.revision}&w=160&format=thumbnail`,{credentials:'same-origin',cache:'no-store',signal});
            if(response.ok&&response.headers.get('Content-Type')?.split(';')[0]==='image/webp'&&response.headers.get('X-Reader-Illustration-Variant')==='comic-thumbnail'&&Number(response.headers.get('Content-Length'))<=128*1024){const candidate=await response.blob();if(candidate.size<=128*1024)return candidate;}else{try{await response.body?.cancel();}catch{}}
          }
          return null;});
          if(!blob||controller.signal.aborted)continue;
          const url=URL.createObjectURL(blob),image=new Image();
          try{image.src=url;await withPreviewDeadline(controller.signal,()=>image.decode(),4000);if(!controller.signal.aborted&&previewCurrent(ctx)&&button.isConnected)for(const sibling of previewList.querySelectorAll(`button[data-comic-block="${Number(button.dataset.comicBlock)}"]`))drawThumbnail(sibling,image);}finally{image.removeAttribute('src');URL.revokeObjectURL(url);}
        }catch{/* A preview failure never prevents page navigation. */}
      }
    }finally{if(previewRequest===controller){previewRequest=null;fetchPreviews.disabled=false;}}
  });
  const blockInput = document.getElementById('block-input');
  const episodeSelect = document.getElementById('episode-jump-select');
  const chapterButton=document.getElementById('reader-chapter-open-btn');
  on(chapterButton,'click',()=>{close();void app.reader?.openChapterList?.();});
  let blockDirty = false;
  let blockBaselineValue = '';
  let percentDirty = false;
  let percentComposing = false;
  let deactivateFocus = () => {};
  const modeHint = document.getElementById('reader-jump-mode-hint');
  const validation = document.getElementById('reader-jump-validation');
  const setMoveMode = mode => {
    if (!modeHint) return;
    modeHint.textContent = mode === 'block' ? '이동 기준: 블럭 번호' : '이동 기준: 진행률';
    modeHint.dataset.readerJumpPositionModePass = READER_JUMP_POSITION_MODE_PASS;
  };
  const setValidation = (message = '', target = null) => {
    const invalid = !!message;
    if (validation) {
      validation.textContent = message;
      validation.hidden = !invalid;
      validation.dataset.readerJumpInputValidationPass = READER_JUMP_INPUT_VALIDATION_PASS;
    }
    [percentInput, blockInput].filter(Boolean).forEach(input => {
      const ownInvalid = invalid && input === target;
      input.setAttribute('aria-invalid', ownInvalid ? 'true' : 'false');
      if (ownInvalid) input.setAttribute('aria-describedby', 'reader-jump-validation');
      else if (input.getAttribute('aria-describedby') === 'reader-jump-validation') input.removeAttribute('aria-describedby');
    });
    go.disabled = invalid;
    return !invalid;
  };
  const validatePercent = () => {
    const parsed = parsePercentValue(percentInput.value);
    if (parsed == null) return { valid:false, message:'진행률을 0~100 사이의 숫자로 입력하세요.' };
    if (parsed < 0 || parsed > 100) return { valid:false, message:'진행률은 0% 이상 100% 이하여야 합니다.' };
    return { valid:true, value:parsed };
  };
  const validateBlock = () => {
    const raw = String(blockInput?.value || '').trim();
    const totalBlocks = estimateTotalBlocks(app);
    if (!/^\d+$/.test(raw)) return { valid:false, message:'블럭 번호를 정수로 입력하세요.' };
    const value = Number(raw);
    if (!Number.isInteger(value) || value < 1 || value > totalBlocks) return { valid:false, message:`블럭 번호는 1~${totalBlocks} 사이여야 합니다.` };
    return { valid:true, value };
  };
  const validateActiveInput = () => {
    const result = blockDirty ? validateBlock() : validatePercent();
    setValidation(result.valid ? '' : result.message, blockDirty ? blockInput : percentInput);
    return result;
  };

  const close = () => {
    deactivateFocus();
    deactivateFocus = () => {};
    stopPreview();previews.hidden=true;
    overlay.classList.remove('open');
    panel.classList.remove('open');
    overlay.setAttribute('aria-hidden', 'true');
  };
  const open = async ({preferChapters=true}={}) => {
    if (!app.state.current) return toast(app, 'info', '위치 이동', '먼저 작품을 열어주세요.');
    const current=app.state.current;
    if(preferChapters && trustedChapterIndex(current) && typeof app.reader?.openChapterList==='function') {
      const opened=await app.reader.openChapterList();
      if(opened || app.state.current!==current)return opened;
    }
    const address = getViewportAddress(app);
    const ratio = addressToDocumentRatio(app, address);
    const totalBlocks = estimateTotalBlocks(app);
    slider.min = '0'; slider.max = '1000'; slider.step = '1'; slider.value = String(Math.round(ratio * 1000));
    percentInput.value = formatPercentValue(ratio * 100);
    percentInput.title=app.state.current.chapterView?'전체 파일 위치(%)':'현재 화 위치(%)';
    percentInput.setAttribute('aria-label',app.state.current.chapterView?'전체 파일 위치 퍼센트':'현재 화 위치 퍼센트');
    syncEpisodeSelect(app, episodeSelect);
    previews.hidden=current.novel?.isComic!==true;panel.classList.toggle('reader-comic-jump-panel',!previews.hidden);stopPreview();
    if(chapterButton){chapterButton.hidden=!!(app.state.current?.novel?.isMultiFile||current.novel?.isComic);chapterButton.textContent=trustedChapterIndex(app.state.current)?'화 목차 열기':'회차 목차 다시 불러오기';}
    if (blockInput) {
      blockInput.min = '1';
      blockInput.max = String(totalBlocks);
      blockInput.value = address.globalBlockIndex >= 0 ? String(Number(address.globalBlockIndex) + 1) : '';
      blockInput.placeholder = `1-${totalBlocks}`;
      blockInput.title = `현재 화 예상 전체 블럭: ${totalBlocks}`;
      blockInput.disabled = false;
      blockBaselineValue = String(blockInput.value || '');
    }
    blockDirty = false;
    setMoveMode('percent');
    percentDirty = false;
    setValidation('');
    overlay.classList.add('open'); panel.classList.add('open');
    overlay.setAttribute('aria-hidden', 'false');
    panel.dataset.readerJumpModalFocusPass = READER_JUMP_MODAL_FOCUS_PASS;
    deactivateFocus();
    deactivateFocus = activateModalFocus({
      overlay,
      dialog:panel,
      initialFocus:percentInput,
      returnFocus:app.els.navInfo,
      onRequestClose:close,
      accessibleName:'위치 이동'
    });
    requestAnimationFrame(() => percentInput.select?.());
  };
  const syncPercentFromSlider = value => {
    const ratio = clamp((Number(value) || 0) / 100, 0, 1);
    slider.value = String(Math.round(ratio * 1000));
    percentInput.value = formatPercentValue(ratio * 100);
    percentDirty = false;
    blockDirty = false;
    setMoveMode('percent');
  };
  const syncSliderFromPercentInput = () => {
    blockDirty = false;
    setMoveMode('percent');
    const result = validatePercent();
    if (!result.valid) { setValidation(result.message, percentInput); return; }
    slider.value = String(Math.round((result.value / 100) * 1000));
    setValidation('');
  };
  const normalizePercentInput = () => {
    const result = validatePercent();
    if (!result.valid) { setValidation(result.message, percentInput); return null; }
    percentInput.value = formatPercentValue(result.value);
    slider.value = String(Math.round(result.value * 10));
    percentDirty = false;
    setValidation('');
    return result.value;
  };
  const resetPositionInputsForEpisode = () => {
    slider.value = '0';
    percentInput.value = '0';
    if (blockInput) {
      blockInput.value = '1';
      blockInput.placeholder = '선택한 화 기준';
      blockInput.title = '선택한 화의 블럭 번호. 값을 바꾸면 블럭 기준으로 이동합니다.';
      blockBaselineValue = String(blockInput.value || '');
    }
    blockDirty = false;
    setMoveMode('percent');
    percentDirty = false;
    setValidation('');
  };
  on(slider, 'input', ev => { syncPercentFromSlider((Number(ev.target.value) || 0) / 10); setValidation(''); });
  on(percentInput, 'compositionstart', () => { percentComposing = true; });
  on(percentInput, 'compositionend', () => { percentComposing = false; percentDirty = true; syncSliderFromPercentInput(); });
  on(percentInput, 'input', () => {
    percentDirty = true;
    if (!percentComposing) syncSliderFromPercentInput();
  });
  on(percentInput, 'blur', () => { if (!percentComposing) normalizePercentInput(); });
  on(blockInput, 'input', () => {
    blockDirty = String(blockInput?.value || '').trim() !== String(blockBaselineValue || '').trim();
    setMoveMode(blockDirty ? 'block' : 'percent');
    validateActiveInput();
  });
  on(episodeSelect, 'change', () => {
    if (!episodeSelect || episodeSelect.disabled) return;
    resetPositionInputsForEpisode();
  });
  on(cancel, 'click', close);
  on(overlay, 'click', close);
  on(go, 'click', async () => {
    const active = validateActiveInput();
    if (!active.valid) {
      (blockDirty ? blockInput : percentInput)?.focus?.();
      return;
    }
    const blockValue = blockDirty ? active.value : null;
    const percentValue = blockDirty ? null : normalizePercentInput();
    if (!blockDirty && percentValue == null) return;
    const ratio = blockDirty ? null : percentValue / 100;
    const selectedEpisodeId = getSelectedEpisodeId(app, episodeSelect);
    const currentEpisodeId = app.state.current?.episode?.id || '';
    const episodeChanged = !!selectedEpisodeId && selectedEpisodeId !== currentEpisodeId;
    close();
    if (episodeChanged) {
      if (typeof goEpisode !== 'function') return;
      await goEpisode(selectedEpisodeId, blockDirty
        ? { globalBlockIndex:blockValue - 1, align:'start' }
        : { ratio, align:'start', source:'percent-jump' });
      return;
    }
    if (blockDirty) {
      await goBlock(blockValue - 1, { align:'start' });
      return;
    }
    await goPercent(ratio, { align:'start', source:'percent-jump' });
  });
  on(panel, 'keydown', ev => {
    if (ev.key === 'Enter' && ev.target?.tagName !== 'SELECT' && ev.target?.tagName !== 'BUTTON') go.click();
  });
  if(app.reader)app.reader.openPositionJump=open;
  on(app.els.navInfo, 'click', () => { void open(); });
  if (app.els.navInfo) app.els.navInfo.dataset.readerJumpEntryPass = 'v736-reader-jump-button-pass';
}

function normalizePanel(panel, percentInput) {
  const title = panel.querySelector('h3');
  if (title) title.textContent = '위치 이동';
  percentInput.type = 'text';
  percentInput.inputMode = 'decimal';
  percentInput.autocomplete = 'off';
  percentInput.title = '현재 화 위치(%)';
  percentInput.setAttribute('aria-label', '현재 화 위치 퍼센트');
  if(!document.getElementById('reader-chapter-open-btn')) {
    const button=createEl('button',{id:'reader-chapter-open-btn',type:'button',class:'grp-btn',hidden:'hidden',text:'화 목차 열기'});
    const actions=panel.querySelector('div:last-child');panel.insertBefore(button,actions || null);
  }
  let blockInput = document.getElementById('block-input');
  if (!blockInput) {
    const row = createEl('div', { class:'reader-jump-block-row' }, [
      createEl('label', { class:'reader-jump-label', for:'block-input', text:'블럭' }),
      createEl('input', { id:'block-input', type:'number', min:'1', value:'1', class:'reader-jump-block-input', title:'전체 블럭 번호' })
    ]);
    const actions = panel.querySelector('div:last-child');
    panel.insertBefore(row, actions || null);
    blockInput = row.querySelector('#block-input');
  }
  const firstRow = percentInput.closest('div');
  if (firstRow && !firstRow.querySelector('.reader-jump-percent-label')) {
    firstRow.prepend(createEl('span', { class:'reader-jump-percent-label', text:'%' }));
  }
  if (!panel.querySelector('#reader-jump-mode-hint')) {
    const hint = createEl('div', { id:'reader-jump-mode-hint', class:'reader-jump-mode-hint', role:'status', 'aria-live':'polite', text:'이동 기준: 진행률' });
    const actions = panel.querySelector('div:last-child');
    panel.insertBefore(hint, actions || null);
  }
  if (!panel.querySelector('#reader-jump-validation')) {
    const validation = createEl('div', { id:'reader-jump-validation', class:'reader-jump-validation', role:'alert', hidden:'hidden', text:'' });
    const actions = panel.querySelector('div:last-child');
    panel.insertBefore(validation, actions || null);
  }
  let episodeSelect = document.getElementById('episode-jump-select');
  if (!episodeSelect) {
    const row = createEl('div', { class:'reader-jump-block-row reader-jump-episode-row' }, [
      createEl('label', { class:'reader-jump-label', for:'episode-jump-select', text:'화' }),
      createEl('select', { id:'episode-jump-select', class:'reader-jump-block-input reader-jump-episode-select', title:'이동할 화 선택' })
    ]);
    const percentRow = panel.querySelector('.reader-jump-percent-row') || percentInput.closest('div');
    panel.insertBefore(row, percentRow || panel.firstChild?.nextSibling || null);
    episodeSelect = row.querySelector('#episode-jump-select');
  }
}

function parsePercentValue(rawValue) {
  const raw = String(rawValue ?? '').trim().replace(',', '.');
  if (!raw || raw === '.' || raw === '+' || raw === '-') return null;
  if (!/^(?:\d{0,3})(?:\.\d*)?$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function formatPercentValue(value) {
  const normalized = clamp(Number(value) || 0, 0, 100);
  if (Number.isInteger(normalized)) return String(normalized);
  return normalized.toFixed(1).replace(/\.0$/, '');
}

function syncEpisodeSelect(app, select) {
  if (!select) return;
  const current = app?.state?.current || null;
  const episodes = Array.isArray(current?.novel?.episodes) ? current.novel.episodes : [];
  const isMulti = !!current?.episode && episodes.length > 0;
  if(select.parentElement?.classList.contains('reader-jump-episode-row'))select.parentElement.hidden=!isMulti && !!current?.internalChapters?.chapters?.length;
  select.disabled = !isMulti;
  select.innerHTML = '';
  if (!isMulti) {
    select.append(createEl('option', { value:'', text:'단일 파일' }));
    return;
  }
  episodes.forEach((episode, index) => {
    const title = formatEpisodeJumpTitle(episode, index);
    const option = createEl('option', { value:String(episode?.id || ''), text:title });
    if (episode?.id === current.episode?.id) option.selected = true;
    select.append(option);
  });
}

function getSelectedEpisodeId(app, select) {
  if (!select || select.disabled) return app?.state?.current?.episode?.id || '';
  return String(select.value || '').trim();
}


function formatEpisodeJumpTitle(episode, index = 0) {
  const rawTitle = String(episode?.title || episode?.filename || '').trim();
  const title = rawTitle || `제 ${Number(index) + 1}화`;
  return /^\d+$/.test(title) ? `${title}화` : title;
}

// Only mounted, decoded canonical pages; no fetching or background scan.
export function loadedComicJumpPages(content,currentBlock) {
  const pages=[],seen=new Set();
  for(const image of content?.querySelectorAll?.('.reader-comic-page img')||[]){
    const row=image.closest('.reader-vrow'),figure=image.closest('.reader-comic-page');
    const block=Number(row?.dataset?.globalBlock),page=Number(/^cbz-page-(\d+)$/.exec(figure?.dataset?.illustrationId||'')?.[1]);
    if(!image.complete||!image.naturalWidth||!image.naturalHeight||!row?.dataset?.globalBlock||!Number.isSafeInteger(block)||block<0||!Number.isSafeInteger(page)||page!==block+1||seen.has(block))continue;
    seen.add(block);pages.push({image,block,page});
  }
  return pages.sort((a,b)=>Math.abs(a.block-currentBlock)-Math.abs(b.block-currentBlock)||a.block-b.block).slice(0,12).sort((a,b)=>a.block-b.block);
}

// A full page index is valid only for the actual comic marker manifest. Never
// use the approximate text-block count to generate unseen comic page IDs.
export function exactComicPageCount(app){
  if(app.state.current?.novel?.isComic!==true||!hasBlockManifest(app))return 0;
  const c=ensureCoordinateState(app),n=c.totalManifestBlocks;
  if(c.manifest.novelId!==app.state.current.novel.id||!Number.isSafeInteger(n)||n<1||c.totalManifestChars!==n*3)return 0;
  let block=0;
  for(const meta of c.manifestByChunk.values()){
    if(meta.blockStart!==block||meta.charStart!==block*3||meta.charEnd!==(block+meta.blockCount)*3)return 0;
    block+=meta.blockCount;
  }
  return block===n?n:0;
}
