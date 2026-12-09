#!/usr/bin/env python3
"""Local packaging contract and HTTP probe fixture; not a Cloudflare emulator."""
import http.server
import importlib.util
import json
from pathlib import Path
import tempfile
import threading
import urllib.parse

HERE = Path(__file__).resolve().parent

def load(name):
    spec = importlib.util.spec_from_file_location(name, HERE / (name + '.py'))
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod); return mod

build = load('build'); cf = load('cloudflare-target'); probe = load('cloudflare-probe')

with tempfile.TemporaryDirectory(prefix='munloom-cf-test-') as tmp:
    tmp = Path(tmp); site = tmp / 'root'; bundle = tmp / 'bundle'
    build.build(site, '/')
    cf.package(site, bundle, 'munloom-test')
    assert json.loads((bundle / 'wrangler.json').read_text()) == cf.config('munloom-test')
    manifest, paths = cf.inspect(site)
    assert all(cf.digest(site / p) == cf.digest(bundle / 'site' / p) for p in paths)
    assert set(p.relative_to(bundle/'site').as_posix() for p in (bundle/'site').rglob('*') if p.is_file()) == paths | {'_headers', '_redirects'}
    def reject(fn):
        try: fn()
        except (ValueError, FileNotFoundError): return
        raise AssertionError('Invalid input accepted')
    reject(lambda: cf.package(site, bundle, 'munloom-test'))
    reject(lambda: cf.package(site, tmp/'bad-name', 'invalid/name'))
    p = site / 'standalone.css'; old = p.read_bytes(); p.write_bytes(b'broken')
    reject(lambda: cf.package(site, tmp/'bad-hash', 'munloom-test')); p.write_bytes(old)
    p = site / 'unexpected.txt'; p.write_text('extra'); reject(lambda: cf.package(site, tmp/'extra', 'munloom-test')); p.unlink()
    p = site / 'manifest.json'; old = p.read_bytes(); value = json.loads(old); value['scope'] = '/other/'; p.write_text(json.dumps(value)); reject(lambda: cf.package(site, tmp/'wrong-scope', 'munloom-test')); p.write_bytes(old)
    build.build(tmp/'pages', '/Munloom-Standalone/'); reject(lambda: cf.package(tmp/'pages', tmp/'wrong-base', 'munloom-test'))
    # Test real HTTP client without claiming this mock models Cloudflare.
    class Handler(http.server.SimpleHTTPRequestHandler):
        extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.mjs':'text/javascript', '.js':'text/javascript', '.wasm':'application/wasm'}
        broken = False
        def __init__(self, *args, **kwargs): super().__init__(*args, directory=str(bundle/'site'), **kwargs)
        def log_message(self, *_): pass
        def do_GET(self):
            path = urllib.parse.urlsplit(self.path).path
            if path == '/' or self.broken and path == '/local-reader.html':
                self.send_response(302); self.send_header('Location', '/index.html'); self.end_headers(); return
            if path in ('/_headers','/_redirects'):
                self.send_error(404); return
            super().do_GET()
        def end_headers(self):
            path = urllib.parse.urlsplit(self.path).path
            callback = path in ('/microsoft-oauth-return.html','/dropbox-oauth-return.html')
            self.send_header('X-Content-Type-Options','nosniff')
            self.send_header('Cache-Control','no-store' if callback else 'public, max-age=0, must-revalidate')
            self.send_header('Referrer-Policy','no-referrer' if callback else 'strict-origin-when-cross-origin')
            super().end_headers()
    with http.server.ThreadingHTTPServer(('127.0.0.1',0), Handler) as server:
        worker = threading.Thread(target=server.serve_forever, daemon=True); worker.start()
        try:
            origin = f'http://127.0.0.1:{server.server_port}'
            probe.probe(origin, site, allow_local=True)
            Handler.broken = True
            reject(lambda: probe.probe(origin, site, allow_local=True))
        finally: server.shutdown(); worker.join()
    assert not any((tmp/name).exists() for name in ('bad-name','bad-hash','extra','wrong-scope','wrong-base'))
print('CLOUDFLARE_TARGET_AND_HTTP_PROBE_FIXTURE_PASS')
