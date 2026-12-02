#!/usr/bin/env python3
"""Deterministic source inventory and optional integrity-checked npm notice collection.
No dependency install, no lifecycle scripts, no extraction of untrusted paths.
Inventory is not a legal approval. Run --collect-npm in a network-enabled clean tree.
"""
import argparse, base64, gzip, hashlib, io, json, pathlib, re, tarfile, tomllib, urllib.parse, urllib.request
ROOT=pathlib.Path(__file__).resolve().parents[1]
VENDOR='public/scripts/rebuild/vendor/book-markup.mjs'
HEADER=re.compile(rb'/\*! Bundled dependencies\. Built with esbuild.*?\*/',re.S)
# Supplementary upstream/tag or version-specific metadata, not a substitute for exact registry tarball notices.
SUPPLEMENT={('bytes', '3.1.2'): ('MIT', 'https://app.unpkg.com/bytes@3.1.2/files/package.json'), ('send', '0.19.2'): ('MIT', 'https://app.unpkg.com/send@0.19.2/files/package.json'), ('math-intrinsics', '1.1.0'): ('MIT', 'https://www.jsdelivr.com/package/npm/math-intrinsics'), ('media-typer', '0.3.0'): ('MIT', 'https://github.com/jshttp/media-typer/blob/v0.3.0/LICENSE'), ('mime', '1.6.0'): ('MIT', 'https://github.com/broofa/mime/blob/v1.6.0/LICENSE'), ('serve-static', '1.16.3'): ('MIT', 'https://github.com/expressjs/serve-static/blob/v1.16.3/LICENSE'), ('side-channel-weakmap', '1.0.2'): ('MIT', 'https://github.com/ljharb/side-channel-weakmap/blob/v1.0.2/LICENSE')}
def sha(data): return hashlib.sha256(data).hexdigest()
def dump(obj): return json.dumps(obj,ensure_ascii=False,indent=2,sort_keys=True)+'\n'
def load(p): return json.loads(p.read_text())
def entries(root):
    out=[]
    for rel in ('package-lock.json','native-image-deps/package-lock.json'):
        p=root/rel
        if not p.exists(): continue
        for path,v in sorted(load(p)['packages'].items()):
            if not path: continue
            name=path.rsplit('node_modules/',1)[-1]; version=v.get('version'); supplementary=SUPPLEMENT.get((name,version))
            out.append(dict(lock=rel,path=path,name=name,version=version,declared_license=v.get('license'), supplemental_manifest_license=supplementary[0] if supplementary else None,supplemental_manifest_url=supplementary[1] if supplementary else None, scope='build' if v.get('dev') else ('optional-native' if rel.startswith('native') else 'runtime'),optional=bool(v.get('optional')),resolved=v.get('resolved'),integrity=v.get('integrity')))
    return out

def source_inventory(root):
    packages=entries(root); vendor=(root/VENDOR).read_bytes(); match=HEADER.search(vendor)
    if not match: raise ValueError('Vendor notice header missing')
    header=match.group(); copies=[]
    for p in sorted((root/'public/scripts/rebuild/bundles').glob('*.mjs')):
        content=p.read_bytes()
        if HEADER.search(content):
            if HEADER.search(content).group()!=header: raise ValueError('Vendor/bundle notice mismatch: '+str(p))
            copies.append(p.relative_to(root).as_posix())
    if not copies: raise ValueError('No emitted vendor notice found')
    for rel in [VENDOR]+copies:
        p=root/rel
        if gzip.decompress(pathlib.Path(str(p)+'.gz').read_bytes())!=p.read_bytes(): raise ValueError('Gzip mismatch: '+rel)
    assets=[]
    for p in sorted((root/'public').rglob('*')):
        if p.is_file() and p.suffix.lower() in {'.png','.ico','.svg','.jpg','.jpeg','.webp','.gif','.woff','.woff2','.ttf','.otf','.wasm'}:
            assets.append(dict(path=p.relative_to(root).as_posix(),sha256=sha(p.read_bytes())))
    rust=[]
    for p in sorted((root/'server/native').glob('*/Cargo.lock')):
        packages_r=tomllib.loads(p.read_text()).get('package',[])
        rust.append(dict(path=p.relative_to(root).as_posix(),packages=packages_r,sha256=sha(p.read_bytes())))
    fixtures=[dict(path=p.relative_to(root).as_posix(),sha256=sha(p.read_bytes())) for p in sorted((root/'tools/fixtures/metadata').rglob('*')) if p.is_file()]
    languages=[dict(path=p.relative_to(root).as_posix(),sha256=sha(p.read_bytes())) for p in sorted((root/'site-language-packs').glob('*.json'))]
    wasm=[dict(path=p.relative_to(root).as_posix(),sha256=sha(p.read_bytes())) for p in sorted((root/'server/native').glob('*/*.wasm'))]
    return dict(schema=1, npm=packages, npm_lock_sha256={p:sha((root/p).read_bytes()) for p in sorted({x['lock'] for x in packages})}, vendor=dict(path=VENDOR,sha256=sha(vendor),notice_sha256=sha(header),components=re.findall(r'^([\w-]+@\d+\.\d+\.\d+)\s*$',header.decode(),re.M),bundle_copies=copies),rust=rust,wasm=wasm,public_binary_assets=assets,language_packs=languages,metadata_fixtures=fixtures,optional_native_lock_present=(root/'native-image-deps/package-lock.json').exists(), status='inventory-only; public redistribution approval pending'),header

