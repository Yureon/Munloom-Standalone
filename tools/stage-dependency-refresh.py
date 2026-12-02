#!/usr/bin/env python3
"""Stage latest stable npm dependencies in a new clean tree. Never deploy.
Network/npm/Node24 required for actual refresh. All mutations are in output.
"""
import argparse, base64, hashlib, json, os, pathlib, re, shutil, subprocess, sys, datetime, tempfile
STABLE=re.compile(r'^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$')
NAME=re.compile(r'^(?:@[a-z0-9._-]+/)?[a-z0-9._-]+$')
REG='https://registry.npmjs.org/'
HERE=pathlib.Path(__file__).resolve().parent

def load(p):return json.loads(p.read_text())
def write(p,o):p.write_text(json.dumps(o,indent=2,ensure_ascii=False)+'\n')
def stable(v):
 if not isinstance(v,str) or not STABLE.fullmatch(v):raise ValueError('Not stable exact version: '+str(v))
 return tuple(map(int,v.split('.')))
def choose(old,new):
 if stable(new)<stable(old):raise ValueError(f'Refusing downgrade: {old} -> {new}')
 return new

def lockcheck(p):
 if not __debug__:raise RuntimeError("Lock verification requires normal Python execution (not -O)")
 manifest=load(p/'package.json');lock=load(p/'package-lock.json');assert lock['lockfileVersion']==3
 root=lock['packages']['']
 for group in ('dependencies','devDependencies'):
  assert root.get(group,{})==manifest.get(group,{}),(p,group)
  for n,v in manifest.get(group,{}).items():assert lock['packages']['node_modules/'+n]['version']==v,(n,v)
 for n,v in lock['packages'].items():
  if n:
   integrity=v.get('integrity','');match=re.fullmatch(r'(sha256|sha384|sha512)-([A-Za-z0-9+/]+={0,2})',integrity)
   assert re.fullmatch(r'https://registry\.npmjs\.org/[^?#\s]+\.tgz',v.get('resolved','')) and match and v.get('version'),('Untrusted or incomplete lock entry',n)
   raw=base64.b64decode(match[2],validate=True);assert len(raw)==hashlib.new(match[1]).digest_size and base64.b64encode(raw).decode()==match[2],('Invalid integrity digest',n)
 return len(lock['packages'])-1

def assert_clean_staging(root):
 # Never remove or reclassify an unexpected state directory as disposable.
 for name in ('data','.env','.install-pending'):
  p=root/name
  if p.exists() or p.is_symlink():raise RuntimeError(f'Staging state unexpectedly exists: {p}; retained for diagnosis')

def run_isolated(args, cwd, env, capture=False):
 # Some imported runtime modules initialize durable storage at load time.
 # Give each command its own disposable path, never an inherited production path.
 assert_clean_staging(cwd)
 with tempfile.TemporaryDirectory(prefix='munloom-refresh-state-') as state:
  child_env={**env,'MUNLOOM_DATA_DIR':str(pathlib.Path(state)/'data')}
  try:
   return subprocess.run(args,cwd=cwd,env=child_env,check=True,text=True,stdout=subprocess.PIPE if capture else None).stdout
  finally:
   assert_clean_staging(cwd)

def verified_snapshot(src):
 snap=src/'tools/verified-npm-locks';meta=load(snap/'snapshot.json')
 expected={'package.json','package-lock.json','native-image-deps/package.json','native-image-deps/package-lock.json'}
 if meta.get('schema')!=1 or set(meta.get('files',{}))!=expected:raise ValueError('Invalid verified lock snapshot')
 for rel,digest in meta['files'].items():
  p=snap/rel
  if p.is_symlink() or hashlib.sha256(p.read_bytes()).hexdigest()!=digest:raise ValueError('Snapshot hash mismatch: '+rel)
 proof=meta['public_integration']
 if proof['status']!='REAL_BASELINE_TO_CANDIDATE_PASS' or proof['candidate']['edition']['edition']!='public':raise ValueError('Expected prior public integration evidence')
 if proof['candidate']['candidate_lock_sha256']!=meta['files']['package-lock.json'] or proof['candidate']['candidate_native_lock_sha256']!=meta['files']['native-image-deps/package-lock.json']:raise ValueError('Snapshot proof/lock mismatch')
 lockcheck(snap);lockcheck(snap/'native-image-deps')
 return snap

