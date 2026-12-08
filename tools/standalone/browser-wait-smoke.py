#!/usr/bin/env python3
"""Check the CSP-safe harness without pretending to run a browser."""
import ast, json, pathlib, subprocess, tempfile, unittest, hashlib
from unittest.mock import patch
from browser_google_fixture import GOOGLE_FIXTURE_URL, GOOGLE_FIXTURE_SCRIPT, GOOGLE_REGISTERED_READY, SDK_NAME, prepare_google_fixture_site, unexpected_requests
from browser_wait import wait_condition, enter_text, click_reader_back, wait_stable_reader_position

class Target:
    def __init__(self, results):
        self.results=iter(results); self.calls=[]
    def evaluate(self,*args):
        self.calls.append(args)
        value=next(self.results)
        if isinstance(value,Exception): raise value
        return value

class Polling(unittest.TestCase):
    def test_no_arg_and_repeat(self):
        t=Target([False, None, True])
        with patch('browser_wait.sleep') as delay:
            self.assertTrue(wait_condition(t,'window.ready',timeout=500))
        self.assertEqual(t.calls,[('() => Boolean(window.ready)',)]*3)
        self.assertEqual(delay.call_count,2)
    def test_argument_is_forwarded(self):
        t=Target([False,True])
        with patch('browser_wait.sleep'):
            self.assertTrue(wait_condition(t,'(id)=>window.id===id',arg='local-fixture'))
        self.assertEqual(t.calls,[('(id)=>window.id===id','local-fixture')]*2)
    def test_timeout_fails_closed(self):
        t=Target([False,False])
        with patch('browser_wait.monotonic',side_effect=[0,.01,.02]),patch('browser_wait.sleep'):
            with self.assertRaisesRegex(TimeoutError,'after 15ms'):
                wait_condition(t,'false',timeout=15)
    def test_js_error_not_hidden(self):
        t=Target([RuntimeError('fixture JS error')])
        with self.assertRaisesRegex(RuntimeError,'fixture JS error'):
            wait_condition(t,'bad()')
    def test_frame_navigation_then_ready(self):
        error=RuntimeError('Frame.evaluate: Execution context was destroyed, most likely because of a navigation')
        t=Target([False,error,False,True])
        with patch('browser_wait.sleep') as delay:
            self.assertTrue(wait_condition(t,'window.ready',timeout=500))
        self.assertEqual(t.calls,[('() => Boolean(window.ready)',)]*4)
        self.assertEqual(delay.call_count,3)
    def test_page_navigation_preserves_argument(self):
        error=RuntimeError('Page.evaluate: Execution context was destroyed, most likely because of a navigation')
        t=Target([error,True])
        with patch('browser_wait.sleep'):
            self.assertTrue(wait_condition(t,'id=>window.id===id',arg='fixture'))
        self.assertEqual(t.calls,[('id=>window.id===id','fixture')]*2)
    def test_navigation_retries_do_not_extend_deadline(self):
        error=RuntimeError('Frame.evaluate: Execution context was destroyed, most likely because of a navigation')
        t=Target([error,error])
        with patch('browser_wait.monotonic',side_effect=[0,.01,.02]),patch('browser_wait.sleep') as delay:
            with self.assertRaisesRegex(TimeoutError,'after 15ms: false .*navigation context retries: 2') as caught:
                wait_condition(t,'false',timeout=15)
        self.assertIs(caught.exception.__cause__,error)
        self.assertEqual(delay.call_count,1)
    def test_non_navigation_errors_fail_immediately(self):
        for message in ('Frame.evaluate: Frame was detached',
                        'Page.evaluate: Target page, context or browser has been closed',
                        'Frame.evaluate: Error: Execution context was destroyed, most likely because of a navigation',
                        'Page.evaluate: ReferenceError: window.ready is not defined'):
            with self.subTest(message=message),patch('browser_wait.sleep') as delay:
                error=RuntimeError(message);t=Target([error,True])
                with self.assertRaises(RuntimeError) as caught:
                    wait_condition(t,'window.ready')
                self.assertIs(caught.exception,error)
                delay.assert_not_called()
                self.assertEqual(len(t.calls),1)
    def test_parent_back_dispatch(self):
        t=Target([True]);click_reader_back(t,'iframe[data-provisional-engine]')
        self.assertEqual(t.calls[0][1],'iframe[data-provisional-engine]')
        self.assertIn('button.click();return true;',t.calls[0][0])
        self.assertIn('frames.length!==1',t.calls[0][0])
        with self.assertRaises(AssertionError):click_reader_back(Target([False]))
        with self.assertRaisesRegex(RuntimeError,'unavailable'):click_reader_back(Target([RuntimeError('Reader back action unavailable')]))
    def test_reader_stability_requires_quiet_geometry(self):
        a={'block':40,'top':800,'height':400,'scrollHeight':5000,'pending':False}
        b={**a,'block':21,'top':420};p={**a,'pending':True}
        t=Target([a,b,p,a,a,a]);e=[]
        with patch('browser_wait.monotonic',side_effect=[0,.1,.2,.3,.4,.6,1.3]),patch('browser_wait.sleep'):
            self.assertEqual(wait_stable_reader_position(t,40,quiet_ms=800,evidence=e),a)
        self.assertEqual(e,[a,b,p,a,a,a])
        self.assertEqual(len(t.calls),6)
    def test_reader_stability_never_accepts_wrong_block(self):
        a={'block':21,'top':420,'height':400,'scrollHeight':5000,'pending':False};e=[]
        with patch('browser_wait.monotonic',side_effect=[0,.01,.1]),patch('browser_wait.sleep'):
            with self.assertRaisesRegex(TimeoutError,'block 40'):
                wait_stable_reader_position(Target([a,a]),40,timeout=50,evidence=e)
        self.assertEqual(e,[a,a])
    def test_guarded_search_uses_user_input(self):
        s=pathlib.Path(__file__).with_name('browser-smoke.py').read_text()
        self.assertIn("query=page.locator('.standalone-main-query')",s)
        self.assertIn("enter_text(query, 'Stage10 Remote Fixture')",s)
        self.assertIn("enter_text(query, 'Stage35 Indexed Fixture')",s)
        self.assertNotIn(".fill('Stage10 Remote Fixture')",s)
    def test_unified_search_uses_single_source_entry(self):
        source=pathlib.Path(__file__).with_name('browser-smoke.py').read_text()
        self.assertIn("select_source(page,'ordinary')",source)
        self.assertIn("select_source(page,'all')",source)
        self.assertNotIn("search.locator(':scope > summary')",source)
        self.assertNotIn("menu_action(page,'search')",source)
        self.assertNotIn("search.locator('[data-unified-filter]')",source)
    def test_connected_sources_use_workspace_identity(self):
        source=pathlib.Path(__file__).with_name('browser-smoke.py').read_text()
        self.assertIn("[data-standalone-workspace] details.standalone-source-panel:has(> .standalone-source-list)",source)
        self.assertNotIn("page.locator('.standalone-source-panel').first",source)
        self.assertNotIn("page.locator('.standalone-source-panel summary').first",source)
        self.assertNotIn("connected.locator('summary')",source)
        self.assertIn("menu_action(page,'sources')",source)
        fixture=pathlib.Path(__file__).with_name('stage64-browser.js').read_text()
        self.assertIn("windowed.syncScroll();const beforeEdge=host.scrollTop",fixture)
        self.assertIn("ensure(windowed.range.end===192,'automatic next ",fixture)
        self.assertIn("if(!nearEdge()){edgeSamples.push(geometry());host.scrollTop=host.scrollHeight;}",fixture)
        self.assertIn("cardStyle.contentVisibility==='visible'",fixture)
        css=pathlib.Path(__file__).with_name('standalone.css').read_text()
        self.assertIn('.standalone-main-shelf .standalone-unified-entry .library-shelf-card.novel-item{content-visibility:visible!important;contain-intrinsic-size:none!important}',css)
        self.assertNotIn("host.dispatchEvent(new Event('scroll'))",fixture)
    def test_google_sdk_response_executes_as_raw_script(self):
        harness="""const vm=require('node:vm'),assert=require('node:assert/strict');
        const window={};vm.runInNewContext(process.argv[1],{window,location:{pathname:'/munloom-qa/google-oauth.html'}});
        assert.equal(window.__munloomGoogleFixtureInstalled,true);let grant;
        const config={client_id:'123456-fixture.apps.googleusercontent.com',scope:'https://www.googleapis.com/auth/drive.file',include_granted_scopes:false,callback:value=>grant=value};
        window.google.accounts.oauth2.initTokenClient(config).requestAccessToken();
        assert.equal(grant.access_token,'fixture-google-token');assert.equal(grant.scope,config.scope);
        assert.throws(()=>window.google.accounts.oauth2.initTokenClient({...config,scope:'https://www.googleapis.com/auth/drive'}));
        assert.throws(()=>vm.runInNewContext(process.argv[1],{window:{},location:{pathname:'/munloom-qa/local-library.html'}}));"""
        result=subprocess.run(['node','-e',harness,GOOGLE_FIXTURE_SCRIPT],capture_output=True,text=True,timeout=10)
        self.assertEqual(result.returncode,0,result.stderr)
    def test_google_registered_poll_matches_real_profile_store(self):
        # Run the exact browser predicate against actual production store
        # writes, not a duplicated schema fixture alone.
        harness="""import assert from 'node:assert/strict';
        import {pathToFileURL} from 'node:url';
        const {createProfileStore}=await import(pathToFileURL(process.argv[2]).href);
        const base='/munloom-qa/', key='munloom-remote-profiles-v1:'+base;
        const id='99999999-9999-4999-8999-999999999999';
        const p={id,provider:'google',label:'Drive',scope:'',endpoint:'',prefix:'',region:''};
        const ref=(k,n)=>({profileId:id,key:k,token:n.toString(16).padStart(64,'0'),name:k+'.txt',trail:[],mode:'full',at:0});
        let raw=null, busy='false';
        globalThis.localStorage={getItem:k=>k===key?raw:null,setItem:(k,v)=>{assert.equal(k,key);raw=v;}};
        globalThis.document={querySelector:s=>{assert.equal(s,'.standalone-remote-library[open]');return {dataset:{remoteBusy:busy}};}};
        const check=eval(process.argv[1]);
        const ready=(keys)=>check({base,keys});
        const store=createProfileStore({storage:localStorage,origin:'https://app.invalid',base});
        assert.equal(ready(['book']),false);
        store.save(p);store.register(ref('book',1));
        assert.equal(ready(['book']),true);assert.equal(ready(['book','book2']),false);
        busy='true';assert.equal(ready(['book']),false);busy='false';
        store.register(ref('book2',2));assert.equal(ready(['book','book2']),true);
        assert.equal(ready(['book','wrong']),false);assert.equal(ready(['book']),false);
        const good=raw;const v=JSON.parse(raw);
        raw=JSON.stringify({schema:1,profiles:v.profiles,recent:v.registered});assert.equal(ready(['book','book2']),false);
        raw=JSON.stringify({...v,recent:[v.registered[0]]});assert.equal(ready(['book','book2']),false);
        raw=JSON.stringify({...v,registered:[v.registered[0],v.registered[0]]});assert.equal(ready(['book','book2']),false);
        raw=good;store.remember({...ref('book',1),at:100});assert.equal(ready(['book','book2']),false);
        """
        module=pathlib.Path(__file__).with_name('remote-profiles.mjs').resolve()
        result=subprocess.run(['node','--input-type=module','-e',harness,GOOGLE_REGISTERED_READY,str(module)],capture_output=True,text=True,timeout=10)
        self.assertEqual(result.returncode,0,result.stderr)
        source=pathlib.Path(__file__).with_name('browser-smoke.py').read_text()
        self.assertEqual(source.count('wait_condition(google_page, GOOGLE_REGISTERED_READY,'),2)

    def make_fixture_build(self, root, base):
        root.mkdir()
        here=pathlib.Path(__file__).resolve().parent
        for name in ('google-oauth.mjs','google-oauth-page.mjs'):
            (root/name).write_bytes((here/name).read_bytes())
        (root/'google-oauth.html').write_text('<meta http-equiv="Content-Security-Policy" content="script-src \'self\' https://accounts.google.com/gsi/client;">')
        (root/'local-library.html').write_text('untouched shelf')
        paths=sorted(p.name for p in root.iterdir())
        bootstrap=(here/'bootstrap.js').read_text().replace('__BASE_JSON__',json.dumps(base)).replace('__FILES_JSON__',json.dumps(paths+['standalone-bootstrap.js','sw.js','standalone-assets.json']))
        (root/'standalone-bootstrap.js').write_text(bootstrap)
        files={p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(root.iterdir())}
        revision=hashlib.sha256(json.dumps(files,sort_keys=True,separators=(',',':')).encode()+(here/'worker.js').read_bytes()).hexdigest()[:24]
        manifest={'schema':1,'base':base,'revision':revision,'files':files}
        (root/'standalone-assets.json').write_text(json.dumps(manifest,indent=2))
        (root/'sw.js').write_text((here/'worker.js').read_text().replace('__BASE_JSON__',json.dumps(base)).replace('__REVISION_JSON__',json.dumps(revision)).replace('__FILES_JSON__',json.dumps(files)))
        return manifest
    def test_google_fixture_isolated_integrity(self):
        for base in ('/','/munloom-qa/'):
            with self.subTest(base=base),tempfile.TemporaryDirectory() as tmp:
                original=pathlib.Path(tmp)/'original';fixture=pathlib.Path(tmp)/'fixture'
                manifest=self.make_fixture_build(original,base)
                before={p.name:p.read_bytes() for p in original.iterdir()}
                result=prepare_google_fixture_site(original,fixture)
                after={p.name:p.read_bytes() for p in fixture.iterdir()}
                self.assertEqual(before,{p.name:p.read_bytes() for p in original.iterdir()})
                self.assertEqual(set(after)-set(before),{SDK_NAME})
                self.assertEqual({name for name in before if before[name]!=after[name]}, {'google-oauth-page.mjs','standalone-bootstrap.js','standalone-assets.json','sw.js'})
                self.assertEqual(after['google-oauth.mjs'],before['google-oauth.mjs'])
                self.assertEqual(after['google-oauth.html'],before['google-oauth.html'])
                self.assertNotEqual(result['revision'],manifest['revision'])
                self.assertEqual(result['base'],base)
                for name,h in result['files'].items():self.assertEqual(hashlib.sha256(after[name]).hexdigest(),h)
                self.assertIn(b"script.src=new URL('./google-fixture-sdk.js',import.meta.url).href;",after['google-oauth-page.mjs'])
                self.assertNotIn(b'script.src=GOOGLE_GIS;',after['google-oauth-page.mjs'])
                self.assertIn(result['revision'].encode(),after['sw.js'])
                self.assertIn(result['files'][SDK_NAME].encode(),after['sw.js'])
                self.assertIn(SDK_NAME.encode(),after['standalone-bootstrap.js'])
    def test_google_fixture_rejects_tampered_source_and_existing_target(self):
        with tempfile.TemporaryDirectory() as tmp:
            original=pathlib.Path(tmp)/'original';fixture=pathlib.Path(tmp)/'fixture'
            self.make_fixture_build(original,'/')
            with self.assertRaisesRegex(ValueError,'new directory'):prepare_google_fixture_site(original,original)
            with self.assertRaisesRegex(ValueError,'new directory'):prepare_google_fixture_site(original,original/'inside')
            (original/'google-oauth-page.mjs').write_text('tampered')
            with self.assertRaisesRegex(ValueError,'integrity mismatch'):prepare_google_fixture_site(original,fixture)
            self.assertFalse(fixture.exists())
    def test_google_sdk_request_audit_keeps_other_requests(self):
        source=pathlib.Path(__file__).with_name('browser-smoke.py').read_text()
        tree=ast.parse(source)
        self.assertFalse(any(isinstance(n,ast.Call) and isinstance(n.func,ast.Attribute) and n.func.attr=='add_init_script' for n in ast.walk(tree)))
        self.assertIn('unexpected=unexpected_requests(requests,(url,None),(google_url,google_allowed))',source)
        url='http://127.0.0.1:1234/munloom-qa/';fixture='http://127.0.0.1:1235/munloom-qa/'
        requests=[('GET',url+'local-library.html'),('GET',fixture+SDK_NAME),('GET',GOOGLE_FIXTURE_URL),('GET','https://www.gstatic.com/other'),('POST',url+'api/test'),('GET',fixture+'unexpected.js'),('GET','http://127.0.0.1:1236/munloom-qa/'+SDK_NAME)]
        self.assertEqual(unexpected_requests(requests,(url,None),(fixture,{SDK_NAME})),requests[2:])
    def test_all_harness_polling_migrated(self):
        p=pathlib.Path(__file__).with_name('browser-smoke.py');tree=ast.parse(p.read_text())
        calls=[n for n in ast.walk(tree) if isinstance(n,ast.Call)]
        self.assertFalse(any(isinstance(n.func,ast.Attribute) and n.func.attr=='wait_for_function' for n in calls))
        self.assertGreaterEqual(sum(isinstance(n.func,ast.Name) and n.func.id=='wait_condition' for n in calls),20)
        self.assertNotIn('bypass_csp',p.read_text())


