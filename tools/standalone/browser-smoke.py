#!/usr/bin/env python3
"""Real browser qualification against only a static HTTP server, never Express."""
import argparse, json, pathlib, tempfile, threading, io, zipfile, struct, zlib, re, socket
from functools import partial
from browser_wait import wait_condition, enter_text, click_reader_back, wait_stable_reader_position
from browser_device_fixture import device_fixture, cloud_recovery_fixture, persistent_download_fixture
from browser_google_fixture import SDK_NAME, GOOGLE_REGISTERED_READY, prepare_google_fixture_site, unexpected_requests
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright

def menu_action(page,key):
    page.locator('#library-toolbar-menu-btn').click()
    menu=page.locator('.control-toolbar-menu[open]')
    menu.locator(f'[data-standalone-menu={key}]').click()
    menu.wait_for(state='detached',timeout=10000)

def select_source(page,kind):
    trigger=page.locator('[data-unified-filter-trigger]')
    if trigger.is_visible():
        trigger.click()
    else:
        menu_action(page,'search-source')
    dialog=page.locator('[data-unified-details][open]')
    dialog.wait_for(timeout=15000)
    dialog.locator('[data-standalone-source-select]').select_option(kind)
    # Selecting the current option need not dispatch a change event.
    if dialog.is_visible():
        dialog.locator('[data-unified-filter-close]').click()
    dialog.wait_for(state='hidden',timeout=15000)

def open_import(page):
    trigger=page.locator('#library-local-page-link')
    if trigger.is_visible():
        trigger.click()
    else:
        page.locator('#library-toolbar-menu-btn').click()
        page.locator('.control-toolbar-menu[open] [data-source-id=library-local-page-link]').click()
    dialog=page.locator('.local-import-dialog[open]:not([data-standalone-management])')
    dialog.wait_for(timeout=15000)
    return dialog

def connected_panel(page):
    return page.locator('[data-standalone-workspace] details.standalone-source-panel:has(> .standalone-source-list)')

