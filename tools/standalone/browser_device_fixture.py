"""Stage 85: real browser IndexedDB and UI with controlled read-only DAV."""
import re
from browser_wait import enter_text, wait_condition


def device_fixture(page, base):
    page.evaluate('''async base=>{
      const {createProfileStore}=await import(base+'remote-profiles.mjs'),{createDeviceCredentials}=await import(base+'remote-device.mjs'),{installRemoteLibrary}=await import(base+'remote-library-ui.mjs');
      const store=createProfileStore(),device=createDeviceCredentials(),id='85858585-8585-4585-8585-858585858585',profile=store.save({id,provider:'dav-basic',label:'Stage85 device fixture',endpoint:'https://192.168.0.100:5006/books/',scope:'stage85',prefix:'',region:''});
      await device.forget();const host=document.createElement('div');host.id='stage85-device-fixture';document.body.append(host);
      const state=window.__stage85={host,id,profile,calls:0,fail:false,holdListing:false,finishListing:null,device,store};
      state.start=autoStart=>installRemoteLibrary(host,{}, {device:createDeviceCredentials(),autoStart,createSession:async config=>{
        if(config.endpoint!==profile.endpoint||config.credentials.username!=='reader'||config.credentials.password!=='device-fixture-secret')throw Error('Wrong saved connection');
        state.calls++;return {supportsRange:false,async list(){if(state.holdListing)await new Promise(resolve=>{state.finishListing=resolve;});if(state.fail)throw Error('Remote library HTTP 401');return {path:'/books/',entries:[{name:'Stage85.txt',key:profile.endpoint+'Stage85.txt',folder:false,size:20,readable:true}],trail:[],hasNext:false,canUp:false};},close(){}};
      }});state.start(false);
    }''',base)
    close_name=re.compile(r'^(닫기|Close)$')
    dialog=page.locator('.standalone-remote-library[open]')
    try:
        page.locator('#stage85-device-fixture button').click()
        dialog.locator('[data-remote-profiles]').select_option('85858585-8585-4585-8585-858585858585')
        enter_text(dialog.locator('[data-remote-user]'),'reader')
        enter_text(dialog.locator('[data-remote-secret]'),'device-fixture-secret')
        dialog.locator('[data-remote-device-remember]').check()
        accept=lambda d:d.accept()
        page.on('dialog',accept)
        try:
            dialog.get_by_role('button',name=re.compile(r'^(연결|Connect)$')).click()
            wait_condition(page,'document.querySelector(".standalone-remote-library[open][data-remote-state=browse][data-remote-busy=false]") !== null',timeout=15000)
        finally:
            page.remove_listener('dialog',accept)
        assert page.evaluate('async()=>await window.__stage85.device.peek()')=='85858585-8585-4585-8585-858585858585'
        assert dialog.locator('[data-remote-secret]').input_value()==''
        dialog.get_by_role('button',name=close_name).click();dialog.wait_for(state='detached')
        page.evaluate('()=>{const s=window.__stage85;s.holdListing=true;s.host.replaceChildren();s.start(true);}')
        wait_condition(page,'typeof window.__stage85.finishListing === "function"',timeout=15000)
        # Exercise the state update that can run while the first listing is pending.
        # A session alone must not advertise a ready browse view.
        page.evaluate('''()=>document.querySelector('.standalone-remote-library[open] [data-remote-advanced]').dispatchEvent(new Event('toggle'))''')
        assert dialog.get_attribute('data-remote-state')=='connection'
        assert dialog.get_attribute('data-remote-busy')=='true'
        assert not dialog.locator('.standalone-folder-list').is_visible()
        page.evaluate('()=>{const s=window.__stage85;s.holdListing=false;s.finishListing();s.finishListing=null;}')
        wait_condition(page,'document.querySelector(".standalone-remote-library[open][data-remote-state=browse][data-remote-busy=false]") !== null',timeout=15000)
        assert 'Stage85.txt' in dialog.locator('.standalone-folder-list').inner_text()
        assert page.evaluate('window.__stage85.calls')==2
        page.evaluate('window.__stage85.fail=true')
        dialog.get_by_role('button',name=re.compile(r'^(새로고침|Refresh)$')).click()
        wait_condition(page,'document.querySelector(".standalone-remote-library[open][data-remote-state=connection][data-remote-busy=false]") !== null',timeout=15000)
        assert page.evaluate('async()=>await window.__stage85.device.peek()') is None
        assert '401' in dialog.locator('[data-remote-status]').inner_text()
        return {'realIndexedDB':True,'fixtureTransport':True,'startupAutoConnect':True,'credentialRevokedOn401':True,'listingReadiness':True,'actualNAS':False}
    finally:
        page.evaluate('''async()=>{const s=window.__stage85;if(!s)return;s.finishListing?.();document.querySelector('.standalone-remote-library[open]')?.close();await s.device.forget();s.store.remove(s.id);s.host.remove();delete window.__stage85;}''')


