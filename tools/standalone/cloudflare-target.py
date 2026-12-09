#!/usr/bin/env python3
"""Package an isolated, already-built Standalone root target for Workers Assets."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil
import tempfile

ROOT = Path(__file__).resolve().parents[2]
HEADERS = """/*
  Cache-Control: public, max-age=0, must-revalidate
  X-Content-Type-Options: nosniff
  X-Frame-Options: SAMEORIGIN
  Referrer-Policy: strict-origin-when-cross-origin
/microsoft-oauth-return.html
  ! Cache-Control
  Cache-Control: no-store
  ! Referrer-Policy
  Referrer-Policy: no-referrer
/dropbox-oauth-return.html
  ! Cache-Control
  Cache-Control: no-store
  ! Referrer-Policy
  Referrer-Policy: no-referrer
"""
# Workers with html_handling=none don't implicitly resolve / to index.html.
REDIRECTS = '/ /index.html 302\n'
# A dedicated Worker name; no runtime script, bindings, SPA fallback or secrets.
def config(name):
    if not re.fullmatch(r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?', name):
        raise ValueError('Invalid Cloudflare Worker name')
    return {'name': name, 'compatibility_date': '2026-12-03', 'workers_dev': True,
            'preview_urls': False, 'assets': {'directory': './site',
            'html_handling': 'none', 'not_found_handling': 'none'}}


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def inspect(site):
    """Fail on non-root, damaged, non-build or over-limit artifacts."""
    manifest = json.loads((site / 'standalone-assets.json').read_text())
    pwa = json.loads((site / 'manifest.json').read_text())
    if manifest['schema'] != 1 or manifest['base'] != '/' or any(pwa[k] != v for k, v in
            {'id': '/', 'scope': '/', 'start_url': '/local-library.html'}.items()):
        raise ValueError('Cloudflare requires a dedicated origin with a root Standalone build')
    files = manifest['files']
    required = {'index.html', 'local-library.html', 'local-reader.html', 'google-oauth.html',
                'microsoft-oauth-return.html', 'dropbox-oauth-return.html', 'repair-static.html',
                'manifest.json', 'standalone-bootstrap.js', 'oauth-config.mjs'}
    if not required <= files.keys():
        raise ValueError('Missing required Standalone assets')
    # The bootstrap embeds the full build inventory, including license files.
    boot = (site / 'standalone-bootstrap.js').read_text()
    match = re.search(r'const allowed = new Set\((\[[^\n]+\])\.map\(file => base \+ file\)\);', boot)
    if not match:
        raise ValueError('Missing bootstrap inventory')
    paths = json.loads(match[1]); expected = set(paths)
    if len(paths) != len(expected) or not files.keys() <= expected or not {'sw.js', 'standalone-assets.json'} <= expected:
        raise ValueError('Invalid bootstrap inventory')
    actual = set()
    for p in site.rglob('*'):
        if p.is_symlink():
            raise ValueError('Symlinks are not allowed in static output')
        if p.is_file():
            path = p.relative_to(site).as_posix()
            actual.add(path)
            if p.stat().st_size > 25 * 1024**2:
                raise ValueError('Asset exceeds 25 MiB: ' + path)
    if actual != expected or len(actual) + 2 > 20_000:
        raise ValueError('Unexpected assets or asset count exceeds Free limit')
    for name, sha in files.items():
        if name.startswith('/') or '..' in name.split('/') or digest(site / name) != sha:
            raise ValueError('Asset integrity mismatch: ' + name)
    return manifest, actual


def package(site, output, name):
    site, output = site.resolve(), output.resolve()
    if output.exists() or ROOT == output or ROOT in output.parents or site == output or site in output.parents:
        raise ValueError('Choose a fresh output outside the source and static target')
    settings = config(name)
    manifest, paths = inspect(site)
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.munloom-cf-', dir=output.parent) as tmp:
        dest = Path(tmp) / 'bundle'; dest.mkdir()
        shutil.copytree(site, dest / 'site')
        (dest / 'site/_headers').write_text(HEADERS, encoding='utf-8')
        (dest / 'site/_redirects').write_text(REDIRECTS, encoding='utf-8')
        (dest / 'wrangler.json').write_text(json.dumps(settings, indent=2) + '\n', encoding='utf-8')
        checks = sorted(p for p in dest.rglob('*') if p.is_file())
        (dest / 'SHA256SUMS.txt').write_text(''.join(f'{digest(p)}  {p.relative_to(dest).as_posix()}\n' for p in checks), encoding='utf-8')
        dest.rename(output)
    print(json.dumps({'target': 'cloudflare-workers-assets', 'revision': manifest['revision'], 'files': len(paths),
                      'largest': max((site / p).stat().st_size for p in paths), 'bytes': sum((site / p).stat().st_size for p in paths)}))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('site', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--name', default='munloom')
    args = parser.parse_args()
    package(args.site, args.output, args.name)
