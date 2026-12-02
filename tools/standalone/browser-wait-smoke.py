#!/usr/bin/env python3
"""Check the CSP-safe harness without pretending to run a browser."""
import ast, json, pathlib, unittest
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
    def test_all_harness_polling_migrated(self):
        p=pathlib.Path(__file__).with_name('browser-smoke.py');tree=ast.parse(p.read_text())
        calls=[n for n in ast.walk(tree) if isinstance(n,ast.Call)]
        self.assertFalse(any(isinstance(n.func,ast.Attribute) and n.func.attr=='wait_for_function' for n in calls))
        self.assertGreaterEqual(sum(isinstance(n.func,ast.Name) and n.func.id=='wait_condition' for n in calls),20)
        self.assertNotIn('bypass_csp',p.read_text())

if __name__=='__main__': unittest.main()
