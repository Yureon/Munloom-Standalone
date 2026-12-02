#!/usr/bin/env python3
"""Check the CSP-safe harness without pretending to run a browser."""
import ast, json, pathlib, subprocess, unittest
from unittest.mock import patch, Mock
from browser_google_fixture import GOOGLE_FIXTURE_URL, GOOGLE_FIXTURE_SCRIPT, serve_google_fixture
from browser_wait import wait_condition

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
    def test_guarded_search_uses_user_input(self):
        s=pathlib.Path(__file__).with_name('browser-smoke.py').read_text()
        self.assertIn("query=search.locator('input[type=search]');query.click()",s)
        self.assertIn("query.press_sequentially('Stage10 Remote Fixture')",s)
        self.assertNotIn(".fill('Stage10 Remote Fixture')",s)
    def test_google_sdk_response_executes_as_raw_script(self):
        harness="""const vm=require('node:vm'),assert=require('node:assert/strict');
        const window={};vm.runInNewContext(process.argv[1],{window,location:{pathname:'/munloom-qa/google-oauth.html'}});
        assert.equal(window.__munloomGoogleFixtureInstalled,true);let grant;
        const config={client_id:'123456-fixture.apps.googleusercontent.com',scope:'https://www.googleapis.com/auth/drive.readonly',include_granted_scopes:false,callback:value=>grant=value};
        window.google.accounts.oauth2.initTokenClient(config).requestAccessToken();
        assert.equal(grant.access_token,'fixture-google-token');assert.equal(grant.scope,config.scope);
        assert.throws(()=>window.google.accounts.oauth2.initTokenClient({...config,scope:'https://www.googleapis.com/auth/drive'}));
        assert.throws(()=>vm.runInNewContext(process.argv[1],{window:{},location:{pathname:'/munloom-qa/local-library.html'}}));"""
        result=subprocess.run(['node','-e',harness,GOOGLE_FIXTURE_SCRIPT],capture_output=True,text=True,timeout=10)
        self.assertEqual(result.returncode,0,result.stderr)
    def test_google_sdk_route_fails_closed(self):
        def request(url=GOOGLE_FIXTURE_URL,method='GET',resource='script'):
            route=Mock();route.request.url=url;route.request.method=method;route.request.resource_type=resource;return route
        served=[]
        for route in [request(url=GOOGLE_FIXTURE_URL+'?extra'),request(method='POST'),request(resource='fetch'),request(url='https://www.gstatic.com/anything')]:
            serve_google_fixture(route,served);route.abort.assert_called_once();route.fulfill.assert_not_called()
        self.assertEqual(served,[])
        route=request();serve_google_fixture(route,served)
        route.fulfill.assert_called_once_with(status=200,content_type='application/javascript',headers={'Cache-Control':'no-store'},body=GOOGLE_FIXTURE_SCRIPT)
        route.abort.assert_not_called();self.assertEqual(served,[('GET',GOOGLE_FIXTURE_URL)])
        duplicate=request();serve_google_fixture(duplicate,served);duplicate.abort.assert_called_once();duplicate.fulfill.assert_not_called()
    def test_google_sdk_fulfillment_failure_not_counted(self):
        route=Mock();route.request.url=GOOGLE_FIXTURE_URL;route.request.method='GET';route.request.resource_type='script';route.fulfill.side_effect=RuntimeError('failed')
        served=[]
        with self.assertRaisesRegex(RuntimeError,'failed'):
            serve_google_fixture(route,served)
        self.assertEqual(served,[])
    def test_google_sdk_request_audit_keeps_other_requests(self):
        source=pathlib.Path(__file__).with_name('browser-smoke.py').read_text()
        tree=ast.parse(source)
        self.assertFalse(any(isinstance(n,ast.Call) and isinstance(n.func,ast.Attribute) and n.func.attr=='add_init_script' for n in ast.walk(tree)))
        assignment=next(n for n in ast.walk(tree) if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='unexpected' for t in n.targets))
        url='http://127.0.0.1:1234/munloom-qa/'
        requests=[('GET',url+'local-library.html'),('GET',GOOGLE_FIXTURE_URL),('GET',GOOGLE_FIXTURE_URL),('GET','https://www.gstatic.com/other'),('POST',url+'api/test')]
        result=eval(compile(ast.Expression(assignment.value),'<audit>','eval'),{'requests':requests,'google_fixture_index':1,'url':url})
        self.assertEqual(result,requests[2:])
    def test_all_harness_polling_migrated(self):
        p=pathlib.Path(__file__).with_name('browser-smoke.py');tree=ast.parse(p.read_text())
        calls=[n for n in ast.walk(tree) if isinstance(n,ast.Call)]
        self.assertFalse(any(isinstance(n.func,ast.Attribute) and n.func.attr=='wait_for_function' for n in calls))
        self.assertGreaterEqual(sum(isinstance(n.func,ast.Name) and n.func.id=='wait_condition' for n in calls),20)
        self.assertNotIn('bypass_csp',p.read_text())

if __name__=='__main__': unittest.main()
