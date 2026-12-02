#!/usr/bin/env python3
"""Check the CSP-safe harness without pretending to run a browser."""
import ast, json, pathlib, subprocess, unittest
from unittest.mock import patch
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
    def test_google_init_script_executes_without_evaluate_wrapper(self):
        # Execute the exact string passed to add_init_script as a raw script.
        # A bare arrow expression silently returns a function and installs nothing.
        tree=ast.parse(pathlib.Path(__file__).with_name('browser-smoke.py').read_text())
        scripts=[ast.literal_eval(n.args[0]) for n in ast.walk(tree) if isinstance(n,ast.Call) and isinstance(n.func,ast.Attribute) and n.func.attr=='add_init_script']
        google=[s for s in scripts if 'fixture-google-token' in s]
        self.assertEqual(len(google),1)
        harness="""const vm=require('node:vm'),assert=require('node:assert/strict');
        for(const pathname of ['/munloom-qa/google-oauth.html','/munloom-qa/local-library.html']){
          const window={};vm.runInNewContext(process.argv[1],{window,location:{pathname}});
          if(!pathname.endsWith('/google-oauth.html')){assert.equal(window.google,undefined);continue;}
          assert.equal(window.__munloomGoogleFixtureInstalled,true);let grant;
          const config={client_id:'123456-fixture.apps.googleusercontent.com',scope:'https://www.googleapis.com/auth/drive.readonly',include_granted_scopes:false,callback:value=>grant=value};
          window.google.accounts.oauth2.initTokenClient(config).requestAccessToken();
          assert.equal(grant.access_token,'fixture-google-token');assert.equal(grant.scope,config.scope);
          assert.throws(()=>window.google.accounts.oauth2.initTokenClient({...config,scope:'https://www.googleapis.com/auth/drive'}));
        }"""
        result=subprocess.run(['node','-e',harness,google[0]],capture_output=True,text=True,timeout=10)
        self.assertEqual(result.returncode,0,result.stderr)
    def test_all_harness_polling_migrated(self):
        p=pathlib.Path(__file__).with_name('browser-smoke.py');tree=ast.parse(p.read_text())
        calls=[n for n in ast.walk(tree) if isinstance(n,ast.Call)]
        self.assertFalse(any(isinstance(n.func,ast.Attribute) and n.func.attr=='wait_for_function' for n in calls))
        self.assertGreaterEqual(sum(isinstance(n.func,ast.Name) and n.func.id=='wait_condition' for n in calls),20)
        self.assertNotIn('bypass_csp',p.read_text())

if __name__=='__main__': unittest.main()