def fetch_tarball(row,cache):
    url=row['resolved']; integrity=row['integrity']; u=urllib.parse.urlsplit(url or '')
    if u.scheme!='https' or u.netloc!='registry.npmjs.org' or not u.path.endswith('.tgz') or u.query or u.fragment: raise ValueError('Unapproved registry URL')
    if not integrity: raise ValueError('Missing lock integrity')
    sri=integrity.split()[0]; algo,digest=sri.split('-',1)
    if algo not in ('sha512','sha384','sha256','sha1'): raise ValueError('Unknown SRI')
    key=sha(url.encode()); p=cache/(key+'.tgz')
    if p.exists(): data=p.read_bytes()
    else:
        with urllib.request.urlopen(url,timeout=30) as response:
            if urllib.parse.urlsplit(response.geturl()).netloc!='registry.npmjs.org': raise ValueError('Unexpected redirect')
            data=response.read(128*1024*1024+1)
    if len(data)>128*1024*1024: raise ValueError('Tarball size limit')
    if base64.b64encode(hashlib.new(algo,data).digest()).decode()!=digest: raise ValueError('Lock integrity mismatch')
    p.write_bytes(data)
    return data

def read_notices(data,row,out):
    found=[]; manifest=None; seen=set(); total=0
    with tarfile.open(fileobj=io.BytesIO(data),mode='r:gz') as tar:
        for member in tar:
            name=member.name; p=pathlib.PurePosixPath(name)
            if not member.isfile() or not p.parts or p.parts[0]!='package' or '..' in p.parts: continue
            if name!='package/package.json' and not re.match(r'(?i)^(?:licen[cs]e|copying|copyright|notice|third[-_ ]?party[-_ ]?(?:notices|licenses)|authors)(?:[. _-].*)?$',p.name): continue
            if name in seen: raise ValueError('Duplicate notice entry')
            seen.add(name); total+=member.size
            if total>16*1024*1024: raise ValueError('Notice size limit')
            b=tar.extractfile(member).read()
            if name=='package/package.json':
                manifest=json.loads(b)
                if (manifest.get('name'),manifest.get('version'))!=(row['name'],row['version']): raise ValueError('Package identity mismatch')
            fn=sha(name.encode())[:16]+'-'+p.name
            (out/fn).write_bytes(b); found.append(dict(original_path=name,file=fn,sha256=sha(b)))
    if manifest is None: raise ValueError('Missing manifest')
    return dict(manifest_license=manifest.get('license'),notice_files=found,notice_present=any(x['original_path']!='package/package.json' for x in found))

def collect(rows,out):
    cache=out/'tarballs';cache.mkdir(exist_ok=True); results=[]
    for row in rows:
        key=sha((row['lock']+':'+row['path']).encode())[:24]; folder=out/key;folder.mkdir(exist_ok=True)
        try:
            data=fetch_tarball(row,cache); evidence=read_notices(data,row,folder)
            results.append(dict(row,evidence_dir=key,tarball_sha256=sha(data),**evidence))
        except Exception as e: results.append(dict(row,error=str(e)))
        print(row['name'],row['version'],'ERROR' if 'error' in results[-1] else 'COLLECTED',flush=True)
    (out/'npm-notice-evidence.json').write_text(dump(results));return all('error' not in x and x.get('notice_present') for x in results)

def main():
    ap=argparse.ArgumentParser();ap.add_argument('--root',type=pathlib.Path,default=ROOT);ap.add_argument('--output',type=pathlib.Path,required=True);ap.add_argument('--collect-npm',action='store_true');ap.add_argument('--check',action='store_true');a=ap.parse_args();root=a.root.resolve();out=a.output.resolve();inv,header=source_inventory(root)
    if a.collect_npm and (out==root or root in out.parents): raise SystemExit('Collect npm evidence outside the source tree')
    expected={'inventory.json':dump(inv).encode(),'book-markup-embedded-notice.txt':header+b'\n'}
    if a.check:
        for f,b in expected.items():
            if (out/f).read_bytes()!=b: raise SystemExit('Stale license inventory: '+f)
    else:
        out.mkdir(parents=True,exist_ok=True)
        for f,b in expected.items(): (out/f).write_bytes(b)
    print('LICENSE_INVENTORY_OK',len(inv['npm']),'npm lock entries;',len(inv['metadata_fixtures']),'metadata fixtures; no approval')
    if a.collect_npm and not collect(inv['npm'],out): raise SystemExit('Incomplete notice evidence; manual review required')
if __name__=='__main__':main()
