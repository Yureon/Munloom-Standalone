#!/usr/bin/env python3
"""Real browser qualification against only a static HTTP server, never Express."""
import argparse, json, pathlib, tempfile, threading, io, zipfile, struct, zlib, re, socket
from functools import partial
from browser_wait import wait_condition
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright

class Handler(SimpleHTTPRequestHandler):
    extensions_map={**SimpleHTTPRequestHandler.extensions_map,'.mjs':'text/javascript','.js':'text/javascript'}
    def log_message(self,*args):pass
    def end_headers(self):
        # Do not let the HTTP cache mask a missing service-worker asset.
        self.send_header("Cache-Control", "no-store")
        super().end_headers()
    def do_GET(self):
        self.server.fixture_gets.append(self.path.split('?',1)[0])
        super().do_GET()

parser=argparse.ArgumentParser();parser.add_argument('site',type=pathlib.Path);parser.add_argument('--browser',default='chromium',choices=['chromium','webkit','firefox']);parser.add_argument('--executable');parser.add_argument('--evidence-dir',type=pathlib.Path);args=parser.parse_args()
site=args.site.resolve();manifest=json.loads((site/'standalone-assets.json').read_text());base=manifest['base']
with tempfile.TemporaryDirectory(prefix='munloom-standalone-browser-') as temp:
    root=pathlib.Path(temp)/'www';root.mkdir()
    if base=='/': webroot=site
    else:
        dest=root/base.strip('/');dest.parent.mkdir(parents=True,exist_ok=True);dest.symlink_to(site,target_is_directory=True);webroot=root
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(webroot)));server.fixture_gets=[];threading.Thread(target=server.serve_forever,daemon=True).start()
    url=f'http://127.0.0.1:{server.server_port}{base}';errors=[];requests=[];bad_responses=[];reader_evidence={}
    with sync_playwright() as p:
        options={'headless':True,'locale':'ko-KR','viewport':{'width':820,'height':1180}}
        if args.executable:options['executable_path']=args.executable
        context=getattr(p,args.browser).launch_persistent_context(str(pathlib.Path(temp)/'profile'),**options)
        try:
            context.on('request',lambda r:requests.append((r.method,r.url)))
            page=context.pages[0] if context.pages else context.new_page();page.on('pageerror',lambda e:errors.append(str(e)));page.on('response',lambda r:bad_responses.append((r.status,r.url)) if r.status>=400 else None)
            page.goto(url+'local-library.html',wait_until='domcontentloaded',timeout=45000)
            page.bring_to_front()
            wait_condition(page, 'window.TxtReaderRebuild?.isLocalLibrary && document.documentElement.dataset.appReady === "true"',timeout=45000)
            assert page.locator('#library-server-page-link').is_hidden()
            assert page.evaluate('typeof window.showDirectoryPicker === "function"')==bool(page.locator('[data-standalone-folder]').count())
            wait_condition(page, 'document.documentElement.dataset.localAppReady === "true"',timeout=200000)
            print(json.dumps({'phase':'library-boot-offline-ready','browser':args.browser,'base':base}),flush=True)
            # Deferred backup UI and connected-source pagination against real DOM/IDB.
            assert page.locator('.standalone-quick-actions [data-standalone-temporary]').is_visible()
            backup_group=page.locator('.standalone-backup-group')
            assert backup_group.get_attribute('data-standalone-backup')=='idle'
            assert backup_group.locator('.standalone-source-panel').count()==0
            backup_group.locator(':scope > summary').click()
            wait_condition(page, 'document.querySelector(".standalone-backup-group")?.dataset.standaloneBackup === "ready"',timeout=30000)
            assert backup_group.locator('.standalone-backup-subgroup').count()==3
            assert backup_group.locator('.standalone-source-panel').count()==7
            backup_group.locator(':scope > summary').click();backup_group.locator(':scope > summary').click()
            assert backup_group.locator('.standalone-source-panel').count()==7
            backup_group.locator(':scope > summary').click()
            connected=page.locator('.standalone-source-panel').first
            fixture_tokens=page.evaluate("""async base=>{const m=await import(base+'source-store.mjs'),tokens=[];for(let i=0;i<105;i++){const token=m.newToken();tokens.push(token);await m.saveSource({token,kind:'folder',name:'Shelf fixture '+i,createdAt:i});}return tokens;}""",base)
            try:
                connected.locator('summary').click()
                wait_condition(page, 'document.querySelectorAll(".standalone-source-list .standalone-source-row").length === 50',timeout=20000)
                paging=connected.locator('.standalone-source-paging')
                paging.locator('button').last.click();assert connected.locator('.standalone-source-row').count()==50
                paging.locator('button').last.click();assert connected.locator('.standalone-source-row').count()==5
                assert paging.locator('button').last.is_disabled()
                query=connected.locator('input[type=search]');query.click();query.press_sequentially('Shelf fixture 104')
                wait_condition(page, 'document.querySelectorAll(".standalone-source-list .standalone-source-row").length === 1',timeout=15000)
                assert 'Shelf fixture 104' in connected.locator('.standalone-source-row').first.inner_text()
                connected.locator('summary').click()
                wait_condition(page, 'document.querySelectorAll(".standalone-source-list .standalone-source-row").length === 0',timeout=15000)
                query.evaluate('(el)=>el.value=""')
            finally:
                page.evaluate("""async ({base,tokens})=>{const m=await import(base+'source-store.mjs');for(const token of tokens)await m.forgetSource(token);}""",{'base':base,'tokens':fixture_tokens})
            print(json.dumps({'phase':'stage14-deferred-tools-and-connected-pagination','browser':args.browser}),flush=True)
            # Real IndexedDB transaction and a same-origin OAuth return fixture.
            stage13=page.evaluate("""async base=>{
              const m=await import(base+'remote-index.mjs'),oauth=await import(base+'microsoft-oauth.mjs');
              const profile={id:crypto.randomUUID(),label:'Fixture',scope:'account-A',provider:'dav-basic',endpoint:'https://fixture.invalid/books/'};
              const index={schema:1,identity:m.indexIdentity(profile,location.origin),at:1,truncated:false,pages:1,rows:[{key:profile.endpoint+'Novel.txt',name:'Novel.txt',trail:[],path:profile.endpoint,readable:true,size:10}]};
              const storage=m.createRemoteIndexStore();await storage.put(profile,index);try{const saved=await storage.get(profile);const isolated=await storage.get({...profile,scope:'account-B'});const request=await oauth.createMicrosoftRequest(profile.id);return {hits:m.searchIndex(saved,'novel').total,isolated:isolated===null,redirect:request.redirect,pkce:new URL(request.url).searchParams.get('code_challenge_method')};}finally{await storage.remove(profile);}
            }""",base)
            assert stage13=={'hits':1,'isolated':True,'redirect':url+'microsoft-oauth-return.html','pkce':'S256'},stage13
            page.evaluate("""base=>{
              const button=document.createElement('button');button.id='stage13-oauth-fixture';button.textContent='OAuth return fixture';
              const state='a'.repeat(43);button.onclick=()=>{const popup=window.open(base+'microsoft-oauth-return.html?code=fixture-code&state='+state,'_blank');const handler=e=>{if(e.origin===location.origin&&e.source===popup&&e.data?.state===state&&e.data?.code==='fixture-code'){window.__stage13Return=true;window.removeEventListener('message',handler);}};window.addEventListener('message',handler);};document.body.append(button);
            }""",base)
            with page.expect_popup(timeout=10000) as popup_info:
                page.locator('#stage13-oauth-fixture').click()
            popup=popup_info.value
            wait_condition(page, 'window.__stage13Return === true',timeout=10000)
            assert popup.url.endswith('/microsoft-oauth-return.html'),popup.url
            popup.close();page.locator('#stage13-oauth-fixture').evaluate('(el)=>el.remove()')
            print(json.dumps({'phase':'stage13-idb-index-and-oauth-return','browser':args.browser,'liveOAuth':False}),flush=True)
            # Browser-native WebCrypto and the actual static transport modules.
            crypto_result=page.evaluate("""async base=>{
              const c=await import(base+'remote-crypto.mjs');const original=new Blob(['browser crypto fixture']);
              const passphrase='browser-test-passphrase',maxBytes=1024*1024;
              const encrypted=await c.encryptBackup(original,passphrase,{maxBytes});
              const plain=await c.decryptBackup(encrypted,passphrase,{maxBytes});
              let wrong=false;try{await c.decryptBackup(encrypted,'wrong-browser-password',{maxBytes});}catch{wrong=true;}
              const s=await import(base+'s3-storage.mjs');
              const signed=await s.signS3({url:'https://example.invalid/bucket/test.munloom-portable',method:'PUT',body:encrypted,headers:new Headers({'if-none-match':'*'}),credentials:{region:'auto',accessKey:'fixture-key',secretKey:'fixture-secret'}});
              return {plain:await plain.text(),wrong,signature:signed.get('authorization').startsWith('AWS4-HMAC-SHA256'),boundary:typeof window.__munloomCloudTransfer==='function'};
            }""",base)
            assert crypto_result=={'plain':'browser crypto fixture','wrong':True,'signature':True,'boundary':True},crypto_result
            print(json.dumps({'phase':'browser-remote-crypto','browser':args.browser,'liveProvider':False}),flush=True)
            stage12=page.evaluate("""async base=>{
              const {createProfileStore}=await import(base+'remote-profiles.mjs'),p=await import(base+'profile-state-file.mjs');
              const map=new Map(),storage={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)},store=createProfileStore({storage});
              const id=crypto.randomUUID();store.save({id,label:'Fixture',provider:'dav-basic',scope:'fixture',endpoint:'https://fixture.invalid/books/',password:'secret-not-serialized'});
              const blob=await p.packProfileState(store);if((await blob.text()).includes('secret-not-serialized'))throw Error('Secret included');store.remove(id);await p.restoreProfileState(blob,{store});
              const {withTextCheckpoint,textCheckpoint}=await import(base+'text-checkpoint.mjs'),{scanRangeText}=await import(base+'range-text.mjs'),{createRangeReader}=await import(base+'remote-range.mjs');
              const raw=new Blob(['abc한글😀\\n'.repeat(90000)]),token='e'.repeat(64),rid='local-'+token,tag='"fixture"';let fail=true,bytes=0;
              await textCheckpoint.clear();
              const read=async()=>{const file=createRangeReader({name:'Fixture.txt',size:raw.size,etag:tag,token,request:async(a,b)=>{bytes+=b-a;if(fail&&a>=524288)throw Error('fixture interruption');return new Response(raw.slice(a,b),{status:206,headers:{etag:tag,'content-range':`bytes ${a}-${b-1}/${raw.size}`}});}});try{return await withTextCheckpoint(file,rid,{generation:'browser-fixture',enabled:()=>true,scan:source=>scanRangeText(source,rid)});}finally{file.close();}};
              let interrupted=false;try{await read();}catch(e){if(e.message==='fixture interruption')interrupted=true;else throw e;}
              fail=false;bytes=0;const result=await read();await textCheckpoint.clear();return {profile:store.load().profiles.length,interrupted,bytes,size:raw.size,hash:result.hash.length};
            }""",base)
            assert stage12['profile']==1 and stage12['interrupted'] and stage12['bytes']==stage12['size']-524288+4 and stage12['hash']==64,stage12
            print(json.dumps({'phase':'stage12-profile-and-checkpoint','browser':args.browser,**stage12}),flush=True)
            # Real DOMParser and common reader, but no live provider credentials/network.
            # Real browser localStorage + saved profile UI; never fill credentials.
            profile_id=page.evaluate("""async base=>{const {createProfileStore}=await import(base+'remote-profiles.mjs');const s=createProfileStore();const id=crypto.randomUUID();s.save({id,label:'Fixture NAS',provider:'dav-basic',scope:'fixture',endpoint:'https://fixture.invalid/books/',prefix:'',region:'',password:'must-not-store'});return id;}""",base)
            page.locator('[data-standalone-remote-library]').click()
            page.locator('.standalone-remote-library[open]').wait_for(timeout=10000)
            page.locator('[data-remote-profiles]').select_option(profile_id)
            assert page.locator('[data-remote-endpoint]').input_value()=='https://fixture.invalid/books/'
            assert page.locator('[data-remote-secret]').input_value()=='' and page.locator('[data-remote-user]').input_value()==''

            page.locator('.standalone-remote-library').get_by_role('button',name=re.compile(r'^(닫기|Close)$')).click()
            page.locator('.standalone-remote-library').wait_for(state='detached',timeout=10000)
            # Import a credential-free transfer, search its recent remote row,
            # then open the reconnect dialog without contacting any provider.
            page.evaluate("""async ({base,id})=>{const {createProfileStore,exportConnections,importConnections}=await import(base+'remote-profiles.mjs');const store=createProfileStore();store.remember({profileId:id,token:'a'.repeat(64),name:'Stage10 Remote Fixture.txt',mode:'full',key:'https://fixture.invalid/books/remote.txt',trail:[],at:1});const data=exportConnections(store,{includeRecent:true});store.remove(id);const result=await importConnections(store,data);if(result.added!==1||result.addedRecent!==1)throw Error('Connection transfer failed');}""",{'base':base,'id':profile_id})
            search=page.locator('.standalone-source-panel').filter(has=page.locator('input[type=search]')).nth(1)
            search.locator('summary').click()
            query=search.locator('input[type=search]');query.click()
            query.press_sequentially('Stage10 Remote Fixture')
            assert query.input_value()=='Stage10 Remote Fixture'
            search.locator('.standalone-source-row button').first.click(timeout=15000)
            page.locator('.standalone-remote-library[open]').wait_for(timeout=10000)
            assert page.locator('[data-remote-profiles]').input_value()==profile_id
            assert page.locator('[data-remote-secret]').input_value()==''
            page.locator('.standalone-remote-library').get_by_role('button',name=re.compile(r'^(닫기|Close)$')).click()
            page.locator('.standalone-remote-library').wait_for(state='detached',timeout=10000)
            search.locator('summary').click()
            page.evaluate("""async ({base,id})=>{const {createProfileStore}=await import(base+'remote-profiles.mjs');createProfileStore().remove(id);}""",{'base':base,'id':profile_id})
            print(json.dumps({'phase':'stage10-profile-transfer-and-search','browser':args.browser}),flush=True)

            remote=page.evaluate("""async base=>{
              const {createRemoteLibrary}=await import(base+'remote-library.mjs');
              const content='EP.1: Remote\\n'+Array.from({length:160},(_,i)=>`Remote fixture text only. Paragraph ${i}. ${'A story sentence. '.repeat(10)}\\n\\n`).join('');
              const size=new TextEncoder().encode(content).length;
              const xml=`<D:multistatus xmlns:D="DAV:"><D:response><D:href>/novels/remote.txt</D:href><D:propstat><D:prop><D:resourcetype/><D:getcontentlength>${size}</D:getcontentlength><D:getetag>"fixture"</D:getetag></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response><D:response><D:href>https://wrong.invalid/novels/foreign.txt</D:href></D:response></D:multistatus>`;
              const remote=createRemoteLibrary({provider:'dav',endpoint:'https://fixture.invalid/novels/',origin:location.origin},async (url,init)=>{
                if(init.method==='PROPFIND')return new Response(xml,{status:207});
                if(url!=='https://fixture.invalid/novels/remote.txt'||init.headers.get('if-match')!=='"fixture"')throw Error('Unexpected remote GET');
                return new Response(content,{headers:{etag:'"fixture"'}});
              });
              const list=await remote.list(),snapshot=await remote.readStable(list.entries[0]);remote.close();
              const {parseS3List}=await import(base+'remote-library.mjs');
              const s3=parseS3List('<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Prefix>books%2F</Prefix><EncodingType>url</EncodingType><IsTruncated>false</IsTruncated><Contents><Key>books%2F%ED%95%9C%EA%B8%80.txt</Key><Size>3</Size><ETag>"e"</ETag></Contents></ListBucketResult>','books/');
              window.__stage7RemoteSnapshot=snapshot;window.TxtReaderRebuild.standaloneOpenTemporary(snapshot.file,{token:snapshot.token,rememberPosition:true});
              return {dav:list.entries.length,s3:s3.entries[0].name,boundary:typeof window.__munloomRemoteLibrary==='function',token:snapshot.token};
            }""",base)
            assert {k:v for k,v in remote.items() if k!='token'}=={'dav':1,'s3':'한글.txt','boundary':True} and re.fullmatch(r'[a-f0-9]{64}',remote['token']),remote
            page.locator('.standalone-temporary iframe').wait_for(timeout=45000)
            child=page.locator('.standalone-temporary iframe').element_handle().content_frame()
            wait_condition(child, 'window.TxtReaderRebuild?.state?.current?.novel?.title === "remote" && document.documentElement.dataset.appReady === "true"',timeout=45000)
            wait_condition(child, 'document.querySelector("#content")?.textContent.includes("Remote fixture text only")',timeout=45000)
            child.evaluate('async () => { await window.TxtReaderRebuild.reader.goBlock(40); }')
            # Wait for the requested block, not a transient intermediate layout.
            wait_condition(child, 'Math.abs(window.TxtReaderRebuild.reader.getViewportAddress().globalBlockIndex-40)<=2 && !window.TxtReaderRebuild.state.readerVirtual?.pendingScrollTarget',timeout=30000)
            saved=child.evaluate('async () => { const r=await window.TxtReaderRebuild.reader.flushStandaloneProgress();if(!r.saved)throw Error("progress was not persisted");return r.snapshot.globalBlockIndex; }')
            reader_evidence['savedBlock']=saved
            assert isinstance(saved,(int,float)) and abs(saved-40)<=2,saved
            page.locator('.standalone-temporary > button').click()
            page.locator('.standalone-temporary').wait_for(state='detached',timeout=10000)
            reader_evidence['persistedBlock']=page.evaluate("""async ({base,id})=>{const {loadLocalState}=await import(base+'scripts/rebuild/local/library-store.mjs');const s=await loadLocalState('reader-state');return s?.shared?.progress?.byNovel?.[id]?.globalBlockIndex??null;}""",{'base':base,'id':'local-'+remote['token']})
            assert reader_evidence['persistedBlock'] is not None and abs(reader_evidence['persistedBlock']-saved)<=2,reader_evidence
            print(json.dumps({'phase':'remote-progress-committed',**reader_evidence}),flush=True)
            page.evaluate("""() => {const s=window.__stage7RemoteSnapshot;window.TxtReaderRebuild.standaloneOpenTemporary(s.file,{token:s.token,rememberPosition:true});delete window.__stage7RemoteSnapshot;}""")
            page.locator('.standalone-temporary iframe').wait_for(timeout=45000)
            child=page.locator('.standalone-temporary iframe').element_handle().content_frame()
            wait_condition(child, 'window.TxtReaderRebuild?.state?.current?.novel?.title === "remote" && document.documentElement.dataset.appReady === "true"',timeout=45000)
            reader_evidence['reopenedBlock']=child.evaluate('window.TxtReaderRebuild.reader.getViewportAddress().globalBlockIndex')
            reader_evidence['resumeOptions']=child.evaluate('window.TxtReaderRebuild.state.standaloneDirectResume??null')
            try:
                wait_condition(child, '(saved)=>Math.abs(window.TxtReaderRebuild.reader.getViewportAddress().globalBlockIndex-saved)<=2',arg=saved,timeout=30000)
            finally:
                reader_evidence['finalBlock']=child.evaluate('window.TxtReaderRebuild.reader.getViewportAddress().globalBlockIndex')
                print(json.dumps({'phase':'remote-progress-reopen',**reader_evidence}),flush=True)
            assert child.evaluate('window.TxtReaderRebuild.state.current.novel.id')=='local-'+remote['token']
            page.locator('.standalone-temporary > button').click()
            page.locator('.standalone-temporary').wait_for(state='detached',timeout=10000)
            print(json.dumps({'phase':'remote-library-parser-and-reader','browser':args.browser,'stableReopen':True,'savedBlock':saved,'liveProvider':False}),flush=True)
            # Temporary file stays in the owning document; no durable shelf entry.
            page.locator('.standalone-source-panel summary').first.click()
            page.locator('[data-standalone-picker=temporary]').set_input_files({'name':'Temporary-test.txt','mimeType':'text/plain','buffer':('EP.1: Temp\n'+'Temporary text only.\n'*120).encode()})
            page.locator('.standalone-temporary iframe').wait_for(timeout=45000)
            child=page.locator('.standalone-temporary iframe').element_handle().content_frame()
            wait_condition(child, 'window.TxtReaderRebuild?.state?.current?.novel?.title === "Temporary-test" && document.documentElement.dataset.appReady === "true"',timeout=45000)
            wait_condition(child, 'document.querySelector("#content")?.textContent.includes("Temporary text only")',timeout=45000)
            page.locator('.standalone-temporary > button').click()
            page.locator('.standalone-temporary').wait_for(state='detached',timeout=10000)
            assert page.evaluate('typeof window.__munloomTemporarySource === "undefined"')
            assert not page.get_by_text('Temporary-test',exact=True).count()
            print(json.dumps({'phase':'temporary-reader','browser':args.browser,'volatileFile':True}),flush=True)
            # A real archive is passed directly into the same volatile reader.
            # Explicit cross-realm SHA regression before the real EPUB fixture.
            cross=page.evaluate("""async base=>{const f=document.createElement('iframe');document.body.append(f);try{const data=new Uint8Array([1,2,3,4]),file=new f.contentWindow.File([data],'cross.epub'),{hashBlob}=await import(base+'source-store.mjs');const expected=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');return (await hashBlob(file))===expected;}finally{f.remove();}}""",base)
            assert cross,'Cross-realm archive hash mismatch'
            def zipped(entries):
                buffer=io.BytesIO()
                with zipfile.ZipFile(buffer,'w',compression=zipfile.ZIP_STORED) as z:
                    for name,data in entries.items():z.writestr(name,data)
                return buffer.getvalue()
            def png_chunk(kind,data):return struct.pack('>I',len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data)&0xffffffff)
            png=b'\x89PNG\r\n\x1a\n'+png_chunk(b'IHDR',struct.pack('>IIBBBBB',2,2,8,2,0,0,0))+png_chunk(b'IDAT',zlib.compress(b'\x00'+b'\xff\x00\x00'*2+b'\x00'+b'\x00\xff\x00'*2))+png_chunk(b'IEND',b'')
            epub=zipped({'mimetype':'application/epub+zip','META-INF/container.xml':'<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>','book.opf':'<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">fixture</dc:identifier><dc:title>Direct EPUB</dc:title><dc:language>en</dc:language></metadata><manifest><item id="body" href="body.xhtml" media-type="application/xhtml+xml"/><item id="image" href="01.png" media-type="image/png"/></manifest><spine><itemref idref="body"/></spine></package>','body.xhtml':'<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Direct EPUB</title></head><body><h1>First</h1><p>EPUB direct text.</p><img src="01.png" alt=""/></body></html>','01.png':png})
            page.locator('[data-standalone-picker=temporary]').set_input_files({'name':'Direct.epub','mimeType':'application/epub+zip','buffer':epub})
            page.locator('.standalone-temporary iframe').wait_for(timeout=45000)
            child=page.locator('.standalone-temporary iframe').element_handle().content_frame()
            wait_condition(child, 'window.TxtReaderRebuild?.state?.current?.novel?.title === "Direct EPUB" && document.documentElement.dataset.appReady === "true"',timeout=45000)
            wait_condition(child, 'document.querySelector("#content")?.textContent.includes("EPUB direct text")',timeout=45000)
            page.locator('.standalone-temporary > button').click();page.locator('.standalone-temporary').wait_for(state='detached',timeout=10000)
            # Range EPUB uses the actual DOMParser and cross-frame common reader.
            with zipfile.ZipFile(io.BytesIO(epub)) as z:
                entries={name:z.read(name) for name in z.namelist()}
            expanded=zipped({'mimetype':entries.pop('mimetype'),'unused.bin':b'\x00'*(512*1024),**entries})
            page.evaluate("""async ({base,bytes})=>{
              const {createRangeReader,remoteToken}=await import(base+'remote-range.mjs'),blob=new Blob([new Uint8Array(bytes)]),etag='"epub-stage9"';
              const token=await remoteToken('range','https://fixture.invalid/range.epub',etag,blob.size);window.__stage9Stats={bytes:0,closed:0};const stats=window.__stage9Stats;
              const resource=createRangeReader({name:'Range.epub',size:blob.size,etag,token,onClose:()=>stats.closed++,request:async(start,end)=>{stats.bytes+=end-start;return new Response(blob.slice(start,end),{status:206,headers:{etag,'content-range':`bytes ${start}-${end-1}/${blob.size}`}});}});
              window.TxtReaderRebuild.standaloneOpenTemporary(resource,{token,release:()=>resource.close()});
            }""",{'base':base,'bytes':list(expanded)})
            page.locator('.standalone-temporary iframe').wait_for(timeout=45000);child=page.locator('.standalone-temporary iframe').element_handle().content_frame()
            wait_condition(child, 'window.TxtReaderRebuild?.state?.current?.novel?.title === "Direct EPUB" && document.documentElement.dataset.appReady === "true"',timeout=45000)
            wait_condition(child, 'document.querySelector("#content")?.textContent.includes("EPUB direct text")',timeout=45000)
            page.locator('.standalone-temporary > button').click();page.locator('.standalone-temporary').wait_for(state='detached',timeout=10000)
            stage9_stats=page.evaluate('window.__stage9Stats');assert stage9_stats['bytes']<len(expanded)//2 and stage9_stats['closed']==1,stage9_stats
            print(json.dumps({'phase':'stage9-epub-range-and-profile','browser':args.browser,**stage9_stats}),flush=True)
            page.locator('[data-standalone-picker=temporary]').set_input_files({'name':'Direct.cbz','mimeType':'application/vnd.comicbook+zip','buffer':zipped({'01.png':png,'02.png':png})})
            page.locator('.standalone-temporary iframe').wait_for(timeout=45000);child=page.locator('.standalone-temporary iframe').element_handle().content_frame()
            wait_condition(child, 'window.TxtReaderRebuild?.state?.current?.novel?.isComic === true && document.documentElement.dataset.appReady === "true"',timeout=45000)
            wait_condition(child, 'Array.from(document.querySelectorAll("#content img")).some(img=>img.complete && img.naturalWidth===2)',timeout=45000)
            page.locator('.standalone-temporary > button').click();page.locator('.standalone-temporary').wait_for(state='detached',timeout=10000)
            print(json.dumps({'phase':'direct-archive-render','browser':args.browser,'epub':True,'cbz':True}),flush=True)
            # Cross-frame range resource: real browser parser, real image bytes,
            # no external requests. A larger unused page proves partial transfer.
            archive=zipped({**{f'{i:02}.png':png for i in range(1,13)},'99.png':png+b'\x00'*(512*1024)})
            range_token=page.evaluate("""async ({base,bytes})=>{
              const {createRangeReader,remoteToken}=await import(base+'remote-range.mjs'),archive=new Blob([new Uint8Array(bytes)]),etag='"browser-range-v1"';
              const token=await remoteToken('range','https://fixture.invalid/remote.cbz',etag,archive.size,'browser');
              window.__stage7RangeStats={bytes:0,closed:0};const stats=window.__stage7RangeStats;
              const resource=createRangeReader({name:'Range-comic.cbz',size:archive.size,etag,token,onClose:()=>stats.closed++,request:async(start,end)=>{stats.bytes+=end-start;return new Response(archive.slice(start,end),{status:206,headers:{etag,'content-range':`bytes ${start}-${end-1}/${archive.size}`}});}});
              window.TxtReaderRebuild.standaloneOpenTemporary(resource,{token,release:()=>resource.close()});return token;
            }""",{'base':base,'bytes':list(archive)})
            page.locator('.standalone-temporary iframe').wait_for(timeout=45000);child=page.locator('.standalone-temporary iframe').element_handle().content_frame()
            wait_condition(child, '(id)=>window.TxtReaderRebuild?.state?.current?.novel?.id === id && document.documentElement.dataset.appReady === "true"',arg='local-'+range_token,timeout=45000)
            wait_condition(child, 'Array.from(document.querySelectorAll("#content img")).some(img=>img.complete && img.naturalWidth===2)',timeout=45000)
            page.locator('.standalone-temporary > button').click();page.locator('.standalone-temporary').wait_for(state='detached',timeout=10000)
            stats=page.evaluate('window.__stage7RangeStats');assert stats['closed']==1 and stats['bytes']>0,stats
            print(json.dumps({'phase':'remote-range-cross-frame-render','browser':args.browser,'requestedBytes':stats['bytes'],'archiveBytes':len(archive),'closed':True}),flush=True)

            # New range text/illustrated reader modes, real iframe and DOM.
            # The selected resource uses an exact mocked 206 transport.
            for kind, filename, content in [
                ('text','Range-text.txt',('EP.1: Range text\r\nFirst range text fixture.\r\n'+'문장😀\r\n'*40000).encode()),
                ('illustrated','Range_TXT+일러스트.zip',zipped({'book.txt':'EP.1: Fixture\nIllustrated range fixture.','illustrations.json':json.dumps({'format':'novelpia-illustrated-txt','version':1,'text_file':'book.txt','illustrations':[{'utf16_offset':13,'file':'illustrations/01.png','available':True}]}),'illustrations/01.png':png,'illustrations/unused.png':png+b'\x00'*(512*1024)}))]:
                token=page.evaluate("""async ({base,filename,bytes})=>{
                  const {createRangeReader,remoteToken}=await import(base+'remote-range.mjs'),blob=new Blob([new Uint8Array(bytes)]),etag='"stage8-browser"';
                  const token=await remoteToken('range','https://fixture.invalid/'+encodeURIComponent(filename),etag,blob.size,'browser');
                  const stats=window.__stage8RangeStats={bytes:0,calls:0,closed:0};
                  const resource=createRangeReader({name:filename,size:blob.size,etag,token,onClose:()=>stats.closed++,request:async(start,end)=>{stats.bytes+=end-start;stats.calls++;return new Response(blob.slice(start,end),{status:206,headers:{etag,'content-range':`bytes ${start}-${end-1}/${blob.size}`}});}});
                  window.TxtReaderRebuild.standaloneOpenTemporary(resource,{token,release:()=>resource.close()});return token;
                }""",{'base':base,'filename':filename,'bytes':list(content)})
                page.locator('.standalone-temporary iframe').wait_for(timeout=45000);child=page.locator('.standalone-temporary iframe').element_handle().content_frame()
                wait_condition(child, '(id)=>window.TxtReaderRebuild?.state?.current?.novel?.id === id && document.documentElement.dataset.appReady === "true"',arg='local-'+token,timeout=45000)
                wait_condition(child, '(text)=>document.querySelector("#content")?.textContent.includes(text)',arg='First range text fixture.' if kind=='text' else 'Illustrated range fixture.',timeout=45000)
                if kind=='illustrated':wait_condition(child, 'Array.from(document.querySelectorAll("#content img")).some(img=>img.complete && img.naturalWidth===2)',timeout=45000)
                page.locator('.standalone-temporary > button').click();page.locator('.standalone-temporary').wait_for(state='detached',timeout=10000)
                stats=page.evaluate('window.__stage8RangeStats');assert stats['closed']==1 and stats['bytes']>0,stats
                if kind=='illustrated':assert stats['bytes']<len(content),stats
                print(json.dumps({'phase':'stage8-range-reader','mode':kind,'browser':args.browser,'requestedBytes':stats['bytes'],'sourceBytes':len(content),'closed':True}),flush=True)

            # Real OPFS write, navigation, new document reopen. Native external
            # picker permissions are not automated.
            opfs_supported=bool(page.locator('[data-standalone-picker=opfs]').count())
            if opfs_supported:
                page.locator('[data-standalone-picker=opfs]').set_input_files({'name':'OPFS-test.txt','mimeType':'text/plain','buffer':('EP.1: Stored\n'+'OPFS persistent text.\n'*120).encode()})
                row=page.locator('.standalone-source-row').filter(has_text='OPFS-test.txt')
                row.wait_for(timeout=45000)
                row.locator('[data-standalone-read]').click()
                page.wait_for_url('**/local-reader.html?**',timeout=45000)
                wait_condition(page, 'window.TxtReaderRebuild?.state?.current?.novel?.title === "OPFS-test" && document.documentElement.dataset.appReady === "true"',timeout=45000)
                wait_condition(page, 'document.querySelector("#content")?.textContent.includes("OPFS persistent text")',timeout=45000)
                page.reload(wait_until='domcontentloaded',timeout=45000)
                wait_condition(page, 'document.querySelector("#content")?.textContent.includes("OPFS persistent text")',timeout=45000)
                page.locator('#menu-btn').evaluate('(el)=>el.click()');page.wait_for_url('**/local-library.html?**',timeout=45000)
                wait_condition(page, 'window.TxtReaderRebuild?.isLocalLibrary && document.documentElement.dataset.appReady === "true"',timeout=45000)
                page.locator('.standalone-source-panel summary').first.click()
                page.locator('.standalone-source-row').filter(has_text='OPFS-test.txt').wait_for(timeout=45000)
                print(json.dumps({'phase':'opfs-reopen','browser':args.browser}),flush=True)
                # Exercise real IDB and OPFS restoration without a download UI.
                result=page.evaluate("""async () => {
                  const src=await import('./source-store.mjs'),backup=await import('./portable-backup.mjs');
                  const record=await src.registerOpfs(new File(['Portable restore fixture.'],'Portable-check.txt'));
                  let phase='create';try{const packed=await backup.createPortable();phase='remove-original';await src.removeSource(record);phase='verify-after-removal';await backup.unpackPortable(packed);phase='restore';
                  const restored=await backup.restorePortable(packed);const next=await src.getSource(record.token);
                  const same=next?.hash===record.hash && await (await src.sourceFile(next)).text()==='Portable restore fixture.';
                  const retry=await backup.restorePortable(packed);await src.removeSource(next);
                  return {same,added:restored.added,retryAdded:retry.added};}catch(e){throw Error('Portable '+phase+': '+e.name+': '+e.message,{cause:e});}
                }""")
                assert result=={'same':True,'added':1,'retryAdded':0},result
                print(json.dumps({'phase':'portable-opfs-restore','browser':args.browser,**result}),flush=True)
                # Integration test: actual IDB/OPFS split restore and a peer's
                # tombstone round-trip through the portable restore transaction.
                stage4=page.evaluate("""async () => {
                  const src=await import('./source-store.mjs'), split=await import('./split-backup.mjs'), backup=await import('./portable-backup.mjs'), store=await import('./scripts/rebuild/local/library-store.mjs'), sync=await import('./reading-sync.mjs');
                  const record=await src.registerOpfs(new File(['Stage4 restore fixture.'],'Stage4-check.txt'));
                  const prepared=await split.prepareSplit();const files=[];try{for(let i=0;i<=prepared.count;i++)files.push(await prepared.nextPart());}finally{await prepared.cleanup();}
                  await src.removeSource(record);const restored=await split.restoreSplit(files);
                  const id='local-'+record.token, mark={id:'stage4-test-bookmark',novelId:id,title:'Fixture',chunk:1};
                  await store.updateLocalReadingData(current=>({...current,shared:{...current.shared,bookmarks:[...(current.shared?.bookmarks||[]),mark],favorites:[...new Set([...(current.shared?.favorites||[]),id])]}}),['bookmarks','favorites']);
                  const snapshot=await backup.createPortable({syncReading:true});const data=await backup.unpackPortable(snapshot);
                  const local=await store.loadLocalState('reader-state');const other=sync.reconcileReading({...local,standaloneReadingSync:{...local.standaloneReadingSync,device:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'},shared:{...local.shared,bookmarks:local.shared.bookmarks.filter(m=>m.id!==mark.id),favorites:local.shared.favorites.filter(v=>v!==id)}});
                  const peer=await backup.packPortable(data.ordinary,data.entries,{readingLedger:other.standaloneReadingSync.ledger});
                  await backup.restorePortable(peer,{syncReading:true});await backup.restorePortable(snapshot,{syncReading:true});
                  const final=await store.loadLocalState('reader-state'), original=await src.getSource(record.token);
                  const deleted=!final.shared.bookmarks.some(m=>m.id===mark.id)&&!final.shared.favorites.includes(id);
                  const retained=await (await src.sourceFile(original)).text()==='Stage4 restore fixture.';
                  await src.removeSource(original);return {restored:restored.added,deleted,retained};
                }""")
                assert stage4=={'restored':1,'deleted':True,'retained':True},stage4
                print(json.dumps({'phase':'stage4-split-and-reading-ledger','browser':args.browser,**stage4}),flush=True)
                stage10=page.evaluate("""async base=>{
                  const profiles=await import(base+'remote-profiles.mjs'),store=await import(base+'scripts/rebuild/local/library-store.mjs'),backup=await import(base+'portable-backup.mjs'),{LocalReaderApi}=await import(base+'scripts/rebuild/local/reader-api.mjs');
                  const registry=profiles.createProfileStore(),pid=crypto.randomUUID(),token='c'.repeat(64),id='local-'+token,other='local-'+'d'.repeat(64);
                  registry.save({id:pid,label:'Progress fixture',provider:'dav-basic',scope:'fixture',endpoint:'https://fixture.invalid/books/',prefix:'',region:''});registry.remember({profileId:pid,token,name:'Progress.txt',key:'https://fixture.invalid/books/Progress.txt',mode:'full',trail:[],at:1});
                  const newer={novelId:id,ts:200,chunk:3},unknown={novelId:other,ts:400,chunk:9};
                  await store.updateLocalState('reader-state',v=>({...v,shared:{...v.shared,progress:{byNovel:{[id]:newer,[other]:unknown},positions:{['pos-'+id+'-single']:0.5,['pos-'+other+'-single']:0.7}}}}));
                  const snapshot=await backup.createPortable({syncReading:true});
                  await store.updateLocalState('reader-state',v=>({...v,shared:{...v.shared,progress:{byNovel:{[id]:{...newer,ts:100,chunk:1}}}}}));
                  await backup.restorePortable(snapshot,{syncReading:true,remoteIds:profiles.registeredRemoteIds(registry)});
                  const api=new LocalReaderApi({deviceId:'fixture'});const response=await api.request('/api/user-state/progress/'+id),state=await store.loadLocalState('reader-state');api.dispose();registry.remove(pid);
                  return {chunk:response.shared.progress.byNovel[id].chunk,position:response.shared.progress.positions['pos-'+id+'-single'],unknownExcluded:!state.shared.progress.byNovel[other]};
                }""",base)
                assert stage10=={'chunk':3,'position':0.5,'unknownExcluded':True},stage10
                print(json.dumps({'phase':'stage10-remote-progress-restore','browser':args.browser,**stage10}),flush=True)

            # Actual browser IndexedDB cache and transactional reading-state restore.
            stage11=page.evaluate("""async base=>{
              const cache=await import(base+'text-cache.mjs'),ranges=await import(base+'remote-range.mjs'),reading=await import(base+'reading-state-file.mjs'),profiles=await import(base+'remote-profiles.mjs'),store=await import(base+'scripts/rebuild/local/library-store.mjs');
              const file=new File(['a'.repeat(65535)+'😀\\r\\n'+'cache fixture text\\n'.repeat(22000)],'Stage11.txt'),token='8'.repeat(64),id='local-'+token;let bytes=0;
              const source=()=>ranges.createRangeReader({name:file.name,size:file.size,token,etag:'"fixture"',request:async(start,end)=>{bytes+=end-start;return new Response(file.slice(start,end),{status:206,headers:{etag:'"fixture"','content-range':`bytes ${start}-${end-1}/${file.size}`}});}});
              await cache.textCache.clear();cache.enableTextCache();let cold,warm,first,second;
              try{let s=source();first=await cache.scanCachedRangeText(s,id);s.close();cold=bytes;bytes=0;s=source();second=await cache.scanCachedRangeText(s,id);s.close();warm=bytes;const stat=await cache.textCache.stats();if(stat.count!==1||first.hash!==second.hash||JSON.stringify(first.manifest)!==JSON.stringify(second.manifest))throw Error('Text cache mismatch');}
              finally{cache.disableTextCache();await cache.textCache.clear();}
              const registry=profiles.createProfileStore(),pid=crypto.randomUUID(),unknown='local-'+'9'.repeat(64);registry.save({id:pid,label:'Stage11',provider:'dav-basic',scope:'fixture',endpoint:'https://fixture.invalid/books/',prefix:'',region:''});registry.remember({profileId:pid,token,name:'Stage11.txt',key:'https://fixture.invalid/books/Stage11.txt',mode:'range',trail:[],at:1});
              try{const peer=reading.captureReading({shared:{bookmarks:[],favorites:[id],progress:{byNovel:{[id]:{novelId:id,ts:500,chunk:7},[unknown]:{novelId:unknown,ts:999,chunk:8}}}}},{},new Set([id,unknown]));const packed=await reading.packReadingState(peer.value);await reading.restoreReadingState(packed);const saved=await store.loadLocalState('reader-state');const outbound=await reading.unpackReadingState(await reading.makeReadingState());return {cold,warm,chunk:saved.shared.progress.byNovel[id].chunk,unknownExcluded:!saved.shared.progress.byNovel[unknown],favorite:saved.shared.favorites.includes(id),outbound:outbound.progress.byNovel[id].chunk};}finally{registry.remove(pid);}
            }""",base)
            assert stage11['cold']>100000 and stage11['warm']==4 and stage11['chunk']==7 and stage11['unknownExcluded'] and stage11['favorite'] and stage11['outbound']==7,stage11
            print(json.dumps({'phase':'stage11-idb-cache-and-reading-state','browser':args.browser,**stage11}),flush=True)

            page.locator('#standalone-import-and-read').set_input_files({'name':'Standalone-test.txt','mimeType':'text/plain','buffer':('EP.1: Beginning\n'+'The quick brown fox jumps over the lazy dog.\n'*120+'EP.2: End\n'+'Second chapter.\n'*120).encode()})
            page.wait_for_url('**/local-reader.html?**',timeout=45000)
            reader_ready='window.TxtReaderRebuild?.isLocalLibrary && window.TxtReaderRebuild?.state?.current?.novel?.title === "Standalone-test" && document.documentElement.dataset.appReady === "true"'
            wait_condition(page, reader_ready,timeout=45000)
            wait_condition(page, 'document.querySelector("#content")?.textContent.includes("The quick brown fox")',timeout=45000)
            print(json.dumps({'phase':'local-file-import-and-render','browser':args.browser}),flush=True)
            # Force a genuine offline navigation: stop the static host and emulate offline.
            # WebKit's Playwright offline emulation can reject SW-served navigations
            # before the app's worker runs (playwright#34402, #42775). Stop the
            # actual host for every engine; only Chromium/Firefox also use emulation.
            server.shutdown();server.server_close()
            with socket.socket() as probe:
                probe.settimeout(2);assert probe.connect_ex(('127.0.0.1',server.server_port))!=0,'Static host still reachable'
            host_gets=len(server.fixture_gets)
            page.evaluate('window.__munloomBeforeOfflineReload = true')
            if args.browser!='webkit':context.set_offline(True)
            print(json.dumps({'phase':'offline-host-stopped','browser':args.browser,'emulatedOffline':args.browser!='webkit','hostUnreachable':True}),flush=True)
            page.reload(wait_until='domcontentloaded',timeout=45000);wait_condition(page, reader_ready,timeout=45000)
            assert page.evaluate('window.__munloomBeforeOfflineReload !== true && !!navigator.serviceWorker.controller'), 'Offline reload did not create a controlled new document'
            wait_condition(page, 'document.querySelector("#content")?.textContent.includes("The quick brown fox")',timeout=45000)
            page.locator('#menu-btn').evaluate('(el)=>el.click()');page.wait_for_url('**/local-library.html?**',timeout=45000)
            wait_condition(page, 'window.TxtReaderRebuild?.isLocalLibrary && document.documentElement.dataset.appReady === "true"',timeout=45000)
            page.get_by_text('Standalone-test',exact=True).first.wait_for(timeout=45000)
            # First open in a new offline shelf document must load all deferred tools from the qualified static cache.
            offline_backup=page.locator('.standalone-backup-group')
            assert offline_backup.get_attribute('data-standalone-backup')=='idle'
            offline_backup.locator(':scope > summary').click()
            wait_condition(page, 'document.querySelector(".standalone-backup-group")?.dataset.standaloneBackup === "ready"',timeout=30000)
            assert offline_backup.locator('.standalone-source-panel').count()==7
            assert len(server.fixture_gets)==host_gets,'Static host received a request after shutdown'
            # No novel, account, telemetry or other-origin request is expected.
            unexpected=[(method,u) for method,u in requests if not u.startswith(('blob:','data:')) and (method not in ('GET','HEAD') or not u.startswith(url) or '/api/' in u)]
            assert not unexpected,unexpected;assert not errors,errors;assert not bad_responses,bad_responses
            print(json.dumps({'pass':'standalone-browser','browser':args.browser,'base':base,'staticHostOnly':True,'offlineAfterHostStopped':True,'emulatedOffline':args.browser!='webkit','txtImportAndReader':True,'returnToShelf':True,'temporaryReader':True,'directEpubAndCbz':True,'portableRestore':opfs_supported,'opfsReopen':opfs_supported,'unexpectedRequests':unexpected}),flush=True)
        except Exception as error:
            # Fixture-only evidence. Do not capture request headers or query strings.
            if args.evidence_dir:
                from urllib.parse import urlsplit
                def safe_url(value):
                    u=urlsplit(value);return u.scheme+'://'+u.netloc+u.path if u.scheme in ('http','https') else u.scheme+':'
                args.evidence_dir.mkdir(parents=True,exist_ok=True)
                evidence={'browser':args.browser,'base':base,'errorType':type(error).__name__,'requests':[(m,safe_url(u)) for m,u in requests[-200:]],'badResponses':[(status,safe_url(u)) for status,u in bad_responses[-100:]],'pageErrorCount':len(errors),'readerProgress':reader_evidence}
                evidence['staticHostGets']={'total':len(server.fixture_gets),'worker':server.fixture_gets.count(base+'sw.js'),'unique':len(set(server.fixture_gets)),'last':server.fixture_gets[-30:]}
                try:
                    evidence['offlineState']=page.evaluate("""async ({base,revision})=>{const d=document.documentElement.dataset,w=navigator.serviceWorker;const result={secure:isSecureContext,hidden:document.hidden,online:navigator.onLine,ready:d.localAppReady??null,registration:d.standaloneWorkerState??null,cacheError:d.standaloneCacheError??null,installPhase:d.standaloneInstallPhase??null,installReason:d.standaloneInstallReason??null,installPath:d.standaloneInstallPath??null,cacheBackend:d.standaloneCacheBackend??null,statusError:d.standaloneStatusError??null,statusMissing:d.standaloneStatusMissing??null,statusReason:d.standaloneStatusReason??null,controller:w?.controller?.state??null};const bounded=(p)=>Promise.race([p,new Promise(resolve=>setTimeout(()=>resolve(null),3000))]);try{const r=await bounded(w?.getRegistration(base));result.registrationStates=r?{installing:r.installing?.state??null,waiting:r.waiting?.state??null,active:r.active?.state??null}:null;const names=await bounded(caches.keys());const name='munloom-standalone:'+base+':'+revision;result.expectedCache=names?.includes(name)??null;if(result.expectedCache){const c=await bounded(caches.open(name));const keys=c&&await bounded(c.keys());result.cachedAssets=keys?.length??null;}}catch(e){result.probeError=e.name;}return result;}""",{'base':base,'revision':manifest['revision']})
                except Exception as probe_error:evidence['offlineState']={'probeError':type(probe_error).__name__}
                try:
                    evidence['readerOpen']=page.evaluate("""()=>{const w=document.querySelector('.standalone-temporary iframe')?.contentWindow;if(!w)return null;const s=w.TxtReaderRebuild?.state;return {ready:w.document.documentElement.dataset.appReady??null,openError:s?.standaloneReaderOpenError??null,bootError:String(w.__TXT_READER_REBUILD_BOOT_ERROR__||'').slice(0,300),title:s?.current?.novel?.title??null,hasCurrent:!!s?.current};}""")
                except Exception as probe_error:evidence['readerOpen']={'probeError':type(probe_error).__name__}
                (args.evidence_dir/'failure.json').write_text(json.dumps(evidence,indent=2),encoding='utf-8')
                try:page.screenshot(path=str(args.evidence_dir/'fixture-failure.png'),timeout=5000)
                except Exception:pass
            raise
        finally:
            context.close();server.shutdown();server.server_close()
