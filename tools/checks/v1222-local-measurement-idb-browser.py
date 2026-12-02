#!/usr/bin/env python3
"""Real browser IndexedDB on an ephemeral loopback HTTP origin.
No application server, service worker or authenticated app boot.
"""
import json, os, shutil, sys, threading, re, faulthandler, tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, unquote
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else Path(__file__).resolve().parents[2]
public=root/'public'; observe='--observe' in sys.argv
# Progress must remain visible even if page.evaluate never settles.
def progress(phase):
    print(json.dumps({'qaPhase':phase}),flush=True)
faulthandler.dump_traceback_later(90,repeat=True)
with tempfile.TemporaryDirectory(prefix="txt-reader-idb-qa-") as profile_dir, sync_playwright() as p:
    engine=os.environ.get('TXT_READER_QA_BROWSER','chromium');assert engine in ('chromium','firefox','webkit')
    kwargs={}
    if engine=='chromium':
        kwargs={'args':['--no-sandbox','--disable-dev-shm-usage']}
        if os.environ.get('CHROMIUM_PATH'):kwargs['executable_path']=os.environ['CHROMIUM_PATH']
    profile=os.environ.get('TXT_READER_QA_IDB_PROFILE','ephemeral');assert profile in ('ephemeral','persistent')
    progress('browser-launch-'+profile)
    if profile=='persistent':
        b=getattr(p,engine).launch_persistent_context(profile_dir,viewport={'width':820,'height':1100},**kwargs)
        page=b.pages[0] if b.pages else b.new_page()
    else:
        b=getattr(p,engine).launch(**kwargs)
        page=b.new_page(viewport={'width':820,'height':1100})
    progress('browser-launched-'+profile)
    api_calls=[]; unexpected=[]
    page.on('console',lambda msg: print(msg.text,flush=True) if msg.text.startswith('TXT_READER_QA_PHASE ') else None)
    class FixtureHandler(BaseHTTPRequestHandler):
        def log_message(self,*args): pass
        def do_GET(self):
            u=urlsplit(self.path)
            if u.path=='/': body=b'<html><head><link rel="icon" href="data:,"></head><body></body></html>'; typ='text/html'
            elif u.path=='/favicon.ico': self.send_response(204); self.end_headers(); return
            elif u.path.startswith('/api/'): api_calls.append(u.path); self.send_error(403); return
            else:
                f=(public/unquote(u.path).lstrip('/')).resolve()
                if public not in f.parents or not f.is_file(): unexpected.append(u.path); self.send_error(404); return
                body=f.read_bytes(); typ='application/javascript' if f.suffix in ('.js','.mjs') else 'text/html'
            self.send_response(200);self.send_header('Content-Type',typ);self.send_header('Content-Length',str(len(body)));self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(body)
    server=ThreadingHTTPServer(('127.0.0.1',0),FixtureHandler)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    origin=f'http://127.0.0.1:{server.server_port}'
    def reject_external(r): unexpected.append(r.request.url);r.abort()
    # No request interception for the actual origin: WebKit must use its
    # normal network/storage path, not synthetic response fulfilment.
    page.route(re.compile(r'^https?://(?!'+re.escape(f'127.0.0.1:{server.server_port}/')+r')'),reject_external)
    progress('fixture-navigation')
    page.goto(origin+'/',timeout=30000)
    progress('fixture-navigation-complete')
    out=page.evaluate('''async ({observe,settings})=>{
      let phase='import-modules';const mark=(name)=>{phase=name;console.log('TXT_READER_QA_PHASE '+name);};try{mark(phase);
      const base='/scripts/rebuild/',store=await import(base+'local/library-store.mjs'), {LocalReaderApi}=await import(base+'local/reader-api.mjs'),prefs=await import(base+'local/device-preferences-bridge.mjs'),scope=await import(base+'features/settings/reader-settings-scope.mjs'),cap=await import(base+'features/settings/local-capabilities.mjs'),quality=await import(base+'features/reader/illustration-quality.mjs');
      mark('prepare-canvas');
      const canvas=document.createElement('canvas'),png=async(w,h)=>{canvas.width=w;canvas.height=h;canvas.getContext('2d').fillRect(0,0,w,h);return new Promise(r=>canvas.toBlob(r,'image/png'))};
      const txt='1화 : 시작\\n\\n'+('검색어 본문. 가나다라\\n\\n'.repeat(1000))+'2화 : 다음\\n\\n'+('뒤쪽 검색어. 끝\\n\\n'.repeat(2000));
      const file=new File([txt],'fixture.txt',{type:'text/plain'}),blob=await png(800,400),placements=[{offset:10,index:0},{offset:30,index:0},{offset:100,index:1}],assets=[blob,await png(400,600)];
      // A separate raw IDB transaction distinguishes engine/origin failures from app logic.
      mark('raw-indexeddb-probe');
      // Keep each raw storage type independent. A successful put is not a committed transaction.
      const rawDeadline=12000;
      const describe=e=>e?`${e.name||'Error'}: ${e.message||String(e)}`:'no error object';
      const bounded=(name,fn)=>new Promise((resolve,reject)=>{
        let done=false, cancel=()=>{};
        const finish=(ok,value)=>{if(done)return;done=true;clearTimeout(timer);ok?resolve(value):reject(value);};
        const timer=setTimeout(()=>{const error=Error(name+' timed out after '+rawDeadline+'ms');error.name='RawIndexedDBTimeout';finish(false,error);try{cancel();}catch{}},rawDeadline);
        try{cancel=fn(v=>finish(true,v),e=>finish(false,e),()=>done)||cancel;}catch(e){finish(false,e);}
      });
      mark('raw-indexeddb-open');
      const rawDb=await bounded('open',(ok,fail,done)=>{const q=indexedDB.open('txt-reader-browser-probe',1);q.onupgradeneeded=()=>q.result.createObjectStore('probe');q.onsuccess=()=>{if(done())q.result.close();else ok(q.result);};q.onerror=()=>fail(q.error);q.onblocked=()=>fail(Error('Raw IndexedDB open blocked'));});
      const runRaw=async(mode,key,value)=>{
        const name='raw-indexeddb-'+(mode==='readwrite'?'write':'read')+'-'+key;
        mark(name);
        return bounded(name,(ok,fail)=>{
          const tx=rawDb.transaction('probe',mode),st=tx.objectStore('probe');let failure,result;
          const q=mode==='readwrite'?st.put(value,key):st.get(key);
          q.onsuccess=()=>{result=q.result;console.log('TXT_READER_QA_PHASE '+name+'-request-success');};
          q.onerror=()=>{failure=q.error;console.log('TXT_READER_QA_PHASE '+name+'-request-error '+describe(failure));};
          tx.onerror=e=>{failure ||= e.target.error;};
          tx.onabort=()=>{console.log('TXT_READER_QA_PHASE '+name+'-abort '+describe(failure||tx.error));fail(failure||tx.error||Error(name+' aborted'));};
          tx.oncomplete=()=>{console.log('TXT_READER_QA_PHASE '+name+'-committed');ok(result);};
          return ()=>tx.abort();
        });
      };
      try{
        await runRaw('readwrite','text','fixture');
        if(await runRaw('readonly','text')!=='fixture')throw Error('Raw IDB text roundtrip mismatch');
        await runRaw('readwrite','bytes',new Uint8Array([1,2,3]).buffer);
        if(String(new Uint8Array(await runRaw('readonly','bytes')))!=='1,2,3')throw Error('Raw IDB ArrayBuffer roundtrip mismatch');
        await runRaw('readwrite','blob',new Blob([new Uint8Array([1,2,3])],{type:'application/octet-stream'}));
        const saved=await runRaw('readonly','blob');
        mark('raw-indexeddb-blob-arraybuffer');
        const bytes=await bounded('blob.arrayBuffer',(ok,fail)=>{saved.arrayBuffer().then(ok,fail);});
        if(String(new Uint8Array(bytes))!=='1,2,3')throw Error('Raw IDB blob roundtrip mismatch');
      }finally{rawDb.close();}
      mark('initial-import');
      const imported=await store.importLocalFile(file,'utf-8',{illustrations:placements,assets,sourceExtension:'epub'}),book=imported.book,id=book.id;
      mark('read-measurement');
      const api=new LocalReaderApi({deviceId:'local-test'}),args={novelId:id,chunk:1};let reads=0;const get=api.readIllustration?.bind(api);if(get)api.readIllustration=(...a)=>{reads++;return get(...a)};
      const scan=await api.content(args,{headers:{'X-Search-Scan':'1'}}),scanUrls=api.imageUrls.size,scanIllustrations=scan.illustrations.length;
      const measured=await api.measurementContent(args);const measurementUrls=api.imageUrls.size;
      if(measurementUrls!==0||!measured.measurementOnly||measured.illustrations.length!==3||measured.illustrations.some(x=>x.src))throw Error('measurement URL/placement contract');
      mark('read-image-content');
      const data=await api.content(args),original=data.illustrations[0];
      if(JSON.stringify(measured.illustrations)!==JSON.stringify(data.illustrations.map(({src,...x})=>x)))throw Error('measurement dimension mismatch');const img=new Image();img.src=original.src;await img.decode();
      const known=original.width===800&&original.height===400,app={state:{current:{novel:book,contentHash:book.contentHash},prefs:{}},els:{}},reserved=quality.estimateSpreadIllustrationHeight(app,original,400,993,36,100);
      mark('read-chapters');
      const last=await api.content({novelId:id,chunk:-1},{headers:{'X-Search-Scan':'1'}}),manifest=await api.blockManifest({novelId:id});
      const ch=await api.chapters({novelId:id}),again=await api.chapters({novelId:id}),rebuild=await api.chapters({novelId:id,rebuild:true});
      mark('bookmark-write');
      const marker={id:'bm-test',novelId:id,chunk:1,charIndex:10,blockIndex:1,note:'local'};await api.putShared({bookmarks:[marker]});
      const api2=new LocalReaderApi({deviceId:'local-test'}),shared=await api2.request('/api/user-state');const bookmarkStored=shared.shared?.bookmarks?.some(x=>x.id===marker.id)===true;
      prefs.publishBridgedDeviceSettings({readerPageCount:2,readerReadingMode:'paged',readerIllustrationWidthPercent:50,imageReaderControls:{readerReadingMode:'scroll',readerPageCount:1},lineHeight:1.8},{accountId:'account-fixture'});const bridge=prefs.readBridgedDeviceSettings();
      const panel=document.createElement('div');panel.innerHTML=settings;document.body.append(panel);panel.dataset.settingsContext='reader';const a={isLocalLibrary:true,api,state:{current:{novel:book},prefs:bridge},els:{settingsPanel:panel}};cap.applyLocalSettingsCapabilities(a);scope.syncReaderSettingsScope(a);const controls={device:panel.querySelector('#open-device-management-advanced-btn').closest('.advanced-management-card').hidden,logout:panel.querySelector('#settings-logout-btn').closest('.settings-bottom-action-card').hidden,preprocess:panel.querySelector('#open-preprocess-editor-btn').closest('.sp-section').hidden,illustrations:!panel.querySelector('#reader-illustrations-toggle')?.closest('.sp-section')?.hidden};
      mark('delete-and-reimport');
      await store.deleteLocalBook(id);const fresh=await store.importLocalFile(file,'utf-8',{illustrations:placements,assets:[await png(320,640),assets[1]],sourceExtension:'epub'});const replaced=await api.content(args);const staleRevisionRejected=typeof store.localIllustrationRevision==='function'?await store.readLocalIllustration(id,0,store.localIllustrationRevision(book)).then(()=>false,e=>e.code==='LOCAL_ILLUSTRATION_CHANGED'):false;
      const sameText=scan.content===data.content&&manifest.totalChars===txt.length&&last.fileCharEnd===txt.length&&last.currentChunk===manifest.totalChunks;
      const result={measurementUrls,scanUrls,scanIllustrations,known,reserved,decoded:[img.naturalWidth,img.naturalHeight],sameText,chunkCount:manifest.totalChunks,chapterCount:ch.chapters.length,chapterCache:ch===again,chapterRebuilt:ch!==rebuild,chapterRebuildEqual:JSON.stringify(ch)===JSON.stringify(rebuild),bookmarkStored,bridge,controls,reimportSameId:fresh.book.id===id,replacementWidth:replaced.illustrations[0].width||0,replacementUrlChanged:replaced.illustrations[0].src!==original.src,staleRevisionRejected,reads};
      mark('dispose-and-revoke');
      api.dispose();api2.dispose();result.disposed=await fetch(original.src).then(()=>false,()=>true);return result;
      }catch(error){const chain=[];for(let e=error;e&&chain.length<6;e=e.cause)chain.push({name:e.name,message:e.message,storageStage:e.storageStage||null});return {failure:{phase,chain}};}
    }''',{'observe':observe,'settings':(public/'fragments/deferred/settings.html').read_text()})
    progress('evaluation-returned')
    print(json.dumps({'fixtureOnly':True,'browser':engine,'profile':profile,'version':json.loads((root/'package.json').read_text())['version'],'apiNetworkRequests':api_calls,'unexpected':unexpected,'result':out},ensure_ascii=False),flush=True)
    progress('browser-cleanup')
    try:
        b.close()
    finally:
        server.shutdown();server.server_close()
    progress('cleanup-complete')
    faulthandler.cancel_dump_traceback_later()
    # Never waive an application failure, a timeout, or an unexpected network request.
    # The only classified limitation is the exact raw Blob write failure observed
    # in the Linux WebKit ephemeral profile. The persistent suite remains mandatory.
    assert not api_calls and not unexpected, (api_calls, unexpected)
    if engine == 'webkit' and profile == 'ephemeral' and not observe and out == {
        'failure': {'phase': 'raw-indexeddb-write-blob', 'chain': [{
            'name': 'UnknownError',
            'message': 'Error preparing Blob/File data to be stored in object store',
            'storageStage': None,
        }]}
    }:
        print(json.dumps({'qualification': 'unsupported', 'reason': 'webkit-ephemeral-raw-blob-write',
                          'browser': engine, 'profile': profile, 'applicationTestExecuted': False}), flush=True)
        sys.exit(78)
    assert 'failure' not in out, out
    assert out['sameText'] and out['chapterCount']==2 and out['bookmarkStored'] and out['bridge']['readerIllustrationWidthPercent']==50 and out['reimportSameId'] and out['disposed']
    if not observe:
        assert out['scanUrls']==out['scanIllustrations']==0 and out['known'] and out['reserved']==224
        assert out['decoded']==[800,400] and out['chapterCache'] and out['chapterRebuilt'] and out['chapterRebuildEqual']
        assert out['controls']['device'] and out['controls']['logout'] and out['controls']['preprocess']
        assert out['replacementWidth']==320 and out['replacementUrlChanged'] and out['staleRevisionRejected']
