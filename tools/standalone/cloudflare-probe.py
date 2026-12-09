#!/usr/bin/env python3
"""Verify a deployed dedicated origin against a qualified Workers bundle; no credentials."""
import argparse
import hashlib
import json
from pathlib import Path
import urllib.error
import urllib.parse
import urllib.request


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def probe(origin, site, *, allow_local=False):
    url = urllib.parse.urlsplit(origin)
    if (url.scheme != 'https' and not (allow_local and url.scheme == 'http' and url.hostname == '127.0.0.1')) or not url.hostname or url.username or url.password or url.path not in ('', '/') or url.query or url.fragment:
        raise ValueError('Use a dedicated HTTPS origin, without a path or credentials')
    origin = origin.rstrip('/')
    opener = urllib.request.build_opener(NoRedirect())
    manifest = json.loads((site / 'standalone-assets.json').read_text())
    if manifest['base'] != '/':
        raise ValueError('Root build required')

    def get(path, expected):
        req = urllib.request.Request(origin + path, headers={'Accept-Encoding': 'identity', 'Cache-Control': 'no-cache'})
        try:
            response = opener.open(req, timeout=30)
        except urllib.error.HTTPError as e:
            response = e
        with response:
            if response.code != expected:
                raise ValueError(f'{path}: expected {expected}, got {response.code}')
            body = response.read(25 * 1024**2 + 1)
            if len(body) > 25 * 1024**2:
                raise ValueError(f'{path}: oversized response')
            return response.headers, body

    headers, _ = get('/', 302)
    if urllib.parse.urljoin(origin + '/', headers.get('Location', '')) != origin + '/index.html':
        raise ValueError('Unexpected root redirect')
    get('/__munloom_missing_static_probe__.mjs', 404)
    get('/local-reader', 404)
    get('/_headers', 404)
    get('/_redirects', 404)
    files = {**manifest['files'], **{n: hashlib.sha256((site / n).read_bytes()).hexdigest() for n in ('standalone-assets.json', 'sw.js')}}
    for name, sha in files.items():
        path = '/' + urllib.parse.quote(name, safe='/')
        if name in ('local-reader.html', 'microsoft-oauth-return.html', 'dropbox-oauth-return.html'):
            path += '?munloom_check=1'  # never use a real authorization code
        headers, body = get(path, 200)
        if hashlib.sha256(body).hexdigest() != sha:
            raise ValueError(f'{name}: served bytes differ from qualified bundle')
        mime = headers.get_content_type()
        expected_mime = {'.html': {'text/html'}, '.mjs': {'text/javascript', 'application/javascript'},
                         '.js': {'text/javascript', 'application/javascript'}, '.css': {'text/css'},
                         '.json': {'application/json', 'application/manifest+json'}, '.wasm': {'application/wasm'}}.get(Path(name).suffix)
        if expected_mime and mime not in expected_mime:
            raise ValueError(f'{name}: incorrect Content-Type {mime}')
        if headers.get('X-Content-Type-Options', '').lower() != 'nosniff':
            raise ValueError(f'{name}: missing nosniff')
        cache = headers.get('Cache-Control', '').lower()
        callback = name in ('microsoft-oauth-return.html', 'dropbox-oauth-return.html')
        if callback and ('no-store' not in cache or headers.get('Referrer-Policy') != 'no-referrer'):
            raise ValueError(f'{name}: unsafe callback headers')
        if not callback and ('max-age=0' not in cache or 'must-revalidate' not in cache):
            raise ValueError(f'{name}: unexpected cache policy')
    print(json.dumps({'origin': origin, 'revision': manifest['revision'], 'verified': len(files), 'missingRoutes': 4}))


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('origin'); p.add_argument('site', type=Path)
    p.add_argument('--local', action='store_true', help='permit HTTP only on 127.0.0.1 for Wrangler dev')
    args = p.parse_args()
    probe(args.origin, args.site, allow_local=args.local)
