import { metadataNode as node } from './metadata-page-view-helpers.mjs';
import { activateModalFocus } from './ui/modal-focus-manager.mjs';
import { showConfirmDialog } from './ui/dialog-prompts.mjs';

const TERMINAL = new Set(['completed','completed_with_errors','failed','cancelled']);
export function installMetadataMove({ page,api,filters,toast,confirmPendingManualEdit,refresh,syncSelection }) {
  const button = document.getElementById('metadata-move-filtered-btn');
  const selectedButton=document.getElementById('metadata-move-selected-btn');
  let permission = null, busy = false, job = null, timer = 0, lastCheck = 0, paused = false, closePicker = null, unknown = false;
  let permissionRequest = null, pollRequest = null;
  const status = node('p',{ class:'metadata-move-status',role:'status','aria-live':'polite' });
  const reconnect = node('button',{ type:'button',class:'metadata-page-button',text:'작업 결과 확인',hidden:true });
  const cancelJob = node('button',{ type:'button',class:'metadata-page-button',text:'작업 취소',hidden:true });
  const report = node('a',{ class:'metadata-page-button',text:'실패 목록 다운로드',hidden:true });
  button.parentElement.after(node('div',{ class:'metadata-move-progress' },[status,reconnect,cancelJob,report]));
  const current = key => permission?.accountKey === key;
  const foreground = () => !paused && !document.hidden && navigator.onLine !== false;
  const active = () => !!job && !TERMINAL.has(job.status);
  const storageKey = () => `metadata-move-job:${permission?.accountKey || ''}`;
  function remember(id) { try { id ? sessionStorage.setItem(storageKey(),id) : sessionStorage.removeItem(storageKey()); } catch {} }
  function sync() {
    button.hidden = permission?.canMove !== true;
    const blocked=busy||unknown||active()||page.loadingWorks||page.scopedCollecting;
    button.disabled = blocked || !page.total || !(page.query || page.metadataStatus !== 'all' || page.metadataProviderId || page.folderPath);
    if(selectedButton){selectedButton.hidden=permission?.canMove!==true||!page.selectionMode;selectedButton.disabled=blocked||!page.selectedWorkIds?.size;}
  }
  function stopPermissionCheck() {
    if (!permissionRequest) return;
    permissionRequest.abort();
    permissionRequest = null;
    lastCheck = 0;
  }
  function stopPoll() {
    clearTimeout(timer);
    timer = 0;
    pollRequest?.abort();
    pollRequest = null;
  }
  function setPermission(fresh) {
    if (permission?.accountKey && !current(fresh.accountKey)) {
      closePicker?.();
      stopPoll();
      job = null; unknown = false;
      page.movingWorks = busy;
      syncSelection?.();
      status.textContent = ''; reconnect.hidden = cancelJob.hidden = report.hidden = true;
    }
    permission = fresh;
    if (!fresh.canMove) closePicker?.();
  }
  async function checkPermission() {
    if (permissionRequest || busy || !foreground() || Date.now()-lastCheck < 1000) return;
    const request = new AbortController();
    permissionRequest = request;
    lastCheck = Date.now();
    try {
      const fresh = await api.get('/api/metadata/move-capability', { signal:request.signal });
      if (permissionRequest !== request || !foreground()) return;
      setPermission(fresh);
      if (!job && fresh.canMove) {
        let id; try { id = sessionStorage.getItem(storageKey()); } catch {}
        if (id === 'pending') {
          unknown = true; page.movingWorks = true; syncSelection?.();
          reconnect.hidden = false; status.textContent = '작업 결과를 먼저 확인해 주세요.';
        } else if (id) {
          job = { id,status:'running' };
          page.movingWorks = true; syncSelection?.();
          void poll();
        }
      }
    } catch {
      if (permissionRequest === request && foreground()) setPermission({ ...permission,canMove:false });
    } finally {
      if (permissionRequest === request) { permissionRequest = null; sync(); }
    }
  }
  function showJob(next) {
    const previousId = job?.id;
    job = next;
    const terminal = TERMINAL.has(job.status);
    if (!terminal && previousId !== job.id) remember(job.id);
    page.movingWorks = busy || !terminal;
    syncSelection?.();
    const summary = `이동 처리 ${job.completed || 0}/${job.total || 0} · 성공 ${job.succeeded || 0} · 건너뜀 ${job.skipped || 0} · 실패 ${job.failed || 0}` + (job.status === 'cancelled' ? ' · 취소됨' : '');
    if (status.textContent !== summary) status.textContent = summary;
    cancelJob.hidden = terminal || job.cancelRequested;
    reconnect.hidden = true;
    report.hidden = !(job.failed > 0);
    if (!report.hidden) report.href = api.bulkNovelJobFailureReportUrl(job.id);
    if (terminal) {
      remember(''); unknown = false;
      void api.acknowledgeBulkJob(job);
      void refresh().catch(error => toast(error.message,true));
    } else if (['interrupted','recovering'].includes(job.status)) {
      reconnect.hidden = false;
    }
    sync();
  }
  async function poll() {
    if (pollRequest || !active() || !foreground() || cancelJob.disabled) return;
    clearTimeout(timer);
    timer = 0;
    const request = new AbortController();
    pollRequest = request;
    const id = job.id, key = permission?.accountKey;
    const ownsResult = () => pollRequest === request && foreground() && current(key) && job?.id === id;
    try {
      const result = await api.bulkNovelJob(id, { signal:request.signal });
      if (!ownsResult()) return;
      showJob(result.job);
      if (active() && !['interrupted','recovering'].includes(job.status)) timer = setTimeout(() => { timer = 0; void poll(); },3000);
    } catch (error) {
      if (!ownsResult()) return;
      status.textContent = error.message; reconnect.hidden = false;
    } finally {
      if (pollRequest === request) pollRequest = null;
    }
  }
  reconnect.addEventListener('click',async () => {
    const key = permission?.accountKey;
    reconnect.disabled = true;
    try {
      if (unknown) {
        const found = await api.recoverPendingBulkJob();
        if (!current(key)) return;
        if (!found?.job) throw Error('작업 결과를 먼저 확인해 주세요.');
        unknown = false; showJob(found.job);
      }
      await poll();
    } catch (error) { if (current(key)) status.textContent = error.message; }
    finally { reconnect.disabled = false; sync(); }
  });
  cancelJob.addEventListener('click',async () => {
    if (!job) return;
    const key = permission?.accountKey, id = job.id;
    cancelJob.disabled = true;
    stopPoll();
    try { const result = await api.cancelBulkNovelJob(id); if (current(key) && job?.id === id) showJob(result.job); }
    catch (error) { toast(error.message,true); }
    finally { cancelJob.disabled = false; if (current(key) && job?.id === id) void poll(); }
  });
  async function moveSelected(scope,trigger) {
    if (busy || unknown || active() || scope==='selected'&&!page.selectedWorkIds?.size) return;
    stopPermissionCheck();
    busy = true;page.movingWorks=true;sync();syncSelection?.();
    const snapshot = scope==='selected'?{scope,novelIds:[...page.selectedWorkIds]}:{scope:'filtered',query:page.query,filters:filters()};
    try {
      if (!await confirmPendingManualEdit({ returnFocus:trigger })) return;
      // Always check current account and permissions before exposing a destination.
      const fresh = await api.get('/api/metadata/move-capability'); setPermission(fresh);
      if (!fresh.canMove) return;
      const key = fresh.accountKey;
      const targetCategoryPath = await chooseFolder(key);
      if (targetCategoryPath == null || !current(key)) return;
      const preview = await api.post('/api/metadata/move-selection',{ ...snapshot,targetCategoryPath });
      if (!current(key) || preview.accountKey !== key) return;
      if (!preview.count) return toast('이동 가능한 파일이 없습니다.',true);
      if (!await showConfirmDialog({ title:scope==='selected'?'선택한 항목 작업':'필터 결과 이동',message:`필터 결과 ${preview.workCount}개 작품의 원본 ${preview.count}개를 이동합니다.\n대상: ${targetCategoryPath || '루트'}\n권한이 없어 제외된 파일: ${preview.skippedCount}개\n묶인 다른 판본도 포함합니다.`,confirmLabel:'이동',returnFocus:trigger })) return;
      const again = await api.get('/api/metadata/move-capability');
      if (again.accountKey !== key || !again.canMove || !current(key)) return;
      remember('pending');
      const result = await api.startBulkMoveJob(preview.selectionToken,targetCategoryPath);
      if (!current(key)) return;
      showJob(result.job); void poll();
    } catch (error) {
      if (error.code === 'BULK_RESULT_UNKNOWN') { unknown = true; reconnect.hidden = false; status.textContent = error.message; }
      else { if (!job || TERMINAL.has(job.status)) remember(''); toast(error.message || String(error),true); }
    } finally { busy = false;page.movingWorks=unknown||active();sync();syncSelection?.(); }
  }
  button.addEventListener('click',()=>void moveSelected('filtered',button));
  selectedButton?.addEventListener('click',()=>void moveSelected('selected',selectedButton));
  function chooseFolder(key) {
    return new Promise(resolve => {
      let closed = false, folder = '', offset = null, serial = 0, controller = null, creating = false;
      const overlay = node('div',{ class:'metadata-move-overlay' });
      const panel = node('section',{ class:'metadata-move-dialog',role:'dialog','aria-modal':'true','aria-labelledby':'metadata-move-title',tabindex:'-1' });
      const title = node('h2',{ id:'metadata-move-title',text:'이동할 폴더 선택' });
      const path = node('p',{ class:'metadata-move-path' });
      const up = node('button',{ type:'button',class:'metadata-page-button',text:'상위 폴더' });
      const list = node('div',{ class:'metadata-move-folders','aria-label':'대상 폴더' });
      const more = node('button',{ type:'button',class:'metadata-page-button',text:'폴더 더 보기',hidden:true });
      const message = node('p',{ role:'status','aria-live':'polite' });
      const form = node('form',{ class:'metadata-move-create' });
      const input = node('input',{ type:'text',placeholder:'새 폴더 이름','aria-label':'새 폴더 이름',maxLength:'120',required:true });
      const create = node('button',{ type:'submit',class:'metadata-page-button',text:'새 폴더 만들기' });
      form.append(input,create);
      const cancel = node('button',{ type:'button',class:'metadata-page-button',text:'취소' });
      const select = node('button',{ type:'button',class:'metadata-page-button primary',text:'현재 폴더로 이동',disabled:true });
      panel.append(title,path,up,list,more,form,message,node('div',{ class:'metadata-move-footer' },[cancel,select])); overlay.append(panel); document.body.append(overlay);
      let release = () => {};
      const close = value => { if (closed) return; closed = true; serial++; controller?.abort(); release(); overlay.remove(); closePicker = null; resolve(value); };
      closePicker = () => close(null);
      release = activateModalFocus({ overlay,dialog:panel,initialFocus:up,returnFocus:button,onRequestClose:() => close(null) });
      cancel.onclick = () => close(null); overlay.onclick = event => { if (event.target === overlay) close(null); };
      select.onclick = () => close(folder);
      up.onclick = () => void load(folder.split(' > ').slice(0,-1).join(' > '));
      more.onclick = () => void load(folder,true);
      async function load(next,append = false) {
        controller?.abort(); controller = new AbortController(); const request = ++serial;
        select.disabled = create.disabled = up.disabled = more.disabled = true;
        if (!append) { list.replaceChildren(); folder = next; path.textContent = next || '루트'; }
        message.textContent = '불러오는 중…';
        try {
          const result = await api.get(`/api/metadata/move-folders?${new URLSearchParams({ categoryPath:next,offset:String(append ? offset : 0) })}`,{ signal:controller.signal });
          if (closed || request !== serial) return;
          if (!current(key) || result.accountKey !== key) return close(null);
          for (const item of result.items) {
            const option = node('button',{ type:'button',class:'metadata-page-button metadata-move-folder',text:`📁 ${item.name}` });
            option.onclick = () => { if (!creating) void load(item.categoryPath); }; list.append(option);
          }
          offset = result.nextOffset; more.hidden = offset == null; more.disabled = false;
          select.disabled = !result.canSelect;create.disabled=!result.canSelect||permission.canCreateFolder===false;create.hidden=permission.canCreateFolder===false; up.disabled = !folder;
          message.textContent = '';
        } catch (error) { if (!closed && request === serial && error.name !== 'AbortError') { message.textContent = error.message; up.disabled = !folder; } }
      }
      form.addEventListener('submit',async event => {
        event.preventDefault(); if (creating || create.disabled) return;
        const name = input.value.trim(); if (!name) return;
        creating = true; create.disabled = select.disabled = up.disabled = more.disabled = true;
        try {
          const result = await api.post('/api/metadata/move-folders',{ categoryPath:folder,name });
          if (closed || !current(key) || result.accountKey !== key) return;
          input.value = ''; await load(result.categoryPath);
        } catch (error) { if (!closed) { message.textContent = error.message; create.disabled = select.disabled = false; up.disabled = !folder; more.disabled = false; } }
        finally { creating = false; }
      });
      void load('');
    });
  }
  const resume = () => {
    if (!foreground()) { stopPermissionCheck(); stopPoll(); return; }
    void checkPermission();
    if (!timer && !reconnect.disabled) void poll();
  };
  window.addEventListener('focus',resume); window.addEventListener('online',resume); window.addEventListener('offline',resume); document.addEventListener('visibilitychange',resume);
  window.addEventListener('pagehide',() => { paused = true; resume(); closePicker?.(); });
  window.addEventListener('pageshow',() => { if (paused) { paused = false; resume(); } });
  void checkPermission();
  return { sync };
}
