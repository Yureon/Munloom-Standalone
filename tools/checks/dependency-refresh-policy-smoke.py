#!/usr/bin/env python3
import importlib.util, pathlib, tempfile, json, hashlib, base64, os, subprocess, shutil
p=pathlib.Path(__file__).resolve().parents[1]/'stage-dependency-refresh.py'
s=importlib.util.spec_from_file_location('refresh',p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
def rejects(fn):
    try:fn()
    except (AssertionError,ValueError):return
    raise AssertionError('Unexpected acceptance')
assert m.choose('1.2.3','2.0.0')=='2.0.0'
for v in ['1.2.2','2.0.0-rc.1','latest','^2.0.0','02.0.0']:rejects(lambda:m.choose('1.2.3',v))
with tempfile.TemporaryDirectory() as d:
    r=pathlib.Path(d);manifest={'dependencies':{'sample':'2.0.0'}};entry={'version':'2.0.0','resolved':'https://registry.npmjs.org/sample/-/sample-2.0.0.tgz','integrity':'sha512-'+base64.b64encode(hashlib.sha512(b'abc').digest()).decode()};lock={'lockfileVersion':3,'packages':{'':manifest,'node_modules/sample':entry}}
    (r/'package.json').write_text(json.dumps(manifest))
    def check():
        (r/'package-lock.json').write_text(json.dumps(lock));return m.lockcheck(r)
    assert check()==1
    for k,v in [('version','1.0.0'),('resolved','https://example.invalid/pkg.tgz'),('integrity','bad'),('integrity','sha512-YWJjZA==')]:
        before=entry[k];entry[k]=v;rejects(check);entry[k]=before
print('DEPENDENCY_REFRESH_POLICY_PASS (synthetic versions and locks; no network)')

# Exercise the actual import-time journal initialization in a clean miniature tree.
with tempfile.TemporaryDirectory(prefix='refresh-isolation-test-') as d:
    r=pathlib.Path(d);source=p.parents[1];candidate=r/'candidate';candidate.mkdir()
    shutil.copytree(source/'server',candidate/'server')
    inherited=r/'do-not-touch';inherited.mkdir();(inherited/'sentinel').write_text('keep')
    env={**os.environ,'TXT_READER_DATA_DIR':str(inherited)}
    js="const fs=require('node:fs'),path=require('node:path'),p=require('./server/config/paths');require('./server/services/library-bulk-selection-token-service');if(!fs.existsSync(path.join(p.DATA_DIR,'bulk-journal','jobs')))throw Error('journal not created');console.log(p.DATA_DIR);"
    # Without isolation this import creates the build root's data directory.
    clean_env=dict(env);clean_env.pop('TXT_READER_DATA_DIR',None)
    subprocess.run(['node','-e',js],cwd=candidate,env=clean_env,check=True,stdout=subprocess.PIPE,text=True)
    assert (candidate/'data/bulk-journal/jobs').is_dir()
    # Only remove the synthetic fixture we just created, never a real source path.
    shutil.rmtree(candidate/'data')
    chosen=pathlib.Path(m.run_isolated(['node','-e',js],candidate,env,True).strip())
    assert not chosen.exists() and not (candidate/'data').exists() and list(inherited.iterdir())==[inherited/'sentinel']
    assert (inherited/'sentinel').read_text()=='keep'
    try:m.run_isolated(['node','-e',"require('fs').mkdirSync('data')"],candidate,env)
    except RuntimeError as e:assert 'Staging state unexpectedly exists' in str(e)
    else:raise AssertionError('Unisolated writes were accepted')
    assert (candidate/'data').is_dir() # unexpected state is retained
    try:m.run_isolated(['node','-e','process.exit(0)'],candidate,env)
    except RuntimeError:pass
    else:raise AssertionError('Existing data was accepted')
    shutil.rmtree(candidate/'data')
    try:m.run_isolated(['node','-e','process.exit(17)'],candidate,env)
    except subprocess.CalledProcessError as e:assert e.returncode==17
    else:raise AssertionError('Failure swallowed')
print('DEPENDENCY_STAGE_DATA_ISOLATION_PASS (real journal import, inherited path protected, failure retained)')

# Reproduce the private updater tree (umask 077), then exercise the actual
# qualification wrapper with a mock Docker launcher and real file permissions.
with tempfile.TemporaryDirectory(prefix='image-mount-permission-') as d:
    r=pathlib.Path(d);source=p.parents[1];r.chmod(0o700)
    tests=['v1192-comic-native-smoke','v1178-native-image-smoke','v1181-native-image-budget-smoke','v1181-native-image-large-smoke','v846-library-cover-thumbnail-rendition-smoke','v854-cover-thumbnail-resource-limits-smoke','v854-cover-cache-index-prune-smoke','v1061-lossless-transfer-smoke']
    inputs=['tools/checks/'+n+'.js' for n in tests]+['tools/test-fixtures/illustrated-zip.mjs','Dockerfile']
    for rel in inputs+['tools/qualify-image-docker.sh','package.json','public/version.json','native-image-deps/package.json']:
        dst=r/rel;dst.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(source/rel,dst);dst.chmod(0o600)
    for sub in ('tools','tools/checks','tools/test-fixtures'): (r/sub).chmod(0o700)
    events=r/'events.jsonl'
    (r/'tools/run-image-fixture.sh').write_text('exec python3 "$MOCK_IMAGE_LAUNCHER" "$@"\n')
    mock=r/'mock.py'
    mock.write_text('''import os,sys,pathlib,subprocess,json,stat
args=sys.argv[1:]; mounts={}
for i,a in enumerate(args):
 if a=='--mount':
  parts=dict(x.split('=',1) for x in args[i+1].split(',') if '=' in x);assert args[i+1].endswith(',readonly');mounts[parts['dst']]=pathlib.Path(parts['src'])
assert set(mounts)=={'/app/tools','/app/Dockerfile'} and '--read-only' in args and args[args.index('--network')+1]=='none'
tools=mounts['/app/tools'];f=mounts['/app/Dockerfile'];assert tools.parent==f.parent
expected=json.loads(os.environ['MOCK_INPUTS']);actual=sorted('tools/'+str(x.relative_to(tools)) for x in tools.rglob('*') if x.is_file())+['Dockerfile'];assert sorted(expected)==sorted(actual)
for name in expected:
 p=tools.parent/name;assert stat.S_IMODE(p.stat().st_mode)==0o444
 kwargs={'user':1000,'group':0,'extra_groups':[]} if os.geteuid()==0 else {}
 subprocess.run(['cat',str(p)],stdout=subprocess.DEVNULL,check=True,**kwargs)
with open(os.environ['MOCK_EVENTS'],'a') as out:out.write(json.dumps({'root':str(tools.parent),'test':args[-1]})+'\\n')
''')
    env={**os.environ,'MOCK_IMAGE_LAUNCHER':str(mock),'MOCK_EVENTS':str(events),'MOCK_INPUTS':json.dumps(inputs)}
    result=subprocess.run(['bash','tools/qualify-image-docker.sh','mock-image'],cwd=r,env=env,text=True,capture_output=True)
    assert result.returncode==0,(result.stdout,result.stderr)
    runs=[json.loads(x) for x in events.read_text().splitlines()];assert len(runs)==9 and [x['test'] for x in runs[1:]]==['tools/checks/'+n+'.js' for n in tests]
    assert not pathlib.Path(runs[0]['root']).exists(),'Temporary fixture leaked'
    assert (r/'tools').stat().st_mode & 0o777==0o700 and (r/inputs[0]).stat().st_mode & 0o777==0o600
    # Missing inputs are not silently replaced by Docker-created directories.
    (r/inputs[0]).unlink();events.unlink()
    result=subprocess.run(['bash','tools/qualify-image-docker.sh','mock-image'],cwd=r,env=env,text=True,capture_output=True)
    assert result.returncode!=0 and not events.exists() and 'Missing or nonregular image fixture' in result.stderr
print('IMAGE_FIXTURE_MOUNT_PERMISSIONS_PASS (mock Docker; real restricted source and readable copies)')

if (p.parents[1]/'tools/verified-npm-locks/snapshot.json').exists():
    snap=m.verified_snapshot(p.parents[1]);assert snap.is_dir()
    with tempfile.TemporaryDirectory() as tmp:
        t=pathlib.Path(tmp);shutil.copytree(snap,t/'tools/verified-npm-locks')
        (t/'tools/verified-npm-locks/package-lock.json').write_text('{}')
        rejects(lambda:m.verified_snapshot(t))
    print('VERIFIED_LOCK_SNAPSHOT_PASS (exact manifest/lock hashes, tamper rejection)')

# Exact upstream bytes (including CRLF) must survive source control.
# Exercise the real evidence verifier on a disposable copy, with an intentional
# text conversion and a restored original. Do not recompute accepted hashes.
if (p.parents[1]/'tools/verified-npm-locks/snapshot.json').exists() and os.environ.get('TXT_READER_TEST_NOTICE_BYTES')=='1':
    source=p.parents[1];snap=m.verified_snapshot(source)
    with tempfile.TemporaryDirectory(prefix='notice-bytes-test-') as d:
        copied=pathlib.Path(d)/'snapshot';shutil.copytree(snap,copied)
        assert m.verify_snapshot_notices(copied,copied)==128
        rows=m.load(copied/'notice-evidence/npm-notice-evidence.json')
        candidates=[(row,f) for row in rows for f in row['notice_files'] if b'\r\n' in (copied/'notice-evidence'/row['evidence_dir']/f['file']).read_bytes()]
        assert candidates,'Expected original CRLF evidence in this exact snapshot'
        row,f=candidates[0];target=copied/'notice-evidence'/row['evidence_dir']/f['file'];original=target.read_bytes()
        target.write_bytes(original.replace(b'\r\n',b'\n'))
        try:m.verify_snapshot_notices(copied,copied)
        except ValueError as e:assert target.name in str(e) and row['name'] in str(e) and 'expected=' in str(e) and 'actual=' in str(e)
        else:raise AssertionError('Line-ending conversion accepted')
        target.write_bytes(original);assert m.verify_snapshot_notices(copied,copied)==128
    print('VERIFIED_NOTICE_CRLF_FIXTURE_PASS (original bytes; altered bytes rejected)')