def cloud_recovery_fixture(page, base):
    """Stage 90: actual dialog and transport, injected cloud responses only."""
    page.evaluate('''async base=>{
      const {installRemoteLibrary}=await import(base+'remote-library-ui.mjs'),{createCloudLibrary}=await import(base+'cloud-library.mjs');
      const host=document.createElement('div');host.id='stage90-cloud-fixture';document.body.append(host);
      const state=window.__stage90={host,root:'root-id',deny:false,expired:false,requests:0};
      installRemoteLibrary(host,{}, {autoStart:false,createSession:async config=>{
        const root=state.root;
        const transport=createCloudLibrary(config,async(url,init)=>{
          state.requests++;if(state.deny)return new Response(null,{status:401});
          if(new Headers(init.headers).get('Authorization')!=='Bearer fixture-token')throw Error('Unexpected credential');
          const u=new URL(url);if(u.pathname.endsWith('/root'))return Response.json({id:root,folder:{},parentReference:{driveId:'drive-id'}});
          if(u.pathname.endsWith('/children'))return Response.json({value:u.pathname.includes('/folder-id/')?[{id:'book-id',name:'Recovery.txt',size:4,eTag:'\"v1\"',file:{},parentReference:{id:'folder-id',driveId:'drive-id'}}]:[{id:'folder-id',name:'Books',folder:{},parentReference:{id:root,driveId:'drive-id'}}]});
          throw Error('Unexpected fixture request');
        });return {...transport,authorizationExpired:()=>state.expired||transport.authorizationExpired()};
      }});
    }''',base)
    dialog=page.locator('.standalone-remote-library[open]')
    connect_name=re.compile(r'^(연결|Connect)$')
    accept=lambda d:d.accept()
    page.on('dialog',accept)
    def ready(state):
        wait_condition(page,f'document.querySelector(".standalone-remote-library[open][data-remote-state={state}][data-remote-busy=false]") !== null',timeout=15000)
    def connect():
        advanced=dialog.locator('[data-remote-advanced]')
        if advanced.get_attribute('open') is None:advanced.locator('summary').click()
        enter_text(dialog.locator('[data-remote-secret]'),'fixture-token')
        dialog.get_by_role('button',name=connect_name).click()
    try:
        page.locator('#stage90-cloud-fixture button').click()
        dialog.locator('select:has(option[value="google"])').select_option('onedrive')
        connect();ready('browse')
        folder=dialog.locator('[data-remote-entry=folder] .standalone-remote-file-name')
        assert folder.count()==1 and 'Books' in folder.inner_text()
        folder.click();ready('browse')
        assert 'Recovery.txt' in dialog.locator('.standalone-folder-list').inner_text()
        page.evaluate('window.__stage90.deny=true')
        dialog.get_by_role('button',name=re.compile(r'^(새로고침|Refresh)$')).click();ready('connection')
        assert '401' in dialog.locator('[data-remote-status]').inner_text()
        page.evaluate("()=>{const s=window.__stage90;s.deny=false;s.root='different-root';}")
        connect();ready('connection')
        assert 'different cloud account' in dialog.locator('[data-remote-status]').inner_text()
        page.evaluate("window.__stage90.root='root-id'")
        connect();ready('browse')
        assert 'Recovery.txt' in dialog.locator('.standalone-folder-list').inner_text()
        page.evaluate("()=>{window.__stage90.expired=true;document.dispatchEvent(new Event('visibilitychange'));}")
        ready('connection')
        assert dialog.locator('[data-remote-secret]').input_value()==''
        page.evaluate('window.__stage90.expired=false')
        connect();ready('browse')
        assert 'Recovery.txt' in dialog.locator('.standalone-folder-list').inner_text()
        # Search results have no live folder view; they must not return to the
        # connection form or expose stale file capabilities/batch controls.
        search=dialog.locator('input[type=search]')
        subfolders=dialog.get_by_role('button',name=re.compile(r'^(하위 폴더 검색|Search subfolders)$'))
        enter_text(search,'Recovery');subfolders.click();ready('browse')
        assert 'Recovery.txt' in dialog.locator('.standalone-folder-list').inner_text()
        assert dialog.locator('[data-remote-batch]').is_hidden()
        assert dialog.locator('[data-remote-local-pages]').is_hidden()
        assert dialog.locator('[data-remote-entry-menu]').count()==0
        dialog.get_by_role('button',name=re.compile(r'^(폴더로 이동|Go to folder)$')).click();ready('browse')
        assert dialog.locator('[data-remote-entry-menu]').count()==1
        enter_text(search,'NoMatchingFixtureBook');subfolders.click();ready('browse')
        assert dialog.locator('.standalone-folder-list .standalone-source-row').count()==0
        dialog.get_by_role('button',name=re.compile(r'^(연결 루트|Connection root)$')).click();ready('browse')
        assert dialog.locator('[data-remote-entry=folder] .standalone-remote-file-name').count()==1
        return {'fixtureTransport':True,'auth401Recovery':True,'differentAccountRejected':True,'folderRestored':True,'foregroundExpiry':True,'searchViewRetained':True,'emptySearchRecovery':True,'actualCloud':False}
    finally:
        page.remove_listener('dialog',accept)
        page.evaluate("()=>{document.querySelector('.standalone-remote-library[open]')?.close();window.__stage90?.host.remove();delete window.__stage90;}")
        dialog.wait_for(state='detached',timeout=10000)


