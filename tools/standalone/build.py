#!/usr/bin/env python3
"""Independent static target; never modifies public/ or the server build receipt."""
import argparse, hashlib, json, re, shutil, tempfile, os
from language_catalog import locale_overlays
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
PUBLIC=ROOT/'public'
HERE=Path(__file__).resolve().parent

def sha(b): return hashlib.sha256(b).hexdigest()
def patch(text,old,new,expected=1):
    count=text.count(old)
    if count!=expected: raise ValueError(f'source adapter drift: expected {expected}, found {count}: {old[:120]}')
    return text.replace(old,new)

def patch_regex(text,pattern,replacement,expected=1):
    text,count=re.subn(pattern,replacement,text)
    if count!=expected: raise ValueError(f'source adapter drift: expected {expected}, found {count}: {pattern[:120]}')
    return text

def render_template(text,values):
    # Match original placeholders only; inserted public identifiers are data.
    for key in values:
        if text.count(key)!=1: raise ValueError(f'template adapter drift: {key}')
    pattern='|'.join(re.escape(key) for key in values)
    return re.sub(pattern,lambda match:values[match[0]],text)

def build(output,base):
    if not re.fullmatch(r'/(?:[A-Za-z0-9._~-]+/)*',base) or any(x in ('.','..') for x in base.split('/')): raise ValueError('base must be / or /repository/ (trailing slash required)')
    output=output.resolve()
    if output.exists(): raise ValueError('output must not exist; choose a fresh directory')
    if output==ROOT or ROOT in output.parents: raise ValueError('output must be outside the source tree')
    output.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.munloom-static-',dir=output.parent) as tmp:
        dest=Path(tmp)/'site';dest.mkdir()
        def write(name,data):
            p=dest/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(data if isinstance(data,bytes) else data.encode())
        def scoped(text):
            text=re.sub(r'/local-assets/[0-9a-f]{12}/', '/',text)
            # Only literal static application paths; leave /api/ routes used by the local API intact.
            return re.sub(r'(?<![A-Za-z0-9_./-])/(?:scripts/|styles/|fragments/|icon/|(?:local-library|local-reader|library|site|mobile|login|metadata|offline)\.html\b|manifest\.json\b)',lambda m:base+m[0][1:],text)
        english_overlay,native_overlays,language_coverage=locale_overlays(PUBLIC)
        allowed_dirs=('fragments/','styles/','icon/','scripts/rebuild/','scripts/language-bootstrap/','scripts/offline-language/')
        allowed_scripts={'scripts/keyboard-navigation.js','scripts/pwa-status-bar.js','scripts/local-appearance-boot.js','scripts/non-auth-autofill-guard.js','scripts/scroll-to-top.js','scripts/standalone-language.mjs','scripts/standalone-language-ja.mjs','scripts/standalone-language-zh.mjs','scripts/server-restart-client.mjs','scripts/server-connection-status.js'}
        for p in sorted(PUBLIC.rglob('*')):
            if not p.is_file() or p.is_symlink() or p.suffix in ('.br','.gz'):continue
            name=p.relative_to(PUBLIC).as_posix()
            if not (name.startswith(allowed_dirs) or name in allowed_scripts):continue
            if name.startswith('scripts/rebuild/bundles/') or re.fullmatch(r'scripts/rebuild/(?:metadata-page(?:\.[0-9a-f]+)?|site|mobile|library-page)\.mjs',name):continue
            data=p.read_bytes()
            if p.suffix in ('.mjs','.js','.html','.css'):
                text=data.decode('utf-8')
                if name=='scripts/rebuild/local/book-presentation.mjs':
                    # Keep the server renderer intact. Replace only the static
                    # renderer function, preserving the metadata dialog below.
                    start=text.index('export function localCoverRenderer(')
                    end=text.index('async function validateCoverFile(',start)
                    text=patch(text,text[start:end],(HERE/'cover-renderer.mjs').read_text()+'\n')
                if name=='scripts/rebuild/local/chapter-parser.mjs':
                    # Fork an unfinalized parser, preserving the partial line and
                    # candidates. Finish only a fork: heading selection can mutate
                    # candidates and end-of-prefix must not become a real newline.
                    text=patch(text,"export function createLocalChapterParser(pattern = '') {","export function createLocalChapterParser(pattern = '', checkpoint=null) {")
                    text=patch(text,"  const candidates = [];\n  let carry = '', longLine = false, lineStart = 0, total = 0, truncated = false;","  const candidates = checkpoint ? checkpoint.candidates.map(c=>({...c})) : [];\n  let {carry='',longLine=false,lineStart=0,total=0,truncated=false}=checkpoint||{};")
                    text=patch(text,"    append(part) {","    fork() { return createLocalChapterParser(pattern,{candidates,carry,longLine,lineStart,total,truncated}); },\n    append(part) {")
                if name=='scripts/rebuild/local/sha256-stream.mjs':
                    # Independent state for a verified append-only prefix. The
                    # server source and normal SHA-256 algorithm are unchanged.
                    text=patch(text,' digestHex(){',''' fork(){
  if(this.finished)throw new Error('Cannot fork finalized SHA-256');
  const next=new SHA256Stream();next.h.set(this.h);next.block.set(this.block);
  next.used=this.used;next.length=this.length;return next;
 }
 digestHex(){''')
                if name=='scripts/rebuild/core/offline-store.mjs':
                    # Reader-owned gates can release queued closures immediately on exit.
                    # The shared offline gate is never closed by a reader.
                    text=patch(text,'let active=0;const queue=[];', 'let active=0,closed=false;const queue=[];')
                    text=patch(text,'const pump=()=>{while(active<limit&&queue.length){','const pump=()=>{while(!closed&&active<limit&&queue.length){')
                    text=patch(text,'()=>job.current()?job.run():false','()=>!closed&&job.current()?job.run():false')
                    text=patch(text,'  return (run,current,priority=1)=>new Promise((resolve,reject)=>{queue.push({run,current,resolve,reject,priority,skipped:0});pump();});',"""  const gate=(run,current,priority=1)=>new Promise((resolve,reject)=>{if(closed){resolve(false);return;}queue.push({run,current,resolve,reject,priority,skipped:0});pump();});
  gate.close=()=>{if(closed)return;closed=true;for(const job of queue.splice(0))job.resolve(false);};
  return gate;""")
                if name=='scripts/rebuild/core/offline-shell.mjs':
                    # Standalone status is a single cache-key lookup; retry transient
                    # message delivery failures without changing the server watcher.
                    text=patch(text,")),90000);\n    signal.addEventListener('abort',abort,{once:true});",")),60000);\n    signal.addEventListener('abort',abort,{once:true});")
                    text=patch(text,'let pending=null,lastWorker,lastPrepare,paused=false,disposed=false;','let pending=null,lastWorker,lastPrepare,paused=false,disposed=false,retryTimer=0,retryWorker=null,retries=0;')
                    text=patch(text,'const cancel = () => { pending?.abort(); pending=null; };','const cancel = () => { clearTimeout(retryTimer);retryTimer=0;pending?.abort(); pending=null; };')
                    text=patch(text,'if (!worker) return; // controllerchange starts the first request.', 'if (!worker) return; // controllerchange starts the first request.\n    if(retryWorker!==worker){retryWorker=worker;retries=0;}')
                    text=patch(text,'if(value?.ready!==true)lastWorker=undefined;','''if(value?.ready!==true){
        document.documentElement.dataset.standaloneStatusMissing=Number.isSafeInteger(value?.missing)?String(value.missing):'unknown';
        document.documentElement.dataset.standaloneStatusReason=value?.error?'worker-error':'incomplete';
        lastWorker=undefined;
        if(retries<3){document.documentElement.dataset.standaloneStatusError='retrying';retries++;retryTimer=setTimeout(refresh,2000);}
        else document.documentElement.dataset.standaloneStatusError='true';
      }else{retries=0;document.documentElement.dataset.standaloneCacheBackend=String(value.backend||'unknown');delete document.documentElement.dataset.standaloneStatusError;delete document.documentElement.dataset.standaloneStatusMissing;delete document.documentElement.dataset.standaloneStatusReason;}''')
                    text=patch(text,'if (pending) { cancel();lastWorker=undefined; }','if (pending||retryTimer) { cancel();lastWorker=undefined; }')
                    text=patch(text,'const resume = () => { paused=false;refresh(); };','const resume = () => { paused=false;retries=0;refresh(); };')
                    text=patch(text,'  refresh();\n  return () => {','  refresh();\n  workers.ready?.then(()=>{if(!disposed&&!pending&&!retryTimer)refresh();}).catch(()=>{});\n  return () => {')
                if name=='scripts/rebuild/features/hardware-input.mjs':
                    # The preview uses the existing parent gamepad engine and its
                    # per-device reader mappings. The inert child never polls.
                    text=patch(text,'const active=()=>!disposed && pageActive',"const active=()=>!win.frameElement?.inert && !doc.querySelector?.('.standalone-temporary[open]:not([data-preview-input=\"true\"])') && !disposed && pageActive")
                    text=patch(text,'  const shouldPoll=()=>{if(!active())return false;if(capture)return true;mappings();return',"  const previewSurface=root=>root?.matches?.('.standalone-temporary[open][data-preview-input=\"true\"]') && root.contains(doc.activeElement) && doc.activeElement?.matches?.('[data-provisional-input]:not([hidden])') ? doc.activeElement : null;\n  const shouldPoll=()=>{if(!active())return false;if(capture)return true;mappings();if(doc.activeElement?.matches?.('[data-provisional-input]:not([hidden])')&&previewSurface(gamepadNavigationRoot(doc))&&readerMapped&&!hardwareNavigationBlocked(app))return true;return")
                    text=patch(text,'inputContext={root,current:app.state.current,session:', 'inputContext={root,current:previewSurface(root)||app.state.current,preview:previewSurface(root),session:')
                    text=patch(text,'if(root!==lastNavigationRoot){held.clear();lastNavigationRoot=root;}', 'const contextRoot=inputContext.preview||root;if(contextRoot!==lastNavigationRoot){held.clear();lastNavigationRoot=contextRoot;}')
                    text=patch(text,"const map=mapForPad(pad),plan=gamepadChordPlan(map,modalContext?'ui':'reader');", "const preview=!capture&&inputContext.preview,map=preview?(normalizedPrefs.deviceProfiles[gamepadDeviceKey(pad)]||normalizedPrefs).mappings:mapForPad(pad),plan=gamepadChordPlan(map,modalContext&&!preview?'ui':'reader');")
                    text=patch(text,"const modalAction=modalContext?mappedUiAction(input,map):'';", "const modalAction=modalContext&&!preview?mappedUiAction(input,map):'';")
                    text=patch(text, '            : modalContext\n', "            : preview ? (!hardwareNavigationBlocked(app)?['readerNext','readerPageNext','readerPrev','readerPagePrev'].find(id=>map[id]?.includes(input)):'')\n            : modalContext\n")
                    text=patch(text,'Promise.resolve(dispatch(action,{deviceKey:gamepadDeviceKey(pad),mapping:pad.mapping,steps})).catch(()=>{});', "if(preview){if(preview===previewSurface(gamepadNavigationRoot(doc)))preview.dispatchEvent(new env.CustomEvent('munloom:preview-page-action',{cancelable:true,detail:{action}}));}else Promise.resolve(dispatch(action,{deviceKey:gamepadDeviceKey(pad),mapping:pad.mapping,steps})).catch(()=>{});")
                if name=='scripts/rebuild/local/catalog.mjs':
                    # The mixed shelf uses the same query predicate as the local
                    # catalog. Only the trusted in-process projection opts in;
                    # ordinary URL parameters cannot enable this mode.
                    text=patch(text,"function localCatalogQuery(params,state,{showAdultWorks=true,adultTags=['19세'],skipSort=false}={}){", "export function localCatalogQuery(params,state,{showAdultWorks=true,adultTags=['19세'],skipSort=false,standaloneProjection=false}={}){")
                    text=patch(text," const sort=params.get('sort')", " const terms=standaloneProjection?q.normalize('NFKC').split(/\\s+/).filter(Boolean):null;\n const sort=params.get('sort')")
                    text=patch(text,"  if(scope==='favorites'&&!favorites.has(book.id)||scope==='recent'&&!recent.has(book.id))return false;", "  if(scope==='favorites'&&!(standaloneProjection?book.favorite:favorites.has(book.id))||scope==='recent'&&!(standaloneProjection?book.at:recent.has(book.id)))return false;\n  if(standaloneProjection&&terms.length&&!terms.every(term=>book.searchText.includes(term)))return false; ")
                    text=patch(text,"  if(q&&!(header.search","  if(!standaloneProjection&&q&&!(header.search")
                    text=patch(text," const matches=book=>{", " const projectionHasFilters=standaloneProjection&&Object.values(filters).some(list=>list.length);\n const matches=book=>{")
                    text=patch(text,"  if(standaloneProjection&&terms.length&&!terms.every(term=>book.searchText.includes(term)))return false; ", "  if(standaloneProjection){if(terms.length&&!terms.every(term=>book.searchText.includes(term)))return false;if(!projectionHasFilters)return true;} ")
                    # Empty native queries do not require normalized headers.
                    # Visibility and scope checks above still run, and adult
                    # exclusion/search/detail queries use the original path.
                    text=patch(text," const matches=book=>{", " const nativeBrowseOnly=!standaloneProjection&&!q&&!adultSet&&!Object.values(filters).some(list=>list.length);\n const matches=book=>{")
                    text=patch(text,"  const header=normalizedHeader(book),tags=", "  if(nativeBrowseOnly)return true;\n  const header=normalizedHeader(book),tags=")
                    # Mixed-shelf detail filters use already policy-filtered DTOs.
                    # Keep the generic matcher for user-tag/adult policies and
                    # other filter types; do not change the self-hosted source.
                    text=patch(text," const matches=book=>{", """ const projectedDetails=standaloneProjection&&!adultSet&&!state.novelUserTags&&
  !filters.category.length&&!filters.metadataStatus.length&&!filters.folder.length&&!filters.excludeFolder.length;
 const matchesProjectedDetails=book=>{
  if(filters.author.length&&!filters.author.includes(String(book.author||'').toLocaleLowerCase()))return false;
  if(filters.status.length||filters.excludeStatus.length){const status=String(book.publicationStatus||'').toLocaleLowerCase();if(filters.status.length&&!filters.status.includes(status)||filters.excludeStatus.includes(status))return false;}
  if(filters.tag.length||filters.excludeTag.length){
   let included=!filters.tag.length;
   for(const tags of [book.tags||[],book.genres||[]])for(const raw of tags){const tag=String(raw).toLocaleLowerCase();if(filters.excludeTag.includes(tag))return false;if(!included&&filters.tag.includes(tag))included=true;}
   if(!included)return false;
  }
  return true;
 };
 const matches=book=>{""")
                    text=patch(text,"if(!projectionHasFilters)return true;}","if(!projectionHasFilters)return true;if(projectedDetails)return matchesProjectedDetails(book);}")
                    text=patch(text,"Number(recent.get(b.id)||b.addedAt)-Number(recent.get(a.id)||a.addedAt)","(standaloneProjection?Number(b.at||b.addedAt||0)-Number(a.at||a.addedAt||0):Number(recent.get(b.id)||b.addedAt)-Number(recent.get(a.id)||a.addedAt))")
                if name=='scripts/rebuild/features/library-shelf-scroll-view.mjs':
                    # Parameterize only DOM identity. External cards must not
                    # carry native mutation or selection identifiers.
                    text=patch(text,"captureShelfScrollView(box, excludeNovelIds = []) {","captureShelfScrollView(box, excludeNovelIds = [], options = {}) {")
                    text=patch(text,"box.querySelectorAll?.('.library-shelf-card[data-novel-id]')", "box.querySelectorAll?.(options.cardSelector || '.library-shelf-card[data-novel-id]')",2)
                    if text.count("String(card.dataset.novelId || '')")!=3: raise ValueError('shelf scroll identity adapter drift')
                    text=text.replace("String(card.dataset.novelId || '')", "String(options.cardIdentity ? options.cardIdentity(card) : card.dataset.novelId || '')")
                if name=='scripts/rebuild/features/library-card-size.mjs':
                    text=patch(text,"const preserve=change=>{const box=scrollBox();", "const preserve=change=>{if(document.body.hasAttribute('data-standalone-main-active')&&app.standalonePreserveUnifiedView){app.standalonePreserveUnifiedView(change);return;}const box=scrollBox();")
                if name=='scripts/rebuild/features/library-explorer-renderer.mjs':
                    text=patch(text,"function folderTile(app,", "export function folderTile(app,")
                    text=patch(text,"function explorerFolderButton(folder,", "export function explorerFolderButton(folder,")
                if name=='scripts/rebuild/features/library-list-actions.mjs':
                    text=patch(text,"  app.state.libraryActionTarget = actionTarget;", "  if(app.state.standaloneListActionCleanup)closeListActionSheet(app);\n  app.state.libraryActionTarget = actionTarget;")
                    text=patch(text,"export function closeListActionSheet(app) {", "export function closeListActionSheet(app) {\n  const cleanup=app?.state?.standaloneListActionCleanup;if(cleanup){app.state.standaloneListActionCleanup=null;cleanup();}")
                if name=='scripts/rebuild/features/library-shelf-controls.mjs':
                    text=patch(text,"const switchView = mode => deps.switchView?.(app, mode);", "const switchView = mode => app.standaloneUnifiedViewMode?.() ? app.standaloneSwitchUnifiedView(mode) : deps.switchView?.(app, mode);")
                if name=='scripts/rebuild/features/library-title-jump.mjs':
                    text=patch(text,"const titleJumpAvailable = app => app.state.libraryViewMode === 'shelf' &&", "const titleJumpAvailable = app => app.standaloneUnifiedViewMode?.() ? app.standaloneUnifiedViewMode()==='shelf' && app.state.libraryShelfSort==='title' : app.state.libraryViewMode === 'shelf' &&")
                    text=patch(text,"const groups = app.state.libraryShelfTitleIndex || [];", "const groups = app.standaloneUnifiedViewMode?.() ? app.standaloneUnifiedTitleIndex?.()||[] : app.state.libraryShelfTitleIndex || [];")
                    text=patch(text,"const busy = !!(app.state.libraryShelfLoading || app.state.libraryBulkSelectionBusy);", "const busy = app.standaloneUnifiedViewMode?.() ? !groups.length : !!(app.state.libraryShelfLoading || app.state.libraryBulkSelectionBusy);")
                    text=patch(text,"    app.library?.cancelPendingRender?.();", "    if(app.standaloneUnifiedViewMode?.()){close();await app.standaloneJumpUnifiedTitle?.(button.dataset.titleInitial);return;}\n    app.library?.cancelPendingRender?.();")
                if name=='scripts/rebuild/features/library-smart-shelves.mjs':
                    text=patch(text,"function readShelves() {\n  const saved = loadLocal(STORAGE_KEY, []);", "function readShelves(key=STORAGE_KEY,normalize=conditions) {\n  const saved = loadLocal(key, []);")
                    text=patch(text,"...conditions(item) });", "...normalize(item) });")
                    text=patch(text,"  const current = () => conditions", "  const unified=()=>!!app.standaloneUnifiedViewMode?.();\n  const key=()=>unified()?STORAGE_KEY+'Standalone':STORAGE_KEY;\n  const loadShelves=()=>{if(!unified())return readShelves();try{app.standaloneSmartShelfReadError=null;return app.standaloneReadSmartShelves();}catch(error){app.standaloneSmartShelfReadError=String(error.message||error);return [];}};\n  const current = () => unified()?app.standaloneSmartShelfConditions():conditions")
                    text=patch(text,"let shelves = readShelves(), activeId = '', modal = null;", "let shelves = loadShelves(), activeId = '', modal = null, context=unified(), nativeActiveId='';")
                    text=patch(text,"  function sync() {\n", "  function sync() {\n    if(context!==unified()){close();for(const button of pins.values())button.remove();pins.clear();if(app.standaloneSmartPinHost)app.standaloneSmartPinHost.hidden=true;if(!context)nativeActiveId=activeId;context=unified();shelves=loadShelves();activeId=context?'':nativeActiveId;renderPins();return;}\n    if(context){const host=app.standaloneSmartPinHost;if(!host)return;const selected=shelves.find(item=>item.id===activeId);if(!selected||JSON.stringify(app.standaloneCanonicalSmartShelf(selected))!==JSON.stringify(current()))activeId='';for(const button of pins.values()){const active=button.dataset.smartShelfId===activeId;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));}host.hidden=!pins.size;return;}\n")
                    text=patch(text,"syncShelfNodes(tabs, pins, shelves.filter(row => row.pinned),", "syncShelfNodes(unified()?app.standaloneSmartPinHost:tabs, pins, shelves.filter(row => row.pinned),")
                    text=patch(text,"class:'library-scope-tab library-smart-shelf-tab', type:'button', role:'tab', title:item.name,", "class:'library-scope-tab library-smart-shelf-tab', type:'button', role:unified()?'button':'tab', title:item.name,")
                    text=patch(text,"'aria-controls':'novel-list', tabindex:'-1', dataset:{ smartShelfId:item.id, userContent:'' }", "'aria-controls':unified()?'standalone-main-shelf':'novel-list', tabindex:unified()?'0':'-1', ...(unified()?{onclick:()=>void openShelf(item.id)}:{}), dataset:{ smartShelfId:item.id, userContent:'' }")

                    text=patch(text,"    if (!item || state.libraryViewMode !== 'shelf'", "    if(unified()){if(!item)return;close();return Promise.resolve(app.standaloneApplySmartShelf(item)).then(ok=>{if(ok&&unified()){activeId=id;sync();}return ok;});}\n    if (!item || state.libraryViewMode !== 'shelf'")
                    text=patch(text,"    if (modal || state.libraryLocalOpen || state.libraryViewMode !== 'shelf') return;", "    if (modal || !unified()&&(state.libraryLocalOpen || state.libraryViewMode !== 'shelf')) return;")
                    text=patch(text,"    function write(next) {\n      if (!saveLocal(STORAGE_KEY, next)) {", "    function write(next,expected) {\n      let saved=false;try{saved=unified()?app.standaloneWriteSmartShelves(next,expected):saveLocal(STORAGE_KEY,next);}catch(error){message.textContent=String(error.message||error);return false;}\n      if (!saved) {")
                    text=patch(text,"      shelves = next;\n      renderPins();", "      shelves = unified()?loadShelves():next;\n      renderPins();")
                    text=patch(text,"const latest = readShelves();", "const latest = loadShelves();",2)
                    text=patch(text,"write(readShelves().filter", "write(loadShelves().filter")
                    text=patch(text,"shelves = readShelves();", "shelves = loadShelves();")
                    text=patch(text,"if (event.key !== null && event.key !== getScopedStorageKey(STORAGE_KEY)) return;", "if (event.key !== null && event.key !== getScopedStorageKey(key()) && (!unified()||event.key!==getScopedStorageKey(app.standaloneSmartShelfStorageKey))) return;")
                    text=patch(text,"const form = createEl('form', { class:'library-smart-shelf-form' }, [name, save]);", "let editingId='';const cancelEdit=action('취소',{hidden:true,onclick:()=>resetEdit()});const form = createEl('form', { class:'library-smart-shelf-form' }, [name, save,cancelEdit]);\n    function resetEdit(){editingId='';name.value='';cancelEdit.hidden=true;setSiteLanguageText(save,'현재 조건 저장');}")
                    text=patch(text,"const actions = createEl('div', { class:'library-smart-shelf-row-actions' }, [pin, remove]);", """const actions = createEl('div', { class:'library-smart-shelf-row-actions' }, [pin, remove]);
      if(unified()){
        const rename=action('이름 변경',{'aria-describedby':labelId,dataset:{smartRename:id},onclick:()=>{const target=loadShelves().find(row=>row.id===id);if(!target)return;editingId=id;name.value=target.name;cancelEdit.hidden=false;setSiteLanguageText(save,'저장');name.focus();}});
        const update=action('현재 조건 저장',{'aria-describedby':labelId,dataset:{smartUpdate:id},onclick:async()=>{const latest=loadShelves();if(!latest.some(row=>row.id===id))return;const view=current();if(!await showConfirmDialog({title:'현재 조건 저장',message:'현재 검색·필터·정렬을 이 기기에 저장합니다.',confirmLabel:'저장',returnFocus:update})||modal?.overlay!==overlay||!unified())return;write(latest.map(row=>row.id===id?{...row,...view}:row),latest);}});
        actions.prepend(rename,update);
      }""")
                    text=patch(text,"if (write(latest.map(row => row.id === id ? { ...row, pinned:!target.pinned } : row)))", "if (write(latest.map(row => row.id === id ? { ...row, pinned:!target.pinned } : row),latest))")
                    text=patch(text,"if (write(loadShelves().filter(row => row.id !== id))) name.focus();", "const latest=loadShelves();if (write(latest.filter(row => row.id !== id),latest)) {if(editingId===id)resetEdit();name.focus();}")
                    text=patch(text,"      if (latest.some(row => row.name.toLowerCase() === label.toLowerCase()))", "      if (latest.some(row => row.id!==editingId&&row.name.toLowerCase() === label.toLowerCase()))")
                    text=patch(text,"      if (latest.length >= MAX_SHELVES) {", "      if(editingId){if(!latest.some(row=>row.id===editingId)){resetEdit();return;}if(write(latest.map(row=>row.id===editingId?{...row,name:label}:row),latest)){resetEdit();name.focus();}return;}\n      if (latest.length >= MAX_SHELVES) {")
                    text=patch(text,"if (write([...latest, { id, name:label, pinned:false, ...current() }]))", "if (write([...latest, { id, name:label, pinned:false, ...current() }],latest))")
                    text=patch(text,"const message = createEl('p', { role:'status', class:'library-smart-shelf-message' });", "const message = createEl('p', { role:'status', class:'library-smart-shelf-message' });\n    const overflowNote=createEl('p',{role:'status',class:'library-smart-shelf-message',hidden:true});")
                    text=patch(text,"        form, message, rows", "        form, message, overflowNote, rows")
                    text=patch(text,"      const hasRows = shelves.length > 0;", "      if(unified()){if(app.standaloneSmartShelfReadError){message.textContent=app.standaloneSmartShelfReadError;save.disabled=true;overflowNote.hidden=true;}else{save.disabled=false;const extra=app.standaloneSmartShelfOverflow?.()||0;overflowNote.hidden=!extra;if(extra){setSiteLanguageText(overflowNote,'스마트 서재는 스무 개까지 저장할 수 있습니다.');overflowNote.append(document.createTextNode(' (+'+extra+')'));}}}\n      const hasRows = shelves.length > 0;")

                    text=patch(text,"  if (shelves.some(item => item.pinned)) renderPins();", "  on(window,'munloom-smart-shelves-change',()=>{if(unified()){shelves=loadShelves();renderPins();modal?.renderRows();}});\n  if (shelves.some(item => item.pinned)) renderPins();")
                if name=='scripts/rebuild/features/library-shelf-runtime.mjs':
                    text=patch(text,"  const shelfMode = mode === 'shelf';\n  const scope", "  const shelfMode = mode === 'shelf';\n  const unifiedActive=document.body?.hasAttribute('data-standalone-main-active');\n  const scope")
                    text=patch(text,"app.els.libraryPanelTitle.textContent = app.isLocalLibrary?'로컬 서재':'서재';", "app.els.libraryPanelTitle.textContent = '서재';")
                    text=patch(text,"if (!shelfMode && app.els.libraryDisplayPopover.open)","if (!shelfMode && !unifiedActive && app.els.libraryDisplayPopover.open)")
                    text=patch(text,"app.els.libraryDisplayPopover.hidden = !shelfMode;", "app.els.libraryDisplayPopover.hidden = !shelfMode && !unifiedActive;")
                    text=patch(text,"shelfMode && !!app.els.libraryDisplayPopover.open", "(shelfMode||unifiedActive) && !!app.els.libraryDisplayPopover.open")
                    text=patch(text,"const active = button.dataset.libraryView === mode;", "const active = button.dataset.libraryView === (app.standaloneUnifiedViewMode?.()||mode);\n    button.setAttribute('aria-controls',unifiedActive?'standalone-main-shelf':'novel-list');")
                    text=patch(text,"  const counts = app.state.libraryShelfCounts || {};", "  app.standaloneSortChanged?.();\n  const counts = app.state.libraryShelfCounts || {};")
                if name=='scripts/rebuild/features/library-shuffle.mjs':
                    text=patch(text,"app.state.libraryViewMode === 'shelf' && app.state.libraryShelfSort === 'random'", "(app.state.libraryViewMode === 'shelf'||document.body.hasAttribute('data-standalone-main-active')) && app.state.libraryShelfSort === 'random'")
                    text=patch(text,"Number(app.state.libraryShelfTotal) < 2", "Number(document.body.hasAttribute('data-standalone-main-active')?app.standaloneUnifiedTotal?.()||0:app.state.libraryShelfTotal) < 2")
                    text=patch(text,"app.state.libraryShelfRandomSeed = String(result.seed);", "app.state.libraryShelfRandomSeed = String(result.seed);\n      app.standaloneSortChanged?.();")
                if name=='scripts/rebuild/local/library-backup.mjs':
                    text=patch(text,'async function joinVolumes(', 'export async function joinVolumes(')
                    text=patch(text,'restoreLocalLibraryBackup(file,{signal,mergeReadingData=false,onProgress}={})','restoreLocalLibraryBackup(file,{signal,mergeReadingData=false,onProgress,directIds=[],preserveExisting=false,readingLedger=null}={})')
                    text=patch(text,'{signal,mergeReadingData,currentProgress,stage}),signal,stage)', '{signal,mergeReadingData,currentProgress,stage,directIds,preserveExisting,readingLedger}),signal,stage)')
                if name=='scripts/rebuild/local/library-store.mjs':
                    text="import {reconcileReading,selectReadingProgress} from '../../../reading-sync.mjs';\nimport {mergeProgressByFreshness} from '../features/sync/progress-freshness-merge.mjs';\n"+text
                    text=patch(text,"export const getLocalBookRecord=id=>operation('books','readonly',store=>store.get(String(id)));", """export const getLocalBookRecord=id=>operation('books','readonly',store=>store.get(String(id)));
// Standalone recent reading only: at most 200 header lookups in one read-only
// transaction. No catalog-wide getAll, body, cover, or metadata payload read.
export async function readRecentBookRecords(ids){
 const wanted=[...new Set(ids.filter(id=>typeof id==='string'&&/^local-[a-f0-9]{64}$/.test(id)))].slice(0,200);
 if(!wanted.length)return [];
 const database=await db();return new Promise((resolve,reject)=>{
  const tx=database.transaction('books','readonly'),store=tx.objectStore('books'),rows=[];
  tx.oncomplete=()=>resolve(rows);tx.onabort=tx.onerror=()=>reject(tx.error||Error('Recent book lookup failed'));
  for(const id of wanted){const request=store.get(id);request.onsuccess=()=>{const row=request.result;if(row&&!row.localDeletedAt&&!row.localHiddenAt)rows.push(row);};}
 });
}""")
                    text=patch(text,"export const listLocalBooks=async({includeTrashed=false}={})=>(await operation('books','readonly',s=>s.getAll())).filter(book=>includeTrashed||!book.localDeletedAt);", """export const listLocalBooks=async({includeTrashed=false}={})=>(await operation('books','readonly',s=>s.getAll())).filter(book=>includeTrashed||!book.localDeletedAt);
// Standalone metadata-only search. Bound the number of full headers cloned
// by each request; retain only the fields that the unified search consumes.
// A single read-only transaction prevents gaps/duplicates from concurrent edits.
export const LOCAL_SEARCH_BATCH=128;
export async function readLocalSearchHeaders({signal,filterBatch=rows=>rows}={}){
 signal?.throwIfAborted();const database=await db();signal?.throwIfAborted();
 return new Promise((resolve,reject)=>{
  const tx=database.transaction('books','readonly'),books=tx.objectStore('books'),rows=[];let failure,unwatch=()=>{};
  tx.oncomplete=()=>{unwatch();if(signal?.aborted)reject(signal.reason);else resolve(rows);};
  tx.onerror=event=>{failure??=event.target?.error||tx.error;};
  tx.onabort=()=>{unwatch();reject(failure||tx.error||new Error('Local search read aborted'));};
  unwatch=watchLocalTransactionAbort(tx,signal,error=>{failure=error;});
  const stop=error=>{failure=error;try{tx.abort();}catch{unwatch();reject(error);}};
  function scan(lower){
   if(signal?.aborted)return;
   try{
    const request=books.getAll(lower===undefined?null:IDBKeyRange.lowerBound(lower,true),LOCAL_SEARCH_BATCH);
    request.onsuccess=()=>{if(signal?.aborted)return;try{
     const batch=request.result;
     for(const b of filterBatch(batch))if(!b.localDeletedAt&&!b.localHiddenAt)rows.push({id:b.id,title:b.title,fileName:b.fileName,path:b.path,author:b.author,folderPath:b.folderPath,localRelativePath:b.localRelativePath,...(Array.isArray(b.importOrigins)?{importOrigins:b.importOrigins.slice(0,9)}:{}),...(Array.isArray(b.importRemoteAliases)?{importRemoteAliases:b.importRemoteAliases.slice(0,16),contentHash:b.contentHash,illustrationCount:b.illustrationCount}:{}),...(Array.isArray(b.importArchiveProofs)?{importArchiveProofs:b.importArchiveProofs.slice(0,16),contentHash:b.contentHash,illustrationCount:b.illustrationCount,isLocal:b.isLocal,isMultiFile:b.isMultiFile,chars:b.chars,pageCount:b.pageCount}:{}),...(Array.isArray(b.tags)&&b.tags.length?{tags:b.tags.slice(0,64)}:{}),...(Array.isArray(b.genres)&&b.genres.length?{genres:b.genres.slice(0,64)}:{}),...(b.publicationStatus?{publicationStatus:b.publicationStatus}:{}),...(b.extent?{extent:b.extent}:{}),...(b.hasIllustrations?{hasIllustrations:true}:{}),...(b.isComic?{isComic:true,comicExtension:b.comicExtension}:{}),...(b.sourceExtension?{sourceExtension:b.sourceExtension}:{}),...(b.hasLocalCover?{hasLocalCover:true,localCoverKey:b.localCoverKey||''}:{})});
     if(batch.length===LOCAL_SEARCH_BATCH)scan(batch[batch.length-1].id);
    }catch(error){stop(error);}};
   }catch(error){stop(error);}
  }
  scan();
 });
}""")
                    # Reject changes in folder membership inside the same write transaction.
                    text=patch(text,'mutateLocalBookRecords(ids,change,{journal,jobRequest,selectFolder}={})','mutateLocalBookRecords(ids,change,{journal,jobRequest,selectFolder,expectedCount}={})')
                    text=patch(text,'const finish=()=>{if(stopped)return;try{\n    if(journal)', 'const finish=()=>{if(stopped)return;try{\n    if(expectedCount!==undefined&&result.length!==expectedCount)throw Error("Folder changed; retry");\n    if(journal)')
                    text=patch(text,'({shared,records}=mergeMissingReadingData(shared,rows.shared,existingIds,currentProgress));', '''({shared,records}=mergeMissingReadingData(shared,rows.shared,existingIds,currentProgress));
      if(directIds.length&&!readingLedger){
       const direct=mergeAddedBackupState(shared,{...rows.shared,progress:{}},new Set(directIds.filter(id=>/^local-[a-f0-9]{64}$/.test(id))));
       for(const key of ['favorites','recents','novelUserTags'])if(JSON.stringify(shared[key])!==JSON.stringify(direct[key])){shared[key]=direct[key];records++;}
      }''')
                    text=patch(text,'restoreLocalBackupRows(rows,{signal,mergeReadingData=false,currentProgress=null,stage=null}={})','restoreLocalBackupRows(rows,{signal,mergeReadingData=false,currentProgress=null,stage=null,directIds=[],preserveExisting=false,readingLedger=null}={})')
                    text=patch(text,'let shared=known.size?mergeAddedBackupState(value.shared||{},rows.shared,ids):{...value.shared,...rows.shared};','let shared=(known.size||preserveExisting||directIds.length)?mergeAddedBackupState(value.shared||{},rows.shared,ids):{...value.shared,...rows.shared};')
                    text=patch(text,'if(mergeReadingData&&known.size){\n      const existingIds=new Set(rows.books.filter(book=>known.has(book.id)).map(book=>book.id));','if(mergeReadingData&&(known.size||preserveExisting||directIds.length)){\n      const existingIds=new Set([...rows.books.filter(book=>known.has(book.id)).map(book=>book.id),...directIds.filter(id=>/^local-[a-f0-9]{64}$/.test(id))]);')
                    text=patch(text,"if(!known.size){state.put({id:'local-shelf.v2',value:rows.shelf});return;}","if(!known.size&&!preserveExisting){state.put({id:'local-shelf.v2',value:rows.shelf});return;}")
                    text=patch(text,"if(count||!known.size||records)state.put({id:'reader-state',value:{...value,shared}});", """if(readingLedger){try{
      const allowed=new Set([...known,...ids,...directIds.filter(id=>/^local-[a-f0-9]{64}$/.test(id))]);
      const merged=reconcileReading(value,{incoming:readingLedger,allowedIds:allowed});
      // Only progress for known local identities; no progress deletion is inferred.
      const filtered=selectReadingProgress(rows.shared.progress||{},allowed);
      shared={...shared,bookmarks:merged.shared.bookmarks,favorites:merged.shared.favorites,progress:mergeProgressByFreshness(mergeProgressByFreshness(value.shared?.progress,currentProgress),filtered)};
      records++;state.put({id:'reader-state',value:{...merged,shared,sharedVersion:(value.sharedVersion||0)+1}});
      const projection=state.get('local-shelf.v2');projection.onsuccess=()=>{state.put({id:'local-shelf.v2',value:{...projection.result?.value,favorites:shared.favorites}});};
     }catch(error){stop(error);}}else if(count||!known.size||records)state.put({id:'reader-state',value:{...value,shared}});""")

                if name=='scripts/rebuild/main.mjs':
                    text=patch(text,"  const state = createState({ profile });", """  const directUrl=new URL(location.href),directMode=directUrl.searchParams.get('standaloneSource');
  const provisionalBoot=isLocalLibrary&&profile!=='library'&&directMode==='provisional';
  const directBoot=isLocalLibrary&&profile!=='library'&&['temporary','linked','opfs','provisional'].includes(directMode);
  const initialDirectResume=directBoot&&!provisionalBoot?await import('../../direct-resume.mjs').then(m=>m.captureDirectResume(directUrl.searchParams.get('novelId'))):null;
  const state = createState({ profile });
  if(directBoot){state.standaloneDirectBootPending=true;state.standaloneInitialResume=initialDirectResume;}
  if(provisionalBoot){state.standaloneProvisional=true;state.prefs.readerCache=false;}""")
                    text=patch(text,"        await openReaderTarget(app, target);\n      } catch (error) {", """        await openReaderTarget(app, target);
      } catch (error) {
        if(directBoot)state.standaloneReaderOpenError={name:String(error?.name||'Error').slice(0,80),message:String(error?.message||error).slice(0,300)};""")
                    text=patch(text,"    } else await restoreLastRead(app);", """    } else await restoreLastRead(app);
    if(directBoot){state.standaloneDirectBootPending=false;delete state.standaloneInitialResume;}""")
                    text=patch(text,"const snap = await import('./features/library-model.mjs').then(module => module.findProgressSnapshotForNovel(app.state, novel));", """let snap = await import('./features/library-model.mjs').then(module => module.findProgressSnapshotForNovel(app.state, novel));
  const direct=app.isLocalLibrary && !explicit && !app.state.standaloneProvisional && new URL(location.href).searchParams.has('standaloneSource');
  const directModule=direct?await import('../../direct-resume.mjs'):null;
  if(directModule){
    const hydratedBlock=snap?.globalBlockIndex??null;
    snap=await directModule.readDirectResume(novel,snap,undefined,app.state.standaloneInitialResume);
    app.state.standaloneResumeEvidence={initialBlock:app.state.standaloneInitialResume?.globalBlockIndex??null,hydratedBlock,selectedBlock:snap?.globalBlockIndex??null};
    if(snap?.novelId===novel.id)app.state.progress.byNovel[novel.id]=snap;
  }""")
                    text=patch(text,'const openOptions = {...openOptionsFromSnapshot({ episodeId }, snap),...(explicit || {})};',"""let archiveIntent=explicit;
  if(explicit?.archiveCopyResume){
    // Reader hydration may discover a target record written by another tab
    // since the shelf constructed the one-shot navigation intent.
    const {hasTargetProgress,validateIllustratedArchiveIntent}=await import('../../shelf-origin.mjs');
    try{
      const [{loadLocalStates},{loadProgressNovelFromIndexedDb}]=await Promise.all([import('./local/library-store.mjs'),import('./core/progress-storage.mjs')]);
      const [saved]=await loadLocalStates(['reader-state']),latest=await loadProgressNovelFromIndexedDb(novel.id);
      if(snap||hasTargetProgress(novel.id,[app.state.progress,saved?.shared?.progress,latest])||novel.localDeletedAt||novel.localHiddenAt||((explicit.archiveIllustrationHash||!novel.isComic&&(novel.illustrationCount||novel.hasIllustrations))&&!await validateIllustratedArchiveIntent(novel,explicit)))archiveIntent=null;
      if(archiveIntent?.archiveIllustrationHash){const [after]=await loadLocalStates(['reader-state']);if(hasTargetProgress(novel.id,[app.state.progress,after?.shared?.progress,await loadProgressNovelFromIndexedDb(novel.id)]))archiveIntent=null;}
    }catch{archiveIntent=null;}
  }
  let openOptions = {...openOptionsFromSnapshot({ episodeId }, snap),...(archiveIntent || {})};
  if(archiveIntent?.archiveCopyResume&&archiveIntent.archiveIllustrationHash&&archiveIntent.illustrationAnchor)openOptions.source='internal-chapter-resume';
  if(app.state.standaloneProvisional){const snapshot=await app.api.book(novel.id);openOptions={...openOptions,...snapshot.entry,source:'standalone-provisional-resume'};}
  if(directModule){
    openOptions=directModule.directResumeOptions(novel,snap,openOptions);
    app.state.standaloneDirectResume={...app.state.standaloneResumeEvidence,savedBlock:snap?.globalBlockIndex??null,optionBlock:openOptions.globalBlockIndex??null,optionChunk:openOptions.chunk,optionChar:openOptions.charIndex??null,exact:openOptions.source==='standalone-direct-resume'};
  }""")
                    text=patch(text,'  const opened = await app.reader.openNovel(novel, openOptions);',"""  const inputVersion=Number(app.state.readerPositionInputVersion||0);
  const opened = await app.reader.openNovel(novel, openOptions);
  if(directModule&&opened){
    try{app.state.standaloneDirectResume.correction=await directModule.settleDirectResume(app,novel,openOptions,opened,inputVersion);}
    catch{app.state.standaloneDirectResume.correction='failed';}
  }""")
                    text=patch(text,"if(isLocalLibrary){const localBookData=await import('./local/book-data.mjs');app.localBookEdit=localBookData.persistLocalBookEdit;state.localBookDataBaseline=localBookData.localBookSnapshot(state);await localBookData.recoverLocalBookEdits(app);}","if(isLocalLibrary&&!provisionalBoot){const localBookData=await import('./local/book-data.mjs');app.localBookEdit=localBookData.persistLocalBookEdit;state.localBookDataBaseline=localBookData.localBookSnapshot(state);await localBookData.recoverLocalBookEdits(app);}")
                    text=patch(text,"await import('./features/sync/server-state-hydration.mjs').then(module => module.hydrateServerState(app, { serverStateRequest, deferPendingWrites:!isLocalLibrary }));","await import('./features/sync/server-state-hydration.mjs').then(module => module.hydrateServerState(app, { serverStateRequest, deferPendingWrites:!isLocalLibrary||provisionalBoot }));")
                if name=='scripts/rebuild/state/app-state.mjs':
                    text=patch(text,'export function persistPrefs(state) {','export function persistPrefs(state) {\n  if(state.standaloneProvisional)return;')
                    text=patch(text,'export function persistBookData(state, fields=null) {','export function persistBookData(state, fields=null) {\n  if(state.standaloneProvisional)return;')
                    text=patch(text,'export function persistLibraryUi(state) {','export function persistLibraryUi(state) {\n  if(state.standaloneProvisional)return false;')
                    text=patch(text,'export function persistProgress(state, options = {}) {','export function persistProgress(state, options = {}) {\n  if(state.standaloneProvisional)return {pending:false,localSaved:false,persistencePromise:Promise.resolve({localSaved:false,idbResult:{ok:false}})};')
                if name=='scripts/rebuild/core/progress-storage.mjs':
                    text=patch(text,'export function isProgressIndexedDbAvailable() {','export function isProgressIndexedDbAvailable() {\n  if(typeof location!=="undefined"&&new URL(location.href).searchParams.get("standaloneSource")==="provisional")return false;')
                if name=='scripts/rebuild/features/bookmarks/model.mjs':
                    text=patch(text,"  try{if(!app.isLocalLibrary)stageBookDataChanges(app.state,fields,{}, { removeFavoriteIds });}","  if(app.state.standaloneProvisional)return {synced:false,reason:'standalone-provisional-read-only'};\n  try{if(!app.isLocalLibrary)stageBookDataChanges(app.state,fields,{}, { removeFavoriteIds });}")
                if name=='scripts/rebuild/features/hardware-actions.mjs':
                    text=patch(text,'  return async (action,input={})=>{','  return async (action,input={})=>{\n    if(app.state.standaloneProvisional&&!isUiAction(action)&&!["readerNext","readerPrev","readerPageNext","readerPagePrev","fullscreen","readerChromeToggle","readerChapterNext","readerChapterPrev","searchOpen","searchNext","searchPrev"].includes(action))return false;')
                if name=='scripts/rebuild/features/reader/internal-chapters.mjs':
                    text=patch(text,'  const saved=opts.chapterAnchor?opts:findWorkReadingSnapshot(app.state.progress,novel);',"""  if(opts.source==='standalone-direct-resume'){
    // Resolve the chapter before the first virtual rows commit, so a late
    // chapter warmup cannot replace the still-settling saved viewport.
    const index=await loadInternalChapters(app,novel,signal);
    if(index?.contentHash===novel.contentHash)return {opts,index};
    return {opts,index:null};
  }
  const saved=opts.chapterAnchor?opts:findWorkReadingSnapshot(app.state.progress,novel);""")
                if name=='scripts/rebuild/features/reader.mjs':
                    text="import {readerTapZone,readerSwipeDirection} from '../../../reader-page-input.mjs';\nimport {stabilizeDirectSeek} from '../../../direct-resume.mjs';\n"+text
                    text=patch(text,"  if (yRatio < 1 / 3) return 'top';\n  if (yRatio > 2 / 3) return 'bottom';\n  return 'middle';",'  return readerTapZone(yRatio);')
                    text=patch(text,"  const absX = Math.abs(dx);\n  const absY = Math.abs(dy);\n  const threshold = clamp(readerControlPrefs(app).swipeThreshold ?? 50, 24, 100);\n  const quickEnough = !duration || duration < 900;\n  if (!quickEnough) return false;\n  if (absX >= threshold && absX >= absY * 1.35) {\n    scrollReaderByPage(app, imageHorizontalDirection(app,dx < 0 ? 1 : -1),", "  const direction=readerSwipeDirection({dx,dy,duration,threshold:readerControlPrefs(app).swipeThreshold ?? 50});\n  if(direction) {\n    scrollReaderByPage(app, imageHorizontalDirection(app,direction),")
                    text=patch(text,"  if (prefetchedData && Number(openCurrent.chunk)","""  if(opts.source==='standalone-direct-resume'&&!imageReader&&!isReaderPaged(app)&&openLoadOptions.targetAddress?.globalBlockIndex!=null){
    openLoadOptions.source='nav-slider';
    openLoadOptions.targetAddress={...openLoadOptions.targetAddress,directScroll:true,charAnchor:true};
  }
  if (prefetchedData && Number(openCurrent.chunk)""")
                    text=patch(text,'  warmInternalChapters(app,openCurrent,()=>applyInternalChapterView(app,openCurrent));',"  if(opts.source!=='standalone-direct-resume'||!chapterOpen.index)warmInternalChapters(app,openCurrent,()=>applyInternalChapterView(app,openCurrent));")
                    # A new direct text jump must supersede resize/viewport anchors
                    # captured before it. Use the common measured block path for
                    # an exact start-of-block seek, not a stale scrollIntoView.
                    text=patch(text,"""  await ensureBlockManifest(app);
  const target = resolveGlobalBlock(app, globalBlockIndex);
  if (!app.state.loadedChunks.has(target.chunk)) {
    await goChunkInternal(app, target.chunk, {
      targetAddress: { globalBlockIndex: target.globalBlockIndex, blockIndex: target.blockIndex, charIndex: options.charIndex, align: options.align || 'start' }
    });
    return;
  }
  scrollToVirtualTarget(app, {
    chunk: target.chunk,
    globalBlockIndex: target.globalBlockIndex,
    blockIndex: target.blockIndex,
    charIndex: options.charIndex,
    align: options.align || 'start'
  });""", """  const current=app.state.current,session=app.state.readerSessionId,chapter=current?.chapterView;
  const directMode=new URL(location.href).searchParams.get('standaloneSource');
  const directText=app.isLocalLibrary&&current&&!current.novel?.isComic&&!isReaderPaged(app)&&['temporary','linked','opfs'].includes(directMode);
  const cancelOldTargets=()=>{
    cancelReaderPositionCorrections(app);
    clearPendingSliderMeasureTarget(app,{phase:'standalone-block-jump',reason:'explicit direct text jump',clearProgrammaticScroll:true});
  };
  if(directText){if(app.state.standaloneExitPending)return;cancelOldTargets();}
  const inputVersion=app.state.readerPositionInputVersion;
  await ensureBlockManifest(app);
  if(directText){
    if(app.state.current!==current||app.state.readerSessionId!==session||current.chapterView!==chapter||app.state.readerPositionInputVersion!==inputVersion||app.state.standaloneExitPending||isReaderPaged(app))return;
    // A resize can capture another old anchor while the manifest is awaited.
    cancelOldTargets();
  }
  const target = resolveGlobalBlock(app, globalBlockIndex);
  const targetAddress={globalBlockIndex:target.globalBlockIndex,blockIndex:target.blockIndex,charIndex:options.charIndex,align:options.align||'start'};
  // This existing common path re-applies an exact block after measured row
  // heights change and isolates its synthetic scroll events. Keep character,
  // center-aligned, paged and comic navigation on their original paths.
  const measured=directText&&target.exact&&(options.charIndex==null||options.standaloneResumeCorrection===true)&&targetAddress.align==='start';
  if(measured){targetAddress.directScroll=true;targetAddress.charAnchor=true;}
  if (!app.state.loadedChunks.has(target.chunk)) {
    await goChunkInternal(app,target.chunk,{targetAddress,...(measured?{source:'nav-slider'}:{})});
    return;
  }
  const landing={chunk:target.chunk,...targetAddress,...(measured?{source:'nav-slider'}:{})};
  scrollToVirtualTarget(app,landing);
  if(measured){
    status(app, 'reader', `블럭 ${target.globalBlockIndex + 1}로 이동`);
    const landedChapter=current.chapterView;
    const validity=()=>{const version=app.state.readerPositionInputVersion;return ()=>app.state.current===current&&app.state.readerSessionId===session&&current.chapterView===landedChapter&&app.state.readerPositionInputVersion===version&&!app.state.standaloneExitPending&&!isReaderPaged(app);};
    return stabilizeDirectSeek(app,target.globalBlockIndex,validity(),()=>{cancelOldTargets();scrollToVirtualTarget(app,landing);return validity();});
  }""")
                    text=patch(text,'persistProgress: () => saveProgress(app, { immediate:true }),','persistProgress: () => saveProgress(app, { immediate:true }),\n    flushStandaloneProgress: ({exit=false}={}) => { saveProgressDebounced.cancel?.(); return saveProgress(app,{immediate:true,standaloneClose:true,standaloneExit:exit===true}); },')
                    text=patch(text,"  if (!current) return null;\n  app.state.readerSaveProgressDebounced?.cancel?.();","  if (!current||app.state.standaloneExitPending) return null;\n  app.state.readerSaveProgressDebounced?.cancel?.();")
                if name=='scripts/rebuild/local/cbz-import.mjs':
                    text="import {SHA256Stream} from './sha256-stream.mjs';\n"+text
                    text=patch(text,'    count:names.length,',"    count:names.length,pageOrderHash:new SHA256Stream().update(new TextEncoder().encode(JSON.stringify(names))).digestHex(),")
                if name=='scripts/rebuild/features/reader-route-intent.mjs':
                    text=patch(text,'  const out={};',"  const out={};\n  if(input.archiveCopyResume===true){out.archiveCopyResume=true;if(/^[a-f0-9]{64}$/.test(input.archiveIllustrationHash||''))out.archiveIllustrationHash=input.archiveIllustrationHash;const image=input.illustrationAnchor;if(out.archiveIllustrationHash&&/^epub-(?:0|[1-9][0-9]{0,2})$/.test(image?.id||'')&&typeof image.ratio==='number'&&Number.isFinite(image.ratio)&&image.ratio>=0&&image.ratio<=1)out.illustrationAnchor={id:image.id,ratio:image.ratio};const half=input.comicHalfCursor;if(/^cbz-page-[1-9][0-9]{0,9}$/.test(half?.id||'')&&/^[a-f0-9]{64}$/.test(half?.contentHash||'')&&['left','right'].includes(half?.side))out.comicHalfCursor={id:half.id,contentHash:half.contentHash,side:half.side};}")
                if name=='scripts/rebuild/features/reader/internal-chapter-controls.mjs':
                    text=patch(text,"    const row=app.state.readerVirtual?.rows?.find(row=>row.type==='body' && Number(row.chunk)===Number(address.chunk) && row.start<=address.charIndex && row.end>address.charIndex);", "    const exactArchiveImage=address.archiveCopyResume===true&&!!address.archiveIllustrationHash&&address.illustrationAnchor;\n    const row=app.state.readerVirtual?.rows?.find(row=>row.type==='body' && Number(row.chunk)===Number(address.chunk) && (exactArchiveImage?row.illustrations?.some(image=>image.id===address.illustrationAnchor.id&&row.start+Number(image.offset)===address.charIndex):row.start<=address.charIndex && row.end>address.charIndex));")
                if name=='scripts/rebuild/features/reader/progress.mjs':
                    text=patch(text,'    ...createInternalChapterAnchor(app,displayAddress),',"    ...createInternalChapterAnchor(app,displayAddress),\n    ...(c.novel?.archiveResumeProof&&c.novel.archiveResumeProof.rawHash===c.contentHash?{archiveResumeProof:c.novel.archiveResumeProof}:{}),")
                    text=patch(text,"snapshot.comicHalfCursor?JSON.stringify(snapshot.comicHalfCursor):''", "snapshot.comicHalfCursor?JSON.stringify(snapshot.comicHalfCursor):'',...(snapshot.archiveResumeProof?[JSON.stringify(snapshot.archiveResumeProof)]:[])")
                    text=patch(text,'export async function saveProgress(app, options = {}) {',"""export async function saveProgress(app, options = {}) {
  if(app.state.standaloneProvisional)return {synced:false,reason:'standalone-provisional-read-only'};
  if(app.state.standaloneDirectBootPending)return {synced:false,reason:'standalone-direct-restore-pending'};
  // Closing a dialog changes iframe geometry; never sample a hidden viewport
  // or overwrite the explicit final snapshot during lifecycle teardown.
  if(app.state.standaloneExitPending&&!options.standaloneExit)return {synced:false,reason:'standalone-reader-exit-pending'};
  if(globalThis.frameElement?.inert)return {synced:false,reason:'standalone-preview-owns-input'};""")
                    text=patch(text,'export function rememberRecent(app) {','export function rememberRecent(app) {\n  if(app.state.standaloneProvisional)return;')
                    text=patch(text,'if (!options.conflictBase && pending?.scope','if (!options.standaloneClose && !options.conflictBase && pending?.scope')
                    text=patch(text,'if (!options.conflictBase && successful?.scope','if (!options.standaloneClose && !options.conflictBase && successful?.scope')
                    text=patch(text,'return syncProgressState(app, { ...options, snapshot:snap, signature });',"""if(app.isLocalLibrary){
    const url=new URL(location.href),mode=url.searchParams.get('standaloneSource');
    const direct=mode==='linked'||mode==='opfs'||(mode==='temporary'&&(url.searchParams.get('rememberPosition')==='1'||options.standaloneClose));
    if(direct){
      try{
        // Serialize captured direct snapshots in invocation order. A lazy
        // import or slow previous write must not land after the final write.
        const write=Promise.resolve(app.state.standaloneDirectWriteTail).catch(()=>{}).then(async()=>{
          const {persistDirectProgress}=await import('../../../../direct-resume.mjs');
          return persistDirectProgress(snap);
        });
        app.state.standaloneDirectWriteTail=write;
        let committed;try{committed=await write;}finally{if(app.state.standaloneDirectWriteTail===write)delete app.state.standaloneDirectWriteTail;}
        if(options.standaloneClose){
          await persistence.persistencePromise;
          const canonical=committed?.shared?.progress?.byNovel?.[snap.novelId];
          const saved=!!canonical&&progressSnapshotSignature(canonical)===signature;
          return {synced:saved,localOnly:true,saved,snapshot:snap};
        }
      }catch(error){if(options.standaloneClose)throw error;app.state.standaloneDirectSaveError=String(error?.name||'Error');return {synced:false,localOnly:true,reason:'direct-save-failed'};}
    }
    if(options.standaloneClose){const saved=await persistence.persistencePromise;return {synced:true,localOnly:true,saved:!!(saved?.idbResult?.ok||saved?.localSaved)};}
  }
  return syncProgressState(app, { ...options, snapshot:snap, signature });""")
                if name=='scripts/rebuild/local/epub-import.mjs':
                    text=patch(text,'extractEpub(file, { signal, parseXml, decodeEntity })','extractEpub(file, { signal, parseXml, decodeEntity, lazyImages=false })')
                    text=patch(text,'  async function imageIndex(path) {',"""  // Lazy descriptors only for the remote range reader. Validate image-only
  // sections eagerly because their inclusion determines text coordinates.
  const validatedImages=new Set();
  async function imageIndex(path, requireImage=false) {""")
                    text=patch(text,'    if (loaded.has(path)) return loaded.get(path);',"""    if (loaded.has(path)) {
      const index=loaded.get(path);
      if(lazyImages&&requireImage&&index>=0&&!validatedImages.has(index)){await assets[index].read();validatedImages.add(index);}
      return index;
    }""")
                    text=patch(text,'        const blob = await readRaster(zip, rasterItems.get(path), size).catch(() => null);\n        signal?.throwIfAborted();\n        if (blob) { index = assets.length; assets.push(blob); }',"""        if(lazyImages){
          const item=rasterItems.get(path),read=async()=>{
            const blob=await readRaster(zip,item,size);
            if(!blob)throw Error('Invalid remote EPUB illustration');
            return blob;
          };
          index=assets.length;
          if(requireImage){await read();validatedImages.add(index);}
          assets.push({size,read});
        }else{
          const blob = await readRaster(zip, rasterItems.get(path), size).catch(() => null);
          signal?.throwIfAborted();
          if (blob) { index = assets.length; assets.push(blob); }
        }""")
                    text=patch(text,'const index = await imageIndex(image.path);','const index = await imageIndex(image.path, !section.text);')
                    text=patch(text,'const coverBlob = await readCover(zip, manifest, meta, assets, loaded).catch(() => null);','const coverBlob = lazyImages ? null : await readCover(zip, manifest, meta, assets, loaded).catch(() => null);')
                if name=='scripts/rebuild/local/epub-zip.mjs':
                    text=patch(text,'const sliceAt=(file,start,end)=>file.readRange?file.readRange(start,end):file.slice(start,end);','const sliceAt=(file,start,end,signal)=>file.readRange?file.readRange(start,end,signal):file.slice(start,end);')
                    text=patch(text,'sliceAt(file,start,start+length)','sliceAt(file,start,start+length,signal)')
                    text=patch(text,'sliceAt(file,start,start+packed)','sliceAt(file,start,start+packed,readSignal)')
                if name=='scripts/rebuild/local/illustrated-import.mjs':
                    text=patch(text,'async function prepareIllustratedZip(', 'export async function prepareIllustratedZip(')
                if name=='scripts/rebuild/features/reader/control-prefs.mjs':
                    # Preview typography uses locally available fonts only; do not
                    # attempt a new external stylesheet under the standalone CSP.
                    text=patch(text,'export function applyReaderTypography(app){','export function applyReaderTypography(app,{loadFont=true}={}){')
                    text=patch(text,' ensureFontStylesheetForFamily(family);',' if(loadFont)ensureFontStylesheetForFamily(family);')
                if name=='scripts/rebuild/local/reader-api.mjs':
                    text=patch(text,"  if(url.origin!==location.origin)throw failure('로컬 리더에서는 외부 요청을 지원하지 않습니다.');","  if(url.origin!==location.origin)throw failure('로컬 리더에서는 외부 요청을 지원하지 않습니다.');\n  if(new URL(location.href).searchParams.get('standaloneSource')==='provisional'&&method!=='GET')throw failure('Provisional reader is read-only');")
                    text=patch(text,"   if(!rebuild){\n    const stored=await loadLocalState(LOCAL_CHAPTER_INDEX_STATE)","   if(!rebuild&&book.storageMode!=='standalone-provisional'){\n    const stored=await loadLocalState(LOCAL_CHAPTER_INDEX_STATE)")
                    text=patch(text,'   await updateLocalState(LOCAL_CHAPTER_INDEX_STATE,state=>','   if(book.storageMode!=="standalone-provisional")await updateLocalState(LOCAL_CHAPTER_INDEX_STATE,state=>')
                    text=patch(text,"if(url.pathname.startsWith('/api/user-state/progress/')&&method==='GET')return{shared:{progress:{}},sharedVersion:0};", """if(url.pathname.startsWith('/api/user-state/progress/')&&method==='GET'){
   const id=decodeURIComponent(url.pathname.slice('/api/user-state/progress/'.length));if(!/^local-[a-f0-9]{64}$/.test(id))return {shared:{progress:{}},sharedVersion:0};
   const {selectReadingProgress}=await import('../../../reading-sync.mjs'),value=await loadLocalState('reader-state')||{};
   return {shared:{progress:selectReadingProgress(value.shared?.progress||{},[id])},sharedVersion:value.sharedVersion||0};
  }""")
                    text=patch(text,'const {book,manifest,text}=await this.book(id,signal);','const {book,manifest,text,readTextRange,chapterIndex}=await this.book(id,signal);')
                    text=patch(text,'   const parser=createLocalChapterParser(pattern);','   let result;\n   if(book.storageMode==="standalone-provisional"&&typeof chapterIndex==="function"){\n    result=await chapterIndex(pattern,{rebuild,check:()=>this.assertActive(signal)});\n   }else{\n   const parser=createLocalChapterParser(pattern);')
                    text=patch(text,'   const result=parser.finish();','   result=parser.finish();\n   }')
                    text=patch(text,'const part=text!==undefined?text.slice(start,end):await readLocalRange(id,start,end,book);','const part=readTextRange?await readTextRange(start,end):text!==undefined?text.slice(start,end):await readLocalRange(id,start,end,book);')
                    text=patch(text,'const {book,text,manifest,comic}=await this.book(match[1],options.signal);','const {book,text,manifest,comic,readTextRange}=await this.book(match[1],options.signal);')
                    text=patch(text,'const content=chunk?(text!==undefined?',"const content=readTextRange?await readTextRange(chunk?.charStart||0,chunk?.charEnd??book.chars):chunk?(text!==undefined?")
                    text=patch(text,'readIllustration(id,index,revision){return readLocalIllustration(id,index,revision);}', '''async readIllustration(id,index,revision){
  if(this.standaloneDirect){const snapshot=await this.standaloneDirect;this.assertActive();if(snapshot.book.id!==id||localIllustrationRevision(snapshot.book)!==revision)throw failure('Direct illustration mismatch');return snapshot.assetSource?.read(index)||null;}
  return readLocalIllustration(id,index,revision);
 }''')
                    text=patch(text,'this.comicRead=createOfflineImageReadGate(1);}', 'this.comicRead=createOfflineImageReadGate(1);this.standaloneComicJobs=new Map();}')
                    text=patch(text,'dispose(){this.disposed=true;', 'dispose(){this.standaloneSourceController?.abort();this.standaloneDirect?.then(snapshot=>snapshot.close?.()).catch(()=>{});this.standaloneDirect=null;this.standaloneProvisionalCandidate=null;this.disposed=true;this.illustrationRead.close();this.comicRead.close();for(const job of this.standaloneComicJobs.values())job.cancel();this.standaloneComicJobs.clear();')
                    text=patch(text,'  if(!pages?.length)return;\n  const app=this.app;\n  const active=()=>!this.disposed&&!signal?.aborted&&app?.state.loadedChunks.get(chunk.chunk)===chunk;', '''  if(!pages?.length||this.disposed||signal?.aborted||this.standaloneComicJobs.has(chunk))return;
  const app=this.app;
  // Each committed chunk owns at most one deferred job. Cancel scheduled work
  // on disposal or abort; an in-flight IndexedDB read still settles normally.
  const win=app?.els.reader?.ownerDocument?.defaultView;
  let frame=null,timer=null,cancelled=false;
  const forget=()=>{signal?.removeEventListener('abort',cancel);if(this.standaloneComicJobs.get(chunk)===job)this.standaloneComicJobs.delete(chunk);};
  const cancel=()=>{cancelled=true;if(frame!==null)win.cancelAnimationFrame(frame);if(timer!==null)win.clearTimeout(timer);frame=timer=null;forget();};
  const job={cancel};this.standaloneComicJobs.set(chunk,job);signal?.addEventListener('abort',cancel,{once:true});
  const active=()=>!cancelled&&!this.disposed&&!signal?.aborted&&app?.state.loadedChunks.get(chunk.chunk)===chunk;''')
                    text=patch(text,'  const win=app?.els.reader?.ownerDocument?.defaultView;\n  if(win?.requestAnimationFrame)win.requestAnimationFrame(()=>win.setTimeout(run,0));\n  else void run();', '''  const start=()=>{timer=null;if(!active()){forget();return;}void run().finally(forget);};
  if(win?.requestAnimationFrame){frame=win.requestAnimationFrame(()=>{frame=null;if(!active()){forget();return;}timer=win.setTimeout(start,0);});}
  else start();''')
                    text=patch(text,' illustration(book,index,{managed=false}={}){',' illustration(book,index,{managed=false}={}){\n  if(this.disposed)return Promise.resolve(null);')
                    text=patch(text,' pinComicImage(src){',' pinComicImage(src){\n  if(this.disposed)return ()=>{};')
                    # Guard both asynchronous response paths, even for callers without a signal.
                    guard="if(options.signal?.aborted)throw options.signal.reason||new DOMException('Aborted','AbortError');"
                    if text.count(guard)!=2:raise ValueError('reader response guard drift')
                    text=text.replace(guard,'this.assertActive(options.signal);')
                    text=patch(text,'async book(id,signal){',"""async book(id,signal){
  const direct=new URL(location.href).searchParams.get('standaloneSource');
  if(direct && location.pathname.endsWith('/local-reader.html')){
   this.assertActive(signal);
   if(direct==='provisional'&&this.standaloneProvisionalCandidate?.book.id===id)return this.standaloneProvisionalCandidate;
   if(!this.standaloneDirect){this.standaloneSourceController=new AbortController();this.standaloneDirect=import('../../../source-store.mjs').then(m=>m.readerSource(id,{signal:this.standaloneSourceController.signal}));}
   const snapshot=await this.standaloneDirect;this.assertActive(signal);
   if(snapshot.book.id!==id)throw failure('Direct source mismatch');return snapshot;
  }""")
                if name=='scripts/rebuild/local/reader-entry.mjs':
                    text=patch(text,'async function startLocalReader(){', """function notifyStandaloneReader(app){
 try{const params=new URL(location.href).searchParams,token=params.get('sourceToken');
  if(parent!==window&&/^[a-f0-9]{64}$/.test(token||'')){
   if(params.get('standaloneSource')==='provisional')parent.__munloomProvisionalReady?.(window,token,app?.state?.standaloneProvisional===true&&app?.state?.current?.novel?.id==='local-'+token);
   else if(params.get('standaloneSource')==='temporary'){
    const ok=app?.state?.current?.novel?.id==='local-'+token&&!app.state.standaloneReaderOpenError;
    parent.__munloomTemporaryReaderReady?.(window,token,ok);
    parent.__munloomTemporaryTextProgress?.(window,token,{phase:ok?'reader-ready':'reader-error'});
   }
  }
 }catch{}
}
async function startLocalReader(){""")
                    text=patch(text,"try{\n await mountAppShell('site');","try{\n if(new URL(location.href).searchParams.get('standaloneSource')==='provisional'){const m=await import('../../../provisional-session.mjs');m.installProvisionalWriteBarrier();document.documentElement.dataset.standaloneProvisional='true';}\n await mountAppShell('site');")
                    text=patch(text,"window.__TXT_READER_ENTRY_READY__?.();", "if(app.state.standaloneProvisional){const {refreshProvisionalReader}=await import('../../../provisional-refresh.mjs');app.standaloneRefreshPrefix=(old,next,hooks)=>refreshProvisionalReader(app,old,next,hooks);}window.__TXT_READER_ENTRY_READY__?.();notifyStandaloneReader(app);")
                    text=patch(text,"}catch(error){window.__TXT_READER_REBUILD_BOOT_ERROR__", "}catch(error){notifyStandaloneReader(null);window.__TXT_READER_REBUILD_BOOT_ERROR__")
                if name=='scripts/rebuild/local/read-data-cleanup.mjs':
                    text="import {registeredRemoteIds} from '../../../remote-profiles.mjs';\nimport {listSources} from '../../../source-store.mjs';\n"+text
                    text=patch(text,"const bookIds=(await listLocalBookIds()).sort(),ids=new Set(bookIds),catalogRevision=await digest(bookIds.join(','));", """const bookIds=(await listLocalBookIds()).sort();
 const sourceIds=async()=>[...new Set([...registeredRemoteIds(),...(await listSources()).filter(r=>r.kind==='linked'||r.kind==='opfs').map(r=>'local-'+r.token)])].sort();
 const direct=await sourceIds(),ids=new Set([...bookIds,...direct]),catalogRevision=await digest(JSON.stringify([bookIds,direct]));""")
                    text=patch(text,"const fingerprint=JSON.stringify(saved.shared||{});applyReadDataCleanup(data,plan);", """if(JSON.stringify(direct)!==JSON.stringify(await sourceIds()))throw error();
 const fingerprint=JSON.stringify(saved.shared||{});applyReadDataCleanup(data,plan);""")
                    text=patch(text,"if(JSON.stringify(current.shared||{})!==fingerprint", "if(registeredRemoteIds().some(id=>!ids.has(id))||JSON.stringify(current.shared||{})!==fingerprint")
                if name=='scripts/rebuild/features/library-shelf-render-runtime.mjs':
                    text=patch(text,'function createShelfCard(app, novel, renderOptions = {}) {','export function createShelfCard(app, novel, renderOptions = {}) {\n  const projection=renderOptions.projection;')
                    text=patch(text,"  const active = String(app.state.current?.novel?.id || '') === String(novel.id || '') || novelMatchesNavigationTarget(novel, app.state.libraryNavigationTarget);","  const active = projection?.active ?? (String(app.state.current?.novel?.id || '') === String(novel.id || '') || novelMatchesNavigationTarget(novel, app.state.libraryNavigationTarget));")
                    text=patch(text,'  const percent = shelfProgressPercent(app,novel);','  const percent = projection?.percent ?? shelfProgressPercent(app,novel);')
                    text=patch(text,'  const favorite = isNovelFavoriteForState(app.state, novel);','  const favorite = projection?.favorite ?? isNovelFavoriteForState(app.state, novel);')
                    text=patch(text,'  const adult=novelIsAdult(novel);','  const adult=projection?.adult ?? novelIsAdult(novel);')
                    text=patch(text,"  const category = String(novel.categoryPath || '').split(/\\s*>\\s*|\\//).filter(Boolean).slice(-1)[0] || '서재';","  const category = projection?.category ?? (String(novel.categoryPath || '').split(/\\s*>\\s*|\\//).filter(Boolean).slice(-1)[0] || '서재');")
                    text=patch(text,'dataset:{localCoverId:novel.id,localCoverKey:novel.localCoverKey','dataset:{localCoverId:projection?.coverId??novel.id,localCoverKey:novel.localCoverKey')
                    # Empty, unfiltered shelf: the existing importer is the primary action.
                    text=patch(text,"    fragment.append(createEl('div', { class:'library-shelf-empty' }, [", """    if(app.isLocalLibrary&&!app.state.libraryShelfError&&!hasSearch&&!hasFilters&&!scoped&&!app.state.libraryBulkSelectionMode){
      const add=createEl('button',{type:'button',class:'library-shelf-retry-btn standalone-empty-primary',dataset:{standaloneEmptyAction:'import'},text:'파일·폴더 가져오기'});
      const remote=createEl('button',{type:'button',class:'library-shelf-retry-btn',dataset:{standaloneEmptyAction:'remote'},text:'원격 서재 탐색'});
      add.addEventListener('click',()=>app.standaloneImportFiles?.(undefined,add));
      remote.addEventListener('click',()=>app.standaloneBrowseRemote?.(remote));
      recoveryActions.push(add,remote);
    }
    fragment.append(createEl('div', { class:'library-shelf-empty' }, [""")
                    text=patch(text,"'다른 범위를 선택해 보세요.') }),", "(recoveryActions.some(a=>a.dataset.standaloneEmptyAction)?'가져온 파일은 이 기기에 저장됩니다.':'다른 범위를 선택해 보세요.')) }),")
                if name=='scripts/rebuild/features/library-empty-renderer.mjs':
                    text=patch(text,"  const message=createEl('span'", """  if(app.isLocalLibrary&&!hasSearch&&!focused&&!state.libraryBulkSelectionMode){
    for(const [key,label,run] of [['import','파일·폴더 가져오기',b=>app.standaloneImportFiles?.(undefined,b)],['remote','원격 서재 탐색',b=>app.standaloneBrowseRemote?.(b)]]){
      const b=createEl('button',{type:'button',text:label,dataset:{standaloneEmptyAction:key}});b.addEventListener('click',()=>run(b));actions.append(b);
    }
  }
  const message=createEl('span'""")
                    text=patch(text,"'라이브러리 접근 범위와 폴더 상태를 확인해 주세요.'", "(actions.querySelector('[data-standalone-empty-action]')?'가져온 파일은 이 기기에 저장됩니다.':'라이브러리 접근 범위와 폴더 상태를 확인해 주세요.')")
                if name=='fragments/deferred/settings.html':
                    # Standalone has no account server or implicit cross-device sync.
                    # Keep local adult classification reachable; only the server operations are hidden.
                    text=patch(text,'<div class="data-adv-card-title">서버 관리</div>\n<div class="data-adv-card-desc">서버 운영 도구와 19금 판별 태그를 관리합니다.</div>','<div class="data-adv-card-title">19금 판별 태그</div>')
                    text=patch(text,'이 계정의 성인 작품 판별 태그를 관리합니다.','19금 판별 태그')
                    text=patch(text,'<div class="data-adv-card-title">관리</div>','<div class="data-adv-card-title">독서 데이터</div>')

                    for old,new in [
                        ('앱 모양, 읽기 화면, 조작, 표시, 데이터 및 계정 설정을 탭별로 조정합니다.','앱 모양, 읽기 화면, 조작, 표시, 데이터 설정을 탭별로 조정합니다.'),
                        ('<strong>데이터 · 계정</strong><span>기기 · 백업 · 계정</span>','<strong>데이터</strong><span>독서 데이터 · 백업</span>'),
                        ('id="settings-mobile-scope">계정 설정','id="settings-mobile-scope">이 브라우저'),
                        ('읽기 위치·북마크·최근 열람은 기기 간 공유됩니다. 기기별 옵션은 각 항목의 설명과 관리 모달에서 따로 확인합니다.','읽기 위치·북마크·최근 열람은 이 브라우저에 저장됩니다. 기기 간 전송은 서재의 백업 및 동기화 메뉴에서 실행합니다.'),
                        ('<strong>데이터와 계정</strong> 동기화·기기·백업·계정처럼 독서 화면과 직접 관련 없는 관리 기능을 분리했습니다.','<strong>데이터 관리</strong> 독서 기록과 설정을 관리합니다.'),
                        ('<div class="setting-block-title">데이터 · 계정</div>','<div class="setting-block-title">데이터</div>'),
                        ('기기와 독서 기록, 사용자 CSS, 문제 진단 도구를 한곳에서 관리합니다.','독서 기록과 사용자 CSS를 관리합니다.'),
                        ('<strong>고급</strong> 기기, 독서 데이터와 사용자 CSS를 관리하고 필요한 경우에만 개발자 진단 도구를 엽니다.','<strong>고급</strong> 독서 데이터와 사용자 CSS를 관리하고 필요한 경우에만 개발자 진단 도구를 엽니다.'),
                        ('공유 또는 이 기기에만 적용할 화면 스타일을 편집합니다.','이 브라우저의 화면 스타일을 편집합니다.'),
                        ('<span data-reader-settings-text>· <span>읽기 방식·효과 공유</span></span>',''),
                        ('성인 표시를 끄면 이 태그에 해당하는 작품을 숨깁니다. 같은 계정의 모든 기기에 적용됩니다.','성인 표시를 끄면 이 태그에 해당하는 작품을 숨깁니다.')]:
                        text=patch(text,old,new)
                if name=='scripts/rebuild/features/settings/site-language-en.mjs':
                    text=patch(text,'...EN_MUNLOOM_UX});','...EN_MUNLOOM_UX,...'+json.dumps(english_overlay,ensure_ascii=False)+'});')
                if name.startswith('scripts/offline-language/') and p.stem in native_overlays:
                    prefix='export default ';source=text.strip()
                    if not source.startswith(prefix) or not source.endswith(';'):raise ValueError('Unexpected language pack '+name)
                    pack=json.loads(source[len(prefix):-1]);pack['map'].update(native_overlays[p.stem]);text=prefix+json.dumps(pack,ensure_ascii=False,separators=(',',':'))+';\n'
                if name=='scripts/rebuild/features/settings/local-capabilities.mjs':
                    text=patch(text,"  for(const id of ['settings-server-restart-btn','settings-library-refresh-btn',\n      'open-account-password-modal-btn'])\n    hide(id,'.data-adv-card');", "  for(const id of ['settings-server-restart-btn','settings-library-refresh-btn'])hide(id,'.data-adv-group');\n  hide('open-account-password-modal-btn','.data-adv-card');")
                    text=patch(text,"  hide('settings-reset-preprocess-btn');", """  hide('settings-reset-preprocess-btn');
  // These actions explicitly call account synchronization endpoints. Keep
  // local appearance/controls/all reset, and the existing CSS/font editors.
  for(const id of ['settings-reset-sync-btn','settings-reset-shared-btn','settings-reset-device-btn','settings-reset-sync-status','opds-token-card'])hide(id);
  const bottom=root.querySelector('.settings-bottom-actions');
  if(bottom){bottom.hidden=true;bottom.inert=true;bottom.setAttribute('aria-hidden','true');}
  root.dataset.standaloneSettings='true';\n  app.standaloneInstallDataActions?.(root);""")
                if name=='scripts/rebuild/features/ui/library-adult-tag-controls.mjs':
                    text=patch(text,"status.textContent='이 계정의 판별 태그를 불러오는 중…';","status.textContent='처리 중…';")
                    text=patch(text,"status.textContent='이 계정의 판별 태그를 저장하는 중…';","status.textContent='처리 중…';")
                if name=='scripts/rebuild/features/settings/data-tools.mjs':
                    text=patch(text,"async function resetSyncedSettings(app, { scope = 'all', applyPrefs } = {}) {", "async function resetSyncedSettings(app, { scope = 'all', applyPrefs } = {}) {\n  if(app.isLocalLibrary)return;")
                if name=='scripts/rebuild/features/ui.mjs':
                    # The native back button and hardware/menu shortcuts share one
                    # owner-bound exit. Top-level readers retain their old route.
                    text=patch(text,'        window.location.assign(buildLibraryPageUrlForReader(app));','        app.openSidebar();')
                    text=patch(text,'    app.openSidebar = () => { window.location.assign(buildLibraryPageUrlForReader(app)); return true; };',"""    app.openSidebar = () => {
      try {
        const params=new URL(location.href).searchParams,mode=params.get('standaloneSource'),token=params.get('sourceToken');
        if(app.isLocalLibrary&&parent!==window&&['temporary','provisional'].includes(mode)&&/^[a-f0-9]{64}$/.test(token||'')&&parent.__munloomTemporaryExit?.(window,token)===true)return true;
      }catch{}
      window.location.assign(buildLibraryPageUrlForReader(app)); return true;
    };""")
                    text=patch(text,"    if (scope) scope.textContent = meta.scope;", "    if (scope) setSiteLanguageText(scope,'이 브라우저');")
                    text=patch(text,"'data-panel':{ title:'데이터 · 계정', description:'기기, 백업과 계정 기능을 관리합니다.', scope:'계정 데이터' }", "'data-panel':{ title:'데이터', description:'독서 데이터와 설정을 관리합니다.', scope:'이 브라우저' }")
                    text=patch(text,"앱 모양, 읽기 화면, 조작과 표시, 데이터 및 계정 설정을 조정합니다.","앱 모양, 읽기 화면, 조작과 표시, 데이터 설정을 조정합니다.")
                if name=='scripts/rebuild/local/import-batch.mjs':
                    text="import {recordImportOrigin} from '../../../shelf-origin.mjs';\n"+text
                    text=patch(text,"if(book&&!localBookTrashedAt(book))return {duplicate:true};","if(book&&!localBookTrashedAt(book))return {duplicate:true,book};")
                    text=patch(text,"     change(entry,result.duplicate", "     await recordImportOrigin(result.book,entry.file,{signal});\n     change(entry,result.duplicate")
                    # Even a duplicate-only batch must refresh the visible shelf.
                    text=patch(text,"changed ||= entry.state==='added';","changed ||= entry.state==='added'||entry.state==='duplicate';")
                if name=='scripts/rebuild/local/import-dialog.mjs':
                    text=patch(text,'async function importFile(file,encoding,options){','export async function importFile(file,encoding,options){')
                    text=patch(text,'createLocalImportDialog({refresh,isDisposed,readBooks=', 'createLocalImportDialog({app,refresh,isDisposed,readBooks=')
                    text="import {recordImportOrigin} from '../../../shelf-origin.mjs';\nimport {beginBackupJob} from '../../../backup-jobs.mjs';\nimport {buildReaderPageUrl} from '../features/library-navigation-actions.mjs';\n"+text
                    text=patch(text,'   const job=maintenance=new AbortController();syncControls();cancelBackup.hidden=false;let lastProgress=0,completedParts=0;', '   const job=maintenance=new AbortController();syncControls();cancelBackup.hidden=false;let lastProgress=0,completedParts=0,release;')
                    text=patch(text,"    const {prepareStagedLocalBackup,restoreLocalLibraryBackup,writeStagedLocalLibraryBackup}=await import('./library-backup.mjs');","    release=await beginBackupJob(app,job.signal,{status:backupStatus,cancel:job.abort.bind(job)});\n    const {prepareStagedLocalBackup,restoreLocalLibraryBackup,writeStagedLocalLibraryBackup}=await import('./library-backup.mjs');")
                    text=patch(text,'   finally{cancelBackup.hidden=true;', '   finally{release?.();cancelBackup.hidden=true;')
                    text=patch(text," function open(trigger,droppedFiles){", " function open(trigger,droppedFiles,{view:initialView='import'}={}){")
                    text=patch(text,"   if(droppedFiles?.length&&current.showImport())void current.batch.ingest(droppedFiles);", "   if(droppedFiles?.length){if(current.showImport())void current.batch.ingest(droppedFiles);}else current.showView(initialView);")
                    text=patch(text,"  const stopMaintenance=()=>{maintenance?.abort();downloadAbort?.abort();};", "  let quickJob=null;\n  const stopMaintenance=()=>{maintenance?.abort();downloadAbort?.abort();quickJob?.abort();};")
                    text=patch(text,"  const importPanel=createEl('div'", """  const quickInput=createEl('input',{id:'standalone-import-and-read',type:'file',accept:'.txt,.text,text/plain',hidden:true});
  const quickButton=createEl('button',{type:'button',id:'standalone-quick-read-btn',text:'TXT 추가 후 바로 읽기'});
  quickButton.onclick=()=>{if(active()&&!busy()&&view==='import')quickInput.click();};
  quickInput.onchange=async()=>{
   const file=quickInput.files?.[0];quickInput.value='';
   if(!file||!active()||busy()||view!=='import')return;
   const job=quickJob=new AbortController();syncControls();status.textContent=t('진행 중');
   try{
    const result=await importLocalFile(file,encoding.value,{signal:job.signal});
    await recordImportOrigin(result.book,file);
    if(active()&&!job.signal.aborted)location.assign(buildReaderPageUrl(result.book.id,'',{local:true}));
   }catch(error){if(active()&&!job.signal.aborted)status.textContent=String(error.message||error);}
   finally{if(quickJob===job){quickJob=null;if(active())syncControls();}}
  };
  const importPanel=createEl('div'""")
                    text=patch(text,"actions(fileButton,folderButton)]),", "actions(fileButton,folderButton,quickButton)]),")
                    text=patch(text,"encoding]),files,folder,status]);", "encoding]),files,folder,quickInput,status]);")
                    text=patch(text,"const blocked=()=>!!(maintenance||", "const blocked=()=>!!(app.standaloneSourceRegistrationBusy?.()||quickJob||maintenance||")
                    text=patch(text,"fileButton.disabled=folderButton.disabled=encoding.disabled=locked;", "fileButton.disabled=folderButton.disabled=encoding.disabled=quickButton.disabled=locked;")
                    text=patch(text,"  function showView(key){", "  function showView(key){\n   if(!Object.hasOwn(panels,key))return false;")
                    text=patch(text,"showImport:()=>showView('import'),stopMaintenance:", "showImport:()=>showView('import'),showView,stopMaintenance:")
                    text=patch(text,"  fileButton.focus();\n  syncControls();", "  if(!droppedFiles?.length&&Object.hasOwn(panels,initialView))showView(initialView);\n  (view==='import'?fileButton:navButtons[view]).focus();\n  syncControls();")
                    text=patch(text,"  const {dialog,batch,trigger,stopMaintenance}=current;", "  const {dialog,batch,trigger,stopMaintenance,releaseStandaloneActions}=current;\n  delete app.standaloneImportCanStart;delete app.standaloneSyncImportControls;\n  releaseStandaloneActions?.();")
                    text=patch(text,"  document.body.append(dialog);\n  try{dialog.showModal();}", "  app.standaloneImportCanStart=()=>active()&&view==='import'&&!busy();\n  app.standaloneSyncImportControls=syncControls;\n  current.releaseStandaloneActions=app.standaloneAttachImportActions?.(importPanel,title);\n  document.body.append(dialog);\n  try{dialog.showModal();}")
                    text=patch(text,"   fileButton.disabled=folderButton.disabled=encoding.disabled=quickButton.disabled=locked;", "   fileButton.disabled=folderButton.disabled=encoding.disabled=quickButton.disabled=locked;\n   for(const button of importPanel.querySelectorAll('[data-standalone-import-actions] button,[data-standalone-source-tabs] button,.standalone-import-advanced button,[data-standalone-temporary]'))button.disabled=locked;")
                    text=patch(text,"   const locked=busy();", "   const locked=busy();dismiss.disabled=!!app.standaloneSourceRegistrationBusy?.();")
                    text=patch(text,"dialog.addEventListener('cancel',event=>{event.preventDefault();if(active())close({restoreFocus:true});});", "dialog.addEventListener('cancel',event=>{event.preventDefault();if(active()&&!app.standaloneSourceRegistrationBusy?.())close({restoreFocus:true});});")
                if name=='scripts/rebuild/features/control-toolbar-menu.mjs':
                    # Standalone-only extension of the existing native menu.
                    text=patch(text,'event.preventDefault();close();source.click();',"event.preventDefault();close(kind==='library');source.click();")
                    text=patch(text,"  const target=[...list.children].find", "  if(kind==='library'){document.dispatchEvent(new CustomEvent('munloom:library-menu-actions',{detail:{list,close:()=>close(true),trigger:button}}));if(list.querySelector('[data-standalone-menu]'))list.querySelector('.control-toolbar-menu-empty')?.remove();}\n  const target=[...list.children].find")
                if name=='scripts/rebuild/local/library-api.mjs':
                    # The local mutation publisher does not echo to the same tab.
                    # Restore commits must invalidate the unified projection, not
                    # merely the native catalog. Keep this adapter Standalone-only.
                    text=patch(text,"this.invalidate();const successCount=results.filter(r=>r.ok).length;return{success:true,results,successCount,failureCount:ids.length-successCount};", "this.invalidate();const successCount=results.filter(r=>r.ok).length;if(route.endsWith('/restore')&&successCount)this.app?.standaloneCatalogRefreshed?.();return{success:true,results,successCount,failureCount:ids.length-successCount};")
                    text=patch(text,"this.invalidate();return{success:true,originalRelativePath:[book.folderPath,book.fileName].filter(Boolean).join('/')};", "this.invalidate();if(trash[2]==='restore')this.app?.standaloneCatalogRefreshed?.();return{success:true,originalRelativePath:[book.folderPath,book.fileName].filter(Boolean).join('/')};")
                if name=='scripts/rebuild/local/library-tools.mjs':
                    text=patch(text,'createLocalImportDialog({refresh,isDisposed:', 'createLocalImportDialog({app,refresh,isDisposed:')
                    # Reconcile unified snapshot after the native catalog refresh commits.
                    text=patch(text,"  if(catalog&&active())void updateCapacity();return true;", "  if(catalog&&active()){app.standaloneCatalogRefreshed?.();void updateCapacity();}return true;")
                    text=patch(text,"byId('library-server-page-link').hidden=false;","byId('library-server-page-link').hidden=true;\n byId('library-server-page-link').setAttribute('data-local-unavailable','true');")
                    text=patch(text,"on(meter,'click',()=>importer.open(meter));","on(meter,'click',()=>importer.open(meter,undefined,{view:'storage'}));")
                    text=patch(text,'async function download(ids,book){','app.standaloneImportFiles=(files,trigger=add)=>importer.open(trigger,files);\n app.standaloneOpenLocalBackup=trigger=>importer.open(trigger,undefined,{view:\'backup\'});\n app.standaloneOpenStorage=trigger=>importer.open(trigger,undefined,{view:\'storage\'});\n async function download(ids,book){')
                if name=='scripts/rebuild/features/library-navigation-context.mjs':
                    # No server return routes even with crafted server-library query or referrer.
                    start=text.index('  if(globalThis.navigator?.onLine===false)return localLibraryUrl;',text.index('export function buildLocalReaderLibraryUrl'))
                    end=text.index('\n}',start)
                    text=text[:start]+'  return localLibraryUrl;'+text[end:]
                if name=='scripts/rebuild/local/illustrated-preset-sync.mjs':
                    text=patch(text,'if(online&&fetcher){','if(!globalThis.__MUNLOOM_STANDALONE__ && online&&fetcher){')
                if name=='scripts/rebuild/local/library-shell-entry.mjs':
                    text=patch(text,'await installLocalLibraryTools(app);','await installLocalLibraryTools(app);\n  await import("../../../standalone-library.mjs").then(m=>m.installStandaloneLibrary(app));')
                data=scoped(text).encode()
            write(name,data)
        csp="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data: blob:; connect-src 'self' blob:; frame-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'"
        for name in ('local-library.html','local-reader.html'):
            text=(PUBLIC/name).read_text()
            text=patch_regex(text,r'<script[^>]+src="/service-worker-register\.js[^"\n]*"[^>]*></script>',f'<script src="{base}standalone-bootstrap.js"></script>')
            text=patch_regex(text,r'<script[^>]+src="[^"\n]*reader-entry-guard\.js[^"\n]*"[^>]*></script>','')
            text=scoped(text)
            page_csp=csp.replace("connect-src 'self' blob:;","connect-src 'self' blob: https:;") if name=='local-library.html' else csp
            stylesheet=f'<link rel="stylesheet" href="{base}standalone.css">'
            text=patch(text,'<head>',f'<head>\n<meta http-equiv="Content-Security-Policy" content="{page_csp}">'+('\n'+stylesheet if name!='local-library.html' else ''))
            if name=='local-library.html':
                # Shared library CSS establishes the base; standalone shelf
                # projections must cascade after it. Preserve reader order.
                text=patch(text,'</head>',stylesheet+'\n</head>')
            # No server build revision marker; standalone's separate integrity manifest is authoritative.
            text=re.sub(r'\s*<meta name="txt-reader-entry-revision"[^>]+>','',text)
            write(name,text)
        write('index.html',f'<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="{csp}"><title>Munloom Standalone</title><link rel="icon" href="{base}icon/favicon-32x32.png"><link rel="manifest" href="{base}manifest.json"><script defer src="{base}standalone-start.js"></script></head><body><a href="{base}local-library.html">Munloom Standalone</a></body></html>')
        write('microsoft-oauth-return.html',f'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="{csp}"><title>Munloom authorization return</title><script type="module" src="{base}microsoft-oauth-return.mjs"></script></head><body><p id="oauth-status">Returning to Munloom…</p></body></html>')
        write('dropbox-oauth-return.html',f'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="{csp}"><title>Munloom authorization return</title><script type="module" src="{base}dropbox-oauth-return.mjs"></script></head><body><p id="oauth-status">Returning to Munloom…</p></body></html>')
        # Only this explicit OAuth window permits Google's hosted identity SDK.
        google_csp=csp.replace("script-src 'self';","script-src 'self' https://accounts.google.com/gsi/client https://apis.google.com https://www.gstatic.com;").replace("connect-src 'self' blob:;","connect-src 'self' https://accounts.google.com/gsi/ https://apis.google.com https://www.googleapis.com https://docs.google.com;").replace("frame-src 'self';","frame-src 'self' https://accounts.google.com/gsi/ https://docs.google.com https://drive.google.com https://apis.google.com;").replace("style-src 'self' 'unsafe-inline';","style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style;")
        write('google-oauth.html',f'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="referrer" content="strict-origin-when-cross-origin"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="{google_csp}"><title>Munloom Google authorization</title><script type="module" src="{base}google-oauth-page.mjs"></script></head><body><main><h1>Connect Google Drive</h1><p>Google Identity Services is loaded from Google. Select up to 16 files in Google Picker. Munloom only reads selected files; the per-file Google permission also permits changes, which Munloom does not use. No client secret or refresh token is requested.</p><p id="oauth-status" role="status">Loading Google authorization…</p><button id="oauth-connect" type="button" disabled>Connect Google account</button><button id="oauth-cancel" type="button">Cancel</button></main></body></html>')
        # Independent recovery entry: older workers do not know these new URLs.
        write('repair-static.html',f'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="{csp}"><title>Munloom static repair</title><script defer src="{base}repair-static.js"></script></head><body><main><h1>Repair Munloom / 프로그램 복구</h1><p>Save your reading position and close other Munloom tabs first. This removes only the service worker registration, not books or reading data.</p><p>독서 위치를 저장하고 다른 Munloom 탭과 PWA를 종료하세요. 프로그램 등록만 해제하며 소설과 독서 기록은 삭제하지 않습니다.</p><button id="repair-static" type="button">Repair / 복구</button><p id="repair-status" role="status"></p><p>After repair, close this tab and reopen Munloom online. / 복구 후 이 탭을 닫고 온라인 상태에서 다시 접속하세요.</p><a href="{base}local-library.html">Munloom</a></main></body></html>')
        write('repair-static.js',render_template((HERE/'repair-static.js').read_text(),{'__BASE_JSON__':json.dumps(base)}))
        write('standalone-start.js',f'location.replace({json.dumps(base+"local-library.html")});\n')
        manifest=json.loads((PUBLIC/'manifest.json').read_text());manifest.update(id=base,start_url=base+'local-library.html',scope=base,name='Munloom Standalone',short_name='Munloom',description='Local-first offline reader')
        for i in manifest['icons']:i['src']=base+i['src'].lstrip('/')
        for shortcut in manifest['shortcuts']:
            shortcut['url']=base+'local-library.html'
            for i in shortcut['icons']:i['src']=base+i['src'].lstrip('/')
        google_id=os.environ.get('MUNLOOM_GOOGLE_CLIENT_ID','').strip(); microsoft_id=os.environ.get('MUNLOOM_MICROSOFT_CLIENT_ID','').strip()
        if google_id and not re.fullmatch(r'[0-9]+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com',google_id): raise ValueError('Invalid deployment Google OAuth client ID')
        if microsoft_id and not re.fullmatch(r'[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}',microsoft_id): raise ValueError('Invalid deployment Microsoft SPA client ID')
        dropbox_id=os.environ.get('MUNLOOM_DROPBOX_APP_KEY','').strip()
        if dropbox_id and not re.fullmatch(r'[A-Za-z0-9_-]{8,128}',dropbox_id): raise ValueError('Invalid Dropbox app key')
        google_key=os.environ.get('MUNLOOM_GOOGLE_API_KEY','').strip(); google_project=os.environ.get('MUNLOOM_GOOGLE_PROJECT_NUMBER','').strip()
        if google_key and not re.fullmatch(r'[A-Za-z0-9_-]{20,128}',google_key): raise ValueError('Invalid Google Picker API key')
        if google_project and not re.fullmatch(r'[0-9]{1,24}',google_project): raise ValueError('Invalid Google Cloud project number')
        write('oauth-config.mjs',render_template((HERE/'oauth-config.mjs').read_text(),{'__GOOGLE_API_KEY__':json.dumps(google_key),'__GOOGLE_PROJECT_NUMBER__':json.dumps(google_project),'__GOOGLE_ID__':json.dumps(google_id),'__MICROSOFT_ID__':json.dumps(microsoft_id),'__DROPBOX_ID__':json.dumps(dropbox_id)}))
        write('manifest.json',json.dumps(manifest,ensure_ascii=False,indent=2))
        for name in ('standalone-library.mjs','shelf-origin.mjs','shelf-entry.mjs','folder-browser.mjs','source-store.mjs','idb-lifetime.mjs','recovery-message.mjs','source-ui.mjs','remote-backup.mjs','remote-split.mjs','split-checkpoint.mjs','remote-options.mjs','remote-crypto.mjs','s3-storage.mjs','cloud-storage.mjs','cloud-request-policy.mjs','cloud-upload.mjs','cloud-upload-journal.mjs','cloud-split.mjs','cloud-ui.mjs','remote-library.mjs','remote-library-ui.mjs','remote-profiles.mjs','remote-device.mjs','cloud-library.mjs','cloud-changes.mjs','remote-traversal.mjs','remote-range.mjs','range-text.mjs','text-cache.mjs','portable-backup.mjs','portable-sync.mjs','unified-search.mjs','unified-bulk.mjs','unified-filters.mjs','unified-window.mjs','unified-navigation.mjs','smart-shelf-state.mjs','external-metadata.mjs','external-metadata-ui.mjs','external-metadata-transfer.mjs','external-metadata-tools.mjs','unified-card.mjs','unified-actions.mjs','split-backup.mjs','reading-sync.mjs','reading-state-file.mjs','profile-state-file.mjs','remote-search.mjs','remote-index.mjs','microsoft-oauth.mjs','microsoft-oauth-return.mjs','dropbox-oauth.mjs','dropbox-oauth-return.mjs','dropbox-library.mjs','box-library.mjs','box-snapshot.mjs','dropbox-protocol.mjs','dropbox-snapshot.mjs','google-oauth.mjs','google-oauth-page.mjs','text-checkpoint.mjs','direct-resume.mjs','preview-resume.mjs','provisional-reader.mjs','provisional-session.mjs','provisional-refresh.mjs','provisional-engine-ui.mjs','provisional-layout.mjs','provisional-input.mjs','reader-page-input.mjs','shelf-tools.mjs','backup-jobs.mjs','labels.mjs','standalone.css'):write(name,(HERE/name).read_bytes())
        for name in ('LICENSE.md','NOTICE.md','THIRD-PARTY-NOTICES.md'):write(name,(ROOT/name).read_bytes())
        for p in sorted((ROOT/'third-party').rglob('*')):
            if p.is_file() and not p.is_symlink():write('third-party/'+p.relative_to(ROOT/'third-party').as_posix(),p.read_bytes())
        write('.nojekyll','')
        paths=sorted(p.relative_to(dest).as_posix() for p in dest.rglob('*') if p.is_file())
        bootstrap=render_template((HERE/'bootstrap.js').read_text(),{'__BASE_JSON__':json.dumps(base),'__FILES_JSON__':json.dumps(paths+['standalone-bootstrap.js','sw.js','standalone-assets.json'])})
        write('standalone-bootstrap.js',bootstrap)
        files={p.relative_to(dest).as_posix():sha(p.read_bytes()) for p in sorted(dest.rglob('*')) if p.is_file() and (p.relative_to(dest).as_posix().startswith(('scripts/','styles/','fragments/','icon/')) or p.parent==dest and p.suffix in ('.js','.mjs','.html','.css','.json'))}
        revision=sha(json.dumps(files,sort_keys=True,separators=(',',':')).encode()+(HERE/'worker.js').read_bytes())[:24]
        write('standalone-assets.json',json.dumps({'schema':1,'base':base,'revision':revision,'files':files},indent=2))
        worker=render_template((HERE/'worker.js').read_text(),{'__BASE_JSON__':json.dumps(base),'__REVISION_JSON__':json.dumps(revision),'__FILES_JSON__':json.dumps(files)})
        write('sw.js',worker)
        dest.rename(output)
    print(json.dumps({'target':'standalone','base':base,'revision':revision,'assets':len(files),'standaloneLanguageKeys':len(english_overlay),'standaloneLanguageCoverage':language_coverage,'bytes':sum(p.stat().st_size for p in output.rglob('*') if p.is_file()),'output':str(output)}))

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--base',default='/');parser.add_argument('--output',required=True,type=Path);args=parser.parse_args();build(args.output,args.base)