class TextEntry(unittest.TestCase):
    def test_user_interaction_order(self):
        from unittest.mock import Mock, call
        field=Mock();field.input_value.return_value='new value'
        enter_text(field,'new value')
        self.assertEqual(field.mock_calls,[call.click(),call.press('ControlOrMeta+a'),call.press('Backspace'),call.press_sequentially('new value'),call.input_value()])

    def test_empty_input_and_mismatch(self):
        from unittest.mock import Mock
        field=Mock();field.input_value.return_value=''
        enter_text(field,'')
        field.press_sequentially.assert_not_called()
        with self.assertRaisesRegex(AssertionError,'did not retain') as result:
            enter_text(field,'fixture-secret')
        self.assertNotIn('fixture-secret',str(result.exception))

    def test_remote_status_selectors_are_scoped(self):
        here=pathlib.Path(__file__).resolve().parent
        for name,count in [('browser-smoke.py',1),('browser_device_fixture.py',4)]:
            tree=ast.parse((here/name).read_text())
            selectors=[n.args[0].value for n in ast.walk(tree) if isinstance(n,ast.Call) and isinstance(n.func,ast.Attribute) and n.func.attr=='locator' and n.args and isinstance(n.args[0],ast.Constant)]
            self.assertNotIn('[role=status]',selectors,name)
            self.assertEqual(selectors.count('[data-remote-status]'),count,name)
        ui=(here/'remote-library-ui.mjs').read_text()
        self.assertEqual(ui.count("status.dataset.remoteStatus='true'"),1)
        self.assertIn("downloadInfo.setAttribute('role','status')",ui)

    def test_browser_harness_uses_trusted_input(self):
        tree=ast.parse(pathlib.Path(__file__).with_name('browser-smoke.py').read_text())
        calls=[n for n in ast.walk(tree) if isinstance(n,ast.Call)]
        self.assertFalse(any(isinstance(n.func,ast.Attribute) and n.func.attr=='fill' for n in calls))
        trusted=[n for n in calls if isinstance(n.func,ast.Name) and n.func.id=='enter_text']
        self.assertEqual(len(trusted),29)
        self.assertEqual(sum(isinstance(n.args[1],ast.Constant) and n.args[1].value=='fixture-box-switch-token' for n in trusted),1)

if __name__=='__main__': unittest.main()