def verify_snapshot_notices(out,snap):
 # Verify original bytes, never normalize text or accept a changed hash.
 source=snap/'notice-evidence';summary=load(source/'review-summary.json')
 for rel,k in [('package-lock.json','lock_sha256'),('native-image-deps/package-lock.json','native_lock_sha256')]:
  if hashlib.sha256((out/rel).read_bytes()).hexdigest()!=summary[k]:raise ValueError('Notice evidence lock mismatch')
 rows=load(source/'npm-notice-evidence.json');expected={}
 for rel in ('package-lock.json','native-image-deps/package-lock.json'):
  for path,entry in load(out/rel)['packages'].items():
   if path:expected[(rel,path)]=entry
 if len(rows)!=len(expected) or len({(x['lock'],x['path']) for x in rows})!=len(expected):raise ValueError('Notice evidence coverage mismatch')
 for row in rows:
  entry=expected[(row['lock'],row['path'])]
  if any(row[k]!=entry.get(k) for k in ('version','integrity')) or row.get('error'):raise ValueError('Notice evidence identity mismatch')
  for f in row['notice_files']:
   if not re.fullmatch(r'[0-9a-f]{24}',row['evidence_dir']) or pathlib.Path(f['file']).name!=f['file']:raise ValueError('Invalid notice evidence path')
   p=source/row['evidence_dir']/f['file']
   if p.is_symlink() or not p.is_file():raise ValueError(f'Missing or nonregular notice file: {p.relative_to(snap)} ({row["name"]})')
   actual=hashlib.sha256(p.read_bytes()).hexdigest()
   if actual!=f['sha256']:raise ValueError(f'Notice file hash mismatch: {p.relative_to(snap)} ({row["name"]}); expected={f["sha256"]} actual={actual}. Restore original bytes and check Git text attributes.')
 return len(rows)

def preserve_snapshot_notices(out,snap):
 # Original evidence, not a license clearance. Keep private/candidate state blocked.
 verify_snapshot_notices(out,snap)
 source=snap/'notice-evidence'
 dest=out/'third-party/npm-notice-evidence'
 shutil.copytree(source,dest,dirs_exist_ok=True)
 # Keep the user-facing notice document intact. The verified lock evidence and
 # generated inventory are the authoritative package-level license records.
 p=out/'third-party/review-status.json';status=load(p);status['blockers']=[x for x in status['blockers'] if not x.startswith(('Original npm tarball','Optional Sharp dependency lock','Exact runtime image package inventory'))]+['esbuild binary parent-notice relationship requires final review','Ten libvips platform packages lack standalone notices; exact source and redistribution obligations pending','New exact runtime image, Chromium and corresponding source review pending'];status['source_publication']='blocked';status['image_publication']='blocked';write(p,status)

