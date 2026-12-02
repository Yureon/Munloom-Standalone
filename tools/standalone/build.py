#!/usr/bin/env python3
"""Independent static target; never modifies public/ or the server build receipt."""
import argparse, hashlib, json, re, shutil, tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
PUBLIC=ROOT/'public'
HERE=Path(__file__).resolve().parent

def sha(b): return hashlib.sha256(b).hexdigest()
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
        def patch(text,old,new):
            if text.count(old)!=1: raise ValueError('source adapter drift: '+old[:120])
            return text.replace(old,new,1)
        def scoped(text):
            text=re.sub(r'/local-assets/[0-9a-f]{12}/', '/',text)
            # Only literal static application paths; leave /api/ routes used by the local API intact.
            return re.sub(r'(?<![A-Za-z0-9_./-])/(?:scripts/|styles/|fragments/|icon/|(?:local-library|local-reader|library|site|mobile|login|metadata|offline)\.html\b|manifest\.json\b)',lambda m:base+m[0][1:],text)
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
                    text=patch(text,'const active=()=>!disposed && pageActive',"const active=()=>!doc.querySelector?.('.standalone-temporary[open]') && !disposed && pageActive")
                if name=='scripts/rebuild/local/library-backup.mjs':
                    text=patch(text,'async function joinVolumes(', 'export async function joinVolumes(')
                    text=patch(text,'restoreLocalLibraryBackup(file,{signal,mergeReadingData=false,onProgress}={})','restoreLocalLibraryBackup(file,{signal,mergeReadingData=false,onProgress,directIds=[],preserveExisting=false,readingLedger=null}={})')
                    text=patch(text,'{signal,mergeReadingData,currentProgress,stage}),signal,stage)', '{signal,mergeReadingData,currentProgress,stage,directIds,preserveExisting,readingLedger}),signal,stage)')
                if name=='scripts/rebuild/local/library-store.mjs':
                    text="import {reconcileReading,selectReadingProgress} from '../../../reading-sync.mjs';\nimport {mergeProgressByFreshness} from '../features/sync/progress-freshness-merge.mjs';\n"+text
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
  const directBoot=isLocalLibrary&&profile!=='library'&&['temporary','linked','opfs'].includes(directMode);
  const initialDirectResume=directBoot?await import('../../direct-resume.mjs').then(m=>m.captureDirectResume(directUrl.searchParams.get('novelId'))):null;
  const state = createState({ profile });
  if(directBoot){state.standaloneDirectBootPending=true;state.standaloneInitialResume=initialDirectResume;}""")
                    text=patch(text,"        await openReaderTarget(app, target);\n      } catch (error) {", """        await openReaderTarget(app, target);
      } catch (error) {
        if(directBoot)state.standaloneReaderOpenError={name:String(error?.name||'Error').slice(0,80),message:String(error?.message||error).slice(0,300)};""")
                    text=patch(text,"    } else await restoreLastRead(app);", """    } else await restoreLastRead(app);
    if(directBoot){state.standaloneDirectBootPending=false;delete state.standaloneInitialResume;}""")
                    text=patch(text,"const snap = await import('./features/library-model.mjs').then(module => module.findProgressSnapshotForNovel(app.state, novel));", """let snap = await import('./features/library-model.mjs').then(module => module.findProgressSnapshotForNovel(app.state, novel));
  const direct=app.isLocalLibrary && !explicit && new URL(location.href).searchParams.has('standaloneSource');
  const directModule=direct?await import('../../direct-resume.mjs'):null;
  if(directModule){
    const hydratedBlock=snap?.globalBlockIndex??null;
    snap=await directModule.readDirectResume(novel,snap,undefined,app.state.standaloneInitialResume);
    app.state.standaloneResumeEvidence={initialBlock:app.state.standaloneInitialResume?.globalBlockIndex??null,hydratedBlock,selectedBlock:snap?.globalBlockIndex??null};
    if(snap?.novelId===novel.id)app.state.progress.byNovel[novel.id]=snap;
  }""")
                    text=patch(text,'const openOptions = {...openOptionsFromSnapshot({ episodeId }, snap),...(explicit || {})};',"""let openOptions = {...openOptionsFromSnapshot({ episodeId }, snap),...(explicit || {})};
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
                    text=patch(text,'  warmInternalChapters(app,openCurrent,()=>applyInternalChapterView(app,openCurrent));',"  if(opts.source!=='standalone-direct-resume'||!chapterOpen.index)warmInternalChapters(app,openCurrent,()=>applyInternalChapterView(app,openCurrent));")
                    text=patch(text,'persistProgress: () => saveProgress(app, { immediate:true }),','persistProgress: () => saveProgress(app, { immediate:true }),\n    flushStandaloneProgress: () => { saveProgressDebounced.cancel?.(); return saveProgress(app,{immediate:true,standaloneClose:true}); },')
                if name=='scripts/rebuild/features/reader/progress.mjs':
                    text=patch(text,'export async function saveProgress(app, options = {}) {',"""export async function saveProgress(app, options = {}) {
  if(app.state.standaloneDirectBootPending)return {synced:false,reason:'standalone-direct-restore-pending'};""")
                    text=patch(text,'if (!options.conflictBase && pending?.scope','if (!options.standaloneClose && !options.conflictBase && pending?.scope')
                    text=patch(text,'if (!options.conflictBase && successful?.scope','if (!options.standaloneClose && !options.conflictBase && successful?.scope')
                    text=patch(text,'return syncProgressState(app, { ...options, snapshot:snap, signature });',"""if(app.isLocalLibrary){
    const url=new URL(location.href),mode=url.searchParams.get('standaloneSource');
    const direct=mode==='linked'||mode==='opfs'||(mode==='temporary'&&(url.searchParams.get('rememberPosition')==='1'||options.standaloneClose));
    if(direct){
      try{
        const {persistDirectProgress}=await import('../../../../direct-resume.mjs');
        await persistDirectProgress(snap);
        if(options.standaloneClose){await persistence.persistencePromise;return {synced:true,localOnly:true,saved:true,snapshot:snap};}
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
                if name=='scripts/rebuild/local/reader-api.mjs':
                    text=patch(text,"if(url.pathname.startsWith('/api/user-state/progress/')&&method==='GET')return{shared:{progress:{}},sharedVersion:0};", """if(url.pathname.startsWith('/api/user-state/progress/')&&method==='GET'){
   const id=decodeURIComponent(url.pathname.slice('/api/user-state/progress/'.length));if(!/^local-[a-f0-9]{64}$/.test(id))return {shared:{progress:{}},sharedVersion:0};
   const {selectReadingProgress}=await import('../../../reading-sync.mjs'),value=await loadLocalState('reader-state')||{};
   return {shared:{progress:selectReadingProgress(value.shared?.progress||{},[id])},sharedVersion:value.sharedVersion||0};
  }""")
                    text=patch(text,'const {book,manifest,text}=await this.book(id,signal);','const {book,manifest,text,readTextRange}=await this.book(id,signal);')
                    text=patch(text,'const part=text!==undefined?text.slice(start,end):await readLocalRange(id,start,end,book);','const part=readTextRange?readTextRange(start,end):text!==undefined?text.slice(start,end):await readLocalRange(id,start,end,book);')
                    text=patch(text,'const {book,text,manifest,comic}=await this.book(match[1],options.signal);','const {book,text,manifest,comic,readTextRange}=await this.book(match[1],options.signal);')
                    text=patch(text,'const content=chunk?(text!==undefined?',"const content=readTextRange?readTextRange(chunk?.charStart||0,chunk?.charEnd??book.chars):chunk?(text!==undefined?")
                    text=patch(text,'readIllustration(id,index,revision){return readLocalIllustration(id,index,revision);}', '''async readIllustration(id,index,revision){
  if(this.standaloneDirect){const snapshot=await this.standaloneDirect;this.assertActive();if(snapshot.book.id!==id||localIllustrationRevision(snapshot.book)!==revision)throw failure('Direct illustration mismatch');return snapshot.assetSource?.read(index)||null;}
  return readLocalIllustration(id,index,revision);
 }''')
                    text=patch(text,'dispose(){this.disposed=true;', 'dispose(){this.standaloneDirect=null;this.disposed=true;')
                    text=patch(text,'async book(id,signal){',"""async book(id,signal){
  const direct=new URL(location.href).searchParams.get('standaloneSource');
  if(direct && location.pathname.endsWith('/local-reader.html')){
   this.assertActive(signal);
   if(!this.standaloneDirect)this.standaloneDirect=import('../../../source-store.mjs').then(m=>m.readerSource(id));
   const snapshot=await this.standaloneDirect;this.assertActive(signal);
   if(snapshot.book.id!==id)throw failure('Direct source mismatch');return snapshot;
  }""")
                if name=='scripts/rebuild/local/read-data-cleanup.mjs':
                    text="import {registeredRemoteIds} from '../../../remote-profiles.mjs';\nimport {listSources} from '../../../source-store.mjs';\n"+text
                    text=patch(text,"const bookIds=(await listLocalBookIds()).sort(),ids=new Set(bookIds),catalogRevision=await digest(bookIds.join(','));", """const bookIds=(await listLocalBookIds()).sort();
 const sourceIds=async()=>[...new Set([...registeredRemoteIds(),...(await listSources()).filter(r=>r.kind==='linked'||r.kind==='opfs').map(r=>'local-'+r.token)])].sort();
 const direct=await sourceIds(),ids=new Set([...bookIds,...direct]),catalogRevision=await digest(JSON.stringify([bookIds,direct]));""")
                    text=patch(text,"const fingerprint=JSON.stringify(saved.shared||{});applyReadDataCleanup(data,plan);", """if(JSON.stringify(direct)!==JSON.stringify(await sourceIds()))throw error();
 const fingerprint=JSON.stringify(saved.shared||{});applyReadDataCleanup(data,plan);""")
                    text=patch(text,"if(JSON.stringify(current.shared||{})!==fingerprint", "if(registeredRemoteIds().some(id=>!ids.has(id))||JSON.stringify(current.shared||{})!==fingerprint")
                if name=='scripts/rebuild/local/library-tools.mjs':
                    text=patch(text,"byId('library-server-page-link').hidden=false;","byId('library-server-page-link').hidden=true;\n byId('library-server-page-link').setAttribute('data-local-unavailable','true');")
                    text=patch(text,'async function download(ids,book){','app.standaloneImportFiles=(files)=>importer.open(add,files);\n async function download(ids,book){')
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
            text=re.sub(r'<script[^>]+src="/service-worker-register\.js[^"\n]*"[^>]*></script>',f'<script src="{base}standalone-bootstrap.js"></script>',text,count=1)
            text=re.sub(r'<script[^>]+src="[^"\n]*reader-entry-guard\.js[^"\n]*"[^>]*></script>','',text)
            text=scoped(text)
            page_csp=csp.replace("connect-src 'self' blob:;","connect-src 'self' blob: https:;") if name=='local-library.html' else csp
            text=text.replace('<head>',f'<head>\n<meta http-equiv="Content-Security-Policy" content="{page_csp}">\n<link rel="stylesheet" href="{base}standalone.css">',1)
            # No server build revision marker; standalone's separate integrity manifest is authoritative.
            text=re.sub(r'\s*<meta name="txt-reader-entry-revision"[^>]+>','',text)
            write(name,text)
        write('index.html',f'<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="{csp}"><title>Munloom Standalone</title><link rel="icon" href="{base}icon/favicon-32x32.png"><link rel="manifest" href="{base}manifest.json"><script defer src="{base}standalone-start.js"></script></head><body><a href="{base}local-library.html">Munloom Standalone</a></body></html>')
        write('microsoft-oauth-return.html',f'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="{csp}"><title>Munloom authorization return</title><script type="module" src="{base}microsoft-oauth-return.mjs"></script></head><body><p id="oauth-status">Returning to Munloom…</p></body></html>')
        write('standalone-start.js',f'location.replace({json.dumps(base+"local-library.html")});\n')
        manifest=json.loads((PUBLIC/'manifest.json').read_text());manifest.update(id=base,start_url=base+'local-library.html',scope=base,name='Munloom Standalone',short_name='Munloom',description='Local-first offline reader')
        for i in manifest['icons']:i['src']=base+i['src'].lstrip('/')
        for shortcut in manifest['shortcuts']:
            shortcut['url']=base+'local-library.html'
            for i in shortcut['icons']:i['src']=base+i['src'].lstrip('/')
        write('manifest.json',json.dumps(manifest,ensure_ascii=False,indent=2))
        for name in ('standalone-library.mjs','folder-browser.mjs','source-store.mjs','source-ui.mjs','remote-backup.mjs','remote-options.mjs','remote-crypto.mjs','s3-storage.mjs','cloud-storage.mjs','cloud-ui.mjs','remote-library.mjs','remote-library-ui.mjs','remote-profiles.mjs','cloud-library.mjs','remote-range.mjs','range-text.mjs','text-cache.mjs','portable-backup.mjs','portable-sync.mjs','unified-search.mjs','split-backup.mjs','reading-sync.mjs','reading-state-file.mjs','profile-state-file.mjs','remote-search.mjs','remote-index.mjs','microsoft-oauth.mjs','microsoft-oauth-return.mjs','text-checkpoint.mjs','direct-resume.mjs','shelf-tools.mjs','labels.mjs','standalone.css'):write(name,(HERE/name).read_bytes())
        for name in ('LICENSE.md','NOTICE.md','THIRD-PARTY-NOTICES.md'):write(name,(ROOT/name).read_bytes())
        for p in sorted((ROOT/'third-party').rglob('*')):
            if p.is_file() and not p.is_symlink():write('third-party/'+p.relative_to(ROOT/'third-party').as_posix(),p.read_bytes())
        write('.nojekyll','')
        paths=sorted(p.relative_to(dest).as_posix() for p in dest.rglob('*') if p.is_file())
        bootstrap=(HERE/'bootstrap.js').read_text().replace('__BASE_JSON__',json.dumps(base)).replace('__FILES_JSON__',json.dumps(paths+['standalone-bootstrap.js','sw.js','standalone-assets.json']))
        write('standalone-bootstrap.js',bootstrap)
        files={p.relative_to(dest).as_posix():sha(p.read_bytes()) for p in sorted(dest.rglob('*')) if p.is_file() and (p.relative_to(dest).as_posix().startswith(('scripts/','styles/','fragments/','icon/')) or p.parent==dest and p.suffix in ('.js','.mjs','.html','.css','.json'))}
        revision=sha(json.dumps(files,sort_keys=True,separators=(',',':')).encode()+(HERE/'worker.js').read_bytes())[:24]
        write('standalone-assets.json',json.dumps({'schema':1,'base':base,'revision':revision,'files':files},indent=2))
        worker=(HERE/'worker.js').read_text().replace('__BASE_JSON__',json.dumps(base)).replace('__REVISION_JSON__',json.dumps(revision)).replace('__FILES_JSON__',json.dumps(files))
        write('sw.js',worker)
        dest.rename(output)
    print(json.dumps({'target':'standalone','base':base,'revision':revision,'assets':len(files),'bytes':sum(p.stat().st_size for p in output.rglob('*') if p.is_file()),'output':str(output)}))

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--base',default='/');parser.add_argument('--output',required=True,type=Path);args=parser.parse_args();build(args.output,args.base)