def persistent_download_fixture(page, base):
    """Actual OPFS + Web Locks and trusted clicks, with revision-pinned mock DAV."""
    supported=page.evaluate("async base=>(await import(base+'source-store.mjs')).supportsDiskText()",base)
    if not supported:
        return {'supported':False}
    page.evaluate(r'''async base=>{
      const source=await import(base+'source-store.mjs'),{installRemoteLibrary}=await import(base+'remote-library-ui.mjs'),{createRemoteLibrary}=await import(base+'remote-library.mjs');
      const endpoint='https://fixture.invalid/resumable/',name='Stage123-'+crypto.randomUUID()+'.txt',size=source.DOWNLOAD_CHUNK+4096,payload=new Uint8Array(size);payload.fill(97);for(let i=4095;i<size;i+=4096)payload[i]=10;
      const row=(name,size,folder=false)=>`<D:response><D:href>/resumable/${name}</D:href><D:propstat><D:prop><D:resourcetype>${folder?'<D:collection/>':''}</D:resourcetype><D:getcontentlength>${size}</D:getcontentlength><D:getetag>&quot;v1&quot;</D:getetag></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>`;
      const xml=`<D:multistatus xmlns:D="DAV:">${row('',0,true)}${row(name,size)}</D:multistatus>`;
      if(await source.downloadCheckpointStatus())throw Error('Unexpected existing checkpoint');
      const host=document.createElement('div');host.id='stage123-remote-fixture';document.body.append(host);const state=window.__stage123={source,host,name,size,payload,hold:true,requests:[]};
      installRemoteLibrary(host,{}, {createSession:async config=>createRemoteLibrary({...config,origin:location.origin},async (_url,init)=>{
        if(init.method==='PROPFIND')return new Response(xml,{status:207});if(init.headers.get('if-match')!=='"v1"')throw Error('Missing revision check');const range=init.headers.get('range');state.requests.push(range);const [,a,b]=range?/^bytes=(\d+)-(\d+)$/.exec(range).map(Number):[null,0,size-1];const headers={etag:'"v1"','content-length':String(b-a+1),...(range?{'content-range':`bytes ${a}-${b}/${size}`}:{})};
        if(!range&&state.hold)return new Response(new ReadableStream({start(c){c.enqueue(payload.slice(0,source.DOWNLOAD_CHUNK));}}),{status:200,headers});
        return new Response(payload.slice(a,b+1),{status:range?206:200,headers});
      })});
    }''',base)
    dialog=page.locator('.standalone-remote-library[open]')
    accept=lambda d:d.accept()
    page.on('dialog',accept)
    def open_dialog():
        page.locator('#stage123-remote-fixture button').click()
        dialog.wait_for()
    def connect():
        enter_text(dialog.locator('[data-remote-endpoint]'),'https://fixture.invalid/resumable/')
        enter_text(dialog.locator('[data-remote-user]'),'reader')
        enter_text(dialog.locator('[data-remote-secret]'),'fixture-only-password')
        dialog.get_by_role('button',name=re.compile(r'^(연결|Connect)$')).click()
        wait_condition(page,'document.querySelector(".standalone-remote-library[open][data-remote-state=browse][data-remote-busy=false]")!==null',timeout=20000)
    def start():
        dialog.locator('[data-remote-entry-menu]').click()
        dialog.locator('[data-unified-action=disk-resume]').click()
    def close():
        dialog.get_by_role('button',name=re.compile(r'^(닫기|Close)$')).click()
        dialog.wait_for(state='detached')
    try:
        open_dialog();connect();start()
        # Detect an early failure rather than waiting until timeout and losing
        # the connection status when the finally block closes the dialog.
        try:
            wait_condition(page,'document.querySelector("[data-remote-transfer-progress]")?.value===4194304 || document.querySelector(".standalone-remote-library[open][data-remote-busy=false]")!==null',timeout=30000)
            assert dialog.locator('[data-remote-transfer-progress]').evaluate('p=>!p.hidden && p.value===4194304')
        except (AssertionError, TimeoutError) as exc:
            raise AssertionError('Persistent download did not commit first chunk: '+dialog.locator('[data-remote-status]').inner_text()) from exc
        dialog.locator('[data-remote-download-pause]').click()
        checkpoint=dialog.locator('[data-remote-download-checkpoint]')
        checkpoint.wait_for(timeout=30000)
        assert '4.0 /' in checkpoint.inner_text()
        assert page.evaluate('async()=>{const s=window.__stage123;return (await s.source.downloadCheckpointStatus()).bytes===4194304}')
        close();open_dialog();checkpoint.wait_for(timeout=15000)
        page.evaluate('window.__stage123.hold=false')
        connect();start()
        wait_condition(page,'document.querySelector(".standalone-remote-library[open][data-remote-state=browse][data-remote-busy=false]")!==null',timeout=90000)
        result=page.evaluate('''async()=>{const s=window.__stage123,record=(await s.source.listSources()).find(r=>r.kind==='opfs'&&r.name===s.name);if(!record)throw Error('Resumed source not committed');if(await s.source.hashBlob(await s.source.sourceFile(record))!==await s.source.hashBlob(new Blob([s.payload])))throw Error('Resumed source bytes changed');if(await s.source.downloadCheckpointStatus())throw Error('Checkpoint not removed');const expected=['bytes=0-0',null,'bytes=0-0',`bytes=4194304-${s.size-1}`];if(JSON.stringify(s.requests)!==JSON.stringify(expected))throw Error('Wrong resume requests: '+JSON.stringify(s.requests));await s.source.removeSource(record);return {supported:true,pause:true,reopen:true,exactOffset:true,committed:true};}''')
        checkpoint.wait_for(state='hidden',timeout=15000)
        close();return result
    finally:
        page.remove_listener('dialog',accept)
        if dialog.count():
            dialog.get_by_role('button',name=re.compile(r'^(닫기|Close)$')).click()
            dialog.wait_for(state='detached')
        page.evaluate('''async()=>{const s=window.__stage123;if(!s)return;for(const r of await s.source.listSources())if(r.kind==='opfs'&&r.name===s.name)await s.source.removeSource(r);await s.source.discardDownloadCheckpoint().catch(()=>{});s.host.remove();delete window.__stage123;}''')