def close_workspace(page):
    workspace=page.locator('[data-standalone-workspace]')
    if workspace.is_visible():
        workspace.locator('[data-standalone-workspace-close]').click()
        workspace.wait_for(state='hidden',timeout=10000)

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
            assert page.locator('[data-standalone-source-select]').input_value()=='all'
            assert page.locator('[data-standalone-main-shelf]').is_visible()
            select_source(page,'ordinary')
            # Stage 57: empty shelves use the ordinary importer and remote browser.
            empty_import=page.locator('#novel-list [data-standalone-empty-action=import]')
            empty_import.wait_for(timeout=15000)
            empty_import.click()
            empty_dialog=page.locator('.local-import-dialog[open]:not([data-standalone-management])');empty_dialog.wait_for(timeout=15000)
            assert empty_dialog.locator('#local-import-view-import').is_visible()
            native_style=empty_dialog.evaluate("""d=>{const s=getComputedStyle(d),b=getComputedStyle(d.querySelector('button'));return [s.backgroundColor,s.borderRadius,s.borderTopColor,b.borderRadius,b.minHeight,getComputedStyle(d,'::backdrop').backgroundColor];}""")
            empty_dialog.get_by_role('button',name=re.compile(r'^(닫기|Close)$')).click()
            empty_dialog.wait_for(state='detached',timeout=15000)
            page.locator('#novel-list [data-standalone-empty-action=remote]').click()
            remote_empty=page.locator('.standalone-remote-library[open]');remote_empty.wait_for(timeout=15000)
            assert remote_empty.get_attribute('data-standalone-management')=='true'
            assert remote_empty.get_attribute('aria-labelledby')=='standalone-remote-title'
            remote_style=remote_empty.evaluate("""d=>{const s=getComputedStyle(d),b=getComputedStyle(d.querySelector('button'));return [s.backgroundColor,s.borderRadius,s.borderTopColor,b.borderRadius,b.minHeight,getComputedStyle(d,'::backdrop').backgroundColor];}""")
            assert remote_style==native_style,(native_style,remote_style)
            provider=remote_empty.locator('form select').first
            endpoint=remote_empty.locator('[data-remote-endpoint]')
            endpoint.click();endpoint.press_sequentially('https://example.invalid/fixture/')
            assert endpoint.locator('..').locator('span').is_visible()
            # Stage 82: switch every provider, check entire label visibility and
            # confirm optional fields stay collapsed but remain reachable.
            for kind,expected in [('dav-basic',{'endpoint','user','secret'}),('dav-bearer',{'endpoint','secret'}),('s3',{'endpoint','user','secret','region'}),('google',set()),('onedrive',set()),('dropbox',set())]:
                provider.select_option(kind)
                # Each provider owns separate DOM controls, even if the semantic role is shared.
                active=remote_empty.evaluate('''d=>[...d.querySelectorAll('[data-remote-provider-field]:not([hidden])')].map(e=>e.dataset.remoteProviderField)''')
                assert (not active if kind in ('google','dropbox') else bool(active) and all(v.startswith(kind+':') for v in active)),(kind,active)
                assert all(remote_empty.locator(f'[data-remote-provider-field="{v}"]').count()==1 for v in active)
                if kind in ('dav-bearer','s3'):
                    assert remote_empty.locator('[data-remote-endpoint]').input_value()=='',kind
                if kind in ('google','dropbox'):assert remote_empty.locator('[data-remote-secret]').count()==0
                else:assert remote_empty.locator('[data-remote-secret]').input_value()=='',kind
                actual=remote_empty.evaluate('''d=>Object.fromEntries([...d.querySelectorAll('form .standalone-management-field input')].map(e=>[e.dataset.remoteField,!!e.getClientRects().length]))''')
                assert {k for k,v in actual.items() if v}==expected,(kind,actual)
                # The shared rhythm must be measurable, not only declared in CSS.
                gaps=remote_empty.evaluate('''d=>{const form=d.querySelector('form'),items=[...form.children].filter(e=>e.getClientRects().length);return items.slice(1).map((e,i)=>e.getBoundingClientRect().top-items[i].getBoundingClientRect().bottom)}''')
                assert gaps and min(gaps)>=6,(kind,gaps)
                assert not remote_empty.locator('[data-remote-advanced]').get_attribute('open'),kind
                remote_empty.locator('[data-remote-advanced]>summary').click()
                assert remote_empty.locator('[data-remote-field=profile]').is_visible()
                assert remote_empty.locator('[data-remote-field=prefix]').is_visible()==(kind=='s3')
                assert remote_empty.locator('[data-remote-field=sessionToken]').is_visible()==(kind=='s3')
                assert remote_empty.locator('[data-remote-field=secret]').is_visible()==(kind not in ('google','dropbox'))
                remote_empty.locator('[data-remote-advanced]>summary').click()
            provider.select_option('dav-basic')
            assert endpoint.locator('..').is_visible()
            print(json.dumps({'phase':'stage70-native-management-style','browser':args.browser,'styleParity':True,'persistentLabels':True,'providerFields':True}),flush=True)
            remote_empty.get_by_role('button',name=re.compile(r'^(닫기|Close)$')).click()
            page.locator('.standalone-remote-library').wait_for(state='detached',timeout=15000)
            select_source(page,'all')
            projected_import=page.locator('.standalone-unified-empty button.standalone-empty-primary')
            projected_import.wait_for(timeout=15000)
            assert projected_import.evaluate('el=>{const s=getComputedStyle(el);return parseFloat(s.borderRadius)>0&&parseFloat(s.minHeight)>=44}')
            projected_import.click()
            projected_dialog=page.locator('.local-import-dialog[open]:not([data-standalone-management])')
            projected_dialog.wait_for(timeout=15000)
            projected_dialog.get_by_role('button',name=re.compile(r'^(닫기|Close)$')).click()
            projected_dialog.wait_for(state='detached',timeout=15000)
            select_source(page,'ordinary')
            assert page.locator('.sb-header .standalone-unified-toolbar').is_hidden()
            print(json.dumps({'phase':'stage57-empty-shelf-entry','browser':args.browser,'projectionStyle':True}),flush=True)
            # Stage 53: the native shelf header contains no duplicate management panel.
            workspace=page.locator('[data-standalone-workspace]')
            assert workspace.count()==1 and workspace.is_hidden()
            assert page.locator('[data-standalone-drawer]').count()==0
            for width,height in [(1799,832),(820,1180),(390,844),(360,640)]:
                page.set_viewport_size({'width':width,'height':height})
                geometry=page.evaluate("""()=>{const w=document.querySelector('[data-standalone-workspace]'),h=document.querySelector('.sb-header'),s=document.querySelector('.library-shelf-status-row'),list=document.querySelector('#novel-list'),wrap=document.querySelector('.library-search-wrap'),search=document.querySelector('#search'),all=document.querySelector('[data-standalone-source-select]');return {outside:!h.contains(w)&&!s.contains(w),status:s.getBoundingClientRect().height,shelf:list.getBoundingClientRect().height,overflow:wrap.scrollWidth>wrap.clientWidth+2,search:search.getBoundingClientRect().width,all:all.getBoundingClientRect().width}}""")
                assert geometry['outside'] and geometry['status']<=100 and geometry['shelf']>0 and not geometry['overflow'] and geometry['search']>=80 and geometry['all']==0,(width,height,geometry)
            page.set_viewport_size({'width':820,'height':1180})
            select_source(page,'all')
            main_shelf=page.locator('[data-standalone-main-shelf]')
            assert main_shelf.is_visible() and workspace.is_hidden()
            assert main_shelf.locator('[data-standalone-unified]').get_attribute('open') is not None
            assert page.locator('#novel-list').is_hidden() and page.locator('#search').is_hidden()
            assert page.locator('.standalone-main-query').is_visible()
            assert page.locator('.library-search-wrap [data-standalone-source-select]').count()==0
            assert page.locator('.sb-header [data-unified-bulk], .sb-header [data-unified-trash], .sb-header [data-standalone-remember-shelf]').count()==0
            assert page.locator('[data-standalone-source-select]').count()==1
            # Check the complete source inventory (including Dropbox), not just its size.
            source_values=page.locator('[data-standalone-source-select] option').evaluate_all('nodes=>nodes.map(node=>node.value)')
            expected_sources=['all','stored','ordinary','linked','opfs','remote-all','remote','remote-index',
                              'origin:local-file','origin:local-folder','origin:linked','origin:opfs','origin:google',
                              'origin:onedrive','origin:dropbox','origin:box','origin:webdav','origin:s3','origin:unknown']
            assert sorted(source_values)==sorted(expected_sources),source_values
            assert page.locator('[data-standalone-source-select] option[value=stored]').count()==1
            assert workspace.locator('[data-standalone-unified]').count()==0
            assert page.locator('[data-standalone-source-select]').get_attribute('aria-controls')=='standalone-main-shelf'
            assert page.locator('#library-display-trigger').is_visible()
            page.locator('#library-display-trigger').click()
            assert page.locator('#library-sort-select').is_visible()
            assert page.locator('#library-card-size').is_visible()
            assert page.locator('#library-display-popover [data-library-card-layout=horizontal]').is_visible()
            assert page.locator('#library-smart-shelves').is_visible()
            assert page.locator('#library-view-files').is_visible() and page.locator('#library-view-explorer').is_visible()
            original_sort=page.locator('#library-sort-select').input_value()
            original_layout=page.evaluate('window.TxtReaderRebuild.state.libraryCardLayout') or 'auto'
            page.locator('#library-sort-select').select_option('recent')
            wait_condition(page,'window.TxtReaderRebuild.state.libraryShelfSort === "recent"',timeout=15000)
            page.locator('#library-sort-select').select_option(original_sort)
            page.locator('#library-display-popover [data-library-card-layout=horizontal]').click()
            wait_condition(page,'document.body.dataset.libraryCardLayout === "horizontal"',timeout=15000)
            page.locator(f'#library-display-popover [data-library-card-layout={original_layout}]').click()
            page.locator('#library-display-trigger').evaluate('(el)=>el.click()')
            # Stage 68: compare the real native and source-aware content gutters
            # rather than only testing scrollWidth (overflow:hidden can hide a bug).
            geometry_cases=[]
            for width,height in [(2048,941),(1799,832),(820,1180),(390,844),(360,640)]:
                page.set_viewport_size({'width':width,'height':height})
                select_source(page,'ordinary')
                native_geometry=page.locator('#novel-list').evaluate('el=>({left:el.getBoundingClientRect().left,width:el.getBoundingClientRect().width})')
                for kind in ['all','stored','linked','opfs','remote-all','remote','remote-index']:
                    select_source(page,kind)
                    geometry=main_shelf.evaluate('''el=>{const r=e=>e.getBoundingClientRect(),box=r(el),header=document.querySelector('.sb-header'),toolbar=header.querySelector('.standalone-unified-toolbar'),grid=el.querySelector('.standalone-unified-results'),scope=toolbar.querySelector('.standalone-unified-scope-tabs'),filter=toolbar.querySelector('[data-unified-filter-trigger]'),h=r(header);return {left:box.left,width:box.width,height:box.height,gridLeft:r(grid).left,gridWidth:r(grid).width,toolbarLeft:r(toolbar).left,toolbarWidth:r(toolbar).width,filterLeft:r(filter).left,filterRight:r(filter).right,scopeWidth:r(scope).width,insideHeader:h.top<=r(toolbar).top+1&&r(toolbar).bottom<=h.bottom+1,overflow:el.scrollWidth>el.clientWidth+2||toolbar.scrollWidth>toolbar.clientWidth+2||header.scrollWidth>header.clientWidth+2};}''')
                    assert abs(geometry['left']-native_geometry['left'])<=2 and abs(geometry['width']-native_geometry['width'])<=2,(width,height,kind,native_geometry,geometry)
                    assert geometry['height']>80 and not geometry['overflow'] and 0<geometry['scopeWidth']<=301 and geometry['insideHeader'],(width,height,kind,geometry)
                    assert geometry['filterLeft']>=geometry['toolbarLeft']-1 and geometry['filterRight']<=geometry['toolbarLeft']+geometry['toolbarWidth']+1,(width,height,kind,geometry)
                    if width>=820:
                        # Stage 135 Fix3: identify the visible filter trigger by its label, not the panel wrapper.
                        toolbar=page.locator('.sb-header .standalone-unified-toolbar')
                        assert toolbar.count()==1,(width,kind,'toolbar',toolbar.count())
                        controls=[('scope',toolbar.locator('.standalone-unified-scope-tabs')),
                                  ('refresh',toolbar.get_by_role('button',name=re.compile(r'^(검색 목록 새로고침|Refresh search list)$'))),
                                  ('filter',toolbar.locator('button:visible, summary:visible, [role=button]:visible').filter(has_text=re.compile(r'^\s*(?:서재 필터|필터|Library filters?|Filters?)(?:\s*\d+)?\s*$',re.IGNORECASE))),
                                  ('status',toolbar.locator('.standalone-unified-status'))]
                        counts={name:locator.count() for name,locator in controls}
                        assert all(n==1 for n in counts.values()),(width,kind,'toolbar control inventory',counts,toolbar.locator('button, summary, [role=button]').evaluate_all('els=>els.map(e=>({tag:e.tagName,text:e.textContent.trim().slice(0,80),label:e.getAttribute("aria-label"),visible:!!e.getClientRects().length}))'))
                        boxes=[locator.evaluate('el=>{const b=el.getBoundingClientRect();return {x:b.x,y:b.y,right:b.right,bottom:b.bottom,width:b.width,height:b.height}}') for _,locator in controls]
                        assert boxes[0]['width']<=301 and all(b['width']>0 and b['height']>0 for b in boxes[:3]),(width,kind,boxes)
                        boxes=boxes if boxes[3]['width']>0 and boxes[3]['height']>0 else boxes[:3]
                        assert max(b['y'] for b in boxes)<min(b['bottom'] for b in boxes) and all(a['right']<=b['x']+2 for a,b in zip(boxes,boxes[1:])),(width,kind,boxes)
                    assert page.locator('.sb-header [data-unified-scope]').is_hidden()
                    assert page.locator('.sb-header [data-unified-scope-tab=all]').get_attribute('aria-pressed')=='true'
                    geometry_cases.append({'viewport':[width,height],'kind':kind,'width':geometry['width']})
            print(json.dumps({'phase':'stage68-source-layout','browser':args.browser,'cases':geometry_cases}),flush=True)
            page.set_viewport_size({'width':820,'height':1180})
            select_source(page,'ordinary')
            assert main_shelf.is_hidden() and page.locator('#novel-list').is_visible()
            assert page.locator('[data-standalone-source-select]').get_attribute('aria-controls')=='novel-list'
            assert page.locator('.standalone-main-query').is_hidden()
            page.locator('#library-toolbar-menu-btn').click()
            native_menu=page.locator('.control-toolbar-menu[open]')
            keys=native_menu.locator('[data-standalone-menu]').evaluate_all('els=>els.map(el=>el.dataset.standaloneMenu)')
            expected=['temporary','remote','sources','recent','backup','jobs','search-source']
            if page.evaluate('typeof window.showDirectoryPicker === "function"'):expected.insert(1,'folder')
            assert keys==expected,keys
            assert native_menu.locator('.standalone-menu-status').is_visible()
            native_menu.locator('[data-standalone-menu=sources]').click()
            assert workspace.is_visible() and connected_panel(page).get_attribute('open') is not None
            close_workspace(page)
            wait_condition(page,'document.activeElement?.id==="library-toolbar-menu-btn"',timeout=5000)
            # Stage 64: actual production window and common card DOM on a
            # disposable fixture; no imports, provider calls or catalog writes.
            fixture=pathlib.Path(__file__).with_name('stage64-browser.js').read_text()
            stage64=page.evaluate('async base=>{'+fixture+';return stage64WindowFixture({...await import(base+"unified-window.mjs"),...await import(base+"unified-card.mjs")});}',base)
            print(json.dumps({'phase':'stage64-bounded-card-window','browser':args.browser,**stage64}),flush=True)
            tree_fixture=pathlib.Path(__file__).with_name('stage68-browser.js').read_text()
            tree_report=page.evaluate('async base=>{'+tree_fixture+';return stage68TreeFixture({...await import(base+"unified-navigation.mjs"),...await import(base+"unified-filters.mjs")});}',base)
            print(json.dumps({'phase':'stage68-multibranch-tree','browser':args.browser,**tree_report}),flush=True)
            # The original file-add path owns the three extra source actions.
            importer=open_import(page)
            # Stage 135 Fix4: the remote/status wrapper may have zero height in local mode.
            import_extras=importer.locator('[data-standalone-import-actions]')
            assert import_extras.count()==1,('import extras ownership',import_extras.count())
            assert importer.locator('.local-import-drop').is_visible()
            advanced=importer.locator('.standalone-import-advanced');assert advanced.is_visible() and advanced.get_attribute('open') is None
            advanced.locator('summary').click();assert advanced.locator('select').is_visible()
            advanced.locator('summary').click();assert advanced.locator('select').is_hidden()
            source_tabs=importer.locator('[data-standalone-source-tabs]')
            assert source_tabs.locator('button').evaluate_all('nodes=>nodes.map(n=>n.dataset.importSource)')==['device','remote']
            assert source_tabs.locator('[data-import-source=device]').get_attribute('aria-pressed')=='true'
            assert importer.locator('.local-import-drop').is_visible() and importer.locator('[data-standalone-remote-library]').is_hidden()
            source_tabs.locator('[data-import-source=remote]').click()
            assert importer.locator('.local-import-drop').is_hidden() and importer.locator('[data-standalone-remote-library]').is_visible()
            assert source_tabs.locator('[data-import-source=remote]').get_attribute('aria-pressed')=='true'
            assert import_extras.is_visible(), 'remote import actions must be visible in remote mode'
            assert advanced.is_hidden(), 'local advanced controls must be hidden in remote mode'
            assert importer.locator('.standalone-provider-list > button:visible').count()==7, 'expected generic remote browser and six providers'
            assert importer.locator('.standalone-provider-list > button').evaluate_all('nodes=>nodes.every((n,i)=>i===0||n.getBoundingClientRect().top>=nodes[i-1].getBoundingClientRect().bottom)')
            assert importer.locator('.standalone-provider-list > button').evaluate_all('nodes=>nodes.every(n=>getComputedStyle(n,"::before").maskImage!=="none")')
            source_tabs.locator('[data-import-source=device]').click()
            assert importer.locator('[data-standalone-temporary]').is_visible()
            assert importer.locator('.local-import-drop .local-import-actions > button:visible').count()==(3 if importer.locator('#local-add-folder').is_visible() else 2)
            assert importer.locator('#standalone-quick-read-btn').is_hidden()
            assert importer.locator('[data-standalone-remote-library]').is_hidden()
            assert source_tabs.locator('[data-import-source=device]').get_attribute('aria-pressed')=='true'
            assert page.locator('[data-standalone-import-actions]').count()==1
            # One real registration block moves between native import and source management.
            registration=page.locator('[data-standalone-registration-actions]')
            assert registration.count()==1
            assert importer.locator('[data-standalone-registration-actions]').count()==1
            assert registration.is_hidden()
            advanced.locator('summary').click()
            page.evaluate('window.__stage72Registration=document.querySelector("[data-standalone-registration-actions]")')
            if importer.locator('[data-standalone-link-file]').count():
                # Simulate only cancellation of the OS picker, not persistence.
                page.evaluate("""()=>{window.__stage72Picker=window.showOpenFilePicker;window.showOpenFilePicker=()=>new Promise((_,reject)=>{window.__stage72Cancel=()=>reject(new DOMException('Cancelled','AbortError'));});}""")
                try:
                    importer.locator('[data-standalone-link-file]').click()
                    assert importer.locator('#local-add-files').is_disabled()
                    assert importer.locator('[aria-controls=local-import-view-storage]').is_disabled()
                    assert importer.get_by_role('button',name='닫기',exact=True).is_disabled()
                    page.keyboard.press('Escape');assert importer.is_visible()
                    page.evaluate('window.__stage72Cancel()')
                    wait_condition(page, '!window.TxtReaderRebuild.standaloneSourceRegistrationBusy()',timeout=15000)
                    assert importer.locator('#local-add-files').is_enabled()
                finally:
                    page.evaluate('window.__stage72Cancel?.();window.showOpenFilePicker=window.__stage72Picker;delete window.__stage72Picker;delete window.__stage72Cancel;')
            importer.locator('[aria-controls=local-import-view-storage]').click()
            assert registration.is_hidden()
            importer.locator('[aria-controls=local-import-view-import]').click()
            assert page.evaluate('window.__stage72Registration===document.querySelector("[data-standalone-registration-actions]")')
            print(json.dumps({'phase':'stage72-import-registration','browser':args.browser,'singleControlOwner':True,'importViewReuse':True}),flush=True)
            print(json.dumps({'phase':'stage53-contextual-shelf-actions','browser':args.browser,'viewports':4,'nativeMenu':True,'nativeImport':True,'searchEntry':True,'noHeaderPanel':True}),flush=True)
            # Stage 19: switch already-mounted controls without a reload or
            # replacing the user's titles, profile names, or typed values.
            locale_check=page.evaluate("""async base=>{
              const app=window.TxtReaderRebuild,m=await import(base+'scripts/rebuild/features/settings/site-language-runtime.mjs');await m.ensureEnglishMap();
              const button=document.querySelector('#local-import-title'),summary=document.querySelector('[data-standalone-recent] summary'),filter=document.querySelector('[data-unified-filter]');
              const original=app.state.prefs.siteLanguage;const sample=document.createElement('span');sample.setAttribute('data-user-content','');sample.textContent='파일·폴더 가져오기';document.body.append(sample);
              const input=document.createElement('input');input.value='최근 독서 및 이어 읽기';document.body.append(input);
              const results=[];try{for(const language of ['site:ja','site:de','en','ko']){app.state.prefs.siteLanguage=language;await m.loadSiteLanguagePacks(app);m.applySiteLanguage(app);results.push([button.textContent,summary.textContent,filter.getAttribute('aria-label'),sample.textContent,input.value]);}}
              finally{sample.remove();input.remove();app.state.prefs.siteLanguage=original;await m.loadSiteLanguagePacks(app);m.applySiteLanguage(app);}
              return results;
            }""",base)
            assert [r[:3] for r in locale_check]==[['ファイル・フォルダーを取り込む','最近の読書と続きから読む','検索対象'],['Dateien und Ordner importieren','Zuletzt gelesen und weiterlesen','Suchbereich'],['Import files & folders','Recent reading & resume','Search source'],['파일·폴더 가져오기','최근 독서 및 이어 읽기','검색 대상']],locale_check
            assert all(r[3:]==['파일·폴더 가져오기','최근 독서 및 이어 읽기'] for r in locale_check),locale_check
            print(json.dumps({'phase':'stage19-language-switch','browser':args.browser,'languages':4,'userContentPreserved':True}),flush=True)
            # Deferred backup UI and connected-source pagination against real DOM/IDB.
            importer.get_by_role('button',name=re.compile(r'^(닫기|Close)$')).click()
            importer.wait_for(state='detached',timeout=15000)
            assert page.locator('[data-standalone-import-home] [data-standalone-import-actions]').count()==1
            assert page.locator('[data-standalone-import-actions]').is_hidden()
            assert connected_panel(page).locator('[data-standalone-registration-actions]').count()==1
            assert page.evaluate('window.__stage72Registration===document.querySelector("[data-standalone-registration-actions]")')
            page.evaluate('delete window.__stage72Registration')
            backup_group=page.locator('.standalone-backup-group')
            assert backup_group.get_attribute('data-standalone-backup')=='idle'
            assert backup_group.locator('.standalone-source-panel').count()==0
            menu_action(page,'backup')
            wait_condition(page, 'document.querySelector(".standalone-backup-group")?.dataset.standaloneBackup === "ready"',timeout=30000)
            assert backup_group.locator('.standalone-backup-subgroup').count()==3
            assert workspace.get_attribute('data-standalone-management')=='true'
            assert connected_panel(page).is_hidden() and workspace.locator('[data-standalone-recent]').is_hidden()
            assert backup_group.locator('.standalone-backup-nav.local-import-nav').is_visible()
            assert backup_group.locator('.standalone-backup-destinations.local-import-nav').is_visible()
            assert backup_group.locator('.standalone-source-panel').count()==13
            # Stage 132: all thirteen panels, purpose views and a real staged job
            # that can be cancelled while its parent menu is collapsed.
            for purpose,count in [('restore',3),('sync',6),('jobs',0),('backup',3)]:
                backup_group.locator(f'[data-backup-view={purpose}]').click()
                assert backup_group.locator('.standalone-source-panel:visible').count()==count,(purpose,count)
                assert backup_group.locator(f'[data-backup-view={purpose}]').get_attribute('aria-pressed')=='true'
                if purpose in ('restore','backup'):
                    backup_group.locator('[data-backup-destination=remote]').click()
                    assert backup_group.locator('.standalone-source-panel:visible').count()==4
                    assert backup_group.locator('[data-standalone-ordinary-backup]').is_hidden()
                    backup_group.locator('[data-backup-destination=local]').click()
                    assert backup_group.locator('.standalone-source-panel:visible').count()==3
            backup_group.locator('[data-backup-view=sync]').click()
            policy=page.evaluate("""async base=>{const {syncDialogAllowsRun}=await import(base+'portable-sync.mjs');const owner=document.querySelector('[data-backup-group=sync] details'),other=document.createElement('dialog');owner.open=true;const auto=syncDialogAllowsRun(owner),manual=syncDialogAllowsRun(owner,{manual:true});document.body.append(other);other.showModal();const blocked=!syncDialogAllowsRun(owner,{manual:true});other.close();other.remove();owner.open=false;return {auto,manual,blocked};}""",base)
            assert policy=={'auto':False,'manual':True,'blocked':True},policy
            reading_cloud=backup_group.locator('[data-standalone-cloud-backup=reading]')
            assert reading_cloud.is_visible()
            reading_cloud.locator('summary').click()
            assert reading_cloud.locator('select').input_value()=='dropbox'
            assert reading_cloud.locator('[data-backup-purpose=backup]').is_visible()
            assert reading_cloud.locator('[data-backup-purpose=restore]').count()==2
            reading_cloud.locator('summary').click()
            dropbox_sync=backup_group.locator('[data-standalone-dropbox-sync]')
            assert dropbox_sync.is_visible()
            dropbox_sync.locator('summary').click()
            assert dropbox_sync.locator('select option').evaluate_all('opts=>opts.map(o=>o.value)')==['dropbox','box']
            assert dropbox_sync.locator('input[type=text]').count()==3
            assert dropbox_sync.locator('input[type=password]').count()==2
            assert dropbox_sync.locator('input[type=text]').first.get_attribute('placeholder')=='munloom-device-a.munloom-reading'
            enter_text(dropbox_sync.locator('input[type=password]').first,'fixture-sync-token')
            enter_text(dropbox_sync.locator('input[type=password]').last,'fixture-sync-passphrase')
            dropbox_sync.locator('select').select_option('box')
            assert dropbox_sync.locator('input[type=password]').evaluate_all('fields=>fields.every(f=>f.value==="")')
            assert dropbox_sync.locator('input[type=text]').last.get_attribute('placeholder')=='123456789'
            dropbox_sync.locator('select').select_option('dropbox')
            enter_text(dropbox_sync.locator('input[type=password]').first,'fixture-sync-token')
            enter_text(dropbox_sync.locator('input[type=password]').last,'fixture-sync-passphrase')
            dropbox_sync.locator('summary').click()
            wait_condition(page,'Array.from(document.querySelectorAll("[data-standalone-dropbox-sync] input[type=password]")).every(f=>f.value==="")',timeout=10000)
            print(json.dumps({'phase':'stage132-dropbox-sync-panel','browser':args.browser,'distinctDeviceFiles':True,'credentialsCleared':True}),flush=True)
            backup_group.locator('[data-backup-view=backup]').click()
            backup_group.locator('[data-backup-destination=remote]').click()
            cloud=backup_group.locator('[data-standalone-cloud-backup=portable]')
            cloud.locator('summary').click()
            assert cloud.locator('select').input_value()=='google'
            enter_text(cloud.locator('input[type=password]').first,'fixture-token')
            enter_text(cloud.locator('input[type=text]'),'fixture-id')
            enter_text(cloud.locator('input[type=password]').last,'fixture-passphrase')
            cloud.locator('select').select_option('dropbox')
            assert cloud.locator('input').evaluate_all('fields=>fields.every(f=>f.value==="")')
            assert cloud.get_by_text('Dropbox OAuth: files.content.read / files.content.write',exact=True).is_visible()
            enter_text(cloud.locator('input[type=password]').first,'fixture-box-switch-token')
            cloud.locator('select').select_option('box')
            assert cloud.locator('input').evaluate_all('fields=>fields.every(f=>f.value==="")')
            assert cloud.get_by_text('Box (Beta) · Read/write access token · 64 MiB / 2 MiB',exact=True).is_visible()
            cloud.locator('summary').click()
            backup_group.locator('[data-backup-destination=local]').click()
            print(json.dumps({'phase':'stage131-cloud-backup-ui','browser':args.browser,'readingPanel':True,'providerSwitchClearsSecrets':True}),flush=True)
            backup_group.locator('[data-backup-view=restore]').click()
            ordinary_backup=backup_group.locator('[data-standalone-ordinary-backup]');ordinary_backup.click()
            common_backup=page.locator('.local-import-dialog[open]:not([data-standalone-management])');common_backup.wait_for(timeout=15000)
            assert common_backup.locator('#local-import-view-backup').is_visible()
            common_backup.get_by_role('button',name=re.compile(r'^(닫기|Close)$')).click();common_backup.wait_for(state='detached',timeout=15000)
            backup_group.locator('[data-backup-view=backup]').click()
            local_split=backup_group.locator('[data-standalone-local-split]');local_split.locator('summary').click()
            assert local_split.locator('[data-backup-purpose=restore]').is_hidden()
            local_split.locator('[data-backup-purpose=backup]').first.click()
            monitor=page.locator('[data-standalone-jobs]');monitor.wait_for(timeout=15000)
            wait_condition(page,'!document.querySelectorAll("[data-standalone-local-split] [data-backup-purpose=backup]")[1]?.disabled && Number(document.querySelector("[data-standalone-jobs] progress")?.max)>1 && document.querySelector("[data-standalone-jobs] progress")?.hasAttribute("value")',timeout=45000)
            backup_group.locator('[data-backup-destination=remote]').click()
            assert local_split.is_hidden() and local_split.get_attribute('open') is not None
            assert monitor.locator('[data-backup-job-cancel]').is_enabled()
            backup_group.locator(':scope > summary').click()
            assert monitor.is_visible() and monitor.locator('[data-backup-job-cancel]').is_enabled()
            close_workspace(page)
            assert page.locator('#library-toolbar-menu-btn').get_attribute('data-standalone-job') is not None
            menu_action(page,'jobs')
            assert monitor.is_visible() and monitor.locator('[data-backup-job-cancel]').is_enabled()
            monitor.locator('[data-backup-job-open]').click()
            assert local_split.get_attribute('open') is not None and local_split.is_visible()
            backup_group.locator(':scope > summary').click()
            monitor.locator('[data-backup-job-cancel]').click()
            wait_condition(page,'!document.querySelector("[data-standalone-jobs] [data-backup-job-dismiss]").hidden',timeout=45000)
            monitor.locator('[data-backup-job-dismiss]').click();monitor.wait_for(state='hidden',timeout=10000)
            backup_group.locator(':scope > summary').click();local_split.locator('summary').click()
            assert backup_group.locator('.standalone-source-panel').count()==13
            print(json.dumps({'phase':'stage34-backup-purpose-monitor','browser':args.browser,'panels':12,'cancelWhileCollapsed':True}),flush=True)
            # Stage 23: real browser File/Blob and crypto with a create-only mock
            # storage endpoint. No actual account or remote writes.
            backup_group.locator('[data-backup-destination=remote]').click()
            split_panel=backup_group.locator('[data-standalone-remote-split]')
            split_panel.locator('summary').click()
            assert split_panel.locator('input[type=file]').is_visible()
            assert split_panel.locator('input[type=file]').get_attribute('multiple') is not None
            backup_group.locator('[data-backup-view=restore]').click()
            assert split_panel.locator('[data-split-checkpoint-delete]').is_hidden()
            assert split_panel.locator('[data-split-checkpoint-prepare]').is_hidden()
            assert split_panel.locator('input[type=file]').is_hidden()
            assert split_panel.locator('[data-backup-purpose=restore]').first.is_visible()
            backup_group.locator('[data-backup-view=backup]').click()
            split_panel.locator('summary').click()
            stage23=page.evaluate("""async base=>{
              const {prepareSplit,validateSplit}=await import(base+'split-backup.mjs'),{createSplitTransfer}=await import(base+'remote-split.mjs'),{hashBlob}=await import(base+'source-store.mjs');
              const body=new Blob(['TXT-READER-LOCAL-BACKUP/1\\nfixture']),payload=new Blob([body,await hashBlob(body)]),stage={count:1,bytes:payload.size,stream(){return payload.stream();},isComplete(){return true;},async cleanup(){}};
              const prepared=await prepareSplit({metadata:async()=>null,prepare:async()=>stage,sources:async()=>[]});const part=await prepared.nextPart(),manifest=await prepared.nextPart();await prepared.cleanup();
              const remote=new Map(),calls=[];let lost=true;const transfer=async({url,method,body})=>{calls.push({url,method});if(method==='GET')return remote.has(url)?new Response(remote.get(url)):new Response(null,{status:404});if(remote.has(url))return new Response(null,{status:412});remote.set(url,body);if(lost){lost=false;throw Error('fixture response lost');}return new Response(null,{status:201});};
              const session=()=>createSplitTransfer({directory:'https://fixture.invalid/backup/',origin:location.origin,transfer,passphrase:'browser fixture passphrase'});let interrupted=false;try{await session().upload([part,manifest]);}catch(e){interrupted=String(e.message).includes('response lost');}
              const result=await session().upload([manifest,part]),download=await session().manifest(result.set),f=await session().part(result.set,0);await validateSplit([download.file,f]);
              return {interrupted,uploaded:result.uploaded,skipped:result.skipped,manifestLast:calls.filter(x=>x.method==='PUT').at(-1).url.endsWith('.munloom-set'),encrypted:(await [...remote.values()][0].text()).startsWith('MUNLOOM-ENCRYPTED/1')};
            }""",base)
            assert stage23=={'interrupted':True,'uploaded':1,'skipped':1,'manifestLast':True,'encrypted':True},stage23
            print(json.dumps({'phase':'stage23-remote-split-resume','browser':args.browser,**stage23}),flush=True)
            # Stage 26: distinct cloud split panel, credentials and source IDs.
            cloud_split=backup_group.locator('[data-standalone-cloud-split]')
            cloud_split.locator('summary').click()
            assert cloud_split.locator('select').count()==1
            assert cloud_split.locator('select option').evaluate_all('opts=>opts.map(o=>o.value)')==['google','onedrive','dropbox','box']
            assert cloud_split.locator('input[type=password]').count()==2
            assert cloud_split.locator('#standalone-cloud-split-files').is_visible()
            assert cloud_split.locator('[data-remote-split-direct]').count()==1
            enter_text(cloud_split.locator('input[type=password]').first, 'fixture-write-token')
            cloud_split.locator('select').select_option('onedrive')
            assert cloud_split.locator('input[type=password]').first.input_value()==''
            # Stage 135 Fix5: provider eligibility and workspace purpose are independent.
            disk_supported=page.evaluate("async base=>(await import(base+'source-store.mjs')).supportsDiskText()",base)
            restore_button=cloud_split.locator('[data-dropbox-split-restore]')
            assert restore_button.count()==1
            assert backup_group.get_attribute('data-backup-purpose')=='backup'
            cloud_split.locator('select').select_option('box')
            assert restore_button.is_hidden(), 'restore action must stay hidden in backup mode'
            assert cloud_split.locator('[data-remote-split-direct]').is_visible()
            backup_group.locator('[data-backup-view=restore]').click()
            assert backup_group.get_attribute('data-backup-purpose')=='restore'
            assert cloud_split.is_visible() and cloud_split.get_attribute('open') is not None
            assert cloud_split.locator('[data-remote-split-direct]').is_hidden()
            for provider_name in ('box','google','onedrive','dropbox','box'):
                cloud_split.locator('select').select_option(provider_name)
                expected=bool(disk_supported and provider_name in ('dropbox','box'))
                assert restore_button.is_visible()==expected,(provider_name,disk_supported,restore_button.get_attribute('hidden'),backup_group.get_attribute('data-backup-purpose'))
            backup_group.locator('[data-backup-view=backup]').click()
            assert backup_group.get_attribute('data-backup-purpose')=='backup'
            assert restore_button.is_hidden() and cloud_split.locator('[data-remote-split-direct]').is_visible()
            cloud_split.locator('summary').click()
            print(json.dumps({'phase':'stage26-cloud-split-panel','browser':args.browser,'providers':4,'credentialsCleared':True}),flush=True)
            # Stage 25: production staged exporter on the current browser DB,
            # create-only mock transport, one lost response, real File/Blob.
            assert split_panel.locator('[data-remote-split-direct]').count()==1
            stage25=page.evaluate("""async base=>{
              const {createSplitTransfer}=await import(base+'remote-split.mjs'),{validateSplit}=await import(base+'split-backup.mjs');
              const objects=new Map(),puts=[];let lose=true;
              const transfer=async({url,method,body,signal})=>{signal?.throwIfAborted();if(method==='GET')return objects.has(url)?new Response(objects.get(url)):new Response(null,{status:404});puts.push(url);if(objects.has(url))return new Response(null,{status:412});objects.set(url,body);if(lose){lose=false;throw new TypeError('fixture response lost');}return new Response(null,{status:201});};
              const session=createSplitTransfer({directory:'https://fixture.invalid/direct/',origin:location.origin,transfer});const result=await session.uploadDirect();
              const {file,data}=await session.manifest(result.set),parts=[];for(let i=0;i<data.parts.length;i++)parts.push(await session.part(result.set,i));await validateSplit([file,...parts]);
              return {retries:result.retries,skipped:result.skipped,parts:result.parts,manifestLast:puts.at(-1).endsWith('.munloom-set'),uniqueUploads:new Set(puts).size===puts.length};
            }""",base)
            assert stage25['retries']==1 and stage25['skipped']==1 and stage25['parts']>=1 and stage25['manifestLast'] and stage25['uniqueUploads'],stage25
            print(json.dumps({'phase':'stage25-direct-split','browser':args.browser,**stage25}),flush=True)
            # Stage 27: production staged exporter, real IndexedDB and Web Locks.
            # Reopen a checkpoint object without re-preparing; remote fixture only.
            stage27=page.evaluate("""async base=>{
              const {createSplitCheckpoint}=await import(base+'split-checkpoint.mjs'),{createSplitTransfer}=await import(base+'remote-split.mjs');
              if(!navigator.locks?.request)return {supported:false};
              const first=createSplitCheckpoint(),remote=new Map(),puts=[];let lost=true;
              const directory='https://fixture.invalid/checkpoint/';
              const session=()=>createSplitTransfer({directory,origin:location.origin,transfer:async({url,method,body,signal})=>{signal?.throwIfAborted();if(method==='GET')return remote.has(url)?new Response(remote.get(url)):new Response(null,{status:404});puts.push(url);if(remote.has(url))return new Response(null,{status:412});remote.set(url,body);if(lost){lost=false;throw new TypeError('fixture lost response');}return new Response(null,{status:201});}});
              try{const prepared=await first.prepare();let interrupted=false;try{await first.resume(session(),{target:directory});}catch(e){interrupted=e.message.includes('transport interrupted');}
                const reopened=createSplitCheckpoint(),job=await reopened.status(),result=await reopened.resume(session(),{target:directory});await reopened.clear();
                return {supported:true,interrupted,ready:job.ready,sameSet:prepared.set===result.set,skipped:result.skipped,uploaded:result.uploaded,manifestLast:puts.at(-1).endsWith('.munloom-set'),cleared:(await reopened.status())===null};
              }finally{await first.clear();}
            }""",base)
            if stage27['supported']:
                assert stage27['interrupted'] and stage27['ready'] and stage27['sameSet'] and stage27['skipped']==1 and stage27['uploaded']>=1 and stage27['manifestLast'] and stage27['cleared'],stage27
            print(json.dumps({'phase':'stage27-resumable-split-checkpoint','browser':args.browser,**stage27}),flush=True)
            # Stage 40: actual browser IndexedDB/Web Locks/WebCrypto with a mock provider.
            stage40_fixture="""async ({base,expired})=>{
              const {createSplitCheckpoint,splitCheckpointStorage}=await import(base+'split-checkpoint.mjs'),{createSplitTransfer}=await import(base+'remote-split.mjs'),{createCloudSplitAdapter,CLOUD_SPLIT_DIRECTORY}=await import(base+'cloud-split.mjs'),{prepareSplit}=await import(base+'split-backup.mjs'),{hashBlob}=await import(base+'source-store.mjs');
              if(!navigator.locks?.request)return {supported:false};
              const body=new Blob([new Uint8Array(1024*1024).fill(97)]),prepare=({signal})=>prepareSplit({metadata:async()=>null,signal,sources:async()=>[],prepare:async()=>({count:1,bytes:body.size,stream:()=>body.stream(),isComplete:()=>true,async cleanup(){}})}),fresh=()=>createSplitCheckpoint({prepare});
              const first=fresh(),ac=new AbortController(),sessions=new Map(),objects=new Map(),folderId='folder-fixture',target='fixture account and folder',passphrase='browser fixture passphrase';let serial=0,interrupted=false,resumed=false,approvals=0,restarted=false;
              const json=(value,status=200)=>new Response(JSON.stringify(value),{status}),missing=()=>new Response(null,{status:404});
              const fetcher=async(url,init)=>{const u=new URL(url);init.signal?.throwIfAborted();
                if(u.origin==='https://graph.microsoft.com'){
                  if(u.pathname.endsWith('/'+folderId))return json({id:folderId,folder:{}});
                  const name=u.pathname.split(':/')[1].split(':')[0],row=[...objects.values()].find(o=>o.name===name);
                  if(init.method==='GET')return row?json({id:row.id,name:row.name,size:row.body.size,file:{},parentReference:{id:folderId},'@microsoft.graph.downloadUrl':'https://fixture.1drv.com/download/'+row.id}):missing();
                  const id='f-'+(++serial);sessions.set(id,{name,parts:[],offset:0});return json({uploadUrl:'https://fixture.1drv.com/upload/'+id});
                }
                if(init.headers?.Authorization)throw Error('Token forwarded to data host');
                const id=u.pathname.split('/').at(-1);if(u.pathname.startsWith('/download/'))return new Response(objects.get(id).body);
                const session=sessions.get(id);if(init.method==='GET')return expired&&id==='f-1'?missing():json({nextExpectedRanges:[session.offset+'-']});
                const [,a,b,total]=init.headers['Content-Range'].match(/^bytes ([0-9]+)-([0-9]+)\\/([0-9]+)$/).map(Number);if(a!==session.offset)throw Error('Replayed unconfirmed bytes');
                if(!interrupted){interrupted=true;session.parts.push(await init.body.slice(0,320*1024).arrayBuffer());session.offset=320*1024;ac.abort();throw new DOMException('fixture interrupted','AbortError');}
                if(a===320*1024)resumed=true;if(expired&&id==='f-2'&&a===0)restarted=true;session.parts.push(await init.body.arrayBuffer());session.offset=b+1;if(session.offset<total)return json({nextExpectedRanges:[session.offset+'-']},202);
                const wire=new Blob(session.parts);objects.set(id,{id,name:session.name,body:wire});return json({id,name:session.name,size:wire.size},201);
              };
              const session=()=>createSplitTransfer({directory:CLOUD_SPLIT_DIRECTORY,origin:location.origin,passphrase,transfer:createCloudSplitAdapter({provider:'onedrive',folderId,token:'fixture-token'},fetcher)}),opts={target,encrypted:true,persistSession:true,...(expired?{confirmExpired:()=>{approvals++;return true;}}:{})};
              let phase='prepare';
              try{await first.prepare();phase='interrupt';let stopped=false;try{await first.resume(session(),{...opts,signal:ac.signal});}catch(e){if(e.name!=='AbortError')throw e;stopped=true;}
                phase='read persisted ciphertext';const job=await first.status(),saved=await splitCheckpointStorage.uploadRecord(job.set,job.target),savedHash=await hashBlob(saved.wire);
                phase='resume or replace session';const result=await fresh().resume(session(),opts),after=await splitCheckpointStorage.uploadRecord(job.set,job.target);
                phase='verify uploaded bytes';return {supported:true,stopped,resumed,exactCiphertext:savedHash===await hashBlob([...objects.values()][0].body),cleared:after===null,uploaded:result.uploaded,creates:serial,manifestLast:[...objects.values()].at(-1).name.endsWith('.munloom-set'),...(expired?{approvals,restarted}:{})};
              }catch(e){throw Error('Encrypted upload fixture '+phase+': '+String(e?.message||e));}finally{await first.clear();}
            }"""
            stage40=page.evaluate(stage40_fixture,{'base':base,'expired':False})
            if stage40['supported']:
                assert stage40=={'supported':True,'stopped':True,'resumed':True,'exactCiphertext':True,'cleared':True,'uploaded':2,'creates':2,'manifestLast':True},stage40
            print(json.dumps({'phase':'stage40-encrypted-upload-journal','browser':args.browser,**stage40}),flush=True)
            stage50=page.evaluate(stage40_fixture,{'base':base,'expired':True})
            if stage50['supported']:
                assert stage50=={'supported':True,'stopped':True,'resumed':False,'exactCiphertext':True,'cleared':True,'uploaded':2,'creates':3,'manifestLast':True,'approvals':1,'restarted':True},stage50
            print(json.dumps({'phase':'stage50-expired-upload-session','browser':args.browser,**stage50}),flush=True)

            backup_group.locator(':scope > summary').click();backup_group.locator(':scope > summary').click()
            assert backup_group.locator('.standalone-source-panel').count()==13
            backup_group.locator(':scope > summary').click()
            close_workspace(page)
            connected=connected_panel(page)
            fixture_tokens=page.evaluate("""async base=>{const m=await import(base+'source-store.mjs'),tokens=[];for(let i=0;i<105;i++){const token=m.newToken();tokens.push(token);await m.saveSource({token,kind:'folder',name:'Shelf fixture '+i,createdAt:i});}return tokens;}""",base)
            try:
                menu_action(page,'sources')
                assert connected.is_visible() and connected.get_attribute('open') is not None
                assert backup_group.is_hidden() and workspace.locator('[data-standalone-recent]').is_hidden()
                wait_condition(page, 'document.querySelectorAll(".standalone-source-list .standalone-source-row").length === 50',timeout=20000)
                paging=connected.locator('.standalone-source-paging')
                paging.locator('button').last.click();assert connected.locator('.standalone-source-row').count()==50
                paging.locator('button').last.click();assert connected.locator('.standalone-source-row').count()==5
                assert paging.locator('button').last.is_disabled()
                query=connected.locator('input[type=search]');query.click();query.press_sequentially('Shelf fixture 104')
                wait_condition(page, 'document.querySelectorAll(".standalone-source-list .standalone-source-row").length === 1',timeout=15000)
                assert 'Shelf fixture 104' in connected.locator('.standalone-source-row').first.inner_text()
                source_menu=connected.locator('[data-source-menu]')
                source_menu.click()
                source_actions=connected.locator('[data-source-action-view]')
                assert source_actions.is_visible()
                assert source_actions.locator('[data-unified-action]').count()==3
                assert source_actions.locator('[data-unified-action=remove]').inner_text()=='연결 기록 제거'
                assert source_actions.locator('[data-unified-action=copy]').count()==0
                assert page.locator('dialog[open]').count()==1
                assert page.evaluate('window.TxtReaderRebuild.state.libraryActionTarget==null')
                page.keyboard.press('Escape');assert source_actions.is_hidden()
                assert source_menu.evaluate('el=>document.activeElement===el')
                source_menu.click();page.evaluate('window.dispatchEvent(new Event("munloom-source-change"))')
                assert source_actions.is_hidden()
                print(json.dumps({'phase':'stage73-connected-actions','browser':args.browser,'singleDialog':True,'focusRestored':True,'staleActionClosed':True}),flush=True)
                connected.locator(':scope > summary').click()
                wait_condition(page, 'document.querySelectorAll(".standalone-source-list .standalone-source-row").length === 0',timeout=15000)
                query.evaluate('(el)=>el.value=""')
            finally:
                page.evaluate("""async ({base,tokens})=>{const m=await import(base+'source-store.mjs');for(const token of tokens)await m.forgetSource(token);}""",{'base':base,'tokens':fixture_tokens})
            print(json.dumps({'phase':'stage14-deferred-tools-and-connected-pagination','browser':args.browser}),flush=True)
            close_workspace(page)
            # Real IndexedDB transaction and a same-origin OAuth return fixture.
            stage13=page.evaluate("""async base=>{
              const m=await import(base+'remote-index.mjs'),oauth=await import(base+'microsoft-oauth.mjs');
              const profile={id:crypto.randomUUID(),label:'Fixture',scope:'account-A',provider:'dav-basic',endpoint:'https://fixture.invalid/books/'};
              const index={schema:1,identity:m.indexIdentity(profile,location.origin),at:1,truncated:false,pages:1,rows:[{key:profile.endpoint+'Novel.txt',name:'Novel.txt',trail:[],path:profile.endpoint,readable:true,size:10}]};
              const storage=m.createRemoteIndexStore();await storage.put(profile,index);try{const saved=await storage.get(profile);const isolated=await storage.get({...profile,scope:'account-B'});const request=await oauth.createMicrosoftRequest(profile.id);return {hits:m.searchIndex(saved,'novel').total,isolated:isolated===null,redirect:request.redirect,pkce:new URL(request.url).searchParams.get('code_challenge_method')};}finally{await storage.remove(profile);}
            }""",base)
            assert stage13=={'hits':1,'isolated':True,'redirect':url+'microsoft-oauth-return.html','pkce':'S256'},stage13
            # Stage 22: real IndexedDB conditional replacement using an authenticated-listing fixture.
            stage22=page.evaluate("""async base=>{
              const m=await import(base+'remote-index.mjs'),profile={id:crypto.randomUUID(),label:'Stage22',scope:'fixture',provider:'dav-basic',endpoint:'https://fixture.invalid/books/'};
              const folder=profile.endpoint+'sub/',other=profile.endpoint+'other/',row=(key,name,trail)=>({key,name,trail,path:trail.at(-1)||profile.endpoint,readable:true,size:10});
              const index={schema:1,identity:m.indexIdentity(profile,location.origin),at:1,truncated:false,pages:3,rows:[row(folder+'Old.txt','Old.txt',[folder]),row(other+'Keep.txt','Keep.txt',[other])]};
              const storage=m.createRemoteIndexStore(),cap={key:folder,name:'sub',folder:true};let calls=0;
              const session={async list(args){calls++;if(args.root)return {trail:[],entries:[cap],path:profile.endpoint,hasNext:false};if(args.folder!==cap)throw Error('Unverified folder capability');return {trail:[folder],entries:[{key:folder+'New.txt',name:'New.txt',folder:false,readable:true,size:20}],path:folder,hasNext:false};}};
              await storage.put(profile,index);try{const old=await storage.get(profile),r=await m.refreshRemoteIndexFolder(session,profile,old,[folder],{origin:location.origin});await storage.replace(profile,old,r.index);const saved=await storage.get(profile);let conflict=false;try{await storage.replace(profile,old,r.index);}catch(e){conflict=String(e.message).includes('changed');}return {calls,added:r.added,removed:r.removed,keep:m.searchIndex(saved,'Keep').total,old:m.searchIndex(saved,'Old').total,new:m.searchIndex(saved,'New').total,conflict};}finally{await storage.remove(profile);}
            }""",base)
            assert stage22=={'calls':2,'added':1,'removed':1,'keep':1,'old':0,'new':1,'conflict':True},stage22
            print(json.dumps({'phase':'stage22-incremental-index-idb','browser':args.browser,**stage22}),flush=True)
            # Stage 28: complete change discovery, fail-closed provider marker and real IDB CAS.
            stage28=page.evaluate("""async base=>{
              const m=await import(base+'remote-index.mjs'),profile={id:crypto.randomUUID(),label:'Stage28',scope:'fixture',provider:'dav-basic',endpoint:'https://fixture.invalid/books/'};
              const folder=profile.endpoint+'new/',cap={key:folder,name:'new',folder:true},file=(key,name,size=10)=>({key,name,folder:false,size,readable:true});
              const old={schema:1,identity:m.indexIdentity(profile,location.origin),at:1,truncated:true,pages:1,rows:[{key:profile.endpoint+'Gone.txt',name:'Gone.txt',trail:[],path:profile.endpoint,readable:true,size:10}]};
              const storage=m.createRemoteIndexStore();let calls=0,incomplete=false;
              const session={async list(args){calls++;if(args.root)return {trail:[],entries:[cap],path:profile.endpoint,hasNext:false};if(args.folder!==cap)throw Error('Unverified folder capability');return {trail:[folder],entries:[file(folder+'Added.txt','Added.txt')],path:folder,hasNext:false,...(incomplete?{complete:false}:{})};}};
              await storage.put(profile,old);try{const previous=await storage.get(profile);incomplete=true;let rejected=false;try{await m.detectRemoteIndexChanges(session,profile,previous,{origin:location.origin});}catch(e){rejected=String(e.message).includes('Incomplete');}const retained=JSON.stringify(await storage.get(profile))===JSON.stringify(previous);incomplete=false;calls=0;const r=await m.detectRemoteIndexChanges(session,profile,previous,{origin:location.origin});await storage.replace(profile,previous,r.index);const saved=await storage.get(profile);let conflict=false;try{await storage.replace(profile,previous,r.index);}catch(e){conflict=String(e.message).includes('changed');}return {calls,added:r.added,removed:r.removed,rejected,retained,conflict,truncated:saved.truncated,hits:m.searchIndex(saved,'Added').total};}finally{await storage.remove(profile);}
            }""",base)
            assert stage28=={'calls':4,'added':1,'removed':1,'rejected':True,'retained':True,'conflict':True,'truncated':False,'hits':1},stage28
            print(json.dumps({'phase':'stage28-index-change-detection-idb','browser':args.browser,**stage28}),flush=True)
            stage32=page.evaluate("""async base=>{
              const m=await import(base+'remote-index.mjs'),jobs=await import(base+'backup-jobs.mjs');
              const profile={id:crypto.randomUUID(),label:'Stage32',scope:'fixture',provider:'dav-basic',endpoint:'https://fixture.invalid/books/'};
              const index={schema:1,identity:m.indexIdentity(profile,location.origin),at:1,truncated:false,pages:1,rows:[]},store=m.createRemoteIndexStore();
              const rev=await store.revision();await store.put(profile,index,{expectedRevision:rev});const old=await store.revision();await store.remove(profile);
              let stale=false;try{await store.put(profile,index,{expectedRevision:old});}catch(e){stale=String(e.message).includes('changed');}
              const release=await jobs.acquireBackupJob();let conflict=false;try{await jobs.acquireBackupJob();}catch(e){conflict=e.code==='BACKUP_BUSY';}finally{release();}
              return {stale,conflict,absent:await store.get(profile)===null};
            }""",base)
            assert stage32=={'stale':True,'conflict':True,'absent':True},stage32
            print(json.dumps({'phase':'stage32-data-safety-idb','browser':args.browser,**stage32}),flush=True)
            # Stage 33: actual provider adapter with in-memory responses and real IDB metadata.
            stage33=page.evaluate("""async base=>{
              const m=await import(base+'remote-index.mjs'),{createCloudLibrary}=await import(base+'cloud-library.mjs');
              const profile={id:crypto.randomUUID(),label:'Stage33',scope:'fixture',provider:'google'},store=m.createRemoteIndexStore();
              const dir=(id,parent='root-id')=>({id,name:id,mimeType:'application/vnd.google-apps.folder',parents:[parent]});let calls=0;
              const session=createCloudLibrary({provider:'google',credentials:{bearer:'fixture-token'}},async url=>{const u=new URL(url);if(u.pathname.endsWith('/root'))return Response.json(dir('root-id'));calls++;const parent=u.searchParams.get('q').split("'")[1];if(parent==='root-id'){const next=u.searchParams.has('pageToken');return Response.json({files:[dir(next?'b':'a')],...(!next?{nextPageToken:'next'}:{})});}return Response.json({files:[{id:parent+'-book',name:parent+'.txt',parents:[parent],mimeType:'text/plain',size:'10',version:'1'}]});});
              try{const first=await m.buildRemoteIndex(session,profile,{origin:location.origin});await store.put(profile,first);const prior=await store.get(profile);const r=await m.detectRemoteIndexChanges(session,profile,prior,{origin:location.origin});await store.replace(profile,prior,r.index);
                const rows=Array.from({length:5000},(_,i)=>({name:'Novel '+i+'.txt',key:String(i)})),page=m.createIndexSearch({rows,truncated:false},'novel');const last=page(4900);
                return {calls,build:first.pages,refresh:r.pages,count:(await store.get(profile)).rows.length,first:page().results.length,last:last.results.at(-1).key,hasNext:last.hasNext,total:last.total};
              }finally{session.close();await store.remove(profile);}
            }""",base)
            assert stage33=={'calls':9,'build':4,'refresh':5,'count':2,'first':100,'last':'4999','hasNext':False,'total':5000},stage33
            print(json.dumps({'phase':'stage33-remote-shelf','browser':args.browser,**stage33}),flush=True)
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
            # Stage 20: use an isolated static origin and real app UI. Only the
            # popup SDK URL is replaced in a temporary integrity-sealed copy.
            # The main offline qualification still uses the unmodified build.
            google_site=pathlib.Path(temp)/'google-fixture-site'
            google_manifest=prepare_google_fixture_site(site,google_site)
            google_root=pathlib.Path(temp)/'google-fixture-www';google_root.mkdir()
            if base=='/':google_webroot=google_site
            else:
                google_dest=google_root/base.strip('/');google_dest.parent.mkdir(parents=True,exist_ok=True);google_dest.symlink_to(google_site,target_is_directory=True);google_webroot=google_root
            google_server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(google_webroot)));google_server.fixture_gets=[];threading.Thread(target=google_server.serve_forever,daemon=True).start()
            google_url=f'http://127.0.0.1:{google_server.server_port}{base}'
            google_allowed=set(google_manifest['files'])|{'sw.js','standalone-assets.json'}
            google_external=re.compile(r'^https?://(?!127\.0\.0\.1:(?:'+str(server.server_port)+'|'+str(google_server.server_port)+r')/)')
            google_route=lambda route:route.abort()
            google_page=None;google_popup=None;google_request_start=len(requests)
            context.route(google_external,google_route)
            try:
                google_page=context.new_page()
                google_page.on('pageerror',lambda e:errors.append(str(e)))
                google_page.on('response',lambda r:bad_responses.append((r.status,r.url)) if r.status>=400 else None)
                google_page.goto(google_url+'local-library.html',wait_until='domcontentloaded',timeout=45000)
                google_page.bring_to_front()
                wait_condition(google_page,'window.TxtReaderRebuild?.isLocalLibrary && document.documentElement.dataset.appReady === "true"',timeout=45000)
                wait_condition(google_page,'document.documentElement.dataset.localAppReady === "true"',timeout=200000)
                menu_action(google_page,'remote')
                remote_dialog=google_page.locator('.standalone-remote-library[open]');remote_dialog.wait_for(timeout=10000)
                remote_dialog.locator('form select').first.select_option('google')
                google_page.once('dialog',lambda dialog:dialog.accept())
                with google_page.expect_popup(timeout=10000) as google_info:
                    remote_dialog.locator('[data-remote-google-login]').click()
                google_popup=google_info.value;google_popup.on('pageerror',lambda e:errors.append(str(e)));google_popup.locator('#oauth-connect').wait_for(timeout=10000)
                wait_condition(google_popup,'window.__munloomGoogleFixtureInstalled === true && !document.querySelector("#oauth-connect").disabled && location.hash === ""',timeout=15000)
                google_popup.locator('#oauth-connect').click()
                wait_condition(google_page,'document.querySelector(".standalone-remote-library")?.dataset.remoteState === "browse"',timeout=15000)
                # Both status regions exist even while the checkpoint panel is hidden.
                assert remote_dialog.locator('[data-remote-status][role=status]').count()==1
                assert remote_dialog.locator('[data-remote-download-checkpoint] [role=status]').count()==1
                google_status=remote_dialog.locator('[data-remote-status]').text_content()
                assert remote_dialog.get_attribute('data-remote-state')=='browse',google_status
                assert remote_dialog.get_by_text('Fixture.txt',exact=False).is_visible()
                assert remote_dialog.locator('[data-remote-google-id]').count()==0
                assert remote_dialog.locator('[data-remote-secret]').count()==0
                assert not remote_dialog.locator('.standalone-remote-search').is_visible()
                assert remote_dialog.locator('[data-remote-batch-check]').count()==2
                assert remote_dialog.locator('[data-remote-entry-menu]').count()==2
                assert google_page.evaluate("""()=>!JSON.stringify(localStorage).includes('fixture-google-token')&&!JSON.stringify(sessionStorage).includes('fixture-google-token')""")
                # Register via the real Picker listing, then reopen from the
                # unified shelf twice without a second OAuth popup.
                remote_dialog.locator('[data-remote-entry-menu]').first.click()
                def accept_registration(d):
                    if d.type=='prompt': d.accept('Google fixture')
                    else: d.accept()
                google_page.on('dialog',accept_registration)
                try:
                    remote_dialog.locator('[data-unified-action=register]').click()
                    wait_condition(google_page, GOOGLE_REGISTERED_READY, arg={'base':base,'keys':['book']}, timeout=15000)
                finally:
                    google_page.remove_listener('dialog',accept_registration)
                google_page.on('dialog',accept_registration)
                try:
                    remote_dialog.locator('[data-remote-entry-menu]').nth(1).click()
                    remote_dialog.locator('[data-unified-action=register]').click()
                    wait_condition(google_page, GOOGLE_REGISTERED_READY, arg={'base':base,'keys':['book','book2']}, timeout=15000)
                finally:
                    google_page.remove_listener('dialog',accept_registration)
                print(json.dumps({'phase':'stage103-fix1-google-registration-schema2','browser':args.browser,'registered':2,'unread':True}),flush=True)
                remote_dialog.get_by_role('button',name=re.compile(r'^(닫기|Close)$')).click();remote_dialog.wait_for(state='detached',timeout=10000)
                adult_toggle=google_page.locator('#library-adult-toggle')
                if adult_toggle.get_attribute('aria-checked')!='true': adult_toggle.click()
                remote_card=google_page.locator('[data-standalone-main-shelf] [data-unified-kind=remote]').filter(has_text='Fixture.txt')
                additional_popups=[]
                on_popup=lambda popup:additional_popups.append(popup)
                google_page.on('popup',on_popup)
                google_reopen_attempt=0
                # Count actual DOM clicks (not programmatic read calls) and keep
                # the failure evidence free of bearer tokens and private IDs.
                google_page.evaluate("""()=>{window.__googleFixtureShelfClicks=0;window.__googleReopenSettingsSeen=0;new MutationObserver(()=>{if(document.querySelector('.standalone-remote-library [data-remote-view=connection]'))window.__googleReopenSettingsSeen++;}).observe(document.body,{childList:true,subtree:true});document.addEventListener('click',e=>{if(e.isTrusted&&e.target.closest?.('[data-standalone-main-shelf] [data-unified-kind=remote] [data-unified-open]'))window.__googleFixtureShelfClicks++;},true);}""")
                try:
                    for attempt in range(1,3):
                        google_reopen_attempt=attempt
                        google_page.bring_to_front()
                        wait_condition(google_page, """document.querySelector('[data-standalone-main-shelf] .standalone-unified-results')?.getAttribute('aria-busy')==='false' && !document.querySelector('dialog[open]')""",timeout=15000)
                        open_button=remote_card.locator('[data-unified-open]')
                        open_button.wait_for(timeout=15000)
                        # An iframe-to-parent focus transition must not remove
                        # the exact card targeted by the next physical click.
                        assert open_button.evaluate("""el=>{window.dispatchEvent(new Event('focus'));return el.isConnected;}"""), 'Shelf card was removed on focus'
                        open_button.click()
                        assert google_page.evaluate('()=>window.__googleFixtureShelfClicks')==attempt, f'Reopen {attempt}: trusted shelf click not delivered'
                        print(json.dumps({'phase':'stage98-fix4-google-reopen-click','browser':args.browser,'attempt':attempt,'trustedClick':True}),flush=True)
                        frame=google_page.locator('.standalone-temporary iframe');frame.wait_for(timeout=45000)
                        remote_dialog.wait_for(state='detached',timeout=10000)
                        child=frame.element_handle().content_frame()
                        wait_condition(child,'document.documentElement.dataset.appReady === "true" && !!window.TxtReaderRebuild?.state?.current && document.querySelector("#content")?.textContent.includes("test")',timeout=45000)
                        wait_condition(google_page,'document.querySelector(".standalone-reader-fallback")?.hidden === true',timeout=15000)
                        assert not additional_popups, 'Registered book unexpectedly opened another OAuth popup'
                        assert google_page.evaluate('()=>window.__googleReopenSettingsSeen')==0, 'Registered reopen mounted connection settings'
                        assert google_page.evaluate('()=>window.TxtReaderRebuild.standaloneGoogleReopenDiagnostics().opened')==attempt
                        click_reader_back(google_page);google_page.locator('.standalone-temporary').wait_for(state='detached',timeout=15000)
                        print(json.dumps({'phase':'stage98-fix4-google-reopen-return','browser':args.browser,'attempt':attempt,'bodyVerified':True}),flush=True)
                finally:
                    google_page.remove_listener('popup',on_popup)
                assert google_page.evaluate("""()=>!JSON.stringify(localStorage).includes('fixture-google-token')&&!JSON.stringify(sessionStorage).includes('fixture-google-token')""")
                print(json.dumps({'phase':'stage98-fix3-google-registered-reopen','browser':args.browser,'directOpens':2,'additionalPopups':0,'tokenInStorage':False}),flush=True)
                # A fresh document has no bearer; authorize just one existing
                # reference, then open a second registered file using that grant.
                google_page.reload(wait_until='domcontentloaded',timeout=45000)
                wait_condition(google_page,'document.documentElement.dataset.localAppReady === "true"',timeout=200000)
                if adult_toggle.get_attribute('aria-checked')!='true': adult_toggle.click()
                wait_condition(google_page,"document.querySelector('[data-standalone-main-shelf] .standalone-unified-results')?.getAttribute('aria-busy')==='false'",timeout=15000)
                renewed=[]
                track_renewal=lambda popup:renewed.append(popup)
                google_page.on('popup',track_renewal)
                try:
                    remote_card.locator('[data-unified-open]').click()
                    remote_dialog.wait_for(timeout=15000)
                    wait_condition(google_page,"['reauthorizing','authorization-required'].includes(document.querySelector('.standalone-remote-library')?.dataset.remoteReopen)",timeout=15000)
                    if remote_dialog.get_attribute('data-remote-reopen')=='authorization-required':
                        remote_dialog.locator('[data-remote-google-reopen]').click()
                    for _ in range(100):
                        if renewed: break
                        google_page.wait_for_timeout(100)
                    assert len(renewed)==1, 'Expected one targeted reauthorization popup'
                    fresh=renewed[0]
                    wait_condition(fresh,'window.__munloomGoogleFixtureInstalled === true && !document.querySelector("#oauth-connect").disabled && location.hash === ""',timeout=15000)
                    assert 'Sign in to reopen' in fresh.locator('#oauth-status').text_content()
                    fresh.locator('#oauth-connect').click()
                    frame=google_page.locator('.standalone-temporary iframe');frame.wait_for(timeout=45000)
                    remote_dialog.wait_for(state='detached',timeout=10000)
                    child=frame.element_handle().content_frame()
                    wait_condition(child,'document.documentElement.dataset.appReady === "true" && !!window.TxtReaderRebuild?.state?.current && document.querySelector("#content")?.textContent.includes("test")',timeout=45000)
                    click_reader_back(google_page);google_page.locator('.standalone-temporary').wait_for(state='detached',timeout=15000)
                    wait_condition(google_page,"document.querySelector('[data-standalone-main-shelf] .standalone-unified-results')?.getAttribute('aria-busy')==='false'",timeout=15000)
                    google_page.locator('[data-standalone-main-shelf] [data-unified-kind=remote]').filter(has_text='Second.txt').locator('[data-unified-open]').click()
                    frame.wait_for(timeout=45000)
                    remote_dialog.wait_for(state='detached',timeout=10000)
                    child=frame.element_handle().content_frame()
                    wait_condition(child,'document.documentElement.dataset.appReady === "true" && !!window.TxtReaderRebuild?.state?.current && document.querySelector("#content")?.textContent.includes("test")',timeout=45000)
                    assert len(renewed)==1, 'Second registered book prompted for authorization again'
                    assert google_page.evaluate('()=>{const d=window.TxtReaderRebuild.standaloneGoogleReopenDiagnostics();return d.hit===1 && d.miss===1 && d.popup===1 && d.opened===2}')
                    click_reader_back(google_page);google_page.locator('.standalone-temporary').wait_for(state='detached',timeout=15000)
                    assert google_page.evaluate("""()=>!JSON.stringify(localStorage).includes('fixture-google-token')&&!JSON.stringify(sessionStorage).includes('fixture-google-token')""")
                    print(json.dumps({'phase':'stage98-fix5-google-reauth-other-book','browser':args.browser,'newDocument':True,'popups':1,'pickerReselection':False}),flush=True)
                finally:
                    google_page.remove_listener('popup',track_renewal)
                # Stage105: copy a registered original via the unified shelf.
                wait_condition(google_page,"document.querySelector('[data-standalone-main-shelf] .standalone-unified-results')?.getAttribute('aria-busy')==='false'",timeout=15000)
                registered_before=google_page.evaluate("""async base=>{const {createProfileStore}=await import(base+'remote-profiles.mjs');return createProfileStore().load().recent.find(r=>r.key==='book'&&r.registered);}""",base)
                assert registered_before
                copy_popups=[]
                track_copy=lambda popup:copy_popups.append(popup)
                google_page.on('popup',track_copy)
                google_page.on('dialog',accept_registration)
                try:
                    remote_card.locator('[data-unified-menu]').click()
                    google_page.locator('[data-unified-action=copy]').click()
                    copy_dialog=google_page.locator('.local-import-dialog[open]:not([data-standalone-management])');copy_dialog.wait_for(timeout=30000)
                    copied_id=wait_condition(google_page,"""async ({base,token})=>{const {listLocalBooks}=await import(base+'scripts/rebuild/local/library-store.mjs');const book=(await listLocalBooks()).find(b=>b.importOrigins?.includes('google')&&b.importRemoteAliases?.includes(token));return book?.id||false;}""",arg={'base':base,'token':registered_before['token']},timeout=30000)
                    assert not copy_popups, 'Offline copy unnecessarily opened OAuth'
                    assert google_page.locator('.standalone-temporary[open]').count()==0
                    assert google_page.evaluate("""async base=>{const {createProfileStore}=await import(base+'remote-profiles.mjs');return createProfileStore().load().recent.find(r=>r.key==='book'&&r.registered);}""",base)==registered_before
                    copy_dialog.locator('#local-add-files').wait_for(state='visible',timeout=15000)
                    wait_condition(google_page,'document.querySelector("#local-add-files")?.disabled===false',timeout=15000)
                    copy_dialog.get_by_role('button',name=re.compile(r'^(닫기|Close)$')).click();copy_dialog.wait_for(state='detached',timeout=15000)
                    local_copy=google_page.locator('[data-standalone-main-shelf] [data-unified-kind=ordinary][data-unified-id="'+copied_id+'"]');local_copy.wait_for(timeout=15000)
                    print(json.dumps({'phase':'stage105-registered-offline-copy','browser':args.browser,'committed':True,'registrationUnchanged':True,'additionalPopups':0}),flush=True)
                    # Stage108: explicit transient HTTP failure offers the existing
                    # independently stored copy; authorization refusal does not.
                    remote_card.locator('[data-unified-stored-copy]').wait_for(timeout=15000)
                    google_page.evaluate("window.__munloomFixtureMediaStatus=403")
                    remote_card.locator('[data-unified-open]').click()
                    direct=google_page.locator('.standalone-google-reopen[open]')
                    wait_condition(google_page,"document.querySelector('.standalone-google-reopen[open]')?.dataset.remoteReopen==='forbidden'",timeout=15000)
                    assert not direct.locator('[data-remote-stored-copy]').is_visible()
                    direct.get_by_role('button',name=re.compile(r'^(취소|Cancel)$')).click()
                    direct.wait_for(state='detached',timeout=10000)
                    google_page.evaluate("window.__munloomFixtureMediaStatus=503")
                    remote_card.locator('[data-unified-open]').click()
                    direct.locator('[data-remote-stored-copy]').wait_for(timeout=15000)
                    direct.locator('[data-remote-stored-copy]').click()
                    google_page.wait_for_url('**/local-reader.html?**',timeout=45000)
                    wait_condition(google_page,"document.documentElement.dataset.appReady === 'true' && !!window.TxtReaderRebuild?.state?.current && document.querySelector('#content')?.textContent.includes('test')",timeout=45000)
                    assert google_page.evaluate("new URL(location.href).searchParams.get('novelId')")==copied_id
                    assert not copy_popups,'Transient failure fallback should not initiate OAuth'
                    google_page.goto(google_url+'local-library.html',wait_until='domcontentloaded',timeout=45000)
                    wait_condition(google_page,"window.TxtReaderRebuild?.isLocalLibrary && document.documentElement.dataset.appReady === 'true'",timeout=45000)
                    print(json.dumps({'phase':'stage108-transient-stored-copy','browser':args.browser,'forbiddenBlocked':True,'transientManualCopy':True}),flush=True)
                    # Stage106: local-copy menu and offline hint use the same verified route.
                    remote_card.locator('[data-unified-stored-copy]').wait_for(timeout=15000)
                    for offline_hint in (False,True):
                        if offline_hint:
                            # A deterministic route-selection test, not network-offline qualification.
                            google_page.evaluate("Object.defineProperty(navigator,'onLine',{configurable:true,value:false})")
                            remote_card.locator('[data-unified-open]').click()
                        else:
                            remote_card.locator('[data-unified-menu]').click()
                            google_page.locator('[data-unified-action=stored-copy]').click()
                        google_page.wait_for_url('**/local-reader.html?**',timeout=45000)
                        wait_condition(google_page,"document.documentElement.dataset.appReady === 'true' && !!window.TxtReaderRebuild?.state?.current && document.querySelector('#content')?.textContent.includes('test')",timeout=45000)
                        assert google_page.evaluate("new URL(location.href).searchParams.get('novelId')")==copied_id
                        assert not copy_popups,'Stored copy should not initiate OAuth'
                        google_page.goto(google_url+'local-library.html',wait_until='domcontentloaded',timeout=45000)
                        wait_condition(google_page,"window.TxtReaderRebuild?.isLocalLibrary && document.documentElement.dataset.appReady === 'true'",timeout=45000)
                        remote_card.locator('[data-unified-stored-copy]').wait_for(timeout=15000)
                    print(json.dumps({'phase':'stage106-stored-copy-routing','browser':args.browser,'explicitLocalCopy':True,'offlineHint':True,'additionalPopups':0}),flush=True)
                finally:
                    google_page.remove_listener('dialog',accept_registration)
                    google_page.remove_listener('popup',track_copy)
                assert base+SDK_NAME in google_server.fixture_gets,'Local SDK fixture was not served'
                google_unexpected=unexpected_requests(requests[google_request_start:],(url,None),(google_url,google_allowed))
                assert not google_unexpected,google_unexpected
                print(json.dumps({'phase':'stage20-google-authorization-popup','browser':args.browser,'liveOAuth':False,'tokenInStorage':False,'localSdkFixture':True,'isolatedOrigin':True,'sdkAssetGets':google_server.fixture_gets.count(base+SDK_NAME)}),flush=True)
            except Exception:
                if args.evidence_dir:
                    args.evidence_dir.mkdir(parents=True,exist_ok=True)
                    diag={'isolatedOrigin':True,'sdkAssetGets':google_server.fixture_gets.count(base+SDK_NAME),'fixtureRevision':google_manifest['revision']}
                    try:
                        if google_popup and not google_popup.is_closed():
                            diag['popup']=google_popup.evaluate('()=>({sdkInstalled:window.__munloomGoogleFixtureInstalled===true,hasOpener:!!window.opener,hashCleared:location.hash==="",buttonDisabled:document.querySelector("#oauth-connect")?.disabled??null,status:document.querySelector("#oauth-status")?.textContent??null})')
                    except Exception as probe_error:diag['probeError']=type(probe_error).__name__
                    try:
                        if google_page and not google_page.is_closed():
                            diag['reopenAttempt']=locals().get('google_reopen_attempt',0)
                            diag['shelf']=google_page.evaluate("""()=>({trustedClicks:window.__googleFixtureShelfClicks??0,busy:document.querySelector('[data-standalone-main-shelf] .standalone-unified-results')?.getAttribute('aria-busy')??null,cardCount:document.querySelectorAll('[data-standalone-main-shelf] [data-unified-kind=remote]').length,readerOpen:!!document.querySelector('.standalone-temporary[open]'),remoteState:document.querySelector('.standalone-remote-library[open]')?.dataset.remoteState??null,remoteBusy:document.querySelector('.standalone-remote-library[open]')?.dataset.remoteBusy??null,remoteReopen:document.querySelector('.standalone-remote-library[open]')?.dataset.remoteReopen??null})""")
                    except Exception as probe_error:diag['shelfProbeError']=type(probe_error).__name__
                    (args.evidence_dir/'google-fixture-diagnostics.json').write_text(json.dumps(diag,indent=2),encoding='utf-8')
                    for name,target in [('google-fixture-shelf',google_page),('google-fixture-popup',google_popup)]:
                        try:
                            if target and not target.is_closed():target.screenshot(path=str(args.evidence_dir/(name+'.png')),timeout=5000)
                        except Exception:pass
                raise
            finally:
                try:
                    if google_popup and not google_popup.is_closed():google_popup.close()
                    if google_page and not google_page.is_closed():google_page.close()
                finally:
                    context.unroute(google_external,google_route)
                    google_server.shutdown();google_server.server_close()
                    page.bring_to_front()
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
            profile_id=page.evaluate("""async base=>{const {createProfileStore}=await import(base+'remote-profiles.mjs');const s=createProfileStore();const id=crypto.randomUUID();s.save({id,label:'Fixture NAS',provider:'dav-basic',scope:'fixture',endpoint:'https://fixture.invalid/books',prefix:'',region:'',password:'must-not-store'});return id;}""",base)
            menu_action(page,'remote')
            page.locator('.standalone-remote-library[open]').wait_for(timeout=10000)
            page.locator('[data-remote-profiles]').select_option(profile_id)
            assert page.locator('[data-remote-endpoint]').input_value()=='https://fixture.invalid/books/'
            assert page.locator('[data-remote-index-refresh]').is_disabled()
            assert page.locator('[data-remote-index-detect]').is_disabled()
            page.locator('[data-remote-advanced]>summary').click()
            assert not page.locator('[data-remote-index-auto-check]').is_checked()
            page.locator('[data-remote-index-auto-check]').check()
            assert page.locator('[data-remote-index-auto-check]').is_checked()
            page.locator('[data-remote-index-auto-check]').uncheck()
            assert page.locator('[data-remote-secret]').input_value()=='' and page.locator('[data-remote-user]').input_value()==''

            page.locator('.standalone-remote-library').get_by_role('button',name=re.compile(r'^(닫기|Close)$')).click()
            page.locator('.standalone-remote-library').wait_for(state='detached',timeout=10000)
            # Stage 34: use the actual UI with an injected in-memory listing;
            # the production bootstrap continues to own real network access.
            page.evaluate("""async base=>{const {installRemoteLibrary}=await import(base+'remote-library-ui.mjs');const host=document.createElement('div');host.id='stage34-remote-fixture';document.body.append(host);window.__stage34Closed=0;installRemoteLibrary(host,{}, {createSession:async config=>{if(config.endpoint!=='https://fixture.invalid/ui/'||config.credentials?.password!=='fixture-only-password')throw Error('wrong fixture connection input');return {supportsRange:false,async list(){return {path:'/ui/',entries:[{name:'Fixture.txt',key:config.endpoint+'Fixture.txt',folder:false,size:20,readable:true}],trail:[],hasNext:false,canUp:false};},close(){window.__stage34Closed++;}};}});}""",base)
            page.locator('#stage34-remote-fixture button').click()
            remote_fixture=page.locator('.standalone-remote-library[open]')
            assert remote_fixture.locator('[data-remote-view=connection]').is_visible()
            assert remote_fixture.locator('[data-remote-view=browse]').is_hidden()
            enter_text(remote_fixture.locator('[data-remote-endpoint]'), 'https://fixture.invalid/ui')
            enter_text(remote_fixture.locator('[data-remote-secret]'), 'fixture-only-password')
            page.once('dialog',lambda dialog:dialog.accept())
            remote_fixture.get_by_role('button',name=re.compile(r'^(연결|Connect)$')).click()
            wait_condition(page,'document.querySelector(".standalone-remote-library")?.dataset.remoteState === "browse"',timeout=15000)
            assert remote_fixture.locator('[data-remote-view=connection]').is_hidden()
            assert remote_fixture.locator('[data-remote-view=browse]').is_visible()
            assert remote_fixture.locator('[data-remote-secret]').input_value()==''
            assert 'Fixture.txt' in remote_fixture.locator('.standalone-folder-list').inner_text()
            assert remote_fixture.locator('[data-remote-batch-copy]').is_disabled()
            remote_fixture.locator('[data-remote-batch-check]').check()
            assert remote_fixture.locator('[data-remote-batch-copy]').is_enabled()
            remote_fixture.locator('[data-remote-batch-check]').uncheck()
            assert remote_fixture.locator('[data-remote-batch-copy]').is_disabled()
            remote_menu=remote_fixture.locator('[data-remote-entry-menu]')
            remote_menu.click();remote_actions=remote_fixture.locator('[data-remote-action-view]')
            assert remote_actions.is_visible() and remote_fixture.locator('.standalone-folder-list').is_hidden()
            assert remote_actions.locator('[data-unified-action=open]').is_visible()
            assert remote_actions.locator('[data-unified-action=copy]').is_visible()
            assert remote_actions.locator('[data-unified-action=register]').is_visible()
            assert remote_actions.locator('[data-unified-action=range]').count()==0
            assert page.locator('dialog[open]').count()==1
            page.keyboard.press('Escape');assert remote_actions.is_hidden()
            assert remote_menu.evaluate('el=>document.activeElement===el')
            print(json.dumps({'phase':'stage74-remote-actions','browser':args.browser,'sharedPanel':True,'rangeCapability':True,'focusRestore':True}),flush=True)
            assert remote_fixture.locator('[data-remote-index-detect]').is_hidden()
            remote_fixture.locator('.standalone-remote-search summary').click()
            assert remote_fixture.locator('[data-remote-index-detect]').is_visible()
            remote_fixture.get_by_role('button',name=re.compile(r'^(연결 해제|Disconnect)$')).click()
            assert remote_fixture.locator('[data-remote-view=connection]').is_visible()
            assert remote_fixture.locator('[data-remote-view=browse]').is_hidden()
            assert remote_fixture.get_by_role('button',name=re.compile(r'^(연결|Connect)$')).evaluate('el=>document.activeElement===el')
            remote_fixture.get_by_role('button',name=re.compile(r'^(닫기|Close)$')).click();remote_fixture.wait_for(state='detached',timeout=10000)
            assert page.evaluate('window.__stage34Closed')==1
            page.evaluate('document.querySelector("#stage34-remote-fixture").remove();delete window.__stage34Closed')
            print(json.dumps({'phase':'stage34-remote-dialog','browser':args.browser,'fixtureOnly':True,'credentialsCleared':True}),flush=True)
            # Stage 118: real DOMParser and local explorer pagination.
            page.evaluate("""async base=>{const {installRemoteLibrary}=await import(base+'remote-library-ui.mjs'),{createRemoteLibrary,parseDavList}=await import(base+'remote-library.mjs');const endpoint='https://fixture.invalid/large/',origin=location.origin;const row=(name,size,folder=false)=>`<D:response><D:href>/large/${name}</D:href><D:propstat><D:prop><D:resourcetype>${folder?'<D:collection/>':''}</D:resourcetype><D:getcontentlength>${size}</D:getcontentlength><D:getetag>&quot;v1&quot;</D:getetag></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>`;const wrap=rows=>`<D:multistatus xmlns:D="DAV:">${rows.join('')}</D:multistatus>`;const large=wrap([row('',0,true),...Array.from({length:12510},(_,i)=>row('long-filename-'+String(i).padStart(5,'0')+'-'.repeat(80)+'.txt',1))]);if(new TextEncoder().encode(large).length<=4*1024**2)throw Error('large XML fixture too small');const testSession=createRemoteLibrary({provider:'dav',endpoint,origin},async()=>new Response(large,{status:207}));try{if((await testSession.list()).entries.length!==12510)throw Error('large XML listing lost entries');}finally{testSession.close();}const xml=wrap([row('',0,true),row('folder/',0,true),...Array.from({length:321},(_,i)=>row('Book-'+String(i).padStart(3,'0')+'.txt',1)),row('Large.cbz',268435456)]);const host=document.createElement('div');host.id='stage118-remote-fixture';document.body.append(host);window.__stage118ListCalls=0;window.__stage118Virtual=false;installRemoteLibrary(host,{}, {createSession:async config=>createRemoteLibrary({...config,origin},async (_url,init)=>{if(init.method!=='PROPFIND')throw Error('unexpected download');window.__stage118ListCalls++;return new Response(window.__stage118Virtual?large:xml,{status:207});})});}""",base)
            page.locator('#stage118-remote-fixture button').click()
            explorer=page.locator('.standalone-remote-library[open]')
            enter_text(explorer.locator('[data-remote-endpoint]'),'https://fixture.invalid/large/')
            page.once('dialog',lambda d:d.accept())
            explorer.get_by_role('button',name=re.compile(r'^(연결|Connect)$')).click()
            wait_condition(page,'document.querySelector(".standalone-remote-library")?.dataset.remoteState === "browse"',timeout=15000)
            rows=explorer.locator('.standalone-remote-file-row')
            assert rows.count()==160
            assert rows.first.get_attribute('data-remote-entry')=='folder'
            explorer.locator('[data-remote-batch-check]').first.check()
            explorer.locator('[data-remote-local-next]').click()
            assert rows.count()==160
            explorer.locator('[data-remote-local-prev]').click()
            assert explorer.locator('[data-remote-batch-check]').first.is_checked()
            assert page.evaluate('window.__stage118ListCalls')==1
            enter_text(explorer.locator('input[type=search]'),'Large.cbz')
            assert rows.count()==1 and rows.first.get_attribute('data-remote-range-only')=='true'
            rows.first.locator('[data-remote-entry-menu]').click()
            assert explorer.locator('[data-unified-action=range]').is_visible()
            assert explorer.locator('[data-unified-action=open]').count()==0
            assert explorer.locator('[data-unified-action=register]').is_visible()
            disk_supported=page.evaluate("typeof navigator.storage?.getDirectory==='function' && typeof globalThis.FileSystemFileHandle?.prototype?.createWritable==='function'")
            assert explorer.locator('[data-unified-action=copy]').count()==int(disk_supported)
            assert explorer.locator('[data-unified-action=disk-save]').count()==int(disk_supported)
            page.keyboard.press('Escape')
            enter_text(explorer.locator('input[type=search]'),'')
            assert rows.count()==160
            assert explorer.locator('.standalone-folder-list').evaluate('el=>el.clientHeight>100 && el.scrollHeight>el.clientHeight')
            explorer.get_by_role('button',name=re.compile(r'^(닫기|Close)$')).click()
            explorer.wait_for(state='detached',timeout=10000)
            # Stage 122: continuous virtual explorer, real browser geometry.
            page.evaluate('window.__stage118Virtual=true')
            page.locator('#stage118-remote-fixture button').click()
            explorer=page.locator('.standalone-remote-library[open]')
            enter_text(explorer.locator('[data-remote-endpoint]'),'https://fixture.invalid/large/')
            page.once('dialog',lambda d:d.accept())
            explorer.get_by_role('button',name=re.compile(r'^(연결|Connect)$')).click()
            wait_condition(page,'document.querySelector(".standalone-remote-library[open]")?.dataset.remoteState === "browse" && document.querySelector(".standalone-remote-library[open]")?.dataset.remoteBusy === "false"',timeout=20000)
            virtual_list=explorer.locator('.standalone-folder-list[data-remote-virtual=true]')
            virtual_list.wait_for(timeout=10000)
            assert 0<virtual_list.locator('[data-remote-row-index]').count()<=160
            virtual_list.evaluate('el=>{el.scrollTop=el.scrollHeight}')
            last=virtual_list.locator('[data-remote-row-index="12509"]')
            last.wait_for(timeout=10000)
            assert 0<virtual_list.locator('[data-remote-row-index]').count()<=160
            last.locator('[data-remote-batch-check]').check()
            virtual_list.evaluate('el=>{el.scrollTop=0}')
            virtual_list.locator('[data-remote-row-index="0"]').wait_for(timeout=10000)
            virtual_list.evaluate('el=>{el.scrollTop=el.scrollHeight}')
            last.wait_for(timeout=10000)
            assert last.locator('[data-remote-batch-check]').is_checked()
            enter_text(explorer.locator('input[type=search]'),'long-filename-12509')
            assert explorer.locator('.standalone-remote-file-row').count()==1
            assert virtual_list.count()==0 and page.evaluate('window.__stage118ListCalls')==2
            explorer.get_by_role('button',name=re.compile(r'^(닫기|Close)$')).click()
            explorer.wait_for(state='detached',timeout=10000)
            page.evaluate('document.querySelector("#stage118-remote-fixture").remove();delete window.__stage118ListCalls;delete window.__stage118Virtual')
            print(json.dumps({'phase':'stage122-virtual-explorer','browser':args.browser,'lastRow':12509,'boundedRows':True,'selectionPreserved':True,'noExtraList':True}),flush=True)
            print(json.dumps({'phase':'stage118-remote-explorer','browser':args.browser,'realXmlRows':12510,'localPageSize':160,'noExtraList':True,'rangeOnlyAction':True}),flush=True)

            # Stage 119: exercise the actual writable OPFS and native importer when available.
            # Use a small unique CBZ; the Node fixture covers the 129 MiB transfer.
            disk_result=page.evaluate("""async base=>{
              const source=await import(base+'source-store.mjs');if(!source.supportsRemoteDisk())return {supported:false};
              const {createRemoteLibrary}=await import(base+'remote-library.mjs'),{importRemoteDiskCopy}=await import(base+'remote-library-ui.mjs'),{writeStoredZip}=await import(base+'scripts/rebuild/local/txt-zip.mjs'),storage=await import(base+'scripts/rebuild/local/library-store.mjs');
              const png=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII='),c=>c.charCodeAt(0)),parts=[];await writeStoredZip([{name:'stage119-fixture-'+crypto.randomUUID()+'.png',buffer:png}],v=>parts.push(v));const payload=new Blob(parts),endpoint='https://fixture.invalid/disk/';
              const row=(name,size,folder=false)=>`<D:response><D:href>/disk/${name}</D:href><D:propstat><D:prop><D:resourcetype>${folder?'<D:collection/>':''}</D:resourcetype><D:getcontentlength>${size}</D:getcontentlength><D:getetag>&quot;v1&quot;</D:getetag></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>`;
              const xml=`<D:multistatus xmlns:D="DAV:">${row('',0,true)}${row('stage119.cbz',payload.size)}</D:multistatus>`;
              const session=createRemoteLibrary({provider:'dav',endpoint,origin:location.origin},async (_url,init)=>init.method==='PROPFIND'?new Response(xml,{status:207}):new Response(payload,{status:200,headers:{etag:'"v1"','content-length':String(payload.size)}}));
              const vault=await (await navigator.storage.getDirectory()).getDirectoryHandle('munloom-standalone-vault-v1',{create:true});const names=async()=>{const out=[];for await(const [name] of vault.entries())out.push(name);return out.sort().join(',');};const before=await names();let record,book;
              try{const {entries:[entry]}=await session.list();record=await source.saveRemoteOpfs(session,entry);const saved=await source.sourceFile(record);if(saved.size!==payload.size||await source.hashBlob(saved)!==await source.hashBlob(payload))throw Error('OPFS payload mismatch');await source.removeSource(record);record=null;
                const abort=new AbortController();let cancelled=false;try{await source.withRemoteDiskFile(session,entry,()=>{throw Error('cancelled transfer consumed');},{signal:abort.signal,onProgress:n=>{if(n>0)abort.abort();}});}catch(e){if(e.name!=='AbortError')throw e;cancelled=true;}if(!cancelled||await names()!==before)throw Error('staging cleanup failed');
                const imported=await importRemoteDiskCopy(session,entry,{origin:'webdav'});if(imported.duplicate)throw Error('unexpected fixture duplicate');book=imported.book;const committed=await storage.getLocalBookRecord(book.id);if(!committed?.isComic||!committed.importOrigins?.includes('webdav')||await names()!==before)throw Error('ordinary disk copy mismatch');return {supported:true,opfsSaved:true,cancelled:true,ordinaryCopied:true,stagingRemoved:true};
              }finally{session.close();if(record)await source.removeSource(record);if(book)await storage.deleteLocalBook(book.id);}
            }""",base)
            print(json.dumps({'phase':'stage119-remote-disk','browser':args.browser,**disk_result}),flush=True)

            # Stage 120: real Web Locks + OPFS handles; simulate an interrupted
            # write without terminating the browser or touching existing sources.
            recovery_result=page.evaluate("""async base=>{
              const source=await import(base+'source-store.mjs');if(!source.supportsRemoteDisk()||typeof navigator.locks?.request!=='function')return {supported:false};
              const root=await navigator.storage.getDirectory(),vault=await root.getDirectoryHandle('munloom-standalone-vault-v1',{create:true}),markers=await root.getDirectoryHandle('munloom-standalone-staging-v1',{create:true});
              const orphan=source.newToken()+'.txt',unmarked=source.newToken()+'.txt';let record;
              const exists=async(dir,name)=>{try{await dir.getFileHandle(name);return true;}catch(e){if(e.name==='NotFoundError')return false;throw e;}};
              try{
                await markers.getFileHandle(orphan,{create:true});const writer=await (await vault.getFileHandle(orphan,{create:true})).createWritable();await writer.write(new Uint8Array([1,2,3]));await writer.close();
                await vault.getFileHandle(unmarked,{create:true});record=await source.registerOpfs(new File(['Stage 120 private source'],'stage120.txt'));await markers.getFileHandle(record.vaultName,{create:true});
                const busy=await navigator.locks.request('munloom-standalone-vault-staging-v1',{mode:'shared'},()=>source.maintainSourceStaging());if(!busy.busy||!await exists(vault,orphan))throw Error('active writer was not protected');
                const recovered=await source.maintainSourceStaging();if(!recovered.removed||await exists(vault,orphan)||await exists(markers,orphan)||!await exists(vault,unmarked)||!await exists(vault,record.vaultName)||await exists(markers,record.vaultName))throw Error('staging recovery mismatch');
                return {supported:true,activeProtected:true,orphanRemoved:true,unmarkedProtected:true,committedProtected:true};
              }finally{if(record){await source.removeSource(record);await markers.removeEntry(record.vaultName).catch(()=>{});}for(const name of [orphan,unmarked]){await vault.removeEntry(name).catch(()=>{});await markers.removeEntry(name).catch(()=>{});}}
            }""",base)
            print(json.dumps({'phase':'stage120-opfs-recovery','browser':args.browser,**recovery_result}),flush=True)

            # Stage 121: actual OPFS writable handles and lock lifetime with a
            # synthetic revision-pinned >32 MiB TXT (no external provider).
            text_disk_result=page.evaluate("""async base=>{
              const source=await import(base+'source-store.mjs');if(!source.supportsDiskText())return {supported:false};
              const {createRangeReader}=await import(base+'remote-range.mjs'),size=32*1024**2+1,token=source.newToken(),tail=new TextEncoder().encode('\\r\\nEND');
              const vault=await (await navigator.storage.getDirectory()).getDirectoryHandle('munloom-standalone-vault-v1',{create:true});
              const names=async()=>{const out=[];for await(const [name] of vault.entries())out.push(name);return out.sort().join(',');};const before=await names();let requests=0,snapshot;
              const range=createRangeReader({name:'stage121.txt',size,token,etag:'"v1"',request:async(start,end)=>{requests++;const bytes=new Uint8Array(end-start);bytes.fill(97);for(let i=Math.max(start,size-tail.length);i<end;i++)bytes[i-start]=tail[i-(size-tail.length)];return new Response(bytes,{status:206,headers:{etag:'"v1"','content-range':`bytes ${start}-${end-1}/${size}`}});}});
              try{snapshot=await source.parseRemoteSource(range,token);const count=requests,chars=snapshot.book.chars;
                if(chars!==size-1||snapshot.text!==undefined||await snapshot.readTextRange(0,4)!=='aaaa'||await snapshot.readTextRange(chars-4,chars)!=='\\nEND'||requests!==count)throw Error('disk TXT parity mismatch');
                if(!(await source.maintainSourceStaging()).busy||await names()===before)throw Error('disk TXT live scratch not protected');
                await snapshot.close();if(await names()!==before)throw Error('disk TXT scratch cleanup failed');return {supported:true,rawBytes:size,chars,additionalReads:requests-count,cleanup:true};
              }finally{if(snapshot)await snapshot.close();range.close();}
            }""",base)
            print(json.dumps({'phase':'stage121-disk-txt','browser':args.browser,**text_disk_result}),flush=True)

            print(json.dumps({'phase':'stage123-persistent-download','browser':args.browser,**persistent_download_fixture(page,base)}),flush=True)
            # Stage 129: native OPFS/locks with synthetic Dropbox responses.
            dropbox_disk=page.evaluate(r"""async base=>{
              const source=await import(base+'source-store.mjs');if(!source.supportsDiskText())return {supported:false};
              const {createDropboxLibrary,dropboxContentHash}=await import(base+'dropbox-library.mjs'),size=source.DOWNLOAD_CHUNK+4096,payload=new Uint8Array(size);payload.fill(97);for(let i=4095;i<size;i+=4096)payload[i]=10;
              const meta={'.tag':'file',id:'id:stage129',name:'stage129-'+crypto.randomUUID()+'.txt',size,rev:'abcdef12345',content_hash:await dropboxContentHash(new Blob([payload]))};
              const requests=[];let session,record,ownsCheckpoint=false;
              const connect=async()=>{session=createDropboxLibrary({credentials:{bearer:'fixture-only',expiresAt:Date.now()+3600000},identityScope:'stage129'},async(url,init)=>{
                if(url.endsWith('/users/get_current_account'))return Response.json({account_id:'dbid:stage129'});if(url.endsWith('/files/list_folder'))return Response.json({entries:[meta],has_more:false,cursor:'end'});if(url.endsWith('/files/get_metadata'))return Response.json(meta);
                if(url!=='https://content.dropboxapi.com/2/files/download')throw Error('Unexpected Dropbox fixture request');const range=init.headers.Range||null;requests.push(range);const [,a,b]=range?/^bytes=(\d+)-(\d+)$/.exec(range).map(Number):[null,0,size-1];const headers={'Dropbox-API-Result':JSON.stringify(meta),'content-length':String(b-a+1),...(range?{'content-range':`bytes ${a}-${b}/${size}`}:{})};return new Response(payload.slice(a,b+1),{status:range?206:200,headers});});return (await session.list()).entries[0];};
              if(await source.downloadCheckpointStatus())throw Error('Unexpected retained download before Dropbox fixture');
              try{let entry=await connect();record=await source.saveRemoteOpfs(session,entry);if(record.rawHash!==await source.hashBlob(new Blob([payload])))throw Error('Dropbox OPFS hash mismatch');await source.removeSource(record);record=null;
                const pause=new AbortController();ownsCheckpoint=true;let paused=false;try{await source.saveResumableRemoteOpfs(session,entry,{signal:pause.signal,onProgress:n=>{if(n===source.DOWNLOAD_CHUNK)pause.abort(source.DOWNLOAD_PAUSE);}});}catch(e){if(e!==source.DOWNLOAD_PAUSE)throw e;paused=true;}
                if(!paused||(await source.downloadCheckpointStatus())?.bytes!==source.DOWNLOAD_CHUNK)throw Error('Dropbox pause not committed');session.close();entry=await connect();requests.length=0;record=await source.saveResumableRemoteOpfs(session,entry);if(record.rawHash!==await source.hashBlob(new Blob([payload]))||await source.downloadCheckpointStatus()||JSON.stringify(requests)!==JSON.stringify(['bytes=0-0',`bytes=${source.DOWNLOAD_CHUNK}-${size-1}`]))throw Error('Dropbox resume mismatch');ownsCheckpoint=false;return {supported:true,opfs:true,resume:true,exactOffset:true};
              }finally{session?.close();if(record)await source.removeSource(record);if(ownsCheckpoint)await source.discardDownloadCheckpoint();}
            }""",base)
            print(json.dumps({'phase':'stage129-dropbox-disk','browser':args.browser,**dropbox_disk}),flush=True)
            # Stage 130: revision-pinned native Blob/Response streams; no live provider.
            dropbox_range=page.evaluate(r"""async base=>{
              const {createDropboxLibrary,dropboxContentHash}=await import(base+'dropbox-library.mjs'),source=await import(base+'source-store.mjs'),{createDropboxReopenCache}=await import(base+'remote-library-ui.mjs');
              const data=new TextEncoder().encode('EP.1: 시작\r\n'+'가😀\r\n'.repeat(40000)),meta={'.tag':'file',id:'id:stage130',name:'stage130.txt',size:data.length,rev:'abcdef12345',content_hash:await dropboxContentHash(new Blob([data]))},grant={bearer:'fixture-only',expiresAt:Date.now()+3600000};let changed=false;
              const session=createDropboxLibrary({credentials:grant,identityScope:'stage130'},async(url,init)=>{if(url.endsWith('/users/get_current_account'))return Response.json({account_id:'dbid:stage130'});if(url.endsWith('/files/list_folder'))return Response.json({entries:[meta],has_more:false,cursor:'end'});if(url.endsWith('/files/get_metadata'))return Response.json(meta);const [,a,b]=/^bytes=(\d+)-(\d+)$/.exec(init.headers.Range).map(Number);return new Response(data.slice(a,b+1),{status:206,headers:{'Dropbox-API-Result':JSON.stringify(changed?{...meta,rev:'bbbbbbbbbbb'}:meta),'content-length':String(b-a+1),'content-range':`bytes ${a}-${b}/${data.length}`}});});
              try{const {entries:[entry]}=await session.list(),identity=await session.rangeIdentity(entry),reader=await session.openRange(entry);if(reader.token!==identity.token)throw Error('Dropbox range token mismatch');const parsed=await source.parseRemoteSource(reader,reader.token),full=await source.parseDirect(new File([data],meta.name),reader.token);if(parsed.book.contentHash!==full.book.contentHash||JSON.stringify(parsed.manifest)!==JSON.stringify(full.manifest))throw Error('Dropbox TXT range parity');const p={id:'fixture',provider:'dropbox',scope:'stage130',label:'Dropbox'},cache=createDropboxReopenCache();cache.remember(p,grant,session.accountIdentity());if(!cache.get(p)||cache.get({...p,id:'other'}))throw Error('Dropbox grant scope');cache.clear();changed=true;let rejected=false;try{await reader.readRange(5,9);}catch{rejected=true;}if(!rejected||!reader.closed)throw Error('Dropbox changed range accepted');return {range:true,txtParity:true,grantScope:true,revisionRejected:true};}finally{session.close();}
            }""",base)
            print(json.dumps({'phase':'stage130-dropbox-range','browser':args.browser,**dropbox_range}),flush=True)
            # Stage 134: Box version-pinned Range and native OPFS, synthetic HTTP only.
            box_p1=page.evaluate(r"""async base=>{
              const source=await import(base+'source-store.mjs'),{createBoxLibrary}=await import(base+'box-library.mjs'),size=source.DOWNLOAD_CHUNK+4096,payload=new Uint8Array(size);payload.fill(97);for(let i=4095;i<size;i+=4096)payload[i]=10;
              const sha1=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1',payload)),b=>b.toString(16).padStart(2,'0')).join(''),meta={id:'11',name:'stage134-'+crypto.randomUUID()+'.txt',type:'file',size,sha1,file_version:{id:'99'},parent:{id:'0'},item_status:'active',permissions:{can_download:true}};
              let session,record,ownsCheckpoint=false;const requests=[];
              const connect=async()=>{session=createBoxLibrary({credentials:{bearer:'fixture-only'},identityScope:'stage134'},async(target,init)=>{const url=new URL(target);if(url.pathname.endsWith('/users/me'))return Response.json({id:'100'});if(url.pathname.endsWith('/folders/0/items'))return Response.json({entries:[meta],next_marker:null});if(url.pathname.endsWith('/files/11'))return Response.json(meta);if(!url.pathname.endsWith('/files/11/content')||url.searchParams.get('version')!=='99')throw Error('Unexpected Box fixture request');const range=init.headers.Range||null;requests.push(range);const [,a,b]=range?/^bytes=(\d+)-(\d+)$/.exec(range).map(Number):[null,0,size-1];const response=new Response(payload.slice(a,b+1),{status:range?206:200,headers:{'content-length':String(b-a+1),...(range?{'content-range':`bytes ${a}-${b}/${size}`}:{})}});Object.defineProperty(response,'url',{value:'https://dl.boxcloud.com/fixture'});return response;});return (await session.list()).entries[0];};
              try{let entry=await connect();const reader=await session.openRange(entry);if((await reader.readRange(1,9)).size!==8)throw Error('Box Range mismatch');reader.close();if(!source.supportsDiskText())return {range:true,supported:false};if(await source.downloadCheckpointStatus())throw Error('Unexpected retained download before Box fixture');entry=await connect();record=await source.saveRemoteOpfs(session,entry);const hash=await source.hashBlob(new Blob([payload]));if(record.rawHash!==hash)throw Error('Box OPFS hash mismatch');await source.removeSource(record);record=null;
                const pause=new AbortController();ownsCheckpoint=true;let paused=false;try{await source.saveResumableRemoteOpfs(session,entry,{signal:pause.signal,onProgress:n=>{if(n===source.DOWNLOAD_CHUNK)pause.abort(source.DOWNLOAD_PAUSE);}});}catch(e){if(e!==source.DOWNLOAD_PAUSE)throw e;paused=true;}if(!paused||(await source.downloadCheckpointStatus())?.bytes!==source.DOWNLOAD_CHUNK)throw Error('Box pause not committed');session.close();entry=await connect();requests.length=0;record=await source.saveResumableRemoteOpfs(session,entry);if(record.rawHash!==hash||await source.downloadCheckpointStatus()||JSON.stringify(requests)!==JSON.stringify(['bytes=0-0',`bytes=${source.DOWNLOAD_CHUNK}-${size-1}`]))throw Error('Box resume mismatch');ownsCheckpoint=false;return {range:true,supported:true,opfs:true,resume:true,exactOffset:true};
              }finally{session?.close();if(record)await source.removeSource(record);if(ownsCheckpoint)await source.discardDownloadCheckpoint();}
            }""",base)
            print(json.dumps({'phase':'stage134-box-p1','browser':args.browser,**box_p1}),flush=True)
            print(json.dumps({'phase':'stage85-device-autoconnect','browser':args.browser,**device_fixture(page,base)}),flush=True)
            print(json.dumps({'phase':'stage90-cloud-reauth','browser':args.browser,**cloud_recovery_fixture(page,base)}),flush=True)
            # Import a credential-free transfer, search its recent remote row,
            # then open the reconnect dialog without contacting any provider.
            page.evaluate("""async ({base,id})=>{const {createProfileStore,exportConnections,importConnections}=await import(base+'remote-profiles.mjs');const store=createProfileStore();store.remember({profileId:id,token:'a'.repeat(64),name:'Stage10 Remote Fixture.txt',mode:'full',key:'https://fixture.invalid/books/remote.txt',trail:[],at:1});const data=exportConnections(store,{includeRecent:true});store.remove(id);const result=await importConnections(store,data);if(result.added!==1||result.addedRecent!==1)throw Error('Connection transfer failed');}""",{'base':base,'id':profile_id})
            # Stage 15: common import dialog and recent reconnect shortcut.
            importer=open_import(page)
            assert importer.locator('[data-import-source=device]').get_attribute('aria-pressed')=='true'
            importer.locator('[data-import-source=remote]').click()
            assert importer.locator('#local-files').count()==1
            assert importer.locator('#standalone-quick-read-btn').is_hidden()
            providers=importer.locator('[data-standalone-import-provider]').evaluate_all('nodes=>nodes.map(node=>node.dataset.standaloneImportProvider)')
            assert sorted(providers)==sorted(['google','onedrive','dropbox','box','dav-basic','s3']),providers
            importer.locator('[data-standalone-import-provider=box]').click()
            box_dialog=page.locator('.standalone-remote-library[open]');box_dialog.wait_for(timeout=15000)
            assert box_dialog.locator('form select').first.input_value()=='box'
            assert box_dialog.locator('[data-remote-provider-field="box:secret"]').is_visible()
            assert box_dialog.locator('[data-remote-provider-field="box:secret"]').get_attribute('type')=='password'
            assert box_dialog.locator('[data-remote-dropbox-login]').is_hidden()
            assert box_dialog.locator('[data-remote-device-remember]').is_hidden()
            box_dialog.get_by_role('button',name=re.compile(r'^(닫기|Close)$')).click();box_dialog.wait_for(state='detached',timeout=15000)
            importer.locator('[data-standalone-import-provider=dropbox]').click()
            dropbox_dialog=page.locator('.standalone-remote-library[open]');dropbox_dialog.wait_for(timeout=15000)
            assert dropbox_dialog.locator('form select').first.input_value()=='dropbox'
            assert dropbox_dialog.locator('[data-remote-dropbox-login]').is_visible()
            assert dropbox_dialog.locator('[data-remote-secret]').count()==0
            dropbox_dialog.get_by_role('button',name=re.compile(r'^(닫기|Close)$')).click();dropbox_dialog.wait_for(state='detached',timeout=15000)
            importer.locator('[data-standalone-import-provider=google]').click()
            direct_cloud=page.locator('.standalone-remote-library[open]');direct_cloud.wait_for(timeout=15000)
            assert direct_cloud.locator('form select').first.input_value()=='google'
            assert direct_cloud.evaluate('d=>{const h=d.querySelector(":scope > header"),c=d.querySelector("[data-remote-view=connection]");const a=h.getBoundingClientRect();c.scrollTop=c.scrollHeight;const b=h.getBoundingClientRect();return getComputedStyle(d).overflowY==="hidden"&&getComputedStyle(c).overflowY==="auto"&&Math.abs(a.top-b.top)<1&&c.getBoundingClientRect().top>=b.bottom-1}')
            direct_cloud.get_by_role('button',name=re.compile(r'^(닫기|Close)$')).click();direct_cloud.wait_for(state='detached',timeout=15000)
            assert page.locator('#standalone-import-and-read').count()==1
            importer.get_by_role('button',name=re.compile(r'^(닫기|Close)$')).click()
            importer.wait_for(state='detached',timeout=15000)
            wait_condition(page, 'document.activeElement?.id==="library-local-page-link" || document.activeElement?.id==="library-toolbar-menu-btn"',timeout=5000)
            assert page.locator('#standalone-import-and-read').count()==0
            page.locator('.local-capacity-trigger').click()
            importer=page.locator('.local-import-dialog[open]:not([data-standalone-management])');importer.wait_for(timeout=15000)
            assert importer.locator('#local-import-view-storage').is_visible()
            assert importer.locator('#local-import-view-import').is_hidden()
            importer.get_by_role('button',name=re.compile(r'^(닫기|Close)$')).click()
            importer.wait_for(state='detached',timeout=15000)
            page.locator('#library-settings-page-btn').click()
            wait_condition(page, 'document.querySelector("#settings-panel")?.dataset.standaloneSettings === "true" && document.querySelector("#settings-panel")?.classList.contains("open")',timeout=15000)
            for control in ['#settings-reset-sync-btn','#settings-reset-shared-btn','#settings-reset-device-btn']:
                assert page.locator(control).is_disabled() and page.locator(control).is_hidden()
            assert page.locator('#settings-tab-data strong').inner_text() in ('데이터','Data')
            page.locator('#settings-tab-data').click()
            assert page.locator('#settings-adult-tags-card').is_visible()
            page.locator('#settings-adult-tags-open').click()
            assert page.locator('#settings-adult-tags-panel').is_visible()
            wait_condition(page,'document.querySelector("#settings-adult-tags-input")?.disabled === false',timeout=15000)
            page.locator('#settings-adult-tags-close').click()
            assert page.locator('#settings-adult-tags-overlay').is_hidden()
            assert page.locator('#settings-server-restart-btn').is_hidden()
            assert page.locator('#settings-library-refresh-btn').is_hidden()
            assert page.locator('[data-standalone-settings-status]').is_visible()
            page.locator('[data-standalone-settings-storage]').click()
            storage_dialog=page.locator('.local-import-dialog[open]:not([data-standalone-management])');storage_dialog.wait_for(timeout=15000)
            assert storage_dialog.locator('#local-import-view-storage').is_visible()
            storage_dialog.get_by_role('button',name=re.compile(r'^(닫기|Close)$')).click()
            storage_dialog.wait_for(state='detached',timeout=15000)
            page.locator('[data-standalone-settings-sources]').click()
            assert workspace.is_visible() and connected_panel(page).get_attribute('open') is not None
            close_workspace(page)
            assert page.locator('[data-standalone-settings-backup]').count()==1
            page.locator('[data-standalone-settings-backup]').click()
            assert workspace.is_visible() and workspace.locator('.standalone-backup-group').get_attribute('open') is not None
            close_workspace(page)
            for action,purpose in [('restore','restore'),('sync','sync')]:
                page.locator(f'[data-standalone-settings-{action}]').click()
                assert workspace.is_visible()
                assert workspace.locator('.standalone-backup-group').get_attribute('data-backup-purpose')==purpose
                close_workspace(page)
            page.locator('#settings-close').click()
            wait_condition(page, '!document.querySelector("#settings-panel")?.classList.contains("open")',timeout=15000)
            print(json.dumps({'phase':'stage17-import-and-settings','browser':args.browser}),flush=True)
            recent=page.locator('[data-standalone-recent]')
            menu_action(page,'recent')
            recent.locator('[data-recent-kind=remote] button').first.click(timeout=15000)
            page.locator('.standalone-remote-library[open]').wait_for(timeout=10000)
            assert page.locator('[data-remote-profiles]').input_value()==profile_id
            assert page.locator('[data-remote-secret]').input_value()==''
            page.locator('.standalone-remote-library').get_by_role('button',name=re.compile(r'^(닫기|Close)$')).click()
            page.locator('.standalone-remote-library').wait_for(state='detached',timeout=10000)
            close_workspace(page)
            source_select=page.locator('[data-standalone-source-select]')
            select_source(page,'linked')
            search=page.locator('[data-standalone-unified]')
            query=page.locator('.standalone-main-query')
            enter_text(query, 'Stage10 Remote Fixture')
            wait_condition(page, 'document.querySelector(".sb-header .standalone-unified-status")?.textContent === "0"',timeout=15000)
            select_source(page,'remote')
            assert query.input_value()=='Stage10 Remote Fixture'
            assert workspace.is_hidden() and page.locator('[data-standalone-source-select]').count()==1

            search.locator('[data-unified-kind=remote]').locator('[data-unified-open]').first.click(timeout=15000)
            page.locator('.standalone-remote-library[open]').wait_for(timeout=10000)
            assert page.locator('[data-remote-profiles]').input_value()==profile_id
            assert page.locator('[data-remote-secret]').input_value()==''
            page.locator('.standalone-remote-library').get_by_role('button',name=re.compile(r'^(닫기|Close)$')).click()
            page.locator('.standalone-remote-library').wait_for(state='detached',timeout=10000)
            # Stage 59: use the actual registered remote revision and real IDB.
            external_card=search.locator('[data-unified-kind=remote]').filter(has_text='Stage10 Remote Fixture').first
            external_card.locator('[data-unified-menu]').click(timeout=15000)
            action_sheet=page.locator('#list-action-sheet[data-standalone-projection]')
            assert action_sheet.locator('[data-unified-action=info]').is_visible()
            assert action_sheet.locator('#list-action-delete').is_hidden()
            assert page.evaluate('window.TxtReaderRebuild.state.libraryActionTarget===null')
            action_sheet.locator('[data-unified-action=info]').click()
            external_info=page.locator('.standalone-external-info[open]');external_info.wait_for(timeout=15000)
            enter_text(external_info.locator('[name=title]'),'Stage59 Alias')
            enter_text(external_info.locator('[name=author]'),'Stage59 Author')
            enter_text(external_info.locator('[name=tags]'),'Stage59 Tag')
            external_info.locator('[name=rating]').select_option('general')
            # 1x1 valid PNG; no network or provider calls are needed.
            import base64
            png=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD1sAAAAASUVORK5CYII=')
            external_info.locator('[name=cover]').set_input_files({'name':'cover.png','mimeType':'image/png','buffer':png})
            external_info.locator('button[type=submit]').click()
            external_info.wait_for(state='detached',timeout=15000)
            alias=search.locator('[data-unified-kind=remote]').filter(has_text='Stage59 Alias').first
            alias.wait_for(timeout=15000)
            assert 'Stage59 Author' in alias.text_content() and 'Stage59 Tag' in alias.text_content()
            cover=alias.locator('img[data-local-cover-id]');key=cover.get_attribute('data-local-cover-id');assert key.startswith('external:remote:')
            # Confirm separate header/blob storage, stale writer rejection,
            # and no accidental alteration of the saved remote revision.
            stored=page.evaluate("""async ({base,key})=>{const m=await import(base+'external-metadata.mjs');const a=await m.getExternalMetadata(key);const blob=await m.getExternalCover(key,{coverKey:a.coverRevision});let stale=false;try{await m.saveExternalMetadata(key,{title:'Stale',author:'',tags:[],rating:'adult'});}catch(e){stale=/changed in another window/.test(e.message);}return {title:a.title,rating:a.rating,hasCover:a.hasCover,bytes:blob?.size,stale,wrongRevision:await m.getExternalCover(key,{coverKey:'wrong'})===null};}""",{'base':base,'key':key})
            assert stored=={'title':'Stage59 Alias','rating':'general','hasCover':True,'bytes':len(png),'stale':True,'wrongRevision':True},stored
            # Stage 60: the same native card renderer, separate mutation routes,
            # and actual IndexedDB round trip of the fixture annotation and cover.
            assert alias.locator('.library-shelf-card .library-shelf-open-btn').count()==1
            assert alias.locator('[data-novel-id],[data-library-shelf-action]').count()==0
            result=page.evaluate("""async ({base,key})=>{const m=await import(base+'external-metadata.mjs'),t=await import(base+'external-metadata-transfer.mjs');const a=await m.getExternalMetadata(key),snapshot=await t.makeExternalMetadataSnapshot(),entries=await t.unpackExternalMetadata(snapshot),entry=entries.find(e=>e.row.id===key);if(!entry)throw Error('Missing annotation');const removed=await m.deleteExternalMetadataPreview([a]);const restored=await t.restoreExternalMetadataSnapshot(snapshot);const b=await m.getExternalMetadata(key);const cover=await m.getExternalCover(key,{coverKey:b.coverRevision});const newer={...entry,row:{...entry.row,updatedAt:b.updatedAt+1,revision:crypto.randomUUID()}};const merged=await m.mergeExternalMetadata([newer],{newer:true});const stale=await m.deleteExternalMetadataPreview([b]);return {removed,restored:restored.metadata.added,bytes:cover.size,title:b.title,updated:merged.updated,stale};}""",{'base':base,'key':key})
            assert result['removed']==1 and result['restored']>=1 and result['bytes']==len(png) and result['title']=='Stage59 Alias' and result['updated']==1 and result['stale']==0,result
            print(json.dumps({'phase':'stage60-external-metadata-transfer','browser':args.browser,**result}),flush=True)
            enter_text(query,'Stage59 Alias');alias.wait_for(timeout=15000)
            # Stage 71: real source-scoped facet controls, draft then commit,
            # no native mutation target and no separate copy footer.
            external_filters=page.locator('[data-unified-details]')
            page.locator('[data-unified-filter-trigger]').click()
            assert external_filters.is_visible() and external_filters.evaluate('el=>!el.closest(".sb-header")&&el.matches(":modal")')
            facet=external_filters.locator('[data-unified-facet=tag][data-facet-value="Stage59 Tag"]')
            facet.wait_for(timeout=15000)
            facet_search=external_filters.locator('[data-unified-facet-search=tag]')
            enter_text(facet_search,'no-match-stage141');assert facet.count()==0
            assert external_filters.locator('[data-unified-facet-range=tag]').inner_text()=='0 / 0'
            enter_text(facet_search,'stage59 tag');facet.wait_for(timeout=15000)
            assert external_filters.locator('[data-unified-facet=tag]').count()==1
            facet.click();assert facet.get_attribute('data-facet-state')=='included'
            enter_text(facet_search,'');external_filters.locator('[data-unified-facet-selected=tag]').check()
            assert external_filters.locator('[data-unified-facet=tag]').count()==1
            facet.click();assert facet.get_attribute('data-facet-state')=='excluded'
            external_filters.locator('[data-unified-apply]').click()
            wait_condition(page,'document.querySelector(".sb-header .standalone-unified-status")?.textContent === "0"',timeout=15000)
            page.locator('.sb-header .standalone-unified-active-filters .library-active-filter-chip.excluded').click()
            alias.wait_for(timeout=15000)
            alias.locator('[data-unified-menu]').click();action_sheet.wait_for(timeout=15000)
            assert action_sheet.locator('[data-unified-action=copy]').count()==0
            page.keyboard.press('Escape');action_sheet.wait_for(state='detached',timeout=15000)
            print(json.dumps({'phase':'stage71-common-action-and-filter','browser':args.browser,'sourceFacet':True,'excludeApplied':True,'activeChipRemoved':True,'nativeMutationTargetAbsent':True}),flush=True)
            alias.locator('[data-unified-menu]').click();action_sheet.locator('[data-unified-action=info]').click();external_info.wait_for(timeout=15000)
            assert external_info.locator('[name=title]').input_value()=='Stage59 Alias'
            external_info.get_by_role('button',name='초기화',exact=True).click()
            external_info.locator('button[type=submit]').click();external_info.wait_for(state='detached',timeout=15000)
            wait_condition(page,'document.querySelector(".sb-header .standalone-unified-status")?.textContent === "0"',timeout=15000)
            reset=page.evaluate("""async ({base,key})=>{const m=await import(base+'external-metadata.mjs'),row=await m.getExternalMetadata(key);return {title:row.title,rating:row.rating,hasCover:row.hasCover};}""",{'base':base,'key':key})
            assert reset=={'title':'','rating':'unknown','hasCover':False},reset
            print(json.dumps({'phase':'stage59-external-metadata','browser':args.browser,'storedHeader':True,'coverBlob':True,'staleWriterRejected':True,'reset':True}),flush=True)
            # Stage 35: a saved index is searchable without connecting or downloading.
            page.evaluate("""async ({base,id})=>{const {createProfileStore}=await import(base+'remote-profiles.mjs');const {createRemoteIndexStore,indexIdentity}=await import(base+'remote-index.mjs');const p=createProfileStore().load().profiles.find(p=>p.id===id);await createRemoteIndexStore().put(p,{schema:1,identity:indexIdentity(p,location.origin),at:Date.now(),truncated:true,pages:1,rows:[{name:'Stage35 Indexed Fixture.txt',key:'https://fixture.invalid/books/indexed.txt',trail:[],path:'/books/',size:20,readable:true}]});}""",{'base':base,'id':profile_id})
            select_source(page,'remote-index')
            enter_text(query, 'Stage35 Indexed Fixture')
            indexed=search.locator('[data-unified-kind=remote-index]')
            indexed.wait_for(timeout=15000)
            indexed.locator('[data-unified-open]').click(timeout=15000)
            page.locator('.standalone-remote-library[open]').wait_for(timeout=10000)
            assert page.locator('[data-remote-profiles]').input_value()==profile_id
            assert page.locator('[data-remote-secret]').input_value()==''
            page.locator('.standalone-remote-library').get_by_role('button',name=re.compile(r'^(닫기|Close)$')).click()
            page.locator('.standalone-remote-library').wait_for(state='detached',timeout=10000)
            # Stage 55: same saved index in the main shelf, with one catalog
            # and fail-closed unknown adult classification. Restore the user's
            # display setting before the remaining regression fixtures.
            select_source(page,'ordinary')
            select_source(page,'all')
            main_shelf=page.locator('[data-standalone-main-shelf]')
            select_source(page,'remote-all')
            main_shelf.locator('[data-unified-kind=remote-index]').filter(has_text='Stage35 Indexed Fixture').wait_for(timeout=15000)
            adult=page.locator('#library-adult-toggle')
            assert adult.get_attribute('aria-checked')=='true'
            adult.click()
            wait_condition(page, 'document.querySelector("#library-adult-toggle")?.getAttribute("aria-checked") === "false" && !document.querySelector(".standalone-unified-policy")?.hidden && document.querySelectorAll("[data-standalone-main-shelf] [data-unified-kind]").length === 0',timeout=15000)
            adult.click()
            main_shelf.locator('[data-unified-kind=remote-index]').filter(has_text='Stage35 Indexed Fixture').wait_for(timeout=15000)
            select_source(page,'ordinary')
            select_source(page,'remote-index')
            query=page.locator('.standalone-main-query')
            # Use the existing trusted input sequence, including re-lock after blur.
            query.click();query.press('ControlOrMeta+a');query.press('Backspace');query.press_sequentially('Stage35 Indexed Fixture')
            search.locator('[data-unified-kind=remote-index]').wait_for(timeout=15000)
            print(json.dumps({'phase':'stage55-main-shelf-remote-adult-policy','browser':args.browser,'sameCatalog':True,'remoteIndexVisible':True,'unknownHidden':True,'policyRestored':True}),flush=True)
            page.evaluate("""async ({base,id})=>{const {createProfileStore}=await import(base+'remote-profiles.mjs');const {createRemoteIndexStore}=await import(base+'remote-index.mjs');const p=createProfileStore().load().profiles.find(p=>p.id===id);await createRemoteIndexStore().remove(p);}""",{'base':base,'id':profile_id})
            wait_condition(page, 'document.querySelector(".sb-header .standalone-unified-status")?.textContent === "0"',timeout=15000)
            print(json.dumps({'phase':'stage35-unified-remote-index','browser':args.browser,'storedIndex':True,'removedIndexExcluded':True,'reauthRequired':True}),flush=True)
            # Regression: the hidden search had a nonempty query and restrictive
            # source/scope. Re-entering from ordinary must reset the combined state.
            assert query.input_value()=='Stage35 Indexed Fixture'
            page.locator('.sb-header [data-unified-scope-tab=favorites]').click()
            select_source(page,'ordinary')
            select_source(page,'all')
            assert query.input_value()==page.locator('#search').input_value()==''
            assert source_select.input_value()=='all'
            assert page.locator('.sb-header [data-unified-scope]').input_value()=='all'
            print(json.dumps({'phase':'stage61-fix1-unified-search-entry','browser':args.browser,'queryReset':True,'sourceReset':True,'scopeReset':True}),flush=True)
            select_source(page,'ordinary')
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
              const frame=document.querySelector('.standalone-temporary > iframe');return {dav:list.entries.length,s3:s3.entries[0].name,boundary:typeof window.__munloomRemoteLibrary==='function',token:snapshot.token,initialHeight:frame.clientHeight,initialWidth:frame.clientWidth};
            }""",base)
            assert {k:remote[k] for k in ('dav','s3','boundary')}=={'dav':1,'s3':'한글.txt','boundary':True} and re.fullmatch(r'[a-f0-9]{64}',remote['token']),remote
            page.locator('.standalone-temporary iframe').wait_for(timeout=45000)
            child=page.locator('.standalone-temporary iframe').element_handle().content_frame()
            wait_condition(child, 'window.TxtReaderRebuild?.state?.current?.novel?.title === "remote" && document.documentElement.dataset.appReady === "true"',timeout=45000)
            wait_condition(child, 'document.querySelector("#content")?.textContent.includes("Remote fixture text only")',timeout=45000)
            # Fallback is now an overlay, not an iframe resize. Verify the
            # ready state before explicit navigation.
            wait_condition(page, 'document.querySelector(".standalone-reader-fallback")?.hidden === true',timeout=15000)
            dimensions=page.evaluate('()=>{const f=document.querySelector(".standalone-temporary > iframe");return {height:f.clientHeight,width:f.clientWidth};}')
            reader_evidence['frameGeometry']={'before':[remote['initialWidth'],remote['initialHeight']],'after':[dimensions['width'],dimensions['height']]}
            assert remote['initialHeight']>0 and remote['initialWidth']>0 and abs(dimensions['height']-remote['initialHeight'])<=1 and abs(dimensions['width']-remote['initialWidth'])<=1,reader_evidence['frameGeometry']
            child.evaluate('async () => { await window.TxtReaderRebuild.reader.goBlock(40); }')
            # A one-frame match can precede a queued viewport restoration.
            # Keep target 40 and the original tolerance; require settled geometry.
            reader_evidence['navigationSamples']=[]
            wait_stable_reader_position(child,40,evidence=reader_evidence['navigationSamples'])
            saved=child.evaluate('async () => { const r=await window.TxtReaderRebuild.reader.flushStandaloneProgress();if(!r.saved)throw Error("progress was not persisted");return r.snapshot.globalBlockIndex; }')
            reader_evidence['savedBlock']=saved
            child.evaluate('''async base=>{const app=window.TxtReaderRebuild,flush=app.reader.flushStandaloneProgress;
              const {saveProgress}=await import(base+'scripts/rebuild/features/reader/progress.mjs');
              app.reader.flushStandaloneProgress=async options=>{
                parent.__stage62NativeFlush=(parent.__stage62NativeFlush||0)+1;
                parent.__stage63ExitEvidence={before:app.reader.getViewportAddress().globalBlockIndex,exit:options?.exit===true};
                const r=await flush(options);
                parent.__stage63ExitEvidence.snapshot=r.snapshot?.globalBlockIndex??null;
                // Exercise the same entry used by pagehide/visibility/cleanup.
                const late=await saveProgress(app,{lifecycle:true,keepalive:true});
                parent.__stage63ExitEvidence.lateReason=late.reason;
                return r;
              };
            }''',base)
            assert isinstance(saved,(int,float)) and abs(saved-40)<=2,saved
            reader_evidence['afterSaveSamples']=[]
            wait_stable_reader_position(child,40,evidence=reader_evidence['afterSaveSamples'])
            click_reader_back(page)
            try:
                page.locator('.standalone-temporary').wait_for(state='detached',timeout=10000)
            finally:
                reader_evidence['exit']=page.evaluate('window.__stage63ExitEvidence??null')
                print(json.dumps({'phase':'stage63-fix2-exit-evidence',**reader_evidence}),flush=True)
            assert page.evaluate('window.__stage62NativeFlush')==1
            assert reader_evidence['exit']['exit'] and reader_evidence['exit']['lateReason']=='standalone-reader-exit-pending',reader_evidence
            exit_block=reader_evidence['exit']['snapshot']
            assert isinstance(exit_block,(int,float)) and abs(exit_block-saved)<=2,reader_evidence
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
                reader_evidence['reopenSamples']=[]
                wait_stable_reader_position(child,saved,evidence=reader_evidence['reopenSamples'])
            finally:
                reader_evidence['finalBlock']=child.evaluate('window.TxtReaderRebuild.reader.getViewportAddress().globalBlockIndex')
                print(json.dumps({'phase':'remote-progress-reopen',**reader_evidence}),flush=True)
            assert child.evaluate('window.TxtReaderRebuild.state.current.novel.id')=='local-'+remote['token']
            click_reader_back(page)
            page.locator('.standalone-temporary').wait_for(state='detached',timeout=10000)
            print(json.dumps({'phase':'remote-library-parser-and-reader','browser':args.browser,'stableReopen':True,'savedBlock':saved,'liveProvider':False}),flush=True)
            # Stage 16: the exact confirmed remote revision appears in the
            # unified history only while its profile remains registered.
            history_profile=page.evaluate("""async ({base,token})=>{const {createProfileStore}=await import(base+'remote-profiles.mjs');const store=createProfileStore(),id=crypto.randomUUID();store.save({id,label:'Stage16 NAS',provider:'dav-basic',scope:'fixture',endpoint:'https://fixture.invalid/novels/',prefix:'',region:''});store.remember({profileId:id,token,name:'Recent remote fixture.txt',key:'https://fixture.invalid/novels/remote.txt',mode:'full',trail:[],at:Date.now()});return id;}""",{'base':base,'token':remote['token']})
            menu_action(page,'recent')
            recent=page.locator('[data-standalone-recent]')
            row=recent.locator('[data-recent-kind=remote][data-recent-id="local-'+remote['token']+'"]')
            row.wait_for(timeout=15000)
            assert row.locator('small').text_content() in ('저장된 위치 있음','Saved position available')
            page.evaluate("""async ({base,id})=>{const {createProfileStore}=await import(base+'remote-profiles.mjs');createProfileStore().remove(id);}""",{'base':base,'id':history_profile})
            row.wait_for(state='detached',timeout=15000);close_workspace(page)
            # Temporary file stays in the owning document; no durable shelf entry.
            # The persistent hidden file input is owned by the native import actions.
            # Playwright supplies the file directly; do not open an unrelated panel.
            page.locator('[data-standalone-picker=temporary]').set_input_files({'name':'Temporary-test.txt','mimeType':'text/plain','buffer':('EP.1: Temp\n'+'Temporary text only.\n'*120).encode()})
            page.locator('.standalone-temporary iframe').wait_for(timeout=45000)
            child=page.locator('.standalone-temporary iframe').element_handle().content_frame()
            wait_condition(child, 'window.TxtReaderRebuild?.state?.current?.novel?.title === "Temporary-test" && document.documentElement.dataset.appReady === "true"',timeout=45000)
            wait_condition(child, 'document.querySelector("#content")?.textContent.includes("Temporary text only")',timeout=45000)
            wait_condition(page, 'document.querySelector(".standalone-reader-fallback")?.hidden === true',timeout=15000)
            assert page.locator('.standalone-reader-toolbar').count()==0
            assert page.locator('.standalone-temporary iframe').evaluate('el=>Math.abs(el.getBoundingClientRect().top-el.parentElement.getBoundingClientRect().top)<2')
            assert page.evaluate('window.__munloomTemporaryExit(window,"a".repeat(64))===false')
            click_reader_back(page)
            page.locator('.standalone-temporary').wait_for(state='detached',timeout=10000)
            assert page.evaluate('typeof window.__munloomTemporarySource === "undefined"')
            assert not page.get_by_text('Temporary-test',exact=True).count()
            print(json.dumps({'phase':'temporary-reader','browser':args.browser,'volatileFile':True}),flush=True)
            # Stage 54: transient external permission belongs to the shelf.
            # Mock only the OS picker handle; use the real iframe and parser.
            linked=page.evaluate("""async base=>{const {openSaved}=await import(base+'source-ui.mjs'),{parseDirect}=await import(base+'source-store.mjs');const file=new File(['Linked permission fixture.\\n'.repeat(120)],'Stage54 Linked.txt'),token='7'.repeat(64),parsed=await parseDirect(file,token);window.__stage54Grant={prompts:0,queries:0};await openSaved({kind:'linked',token,name:file.name,hash:parsed.book.contentHash,handle:{kind:'file',requestPermission:async()=>{window.__stage54Grant.prompts++;return 'granted';},queryPermission:async()=>{window.__stage54Grant.queries++;return 'prompt';},getFile:async()=>file}});return token;}""",base)
            frame=page.locator('.standalone-temporary iframe');frame.wait_for(timeout=45000);child=frame.element_handle().content_frame()
            wait_condition(child, 'window.TxtReaderRebuild?.state?.current?.novel?.id === "local-'+linked+'" && document.documentElement.dataset.appReady === "true"',timeout=45000)
            wait_condition(child, 'document.querySelector("#content")?.textContent.includes("Linked permission fixture")',timeout=45000)
            assert page.evaluate('window.__stage54Grant')=={'prompts':1,'queries':0}
            assert page.evaluate("""token=>window.__munloomTemporarySource(window,token)===null""",linked)
            click_reader_back(page);page.locator('.standalone-temporary').wait_for(state='detached',timeout=15000)
            assert page.evaluate('typeof window.__munloomTemporarySource === "undefined"')
            print(json.dumps({'phase':'stage54-linked-permission-session','browser':args.browser,'mockPicker':True,'actualReader':True}),flush=True)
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
            click_reader_back(page);page.locator('.standalone-temporary').wait_for(state='detached',timeout=10000)
            # Range EPUB uses the actual DOMParser and cross-frame common reader.
            with zipfile.ZipFile(io.BytesIO(epub)) as z:
                entries={name:z.read(name) for name in z.namelist()}
            # Stage 109: real browser DOMParser + ZIP fixtures, production IDB import,
            # provenance and manifest validation, without creating reader history.
            plain_entries={**entries,'body.xhtml':b'<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>Stage 109 proof</h1><p>Stage 109 unique text fixture.</p></body></html>'}
            plain_entries.pop('01.png');plain_entries['book.opf']=plain_entries['book.opf'].replace(b'<item id="image" href="01.png" media-type="image/png"/>',b'')
            stage109=page.evaluate("""async ({base,epub,cbz})=>{
              const {parseDirect}=await import(base+'source-store.mjs'),{importLocalEpub}=await import(base+'scripts/rebuild/local/epub-import.mjs'),{importLocalCbz,openLocalComic,localComicContent}=await import(base+'scripts/rebuild/local/cbz-import.mjs'),{getLocalBookRecord,getLocalManifest,getLocalReaderSnapshot,deleteLocalBook}=await import(base+'scripts/rebuild/local/library-store.mjs'),{markRemoteImport,markImportOrigin,recordImportOrigin,verifiedArchiveCopyResume}=await import(base+'shelf-origin.mjs');
              const run=async(format,bytes,token)=>{const file=new File([new Uint8Array(bytes)],'Stage109-proof.'+format),parsed=await parseDirect(file,token),proof=parsed.book.archiveResumeProof;
                const saved=await (format==='epub'?importLocalEpub(file):importLocalCbz(file));if(saved.duplicate)throw Error('Stage109 unexpected existing fixture');const id=saved.book.id;
                try{await recordImportOrigin(saved.book,markImportOrigin(markRemoteImport(file,token),'google'));const book=await getLocalBookRecord(id);let manifest=await getLocalManifest(id),options={},snap={novelId:'local-'+token,ts:1,chunk:1,fileCharIndex:0,archiveResumeProof:proof};
                  if(format==='epub')snap.chapterAnchor={contentHash:proof.rawHash,preprocessSignature:'local-raw-ep-v1'};
                  else{const {archive}=await getLocalReaderSnapshot(id,{rangeComic:true}),comic=await openLocalComic(archive,{imageZip:false});options.orderHash=comic.pageOrderHash;manifest=localComicContent(book,comic.count).manifest;snap.globalBlockIndex=0;snap.blockIndex=0;snap.comicHalfCursor={id:'cbz-page-1',contentHash:proof.rawHash,side:'right'};}
                  const {resolveStoredCopy,buildUnifiedIndex}=await import(base+'unified-search.mjs'),{readLocalSearchHeaders}=await import(base+'scripts/rebuild/local/library-store.mjs');
                  const remote={profileId:'stage110',key:format,token,registered:true,mode:'full',name:file.name},row={kind:'remote',remote},app={state:{},api:{preference:async()=>({showAdultWorks:true})}};
                  const projected=await readLocalSearchHeaders({filterBatch:rows=>rows.filter(b=>b.id===id)});if(!buildUnifiedIndex(projected,[],{profiles:[{id:remote.profileId,provider:'google',label:'Fixture'}],recent:[remote]}).some(r=>r.kind==='remote'&&r.hasStoredCopy))throw Error('Stage110 archive header projection');
                  const copy=await resolveStoredCopy(app,row,{resolve:async(_,r)=>r.kind==='remote'?remote:getLocalBookRecord(r.id)});if(copy?.row.id!==id||copy.token!==token)throw Error('Stage110 archive offline resolver');
                  // Stage 111: commit a real catalog change on the disposable EPUB
                  // fixture and compare the incremental projection to a cold build.
                  if(format==='epub'){
                    const {readLocalCatalogSnapshot,mutateLocalBookRecords}=await import(base+'scripts/rebuild/local/library-store.mjs'),{createUnifiedOrdinaryProjection,searchUnifiedIndex}=await import(base+'unified-search.mjs');
                    const {createUnifiedAggregationTracker,buildUnifiedFolders,unifiedFacets,unifiedAggregateStats}=await import(base+'unified-filters.mjs'),aggregationTracker=createUnifiedAggregationTracker();
                    const before=await readLocalCatalogSnapshot(),cache=createUnifiedOrdinaryProjection(),make=(snapshot)=>buildUnifiedIndex(snapshot.rows,[],undefined,{},new Map(),()=>true,{ordinaryProjection:cache,snapshot,aggregationTracker});
                    const old=make(before);searchUnifiedIndex(old,'Stage109',{browse:true});buildUnifiedFolders(old);unifiedFacets(old);const count=cache.diagnostics().projected;
                    try{
                      await mutateLocalBookRecords([id],b=>({...b,title:'Stage111 changed fixture',folderPath:'Stage112 fixture',tags:['Stage112 fixture']}));
                      const next=await readLocalCatalogSnapshot(before),result=make(next),cold=buildUnifiedIndex(next.rows,[]);
                      if(JSON.stringify(result)!==JSON.stringify(cold)||result.find(r=>r.id===id)?.title!=='Stage111 changed fixture')throw Error('Stage111 incremental result differs');
                      if(typeof WeakRef==='function'&&(next.deltaFrom?.deref()!==before.rows||cache.diagnostics().projected-count!==1))throw Error('Stage111 journal projection not reused');
                      if(JSON.stringify([...buildUnifiedFolders(result)])!==JSON.stringify([...buildUnifiedFolders(cold)])||JSON.stringify(unifiedFacets(result))!==JSON.stringify(unifiedFacets(cold)))throw Error('Stage112 incremental aggregates differ');
                      if(typeof WeakRef==='function'&&result.length<=25000&&(unifiedAggregateStats(result).folders.mode!=='delta'||unifiedAggregateStats(result).facets.mode!=='delta'))throw Error('Stage112 aggregate not reused');
                    }finally{await mutateLocalBookRecords([id],b=>({...b,title:book.title,folderPath:book.folderPath,tags:book.tags}));cache.clear();aggregationTracker.clear();}
                  }
                  // Round-trip only this fixture; no real account or shared library data.
                  const {createLocalLibraryBackup,restoreLocalLibraryBackup}=await import(base+'scripts/rebuild/local/library-backup.mjs');
                  const backup=await createLocalLibraryBackup({bookIds:[id]});await deleteLocalBook(id);
                  const restored=await restoreLocalLibraryBackup(backup,{preserveExisting:true});if(restored.count!==1)throw Error('Stage110 archive fixture restore');
                  const restoredBook=await getLocalBookRecord(id);if(JSON.stringify(restoredBook?.importArchiveProofs)!==JSON.stringify(book.importArchiveProofs))throw Error('Stage110 archive proof backup roundtrip');
                  const restoredCopy=await resolveStoredCopy(app,row,{resolve:async(_,r)=>r.kind==='remote'?remote:getLocalBookRecord(r.id)});if(restoredCopy?.row.id!==id)throw Error('Stage110 restored archive offline resolver');
                  const result=verifiedArchiveCopyResume(book,manifest,{lastRead:snap},options);return !!result?.archiveCopyResume&&result.chunk===1&&result.charIndex===0&&(format==='epub'||result.comicHalfCursor?.contentHash===book.contentHash)&&verifiedArchiveCopyResume(book,manifest,{lastRead:snap,byNovel:{[id]:{novelId:id}}},options)===null;
                }finally{await deleteLocalBook(id);}
              };return {epub:await run('epub',epub,'9'.repeat(64)),cbz:await run('cbz',cbz,'8'.repeat(64))};
            }""",{'base':base,'epub':list(zipped(plain_entries)),'cbz':list(zipped({'stage109-01.png':png,'stage109-02.png':png}))})
            assert stage109=={'epub':True,'cbz':True},stage109
            print(json.dumps({'phase':'stage109-archive-copy-proof','browser':args.browser,**stage109}),flush=True)
            # Stage116: real browser DOMParser, committed image records and backup.
            illustrated_entries={**entries,'body.xhtml':b'<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>Stage 116 proof</h1><p>Unique text for illustrated copy.</p><img src="01.png"/><p>End of fixture.</p></body></html>'}
            stage116=page.evaluate("""async ({base,bytes})=>{
              const {parseDirect}=await import(base+'source-store.mjs'),{importLocalEpub}=await import(base+'scripts/rebuild/local/epub-import.mjs');
              const {getLocalBookRecord,getLocalManifest,deleteLocalBook}=await import(base+'scripts/rebuild/local/library-store.mjs');
              const {markRemoteImport,markImportOrigin,recordImportOrigin,verifiedArchiveCopyResume,readStoredIllustrationHash,validateIllustratedArchiveIntent}=await import(base+'shelf-origin.mjs');
              const token='6'.repeat(64),file=new File([new Uint8Array(bytes)],'Stage116-proof.epub'),parsed=await parseDirect(file,token),proof=parsed.book.archiveResumeProof;
              if(proof?.version!==2)throw Error('Stage116 missing illustrated proof');
              const saved=await importLocalEpub(file),id=saved.book.id;if(saved.duplicate)throw Error('Stage116 existing fixture');
              try{
                await recordImportOrigin(saved.book,markImportOrigin(markRemoteImport(file,token),'google'));
                const book=await getLocalBookRecord(id),manifest=await getLocalManifest(id),illustrationHash=await readStoredIllustrationHash(book,manifest);
                if(illustrationHash!==proof.illustrationHash)throw Error('Stage116 image bytes mismatch');
                const snap={novelId:'local-'+token,ts:100,chunk:1,fileCharIndex:0,chapterAnchor:{contentHash:proof.rawHash,preprocessSignature:'local-raw-ep-v1'},archiveResumeProof:proof};
                const intent=verifiedArchiveCopyResume(book,manifest,{lastRead:snap},{illustrationHash});
                if(!intent?.archiveIllustrationHash||!await validateIllustratedArchiveIntent(book,intent))throw Error('Stage116 copy intent rejected');
                if(verifiedArchiveCopyResume(book,manifest,{lastRead:{...snap,chapterAnchor:{...snap.chapterAnchor,illustration:{id:'epub-0',ratio:.5}}}},{illustrationHash}))throw Error('Stage117 mismatched image anchor accepted');
                const offset=manifest.illustrations[0].offset,imageSnap={...snap,fileCharIndex:offset,chapterAnchor:{...snap.chapterAnchor,illustration:{id:'epub-0',ratio:.5}}};
                const imageIntent=verifiedArchiveCopyResume(book,manifest,{lastRead:imageSnap},{illustrationHash});
                if(imageIntent?.illustrationAnchor?.id!=='epub-0'||!await validateIllustratedArchiveIntent(book,imageIntent))throw Error('Stage117 exact image anchor rejected');
                const {resolveStoredCopy}=await import(base+'unified-search.mjs'),remote={profileId:'stage117',key:'epub',token,registered:true,mode:'full',name:file.name},row={kind:'remote',remote},app={state:{},api:{preference:async()=>({showAdultWorks:true})}};
                const deps={resolve:async(_,r)=>r.kind==='remote'?remote:getLocalBookRecord(id)};
                if((await resolveStoredCopy(app,row,deps))?.row.id!==id)throw Error('Stage117 offline copy rejected');
                const {createLocalLibraryBackup,restoreLocalLibraryBackup}=await import(base+'scripts/rebuild/local/library-backup.mjs');
                const backup=await createLocalLibraryBackup({bookIds:[id]});await deleteLocalBook(id);const result=await restoreLocalLibraryBackup(backup,{preserveExisting:true});
                if(result.count!==1||!await validateIllustratedArchiveIntent(book,intent)||!await validateIllustratedArchiveIntent(book,imageIntent)||(await resolveStoredCopy(app,row,deps))?.row.id!==id)throw Error('Stage117 restored image proof rejected');return true;
              }finally{await deleteLocalBook(id);}
            }""",{'base':base,'bytes':list(zipped(illustrated_entries))})
            assert stage116
            print(json.dumps({'phase':'stage116-illustrated-copy-proof','browser':args.browser,'actualIdb':True,'backupRoundtrip':True}),flush=True)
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
            click_reader_back(page);page.locator('.standalone-temporary').wait_for(state='detached',timeout=10000)
            stage9_stats=page.evaluate('window.__stage9Stats');assert stage9_stats['bytes']<len(expanded)//2 and stage9_stats['closed']==1,stage9_stats
            print(json.dumps({'phase':'stage9-epub-range-and-profile','browser':args.browser,**stage9_stats}),flush=True)
            page.locator('[data-standalone-picker=temporary]').set_input_files({'name':'Direct.cbz','mimeType':'application/vnd.comicbook+zip','buffer':zipped({'01.png':png,'02.png':png})})
            page.locator('.standalone-temporary iframe').wait_for(timeout=45000);child=page.locator('.standalone-temporary iframe').element_handle().content_frame()
            wait_condition(child, 'window.TxtReaderRebuild?.state?.current?.novel?.isComic === true && document.documentElement.dataset.appReady === "true"',timeout=45000)
            wait_condition(child, 'Array.from(document.querySelectorAll("#content img")).some(img=>img.complete && img.naturalWidth===2)',timeout=45000)
            click_reader_back(page);page.locator('.standalone-temporary').wait_for(state='detached',timeout=10000)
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
            click_reader_back(page);page.locator('.standalone-temporary').wait_for(state='detached',timeout=10000)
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
                  const stats=window.__stage8RangeStats={bytes:0,calls:0,closed:0,active:0,peak:0};
                  const gated=/[.]txt$/i.test(filename),prefixGate=new Promise(resolve=>{window.__stage29ReleasePrefix=resolve;}),gate=new Promise(resolve=>{window.__stage21Release=resolve;});
                  const resource=createRangeReader({name:filename,size:blob.size,etag,token,onClose:()=>stats.closed++,request:async(start,end,signal)=>{stats.calls++;stats.active++;stats.peak=Math.max(stats.peak,stats.active);try{if(gated&&start>=16384){await new Promise((resolve,reject)=>{const abort=()=>reject(signal.reason);signal.addEventListener('abort',abort,{once:true});(start===16384?prefixGate:gate).then(()=>{signal.removeEventListener('abort',abort);resolve();});});}signal.throwIfAborted();stats.bytes+=end-start;return new Response(blob.slice(start,end),{status:206,headers:{etag,'content-range':`bytes ${start}-${end-1}/${blob.size}`}});}finally{stats.active--;}}});
                  window.TxtReaderRebuild.standaloneOpenTemporary(resource,{token,release:()=>resource.close()});return token;
                }""",{'base':base,'filename':filename,'bytes':list(content)})
                page.locator('.standalone-temporary iframe').wait_for(timeout=45000);child=page.locator('.standalone-temporary iframe').element_handle().content_frame()
                if kind=='text':
                    scan_panel=page.locator('.standalone-text-scan')
                    wait_condition(page, 'document.querySelector(".standalone-text-scan progress")?.value === 16384 && !document.querySelector(".standalone-text-scan details")?.hidden',timeout=45000)
                    assert page.evaluate('window.__stage8RangeStats.bytes')==16384
                    assert not child.evaluate('!!window.TxtReaderRebuild?.state?.current')
                    scan_panel.locator('summary').click()
                    prefix=scan_panel.locator('pre').text_content()
                    assert 'First range text fixture.' in prefix
                    assert 0<len(prefix)<65536
                    scroll_before=scan_panel.locator('pre').evaluate("el=>{el.scrollTop=Math.min(120,el.scrollHeight-el.clientHeight);return el.scrollTop}")
                    # The parent window itself is not the owning reader iframe.
                    page.evaluate("""({token})=>window.__munloomTemporaryTextProgress(window,token,{phase:'reader-ready'})""",{'token':token})
                    assert scan_panel.get_attribute('data-text-scan')=='scan'
                    page.evaluate('window.__stage29ReleasePrefix()')
                    wait_condition(page, 'document.querySelector(".standalone-text-scan progress")?.value === 262144',timeout=45000)
                    expanded=scan_panel.locator('pre').text_content()
                    assert expanded.startswith(prefix) and len(prefix)<len(expanded)<=65536
                    assert abs(scan_panel.locator('pre').evaluate('el=>el.scrollTop')-scroll_before)<=2
                    # Read beyond the first provisional window while the tail is blocked.
                    scan_panel.locator('[data-preview-page=next]').click()
                    second_window=scan_panel.locator('pre').text_content()
                    assert second_window and second_window!=expanded
                    assert scan_panel.locator('pre').evaluate('el=>el.textContent.length')<=65536
                    scan_panel.locator('[data-preview-page=previous]').click()
                    assert scan_panel.locator('pre').text_content()==expanded
                    # The indexed mode uses the same committed chunk boundaries as
                    # the canonical parser, while the tail download is still gated.
                    scan_panel.locator('pre').evaluate('el=>el.scrollTop=0')
                    scan_panel.locator('[data-preview-action=indexed]').click()
                    wait_condition(page, 'document.querySelector(".standalone-text-scan")?.dataset.indexedReading === "true"',timeout=10000)
                    indexed_first=scan_panel.locator('pre').text_content()
                    assert indexed_first and expanded.startswith(indexed_first) and len(indexed_first)<=24002
                    scan_panel.locator('[data-preview-page=next]').click()
                    indexed_second=scan_panel.locator('pre').text_content()
                    assert indexed_second and len(indexed_second)<=24002 and indexed_first+indexed_second==expanded[:len(indexed_first)+len(indexed_second)]
                    scan_panel.locator('[data-preview-page=previous]').click()
                    assert scan_panel.locator('pre').text_content()==indexed_first
                    # Stage 42: the actual wrapped DOM leaves must fit, preserve
                    # exact UTF-16 slices and remain independent of canonical boot.
                    layout_select=scan_panel.locator('[data-preview-layout]')
                    layout_select.select_option('1')
                    wait_condition(page, 'document.querySelector(".standalone-provisional-pages")?.dataset.pages === "1" && !document.querySelector(".standalone-provisional-pages").hidden && document.querySelector(".standalone-provisional-pages").dataset.pageEnd !== undefined',timeout=10000)
                    def measured_page():
                        return page.evaluate('''()=>{const p=document.querySelector('.standalone-provisional-pages'),source=document.querySelector('.standalone-text-scan pre').textContent,start=Number(p.dataset.pageStart),end=Number(p.dataset.pageEnd),leaves=[...p.querySelectorAll('.standalone-provisional-leaf:not(.standalone-provisional-measure)')].filter(x=>!x.hidden);return {start,end,chunk:Number(p.dataset.chunk),leaves:leaves.length,exact:leaves.map(x=>x.textContent).join('')===source.slice(start,end),fits:leaves.every(x=>x.scrollHeight<=x.clientHeight&&x.scrollWidth<=x.clientWidth),font:parseFloat(getComputedStyle(leaves[0]).fontSize)}}''')
                    first_leaf=measured_page();assert first_leaf['exact'] and first_leaf['fits'] and first_leaf['leaves']==1 and first_leaf['end']>first_leaf['start'],first_leaf
                    layout_select.select_option('2')
                    wait_condition(page, 'document.querySelector(".standalone-provisional-pages")?.dataset.pages === "2" && !document.querySelector(".standalone-provisional-pages").hidden',timeout=10000)
                    spread=measured_page();assert spread['exact'] and spread['fits'] and spread['leaves']==2 and spread['start']==first_leaf['start'],spread
                    scan_panel.locator('[data-preview-page=next]').click()
                    next_spread=measured_page();assert next_spread['exact'] and next_spread['fits'] and (next_spread['chunk']>spread['chunk'] or next_spread['start']==spread['end']),next_spread
                    scan_panel.locator('[data-preview-page=previous]').click()
                    again=measured_page();assert again['start']==spread['start'] and again['end']==spread['end'] and again['chunk']==spread['chunk'] and again['exact'],again
                    # Stage 43: the visible preview owns all page input. The
                    # inert child must not handle a concurrent gamepad sample.
                    leaf=scan_panel.locator('.standalone-provisional-pages')
                    assert page.locator('.standalone-temporary iframe').evaluate('el=>el.inert')
                    leaf.focus()
                    page.keyboard.press('ArrowRight')
                    key_next=measured_page();assert key_next['chunk']==next_spread['chunk'] and key_next['start']==next_spread['start'],key_next
                    page.keyboard.press('ArrowLeft')
                    assert measured_page()==again
                    # Inject a mapped action at the DOM boundary (not a claim
                    # about attached hardware); the real poller has a Node test.
                    assert leaf.evaluate('el=>!el.dispatchEvent(new CustomEvent("munloom:preview-page-action",{cancelable:true,detail:{action:"readerNext"}}))')
                    assert measured_page()==key_next
                    page.keyboard.press('ArrowLeft');assert measured_page()==again
                    rect=leaf.bounding_box();assert rect and rect['width']>30 and rect['height']>30
                    leaf.click(position={'x':int(rect['width']*.9),'y':int(rect['height']*.5)})
                    assert measured_page()==key_next
                    leaf.click(position={'x':int(rect['width']*.1),'y':int(rect['height']*.5)})
                    assert measured_page()==again
                    print(json.dumps({'phase':'stage43-preview-input','keyboard':True,'tap':True,'mappedActionEvent':True,'inertChild':True}),flush=True)
                    layout_select.select_option('0')
                    wait_condition(page, 'document.querySelector(".standalone-provisional-pages")?.hidden === true && !document.querySelector(".standalone-text-scan pre").hidden',timeout=10000)
                    scan_panel.locator('pre').evaluate('el=>{el.scrollTop=0}')
                    assert scan_panel.locator('pre').text_content()==indexed_first
                    print(json.dumps({'phase':'stage42-measured-provisional-leaves','single':first_leaf,'spread':spread,'reverse':again}),flush=True)
                    assert not child.evaluate('!!window.TxtReaderRebuild?.state?.current')
                    assert scan_panel.locator('[data-preview-action=default]').is_hidden()
                    assert scan_panel.locator('[data-preview-action=resume]').is_hidden()
                    # Stage 45: open the existing reader engine on the fixed prefix,
                    # while the canonical iframe is still waiting for the tail.
                    scan_panel.locator('[data-preview-action=early-engine]').click()
                    early_locator=page.locator('iframe[data-provisional-engine]')
                    early_locator.wait_for(timeout=45000)
                    wait_condition(page, 'document.querySelector("iframe[data-provisional-engine]")?.inert === false',timeout=45000)
                    early_child=early_locator.element_handle().content_frame()
                    wait_condition(early_child, 'window.TxtReaderRebuild?.state?.standaloneProvisional === true && document.documentElement.dataset.appReady === "true"',timeout=45000)
                    evidence=early_child.evaluate('''async ()=>{const app=window.TxtReaderRebuild,id=app.state.current.novel.id,book=await app.api.book(id);let denied=false;try{await app.api.request('/api/user-state/shared',{method:'PUT',body:{}})}catch(e){denied=true}const stored=localStorage.getItem('__stage45_readonly_probe');localStorage.setItem('__stage45_readonly_probe','iframe');return {id,chunks:book.manifest.totalChunks,mode:book.book.storageMode,denied,overlay:localStorage.getItem('__stage45_readonly_probe')==='iframe',previous:stored}}''')
                    assert evidence['id']!='local-'+token and evidence['chunks']>=2 and evidence['mode']=='standalone-provisional' and evidence['denied'] and evidence['overlay'],evidence
                    assert page.evaluate("localStorage.getItem('__stage45_readonly_probe')")==evidence['previous']
                    assert not child.evaluate('!!window.TxtReaderRebuild?.state?.current')
                    assert page.evaluate('window.__stage8RangeStats.bytes')==262144
                    # Stage 46: let the canonical scan finish while the provisional
                    # reader remains open, then commit a larger verified prefix.
                    old_early=early_locator.element_handle()
                    old_early.content_frame().evaluate("window.__stage49BootIdentity=window.TxtReaderRebuild")
                    # Stage 48: prime the actual common API's prefix parser before
                    # replacing the iframe. The next reader should expose the
                    # same chapter result as an explicit fresh scan.
                    early_child.evaluate('''async ()=>{const app=window.TxtReaderRebuild;return await app.api.request('/api/novels/'+app.state.current.novel.id+'/chapters')}''')
                    # Stage 47: retain the original cross-frame capability only
                    # for this assertion; release it immediately after refresh.
                    page.evaluate('''()=>{const f=document.querySelector('iframe[data-provisional-engine]'),token=new URL(f.contentWindow.location.href).searchParams.get('sourceToken');window.__stage47OldReader=window.__munloomProvisionalSource(f.contentWindow,token).reader}''')
                    page.evaluate('window.__stage21Release()')
                    wait_condition(page, 'document.querySelector(".standalone-text-scan")?.dataset.textScan === "ready"',timeout=45000)
                    wait_condition(page, '!document.querySelector("[data-early-action=refresh]")?.disabled',timeout=10000)
                    page.locator('[data-early-action=refresh]').click()
                    wait_condition(page, '''id=>{const f=document.querySelector("iframe[data-provisional-engine]");return !!f && !f.inert && !document.querySelector("iframe[data-provisional-pending]") && f.contentWindow.TxtReaderRebuild?.state?.current?.novel?.id!==id}''',arg=evidence['id'],timeout=45000)
                    refreshed=early_locator.element_handle().content_frame().evaluate('''async ()=>{const app=window.TxtReaderRebuild;return (await app.api.book(app.state.current.novel.id)).manifest.totalChunks}''')
                    assert refreshed>evidence['chunks'],refreshed
                    assert page.evaluate('''()=>{const f=document.querySelector('iframe[data-provisional-engine]'),token=new URL(f.contentWindow.location.href).searchParams.get('sourceToken'),reader=window.__munloomProvisionalSource(f.contentWindow,token).reader,old=window.__stage47OldReader;delete window.__stage47OldReader;return old.extendsPrefix(reader)&&!reader.extendsPrefix(old)}'''), 'cross-frame prefix continuity not established'
                    # A verified extension reuses the loaded app and iframe.
                    assert old_early.evaluate('el=>el.isConnected && el===document.querySelector("iframe[data-provisional-engine]")')
                    assert early_locator.element_handle().content_frame().evaluate('''()=>window.__stage49BootIdentity===window.TxtReaderRebuild''')
                    chapter_parity=early_locator.element_handle().content_frame().evaluate('''async ()=>{const app=window.TxtReaderRebuild,url='/api/novels/'+app.state.current.novel.id+'/chapters',cached=await app.api.request(url),fresh=await app.api.request(url+'?rebuild=1');return {equal:JSON.stringify(cached)===JSON.stringify(fresh),totalChars:fresh.totalChars,chapters:fresh.chapters.length}}''')
                    assert chapter_parity['equal'] and chapter_parity['totalChars']>0,chapter_parity
                    print(json.dumps({'phase':'stage48-provisional-chapter-parity',**chapter_parity}),flush=True)
                    print(json.dumps({'phase':'stage46-transactional-prefix-refresh','before':evidence['chunks'],'after':refreshed,'oldFrameReleased':False,'sameFrameReused':True}),flush=True)
                    click_reader_back(page,'iframe[data-provisional-engine]')
                    early_locator.wait_for(state='detached',timeout=10000)
                    scan_panel.locator('pre').evaluate('el=>el.scrollTop=0')
                    assert scan_panel.locator('pre').text_content()==indexed_first
                    print(json.dumps({'phase':'stage45-provisional-common-reader','prefixChunks':evidence['chunks'],'readOnlyApi':True,'isolatedStorage':True,'canonicalPending':True}),flush=True)
                wait_condition(child, '(id)=>window.TxtReaderRebuild?.state?.current?.novel?.id === id && document.documentElement.dataset.appReady === "true"',arg='local-'+token,timeout=45000)
                wait_condition(child, '(text)=>document.querySelector("#content")?.textContent.includes(text)',arg='First range text fixture.' if kind=='text' else 'Illustrated range fixture.',timeout=45000)
                if kind=='text':
                    assert scan_panel.get_attribute('data-text-scan')=='ready'
                    # Scroll within the preview well beyond the first block, then use
                    # the same canonical address resolver as the explicit handoff.
                    pre=scan_panel.locator('pre')
                    first_window_chars=pre.evaluate('el=>el.textContent.length')
                    scan_panel.locator('[data-preview-page=next]').click()
                    # A native details content wrapper may ignore flex shrink.
                    # Verify the pre itself scrolls, rather than silently scrolling
                    # the surrounding panel and resolving the first glyph again.
                    geometry=pre.evaluate('el=>{el.scrollTop=Math.floor((el.scrollHeight-el.clientHeight)*0.4);return {top:el.scrollTop,height:el.clientHeight,total:el.scrollHeight}}')
                    assert geometry['total']>geometry['height']>0 and geometry['top']>0,geometry
                    scan_panel.locator('[data-preview-action=resume]').scroll_into_view_if_needed()
                    assert abs(pre.evaluate('el=>el.scrollTop')-geometry['top'])<=2,geometry
                    target=page.evaluate('''async base=>{const m=await import(base+'preview-resume.mjs');const panel=document.querySelector('.standalone-text-scan');return m.visiblePreviewOffset(panel.querySelector('pre'),panel)}''',base)
                    assert isinstance(target,int) and 1200<target<pre.evaluate('el=>el.textContent.length'),{'target':target,'geometry':geometry}
                    # Observe the real canonical navigation, without replacing its implementation.
                    child.evaluate('''()=>{const app=window.TxtReaderRebuild,go=app.reader.goPosition;app.reader.goPosition=async address=>{window.__stage30PreviewAddress=address;return go(address)}}''')
                    scan_panel.locator('[data-preview-action=resume]').click()
                    scan_panel.wait_for(state='hidden',timeout=15000)
                    assert not page.locator('.standalone-temporary iframe').evaluate('el=>el.inert')
                    landed=child.evaluate('window.__stage30PreviewAddress')
                    assert landed['source']=='standalone-preview-resume' and landed['fileCharIndex']>=first_window_chars+target,landed
                    wait_condition(child, '(a)=>{const app=window.TxtReaderRebuild;return app.state.loadedChunks.has(a.chunk) && Math.abs((app.reader.getViewportAddress()?.globalBlockIndex??-999)-a.globalBlockIndex)<=2}',arg=landed,timeout=15000)
                    print(json.dumps({'phase':'stage30-preview-resume','browser':args.browser,'requested':landed}),flush=True)
                    assert not scan_panel.locator('pre').text_content()
                    print(json.dumps({'phase':'stage29-progressive-preview','browser':args.browser,'prefixBytes':16384,'previewBeforeReader':True,'previewGrows':True,'scrollRetained':True,'canonicalReaderAfterScan':True}),flush=True)
                if kind=='illustrated':wait_condition(child, 'Array.from(document.querySelectorAll("#content img")).some(img=>img.complete && img.naturalWidth===2)',timeout=45000)
                click_reader_back(page);page.locator('.standalone-temporary').wait_for(state='detached',timeout=10000)
                stats=page.evaluate('window.__stage8RangeStats');assert stats['closed']==1 and stats['bytes']>0,stats
                if kind=='illustrated':assert stats['bytes']<len(content),stats
                print(json.dumps({'phase':'stage8-range-reader','mode':kind,'browser':args.browser,'requestedBytes':stats['bytes'],'sourceBytes':len(content),'closed':True}),flush=True)

            # Stage 21: closing the reader during a blocked scan cancels transport
            # and removes the preview callback without committing a canonical book.
            page.evaluate("""async base=>{
              const {createRangeReader,remoteToken}=await import(base+'remote-range.mjs'),blob=new Blob(['preview before cancel '+ 'a'.repeat(700000)]),etag='"stage21-cancel"';
              const token=await remoteToken('range','https://fixture.invalid/cancel.txt',etag,blob.size,'browser');
              const stats=window.__stage21Cancel={active:0,closed:0};
              const resource=createRangeReader({name:'Cancel.txt',size:blob.size,etag,token,onClose:()=>stats.closed++,request:async(start,end,signal)=>{stats.active++;try{if(start>=262144)await new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));signal.throwIfAborted();return new Response(blob.slice(start,end),{status:206,headers:{etag,'content-range':`bytes ${start}-${end-1}/${blob.size}`}});}finally{stats.active--;}}});
              window.TxtReaderRebuild.standaloneOpenTemporary(resource,{token,release:()=>resource.close()});
            }""",base)
            wait_condition(page, 'document.querySelector(".standalone-text-scan progress")?.value === 262144 && window.__stage21Cancel?.active>0',timeout=45000)
            page.locator('.standalone-reader-fallback').click()
            page.locator('.standalone-temporary').wait_for(state='detached',timeout=10000)
            wait_condition(page, 'window.__stage21Cancel?.active===0 && window.__stage21Cancel?.closed===1 && !window.__munloomTemporaryTextProgress',timeout=15000)
            print(json.dumps({'phase':'stage21-preview-cancel','browser':args.browser}),flush=True)

            # Real OPFS write, navigation, new document reopen. Native external
            # picker permissions are not automated.
            opfs_supported=bool(page.locator('[data-standalone-picker=opfs]').count())
            if opfs_supported:
                opfs_import=open_import(page)
                assert opfs_import.locator('[data-standalone-picker=opfs]').count()==1
                page.locator('[data-standalone-picker=opfs]').set_input_files({'name':'OPFS-test.txt','mimeType':'text/plain','buffer':('EP.1: Stored\n'+'OPFS persistent text.\n'*120).encode()})
                wait_condition(page,'!window.TxtReaderRebuild.standaloneSourceRegistrationBusy()',timeout=45000)
                assert 'OPFS' in opfs_import.locator('[data-standalone-import-actions] [role=status]').inner_text()
                opfs_import.get_by_role('button',name='닫기',exact=True).click()
                opfs_import.wait_for(state='detached',timeout=15000)
                menu_action(page,'sources')
                row=page.locator('.standalone-source-row').filter(has_text='OPFS-test.txt')
                row.wait_for(timeout=45000)
                row.locator('[data-source-menu]').click()
                source_actions=connected_panel(page).locator('[data-source-action-view]')
                assert source_actions.locator('[data-unified-action=remove]').inner_text()=='보관본 삭제'
                assert source_actions.locator('[data-unified-action=export]').is_visible()
                assert page.locator('dialog[open]').count()==1
                source_actions.locator('[data-unified-action=open]').click()
                page.wait_for_url('**/local-reader.html?**',timeout=45000)
                wait_condition(page, 'window.TxtReaderRebuild?.state?.current?.novel?.title === "OPFS-test" && document.documentElement.dataset.appReady === "true"',timeout=45000)
                wait_condition(page, 'document.querySelector("#content")?.textContent.includes("OPFS persistent text")',timeout=45000)
                page.reload(wait_until='domcontentloaded',timeout=45000)
                wait_condition(page, 'document.querySelector("#content")?.textContent.includes("OPFS persistent text")',timeout=45000)
                page.locator('#menu-btn').evaluate('(el)=>el.click()');page.wait_for_url('**/local-library.html?**',timeout=45000)
                wait_condition(page, 'window.TxtReaderRebuild?.isLocalLibrary && document.documentElement.dataset.appReady === "true"',timeout=45000)
                menu_action(page,'sources')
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
                # Stage 103: manual opt-in remote registration and exact reading ID restoration.
                remote_backup=page.evaluate("""async () => {
                  const {createProfileStore}=await import('./remote-profiles.mjs'), backup=await import('./portable-backup.mjs'), db=await import('./scripts/rebuild/local/library-store.mjs');
                  const profiles=createProfileStore(),profileId=crypto.randomUUID(),token=Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join(''),id='local-'+token,reference={profileId,token,mode:'full',name:'Stage103-remote.txt',key:'fixture',trail:[],at:0,registered:true};
                  const edit=async wanted=>db.updateLocalReadingData(current=>{const shared=current.shared||{},favorites=(shared.favorites||[]).filter(v=>v!==id),recents=(shared.recents||[]).filter(v=>v.novelId!==id);if(wanted){favorites.push(id);recents.push({novelId:id,ts:12345});}return {...current,shared:{...shared,favorites,recents}};},['favorites','recents']);
                  try{profiles.save({id:profileId,provider:'google',label:'Stage103 fixture',scope:''});profiles.register(reference);await edit(true);const packed=await backup.createPortable({includeConnections:true});profiles.remove(profileId);await edit(false);
                   await backup.restorePortable(packed);const refused=!profiles.load().profiles.some(p=>p.id===profileId)&&!(await db.loadLocalState('reader-state')).shared.favorites.includes(id);
                   await backup.restorePortable(packed,{restoreConnections:true});const after=await db.loadLocalState('reader-state'),registered=profiles.load().recent.some(r=>r.profileId===profileId&&r.token===token&&r.registered);return {refused,registered,favorite:after.shared.favorites.includes(id),recent:after.shared.recents.some(r=>r.novelId===id&&r.ts===12345)};
                  }finally{profiles.remove(profileId);await edit(false);}
                }""")
                assert remote_backup=={'refused':True,'registered':True,'favorite':True,'recent':True},remote_backup
                print(json.dumps({'phase':'stage103-portable-connections','browser':args.browser,**remote_backup}),flush=True)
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

            # Stage104: actual IDB cache cleanup after interrupted opt-out.
            stage104=page.evaluate("""async base=>{
              const cache=await import(base+'text-cache.mjs'),{textCheckpoint}=await import(base+'text-checkpoint.mjs');
              const generation=cache.enableTextCache(),id='local-'+'7'.repeat(64),job={id,generation,size:4};
              try{
                await cache.textCache.put({id,generation,bytes:12,at:1,hash:'a'.repeat(64)},generation);
                await textCheckpoint.prepare(job,()=>true);await textCheckpoint.put(job,0,{blob:new Blob(['data']),hash:'fixture'},()=>true);
                const before=await cache.maintainRemoteTextStorage();
                cache.disableTextCache(); // simulate a tab closing before cleanup
                const after=await cache.maintainRemoteTextStorage();
                return {before,after,entryRemoved:!(await cache.textCache.get(id)),checkpointRemoved:!(await textCheckpoint.get(job,0))};
              }finally{cache.disableTextCache();await cache.maintainRemoteTextStorage();}
            }""",base)
            assert stage104=={'before':{'count':1,'bytes':12,'checkpointBytes':4,'checkpointBlocks':1},'after':{'count':0,'bytes':0,'checkpointBytes':0,'checkpointBlocks':0},'entryRemoved':True,'checkpointRemoved':True},stage104
            print(json.dumps({'phase':'stage104-disposable-cache-maintenance','browser':args.browser,**stage104}),flush=True)

            close_workspace(page)
            # Exercise import while the default unified surface is visible.
            select_source(page,'all')
            assert page.locator('[data-standalone-main-shelf]').is_visible()
            assert page.locator('.standalone-main-query').input_value()==''
            assert page.locator('.sb-header [data-unified-scope]').input_value()=='all'
            # Normal multi-file picker, not just the import-and-read shortcut.
            importer=open_import(page)
            fixture={'name':'Stage54 Shelf.txt','mimeType':'text/plain','buffer':('Saved shelf fixture.\n'*120).encode()}
            importer.locator('#local-files').set_input_files(fixture)
            wait_condition(page, 'document.querySelector("#local-message")?.textContent.includes("완료") && !document.querySelector("#local-add-files")?.disabled',timeout=45000)
            importer.get_by_role('button',name=re.compile(r'^(닫기|Close)$')).click();importer.wait_for(state='detached',timeout=15000)
            search=page.locator('[data-standalone-unified]')
            main_shelf=page.locator('[data-standalone-main-shelf]')
            main_card=main_shelf.locator('[data-unified-kind=ordinary]').filter(has_text='Stage54 Shelf')
            # Require the import to appear without manual refresh or source switch.
            main_card.wait_for(timeout=45000)
            stage54_id=main_card.get_attribute('data-unified-id');assert stage54_id
            stage103=page.evaluate('''async ({base,id})=>{const store=await import(base+'scripts/rebuild/local/library-store.mjs'),u=await import(base+'unified-search.mjs'),app=window.TxtReaderRebuild;const original=await store.getLocalBookRecord(id);try{await store.mutateLocalBookRecords([id],b=>({...b,folderPath:'Stage103Folder/Sub'}));app.api.invalidate();const renamed=await u.mutateUnifiedFolder(app,JSON.stringify(['ordinary','stage103folder']),'rename',{prompt:async()=> 'Stage103Renamed'});let rejected=false;try{await store.mutateLocalBookRecords([],b=>({...b,folderPath:'Wrong'}),{selectFolder:'Stage103Renamed',expectedCount:2});}catch(e){rejected=/Folder changed/.test(e.message);}const current=await store.getLocalBookRecord(id);return {renamed,path:current.folderPath,rejected};}finally{await store.mutateLocalBookRecords([id],b=>({...b,folderPath:original.folderPath||''}));app.api.invalidate();}}''',{'base':base,'id':stage54_id})
            assert stage103=={'renamed':True,'path':'Stage103Renamed/Sub','rejected':True},stage103
            assert source_select.input_value()=='all'
            # Independently check the native storage management record.
            select_source(page,'ordinary')
            card=page.locator('#novel-list .library-shelf-card').filter(has_text='Stage54 Shelf');card.wait_for(timeout=45000)
            assert card.get_attribute('data-novel-id')==stage54_id
            select_source(page,'all');main_card.wait_for(timeout=15000)
            assert main_card.get_attribute('data-unified-id')==stage54_id
            assert main_card.locator('[data-origin=local-file]').count()==1
            assert main_card.locator('[data-storage-kind=ordinary]').count()==1
            select_source(page,'origin:local-file');main_card.wait_for(timeout=15000)
            select_source(page,'all');main_card.wait_for(timeout=15000)
            assert page.locator('.sb-header .standalone-unified-controls').is_visible()
            # Stage 63: folder selection and a real empty-result recovery path.
            detailed=page.locator('[data-unified-details]')
            page.locator('[data-unified-filter-trigger]').click()
            folders=detailed.locator('[data-unified-folder]')
            wait_condition(page,'''()=>[...document.querySelectorAll('[data-unified-folder] option')].some(o=>o.value==='["ordinary"]')''',timeout=15000)
            folders.select_option('["ordinary"]')
            main_card.wait_for(timeout=15000)
            detailed.locator('[data-unified-manual]').click()
            detailed.locator('[data-unified-detail=tag]').press_sequentially('Stage63NoSuchTag')
            detailed.locator('[data-unified-apply]').click()
            wait_condition(page,'document.querySelector(".sb-header .standalone-unified-status")?.textContent === "0"',timeout=15000)
            assert main_shelf.locator('[data-unified-kind]').count()==0
            assert page.locator('.sb-header [data-unified-filter-count]').is_visible()
            main_shelf.locator('.standalone-unified-empty').get_by_role('button',name='전체 해제',exact=True).click()
            main_card.wait_for(timeout=15000)
            assert page.locator('.sb-header [data-unified-filter-count]').is_hidden()
            # Stage 65: native view tabs, qualified folder browsing and smart conditions.
            page.locator('#library-view-explorer').click()
            root_folder=main_shelf.locator('[data-unified-folder-open]').filter(has_text='일반 서재')
            root_folder.wait_for(timeout=15000);root_folder.click()
            main_card.locator('.novel-open-btn[data-unified-open]').wait_for(timeout=15000)
            assert main_card.evaluate('el=>el.classList.contains("library-explorer-novel-entry")')
            assert main_card.locator('[data-unified-favorite]').evaluate('el=>parseFloat(getComputedStyle(el).borderRadius)>0 && parseFloat(getComputedStyle(el).minHeight)>=36')
            assert main_card.locator('[data-library-open-novel],[data-novel-id],[data-type]').count()==0
            assert main_shelf.locator('[data-library-explorer-folder],[data-folder-key]').count()==0
            page.locator('#library-view-files').click()
            main_card.locator('.novel-open-btn[data-unified-open]').wait_for(timeout=15000)
            assert page.locator('#library-view-files').get_attribute('aria-selected')=='true'
            assert main_card.evaluate('el=>el.classList.contains("standalone-unified-tree-file")&&!el.classList.contains("library-explorer-novel-entry")')
            assert main_card.locator('.standalone-tree-file-icon').is_visible()
            # Stage 136: the selected folder owns its files, not a card grid.
            assert main_card.evaluate('''el=>{const branch=el.closest('[data-unified-file-branch]'),results=el.closest('.standalone-unified-results'),folder=branch?.previousElementSibling?.querySelector('[data-unified-folder-open]');return !!branch && folder?.dataset.unifiedFolderOpen===branch.dataset.unifiedFileBranch && !results.classList.contains('library-shelf-grid') && el.getBoundingClientRect().width>=results.clientWidth-3;}''')
            assert main_card.locator('[data-unified-favorite]').evaluate('el=>parseFloat(getComputedStyle(el).borderRadius)>0 && parseFloat(getComputedStyle(el).minHeight)>=36')
            page.locator('#library-display-trigger').click()
            page.locator('#library-smart-shelves').click()
            smart=page.locator('.library-smart-shelf-dialog');smart.wait_for(timeout=15000)
            smart.locator('input').press_sequentially('Stage65 Smart')
            smart.locator('button[type=submit]').click()
            smart.locator('.library-smart-shelf-name').filter(has_text='Stage65 Smart').wait_for(timeout=15000)
            smart.locator('.library-smart-shelf-row').filter(has_text='Stage65 Smart').locator('[aria-pressed]').click()
            pin=page.locator('[data-standalone-smart-pins] [data-smart-shelf-id]').filter(has_text='Stage65 Smart')
            assert pin.count()==1
            smart.get_by_role('button',name='닫기',exact=True).click();smart.wait_for(state='detached',timeout=15000)
            page.locator('#library-view-shelf').click()
            main_card.locator('.library-shelf-open-btn[data-unified-open]').wait_for(timeout=15000)
            page.locator('#library-display-trigger').click();page.locator('#library-smart-shelves').click()
            smart.locator('.library-smart-shelf-name').filter(has_text='Stage65 Smart').click()
            smart.wait_for(state='detached',timeout=15000)
            main_card.locator('.novel-open-btn[data-unified-open]').wait_for(timeout=15000)
            assert page.locator('#library-view-files').get_attribute('aria-selected')=='true'
            wait_condition(page,'''document.querySelector('[data-standalone-smart-pins] [data-smart-shelf-id]')?.getAttribute('aria-pressed')==='true' ''',timeout=15000)
            page.locator('#library-view-shelf').click()
            main_card.locator('.library-shelf-open-btn[data-unified-open]').wait_for(timeout=15000)
            pin.click()
            main_card.locator('.novel-open-btn[data-unified-open]').wait_for(timeout=15000)
            wait_condition(page,'''document.querySelector('[data-standalone-smart-pins] [data-smart-shelf-id]')?.getAttribute('aria-pressed')==='true' ''',timeout=15000)
            page.locator('#library-view-shelf').click()
            main_card.locator('.library-shelf-open-btn[data-unified-open]').wait_for(timeout=15000)
            # Stage69: edits keep the same identity; peer deletion updates the
            # actual manager/pins and a legacy snapshot cannot resurrect it.
            page.locator('#library-display-trigger').click();page.locator('#library-smart-shelves').click()
            smart.locator('input').press_sequentially('Stage69 Fixture')
            smart.locator('button[type=submit]').click()
            edited=smart.locator('.library-smart-shelf-row').filter(has_text='Stage69 Fixture');edited.wait_for(timeout=15000)
            shelf_id=edited.get_attribute('data-smart-row-id')
            edited.locator('[data-smart-rename]').click()
            enter_text(smart.locator('input'),'Stage69 Renamed');smart.locator('button[type=submit]').click()
            edited=smart.locator(f'[data-smart-row-id="{shelf_id}"]');edited.locator('.library-smart-shelf-name').filter(has_text='Stage69 Renamed').wait_for(timeout=15000)
            edited.locator('[aria-pressed]').click()
            smart.get_by_role('button',name='닫기',exact=True).click();smart.wait_for(state='detached',timeout=15000)
            enter_text(page.locator('.standalone-main-query'),'Stage54 Shelf');main_card.wait_for(timeout=15000)
            page.locator('#library-display-trigger').click();page.locator('#library-smart-shelves').click()
            edited.locator('[data-smart-update]').click()
            page.locator('[data-ui-dialog-prompts-pass] .ui-dialog-btn.primary').click()
            wait_condition(page, "!document.querySelector('[data-ui-dialog-prompts-pass]')",timeout=15000)
            sync_result=page.evaluate("""async ({base,id})=>{const m=await import(base+'smart-shelf-state.mjs'),before=m.snapshotSmartShelfLedger(),rows=m.snapshotSmartShelves(),target=rows.find(r=>r.id===id);if(target?.name!=='Stage69 Renamed'||target.query!=='Stage54 Shelf'||!target.pinned)throw Error('Stage69 smart edit failed');const peer=m.editSmartShelfLedger(before,rows.filter(r=>r.id!==id));const applied=m.restoreSmartShelfSync(m.projectSmartShelfLedger(peer).rows,peer);m.restoreSmartShelfBackup(rows,before);return {deleted:applied.deleted,absent:!m.snapshotSmartShelves().some(r=>r.id===id),tombstone:m.snapshotSmartShelfLedger().records.find(r=>r.id===id)?.deleted===true};}""",{'base':base,'id':shelf_id})
            assert sync_result=={'deleted':1,'absent':True,'tombstone':True},sync_result
            edited.wait_for(state='detached',timeout=15000)
            assert page.locator(f'[data-standalone-smart-pins] [data-smart-shelf-id="{shelf_id}"]').count()==0
            smart.get_by_role('button',name='닫기',exact=True).click();smart.wait_for(state='detached',timeout=15000)
            enter_text(page.locator('.standalone-main-query'),'');main_card.wait_for(timeout=15000)
            print(json.dumps({'phase':'stage69-smart-shelf-sync','browser':args.browser,**sync_result}),flush=True)
            # Use the actual shared title drawer and filtered index, not native catalog offsets.
            if page.locator('#library-sort-select').input_value()!='title':
                page.locator('#library-display-trigger').click();page.locator('#library-sort-select').select_option('title');page.locator('#library-display-trigger').evaluate('(el)=>el.click()')
            page.locator('#library-title-jump-trigger').click()
            page.locator('#library-title-jump-options [data-title-initial=S]').click()
            wait_condition(page,'document.querySelector("#library-title-jump-overlay").hidden && document.activeElement?.closest("[data-unified-kind]" )?.textContent.includes("Stage")',timeout=15000)
            main_card.wait_for(timeout=15000)
            print(json.dumps({'phase':'stage65-shared-navigation','browser':args.browser,'explorer':True,'treeRows':True,'nativeMutationIdsAbsent':True,'smartRestore':True,'titleJump':True}),flush=True)
            # Reset the folder filter before the existing favorite checks.
            page.locator('[data-unified-filter-trigger]').click();detailed.locator('[data-unified-clear]').click();main_card.wait_for(timeout=15000)
            # Check the production API path reuses the ordinary resident selection.
            reused=page.evaluate("""async base=>{const app=window.TxtReaderRebuild,m=await import(base+'unified-search.mjs'),p=new URLSearchParams(),signal=new AbortController().signal;const first=await app.api.select(p,signal),before=app.api.selection.diagnostics();const second=await m.selectUnifiedOrdinary(app,signal),after=app.api.selection.diagnostics();return {sameRows:first.books===second.books,additionalTests:after.tested-before.tested};}""",base)
            assert reused=={'sameRows':True,'additionalTests':0},reused
            main_card.locator('[data-unified-favorite]').click()
            wait_condition(page, '''id=>[...document.querySelectorAll("[data-unified-id]")].find(el=>el.dataset.unifiedId===id)?.querySelector("[data-unified-favorite]")?.getAttribute("aria-pressed")==="true"''',arg=stage54_id,timeout=15000)
            wait_condition(page, '''document.querySelector('[data-standalone-main-shelf] .standalone-unified-results')?.getAttribute('aria-busy')==='false' ''',timeout=15000)
            # Same-snapshot scope change retains the mounted node when it is
            # still in the result, but revokes its old actions until commit.
            scope_staged=page.evaluate("""id=>{const results=document.querySelector('[data-standalone-main-shelf] .standalone-unified-results'),card=[...results.querySelectorAll('[data-unified-id]')].find(el=>el.dataset.unifiedId===id);window.__stage138ScopeCard=card;document.querySelector('.sb-header [data-unified-scope-tab=favorites]').click();const retained=card.isConnected&&results.inert;card.querySelector('[data-unified-favorite]').click();return retained;}""",stage54_id)
            assert scope_staged,scope_staged
            wait_condition(page, '''id=>{const results=document.querySelector('[data-standalone-main-shelf] .standalone-unified-results');return !results.inert&&results.getAttribute('aria-busy')==='false'&&[...results.querySelectorAll('[data-unified-id]')].some(el=>el.dataset.unifiedId===id);}''',arg=stage54_id,timeout=15000)
            scope_reused=page.evaluate("""id=>{const card=[...document.querySelectorAll('[data-standalone-main-shelf] [data-unified-id]')].find(el=>el.dataset.unifiedId===id);const same=card===window.__stage138ScopeCard;delete window.__stage138ScopeCard;return {same,favorite:card.querySelector('[data-unified-favorite]').getAttribute('aria-pressed')};}""",stage54_id)
            assert scope_reused=={'same':True,'favorite':'true'},scope_reused
            main_card.locator('[data-unified-favorite]').click()
            wait_condition(page, '''id=>!window.TxtReaderRebuild?.state?.favorites?.has(id) && document.querySelector(".sb-header .standalone-unified-status")?.textContent!=="검색 중…" && ![...document.querySelectorAll("[data-unified-id]")].some(el=>el.dataset.unifiedId===id)''',arg=stage54_id,timeout=15000)
            page.locator('.sb-header [data-unified-scope-tab=all]').click()
            main_card.wait_for(timeout=15000)
            assert main_card.locator('[data-unified-favorite]').get_attribute('aria-pressed')=='false'
            # Stage101: filtered selection uses the whole matching index and excludes unrelated rows.
            # Stage 138 continuation: a fresh matching shelf can remain visible,
            # but cannot be activated, until the newest query is committed.
            enter_text(page.locator('.standalone-main-query'), 'Stage54 Shelf')
            wait_condition(page, '''document.querySelector('.standalone-main-query')?.value==='Stage54 Shelf' && document.querySelector('[data-standalone-main-shelf] .standalone-unified-results')?.getAttribute('aria-busy')==='false' ''',timeout=15000)
            main_card.wait_for(timeout=15000)
            stage138_query=page.evaluate("""id=>{const input=document.querySelector('.standalone-main-query'),results=document.querySelector('[data-standalone-main-shelf] .standalone-unified-results'),card=[...results.querySelectorAll('[data-unified-id]')].find(el=>el.dataset.unifiedId===id);if(!card)throw Error('Stage138 missing fixture');const send=value=>{input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));};send('Stage54 Shelf ');const unchanged=card.isConnected&&!results.inert&&results.getAttribute('aria-busy')==='false';send('Stage138 no matching title');const retained=card.isConnected&&results.inert&&results.getAttribute('aria-busy')==='true';card.querySelector('[data-unified-open]').click();card.querySelector('[data-unified-favorite]').click();send('Stage54 Shelf');const latest=card.isConnected&&results.inert;return {unchanged,retained,latest};}""",stage54_id)
            assert stage138_query=={'unchanged':True,'retained':True,'latest':True},stage138_query
            wait_condition(page, '''id=>{const results=document.querySelector('[data-standalone-main-shelf] .standalone-unified-results');return !results.inert&&results.getAttribute('aria-busy')==='false'&&[...results.querySelectorAll('[data-unified-id]')].some(el=>el.dataset.unifiedId===id)&&!window.TxtReaderRebuild.state.favorites.has(id)&&!document.querySelector('.standalone-temporary[open]');}''',arg=stage54_id,timeout=15000)
            invalidated=page.evaluate("""()=>{const input=document.querySelector('.standalone-main-query'),results=document.querySelector('[data-standalone-main-shelf] .standalone-unified-results');input.value='Stage54 Shelf ';input.dispatchEvent(new Event('input',{bubbles:true}));input.value='Stage54';input.dispatchEvent(new Event('input',{bubbles:true}));const retained=results.inert;window.TxtReaderRebuild.standaloneInvalidateUnified();const cleared=!results.querySelector('[data-unified-id]')&&!results.inert;input.value='Stage54 Shelf';input.dispatchEvent(new Event('input',{bubbles:true}));return {retained,cleared};}""")
            assert invalidated=={'retained':True,'cleared':True},invalidated
            wait_condition(page, '''document.querySelector('.standalone-main-query')?.value==='Stage54 Shelf' && document.querySelector('[data-standalone-main-shelf] .standalone-unified-results')?.getAttribute('aria-busy')==='false' ''',timeout=15000)
            main_card.wait_for(timeout=15000)
            print(json.dumps({'phase':'stage138-atomic-query-replacement','browser':args.browser,**stage138_query,**invalidated}),flush=True)
            menu_action(page,'selection')
            page.locator('[data-unified-bulk-select-all]').click()
            assert main_card.locator('[data-unified-select]').is_checked()
            page.locator('[data-unified-bulk-toggle]').click()
            assert main_card.locator('[data-unified-select]').is_hidden()
            print(json.dumps({'phase':'stage101-filtered-selection','browser':args.browser,'selected':True}),flush=True)
            # Stage100: actual unified card selection -> native trash -> restore.
            menu_action(page,'selection')
            main_card.locator('[data-unified-select]').check()
            assert page.locator('[data-unified-selection-count]').inner_text()=='1 / 100'
            assert main_card.get_attribute('data-unified-selected') is not None
            page.locator('[data-unified-bulk-remove]').click()
            page.locator('[data-ui-dialog-prompts-pass] .ui-dialog-btn.secondary').click()
            main_card.wait_for(timeout=15000)
            menu_action(page,'selection')
            main_card.locator('[data-unified-select]').check()
            page.locator('[data-unified-bulk-remove]').click()
            page.locator('[data-ui-dialog-prompts-pass] .ui-dialog-btn.primary').click()
            main_card.wait_for(state='detached',timeout=15000)
            wait_condition(page, '''document.querySelector('[data-standalone-main-shelf] .standalone-unified-results')?.getAttribute('aria-busy')==='false' ''',timeout=15000)
            menu_action(page,'trash')
            trashed=page.locator('.library-trash-item[data-trash-id="'+stage54_id+'"]')
            trashed.locator('.library-trash-restore').click(timeout=15000)
            page.locator('[data-ui-dialog-prompts-pass] .ui-dialog-btn.primary').click()
            trashed.wait_for(state='detached',timeout=15000)
            page.locator('#library-trash-close').click()
            # Verify the committed record independently; do not force a refresh
            # or sleep past the projection TTL to mask a stale unified shelf.
            restored=page.evaluate("""async ({base,id})=>{const m=await import(base+'scripts/rebuild/local/library-store.mjs'),b=await m.getLocalBookRecord(id);return !!b&&!m.localBookTrashedAt(b);}""",{'base':base,'id':stage54_id})
            assert restored, 'Trash restore did not commit the original book'
            main_card.wait_for(timeout=15000)
            assert main_card.get_attribute('data-unified-id')==stage54_id
            assert main_card.locator('[data-unified-select]').is_hidden()
            print(json.dumps({'phase':'stage100-unified-removal-trash-restore','browser':args.browser,'cancelledWithoutRemoval':True,'trashRestore':True}),flush=True)
            # Wait for the restored query's render, not merely a matching card.
            wait_condition(page, '''document.querySelector('.standalone-main-query')?.value==='Stage54 Shelf' && document.querySelector('[data-standalone-main-shelf] .standalone-unified-results')?.getAttribute('aria-busy')==='false' ''',timeout=15000)
            main_card.wait_for(timeout=15000)
            menu_action(page,'remember')
            main_card.locator('[data-unified-open]').click();page.wait_for_url('**/local-reader.html?**',timeout=45000)
            wait_condition(page, 'window.TxtReaderRebuild?.state?.current?.novel?.id === "'+stage54_id+'" && document.documentElement.dataset.appReady === "true"',timeout=45000)
            wait_condition(page, 'document.querySelector("#content")?.textContent.includes("Saved shelf fixture")',timeout=45000)
            assert 'standaloneSource=' not in page.url
            page.locator('#menu-btn').evaluate('(el)=>el.click()');page.wait_for_url('**/local-library.html?**',timeout=45000)
            wait_condition(page, 'window.TxtReaderRebuild?.isLocalLibrary && document.documentElement.dataset.appReady === "true"',timeout=45000)
            wait_condition(page, '''document.querySelector('[data-standalone-source-select]')?.value==='all' && document.querySelector('.standalone-main-query')?.value==='Stage54 Shelf' ''',timeout=15000)
            main_card.wait_for(timeout=15000)
            menu_action(page,'remember')
            select_source(page,'ordinary')
            print(json.dumps({'phase':'stage67-smart-pins-navigation','browser':args.browser,'pinnedRestore':True,'readerReturn':True,'optOut':True}),flush=True)
            # Keep the original native-card regression as well as the new path.
            card=page.locator('.library-shelf-card').filter(has_text='Stage54 Shelf');card.wait_for(timeout=45000)
            card.locator('.library-shelf-open-btn').click();page.wait_for_url('**/local-reader.html?**',timeout=45000)
            wait_condition(page, 'window.TxtReaderRebuild?.state?.current?.novel?.id === "'+stage54_id+'" && document.documentElement.dataset.appReady === "true"',timeout=45000)
            wait_condition(page, 'document.querySelector("#content")?.textContent.includes("Saved shelf fixture")',timeout=45000)
            page.locator('#menu-btn').evaluate('(el)=>el.click()');page.wait_for_url('**/local-library.html?**',timeout=45000)
            wait_condition(page, 'window.TxtReaderRebuild?.isLocalLibrary && document.documentElement.dataset.appReady === "true"',timeout=45000)
            print(json.dumps({'phase':'stage54-normal-import-shelf-read','browser':args.browser,'ordinaryRecord':True,'unifiedBrowse':True}),flush=True)
            open_import(page)
            page.locator('#standalone-import-and-read').set_input_files({'name':'Standalone-test.txt','mimeType':'text/plain','buffer':('EP.1: Beginning\n'+'The quick brown fox jumps over the lazy dog.\n'*120+'EP.2: End\n'+'Second chapter.\n'*120).encode()})
            page.wait_for_url('**/local-reader.html?**',timeout=45000)
            reader_ready='window.TxtReaderRebuild?.isLocalLibrary && window.TxtReaderRebuild?.state?.current?.novel?.title === "Standalone-test" && document.documentElement.dataset.appReady === "true"'
            wait_condition(page, reader_ready,timeout=45000)
            wait_condition(page, 'document.querySelector("#content")?.textContent.includes("The quick brown fox")',timeout=45000)
            page.locator('#settings-btn').evaluate('(el)=>el.click()')
            wait_condition(page, 'document.querySelector("#settings-panel")?.dataset.standaloneSettings === "true" && document.querySelector("#settings-panel")?.classList.contains("open")',timeout=15000)
            assert page.locator('#reader-offline-card').is_hidden()
            assert page.locator('#open-device-management-advanced-btn').is_hidden()
            assert not page.locator('#open-read-data-advanced-btn').is_disabled()
            assert not page.locator('#open-custom-css-advanced-btn').is_disabled()
            page.locator('#settings-close').evaluate('(el)=>el.click()')
            wait_condition(page, '!document.querySelector("#settings-panel")?.classList.contains("open")',timeout=15000)
            local_recent_id=page.evaluate('window.TxtReaderRebuild.state.current.novel.id')
            assert page.evaluate('async () => (await window.TxtReaderRebuild.reader.flushStandaloneProgress()).saved')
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
            # Match the visible unified card by its real ID after offline reload.
            assert source_select.input_value()=='all'
            offline_card=page.locator('[data-standalone-main-shelf] [data-unified-kind=ordinary][data-unified-id="'+local_recent_id+'"]')
            offline_card.wait_for(timeout=45000)
            assert 'Standalone-test' in offline_card.inner_text()
            # The sparse, real IndexedDB lookup and recent projection must
            # also work offline in a new shelf document.
            menu_action(page,'recent')
            recent=page.locator('[data-standalone-recent]')
            row=recent.locator('[data-recent-kind=ordinary][data-recent-id="'+local_recent_id+'"]')
            row.wait_for(timeout=15000)
            assert 'Standalone-test' in row.text_content()
            recent.locator('[data-standalone-recent-shelf]').click()
            assert page.locator('[data-standalone-workspace]').is_hidden()
            assert page.locator('[data-standalone-source-select]').input_value()=='all'
            assert page.locator('.sb-header [data-unified-scope]').input_value()=='recent'
            print(json.dumps({'phase':'stage16-unified-recent','browser':args.browser,'remoteRevision':True,'removedProfileExcluded':True,'offlineOrdinary':True}),flush=True)
            # Stage 18: real IndexedDB projected headers and search in the
            # offline shelf. Do not create synthetic entries in the user catalog.
            projected=page.evaluate("""async ({base,id})=>{const m=await import(base+'scripts/rebuild/local/library-store.mjs');const rows=await m.readLocalSearchHeaders(),full=await m.getLocalBookRecord(id),row=rows.find(r=>r.id===id);const c=new AbortController();c.abort();let canceled=false;try{await m.readLocalSearchHeaders({signal:c.signal});}catch(e){canceled=e.name==='AbortError';}return {title:row?.title,expected:full?.title,keys:Object.keys(row||{}).sort(),canceled};}""",{'base':base,'id':local_recent_id})
            assert projected['title']=='Standalone-test' and projected['title']==projected['expected'],projected
            assert set(projected['keys'])-{'importOrigins'}=={'author','fileName','folderPath','id','localRelativePath','path','title'} and projected['canceled'],projected
            close_workspace(page)
            select_source(page,'all');search=page.locator('[data-standalone-unified]')
            page.locator('.sb-header [data-unified-scope]').evaluate("el=>{el.value='all';el.dispatchEvent(new Event('change'));}")
            offline_query=page.locator('.standalone-main-query');offline_query.click();offline_query.press_sequentially('Standalone-test')
            search.locator('[data-unified-kind=ordinary]').filter(has_text='Standalone-test').first.wait_for(timeout=15000)
            select_source(page,'ordinary')
            print(json.dumps({'phase':'stage18-offline-projected-search','browser':args.browser,'projected':True,'canceled':True}),flush=True)
            # First open in a new offline shelf document must load all deferred tools from the qualified static cache.
            offline_backup=page.locator('.standalone-backup-group')
            assert offline_backup.get_attribute('data-standalone-backup')=='idle'
            menu_action(page,'backup')
            wait_condition(page, 'document.querySelector(".standalone-backup-group")?.dataset.standaloneBackup === "ready"',timeout=30000)
            assert offline_backup.locator('.standalone-source-panel').count()==13
            # A locale not selected before host shutdown must still load from
            # the qualified offline asset set and update mounted controls.
            close_workspace(page)
            offline_importer=open_import(page)
            offline_locale=page.evaluate("""async base=>{const app=window.TxtReaderRebuild,m=await import(base+'scripts/rebuild/features/settings/site-language-runtime.mjs');const prior=app.state.prefs.siteLanguage;try{app.state.prefs.siteLanguage='site:fr';await m.loadSiteLanguagePacks(app);await m.ensureEnglishMap();m.applySiteLanguage(app);return document.querySelector('#local-import-title').textContent;}finally{app.state.prefs.siteLanguage=prior;await m.loadSiteLanguagePacks(app);m.applySiteLanguage(app);}}""",base)
            assert offline_locale=='Importer des fichiers et dossiers',offline_locale
            offline_importer.get_by_role('button',name=re.compile(r'^(닫기|Close)$')).click()
            offline_importer.wait_for(state='detached',timeout=15000)
            menu_action(page,'backup')
            print(json.dumps({'phase':'stage19-offline-language','browser':args.browser,'language':'fr'}),flush=True)
            # Stage 24: a newly translated, already-mounted split-backup
            # control must switch language from cached packs without networking.
            stage24_locale=page.evaluate("""async base=>{const app=window.TxtReaderRebuild,m=await import(base+'scripts/rebuild/features/settings/site-language-runtime.mjs');const prior=app.state.prefs.siteLanguage,summary=document.querySelector('[data-standalone-remote-split] summary'),results=[];try{for(const locale of ['site:ja','site:zh-cn','site:zh-tw','site:fr','en']){app.state.prefs.siteLanguage=locale;await m.loadSiteLanguagePacks(app);await m.ensureEnglishMap();m.applySiteLanguage(app);results.push(summary.textContent);}return results;}finally{app.state.prefs.siteLanguage=prior;await m.loadSiteLanguagePacks(app);m.applySiteLanguage(app);}}""",base)
            assert stage24_locale==['リモート分割バックアップ','远程分卷备份','遠端分卷備份','Sauvegarde distante fractionnée','Remote split backup'],stage24_locale
            print(json.dumps({'phase':'stage24-offline-localized-split-backup','browser':args.browser,'languages':5}),flush=True)
            stage36_locale=page.evaluate("""async base=>{const app=window.TxtReaderRebuild,m=await import(base+'scripts/rebuild/features/settings/site-language-runtime.mjs');const prior=app.state.prefs.siteLanguage,button=document.querySelector('[data-backup-view="jobs"]'),results=[];try{for(const locale of ['site:ja','site:zh-cn','site:zh-tw','site:de','site:ar','en','ko']){app.state.prefs.siteLanguage=locale;await m.loadSiteLanguagePacks(app);await m.ensureEnglishMap();m.applySiteLanguage(app);results.push(button.textContent);}return results;}finally{app.state.prefs.siteLanguage=prior;await m.loadSiteLanguagePacks(app);m.applySiteLanguage(app);}}""",base)
            assert stage36_locale==['作業管理','任务管理','工作管理','Aufgabenverwaltung','إدارة المهام','Job management','작업 관리'],stage36_locale
            print(json.dumps({'phase':'stage36-offline-job-language','browser':args.browser,'languages':7}),flush=True)
            assert len(server.fixture_gets)==host_gets,'Static host received a request after shutdown'
            # No novel, account, telemetry or other-origin request is expected.
            unexpected=unexpected_requests(requests,(url,None),(google_url,google_allowed))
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
