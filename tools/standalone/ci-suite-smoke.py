#!/usr/bin/env python3
"""Regression tests for the CI runner itself; no application tests are mocked in CI."""
import contextlib
import io
import importlib.util
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

spec=importlib.util.spec_from_file_location('ci_suite',Path(__file__).with_name('ci-suite.py'))
suite=importlib.util.module_from_spec(spec)
spec.loader.exec_module(suite)

class Runner(unittest.TestCase):
    def test_inventory(self):
        qa=suite.commands('qa','/qa path')
        release=suite.commands('release','/qa path')
        self.assertEqual(len(qa),len({tuple(x) for x in qa}))
        self.assertEqual([x for x in qa if x in release],release)
        self.assertEqual([x[-2:] for x in qa if '--expired-session' in x],[['/qa path','--expired-session']])
        self.assertEqual({x[1] for x in qa if x[1].startswith('--')},{'--experimental-vm-modules'})
        self.assertTrue(all(x.count('/qa path')==1 for x in qa))
        self.assertEqual({Path(x[1]).name for x in qa if x not in release},
                         {f"stage{n}-smoke.mjs" for n in (108,109,110,111)})
    def test_failure_is_not_retried_or_ignored(self):
        with patch.object(suite,'run_check',side_effect=[0,7]) as check:
            self.assertEqual(suite.run_suite('qa','/qa'),7)
            self.assertEqual(check.call_count,2)
    def test_all_checks_required(self):
        with patch.object(suite,'run_check',return_value=0) as check, contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(suite.run_suite('release','/qa'),0)
            self.assertEqual(check.call_count,len(suite.commands('release','/qa')))
    def test_real_exit_status(self):
        with contextlib.redirect_stdout(io.StringIO()) as log:
            self.assertEqual(suite.run_check([sys.executable,'-c','raise SystemExit(7)'],'fixture-exit',seconds=2),7)
        self.assertIn('exit=7',log.getvalue())
    def test_real_timeout(self):
        with contextlib.redirect_stdout(io.StringIO()) as log:
            self.assertEqual(suite.run_check([sys.executable,'-c','import time; time.sleep(30)'],'fixture-timeout',seconds=1,heartbeat=.3),124)
        self.assertIn('exit=124',log.getvalue())
        self.assertIn('RUNNING fixture-timeout',log.getvalue())

if __name__=='__main__':unittest.main()