def main():
 if not __debug__:raise SystemExit("Do not run with Python optimization enabled")
 ap=argparse.ArgumentParser();ap.add_argument('source',type=pathlib.Path);ap.add_argument('output',type=pathlib.Path);ap.add_argument('--build-fixes',action='store_true',help='Apply guarded offline core / EXDEV integration if source matches known layout');ap.add_argument('--reuse-verified-locks',action='store_true',help='Reuse the exact prior public CI lock snapshot; requalify current edition and runtime');ap.add_argument('--docker',action='store_true',help='Also compile Rust and run full current regression plus native image fixture checks; no live service');ap.add_argument('--node-image-version',help='Explicit reviewed Node 24 patch tag; requires --docker');ap.add_argument('--rust-image-version',help='Explicit reviewed Rust stable tag; requires --docker');a=ap.parse_args();src=a.source.resolve();out=a.output.resolve()
 if out.exists() or out==src or src in out.parents or out in src.parents:raise SystemExit('Output must be a new unrelated directory')
 if any((src/x).exists() or (src/x).is_symlink() for x in ('data','.env','.install-pending','DEPENDENCY_REFRESH_PENDING')):raise SystemExit('Use a clean unpacked source ZIP, never a live installation')
 if not (src/'server.js').is_file() or not (src/'package-lock.json').is_file():raise SystemExit('Expected TXT Reader project root')
 if a.node_image_version or a.rust_image_version:
  if not a.docker:raise SystemExit('Explicit base image updates require --docker')
 for n in ('NODE_OPTIONS','NODE_PATH'):
  if os.environ.get(n):raise SystemExit('Unset '+n)
 env={**os.environ,'npm_config_registry':REG,'npm_config_fetch_retries':'0','npm_config_fetch_timeout':'30000','npm_config_engine_strict':'true','PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD':'1'}
 for key in ('TXT_READER_QA_CONTENT_BASELINE_ROOT','TXT_READER_QA_BASELINE_ROOT','TXT_READER_QA_PWA_BASELINE_ROOT','MUNLOOM_REGRESSION_REPORT'):
  env.pop(key,None)
 def run(*args,cwd=out,capture=False):
  print('+',' '.join(map(str,args)),flush=True)
  return run_isolated(args,cwd,env,capture)
 # Validate the actual project engine contract (not just major Node 24).
 run('node','-e','const [a,b,c]=process.versions.node.split(".").map(Number);if(a!==24||b<22||(b===22&&c<1))throw Error("Node >=24.22.1 <25 required");require("node:sqlite")',cwd=src)
 if a.docker:run('docker','info',cwd=src,capture=True)
 # Query ALL versions before touching the output. Reject cached/older version suggestions.
 snap=verified_snapshot(src) if a.reuse_verified_locks else None
 if snap:
  count=verify_snapshot_notices(snap,snap)
  print(f'VERIFIED_NOTICE_BYTES_PASS entries={count}',flush=True)
 plans=[];manifests={}
 for rel in ('package.json','native-image-deps/package.json'):
  m=load(src/rel);oldlock=(src/rel).parent/'package-lock.json';lock=load(oldlock) if oldlock.exists() else None
  for group in ('dependencies','devDependencies'):
   for name,spec in m.get(group,{}).items():
    if not NAME.fullmatch(name):raise ValueError('Unexpected dependency name: '+name)
    old=lock['packages']['node_modules/'+name]['version'] if lock else spec
    result=load(snap/rel).get(group,{}).get(name) if snap else json.loads(run('npm','view',name+'@latest','version','--json','--prefer-online',cwd=src,capture=True))
    v=choose(old,result);print(f'DEPENDENCY_PLAN {rel} {name}: {old} -> {v}',flush=True);plans.append({'manifest':rel,'group':group,'name':name,'old_spec':spec,'old_locked':old,'new_pin':v});m[group][name]=v
  if snap and m!=load(snap/rel):raise ValueError("Verified snapshot manifest differs beyond dependency pins: "+rel)
  manifests[rel]=m
 # Copy only ordinary files; skip local state and caches. Reject symlinks before copying.
 excluded={'.git','node_modules','data','target','coverage','__pycache__','.cache'}
 def ignore(d,names):
  drop={n for n in names if n in excluded or n=='.env' or (n.startswith('.env.') and n not in {'.env.example','.env.example.en'}) or n in {'.migration-pending','.migration-state.json'} or n.endswith(('.log','.zip','.pyc'))}
  for n in names:
   if n not in drop and (pathlib.Path(d)/n).is_symlink():raise ValueError('Symlink in source: '+n)
  return drop
 shutil.copytree(src,out,ignore=ignore)
 marker=out/'DEPENDENCY_REFRESH_PENDING';marker.write_text('UNQUALIFIED — do not deploy or publish.\n')
 write(out/'dependency-refresh-plan.json',{'time_utc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'dependencies':plans,'source_manifest_sha256':hashlib.sha256((src/'package.json').read_bytes()).hexdigest()})
 if a.build_fixes:
  # The source already contains the integrated fixes; verify instead of patching again.
  run('node','--experimental-vm-modules','tools/checks/next-work-offline-smoke.js')
 for rel,m in manifests.items():
  if snap:shutil.copy2(snap/rel,out/rel)
  else:write(out/rel,m)
 write(out/'frontend-build-receipt.json',{'schema':0,'reason':'dependency refresh requires new compilation'})
 if a.node_image_version or a.rust_image_version:
  p=out/'Dockerfile';s=p.read_text()
  for family,v,suffix in [('node',a.node_image_version,'bookworm-slim'),('rust',a.rust_image_version,'slim-bookworm')]:
   if not v:continue
   stable(v)
   if family=='node' and (stable(v)[0]!=24 or stable(v)<(24,22,1)):raise ValueError('Keep supported Node 24 line')
   pattern=rf'\b{family}:(\d+\.\d+\.\d+)-{suffix}\b';old=re.findall(pattern,s)
   if not old:raise ValueError('Unexpected base-image layout: '+family)
   for ov in old:choose(ov,v)
   image=f'{family}:{v}-{suffix}';run('docker','buildx','imagetools','inspect',image,capture=True)
   s=re.sub(pattern,image,s)
  p.write_text(s)
 # Resolve transitive dependencies within upstream constraints. No npm audit fix --force.
 if snap:
  shutil.copy2(snap/'package-lock.json',out/'package-lock.json')
 else:
  (out/'package-lock.json').unlink()
  run('npm','install','--package-lock-only','--ignore-scripts','--include=dev','--include=optional','--no-audit','--no-fund','--prefer-online')
  run('npm','update','--package-lock-only','--ignore-scripts','--include=dev','--include=optional','--no-audit','--no-fund','--prefer-online')
 print('Root lock entries:',lockcheck(out))
 run('npm','ci','--ignore-scripts','--include=dev','--include=optional','--no-audit','--no-fund')
 run('npm','audit','--audit-level=high')
 # The native script audits and verifies lock structure. Recreate native lock even for unchanged Sharp pin.
 if snap:shutil.copy2(snap/'native-image-deps/package-lock.json',out/'native-image-deps/package-lock.json')
 else:(out/'native-image-deps/package-lock.json').unlink(missing_ok=True)
 run('bash','tools/prepare-native-image-deps.sh')
 print('Native lock entries:',lockcheck(out/'native-image-deps'))
 if snap:
  for rel in ('package.json','package-lock.json','native-image-deps/package.json','native-image-deps/package-lock.json'):
   if (out/rel).read_bytes()!=(snap/rel).read_bytes():raise ValueError('Verified snapshot changed: '+rel)
  preserve_snapshot_notices(out,snap)
 run('node','-e','const a=require("node:assert/strict"),c=require("jschardet");a.equal(typeof c.detect,"function");a.equal(typeof require("express"),"function");a.equal(typeof require("iconv-lite").decode,"function");a.equal(typeof require("@xmldom/xmldom").DOMParser,"function");a.equal(typeof require("playwright-chromium").chromium.launch,"function");a.equal(require("esbuild").version,require("./package.json").devDependencies.esbuild);console.log("DEPENDENCY_API_PASS")')
 run('node','tools/checks/server-text-encoding-autodetect-smoke.js')
 run('node','tools/checks/async-route-v610-smoke.js')
 if (out/'server/public-edition.json').exists():
  run('node','tools/checks/public-custom-providers-smoke.js')
  run('node','tools/checks/public-custom-providers-durable-smoke.js')
  run('node','tools/checks/public-custom-providers-collection-smoke.js')
  run('node','tools/checks/public-custom-providers-http-smoke.js')
 else:
  run('node','tools/checks/metadata-routes-access-smoke.js')
 run('npm','run','build:frontend')
 run('node','tools/frontend-build-proof.js')
 if (out/'tools/audit-third-party.py').exists():run(sys.executable,'tools/audit-third-party.py','--output','third-party')
 if a.docker:
  run('docker','buildx','build','--target','rust-artifacts','--output','type=local,dest=.','.')
  if (out/'tools/audit-third-party.py').exists():run(sys.executable,'tools/audit-third-party.py','--output','third-party')
  env['MUNLOOM_REGRESSION_REPORT']=str(out/'dependency-regression-report.json')
  run('npm','run','check:release-regression')
  env.pop('MUNLOOM_REGRESSION_REPORT',None)
  tag='munloom-dependency-qa:'+hashlib.sha256(str(out).encode()).hexdigest()[:16]
  # Use build args from the actual Dockerfile, not a guessed production tag.
  df=(out/'Dockerfile').read_text();arg=re.search(r'^ARG\s+(\w*(?:SHARP|NATIVE_IMAGE)\w*)=0\s*$',df,re.M)
  if not arg:raise ValueError('Native build argument not recognized; inspect Dockerfile manually')
  run('docker','build','--build-arg',arg[1]+'=1','-t',tag,'.')
  run('bash','tools/qualify-image-docker.sh',tag)
  marker.write_text('LOCAL REGRESSION + NATIVE IMAGE FIXTURES PASSED; real install/update, browser, license and publication review still required.\n')
 else:
  run('node','tools/checks/v1185-regression-runner.js','--source-only')
  marker.write_text('LOCAL SOURCE CHECKS PASSED; Rust, native image, real install/update, browser and license review still required.\n')
 print('STAGED ONLY:',out,'; see',marker)
if __name__=='__main__':main()
