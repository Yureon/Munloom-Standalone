#!/usr/bin/env bash
# REAL integration test: ONLY for a disposable Linux VM/runner with an empty Docker daemon.
# Never run against an existing production project. On success the qualified image remains locally.
set -Eeuo pipefail
umask 077
[[ ${MUNLOOM_DISPOSABLE_CI:-} == 1 && $(id -u) == 0 ]] || { echo 'Use an isolated CI runner and explicitly set MUNLOOM_DISPOSABLE_CI=1 as root.' >&2; exit 2; }
ROOT=$(cd -- "$(dirname -- "$0")/../.." && pwd -P)
[[ -z $(docker ps -aq) ]] || { echo 'Expected empty Docker container list.' >&2; exit 2; }
[[ -z ${NODE_OPTIONS:-} && -z ${NODE_PATH:-} ]] || { echo 'Unset NODE_OPTIONS/NODE_PATH.' >&2; exit 2; }
candidate=''; proof_out=''
if (($#)); then
 [[ $# == 4 && $1 == --candidate && $3 == --proof ]] || { echo 'Usage: ci-install-update.sh [--candidate CLEAN_CANDIDATE --proof NEW_JSON]' >&2; exit 2; }
 candidate=$(realpath -- "$2"); proof_out=$(realpath -m -- "$4")
 [[ -d $candidate && ! -e $proof_out && ! -L $proof_out ]] || { echo 'Invalid candidate or existing proof' >&2; exit 2; }
fi
bash "$ROOT/tools/check-update-host.sh"
work=$(mktemp -d /var/tmp/munloom-ci.XXXXXXXX); project="$work/munloom"; started=0
cleanup(){ rc=$?; trap - EXIT; set +e
 if ((rc)); then echo 'CI install/update failed. Private diagnostic files remain in runner temp storage.' >&2; fi
 if ((started)) && [[ -f $project/.env ]]; then (cd "$project" && docker compose down --timeout 60) >/dev/null 2>&1 || true; fi
 if ((rc==0)); then rm -rf -- "$work"; fi
 exit "$rc"
}
trap cleanup EXIT
python3 "$ROOT/tools/package-distributions.py" --output "$work/releases"
label=$(node -p 'require(process.argv[1]+"/public/version.json").releaseLabel' "$ROOT")
unzip -q "$work/releases/munloom_${label}_deploy.zip" -d "$work"
mkdir -m 755 "$work/library"; chmod 755 "$work"
printf 'TXT Reader integration fixture\nEP.1: Start\nA synthetic novel for automated testing.\n' > "$work/library/ci-fixture.txt"
chmod 644 "$work/library/ci-fixture.txt"
cd "$project"
started=1
bash install.sh --yes --lang en --plain --library "$work/library" --port 3000 --bind 127.0.0.1 --origin http://127.0.0.1:3000 --mount-mode ro
[[ ! -e .install-pending ]] || { echo 'Installer did not finalize.' >&2; exit 1; }
# Use generated credentials without printing them or placing them on the command line.
cat > "$work/probe.py" <<'PY'
import json, pathlib, urllib.request, urllib.error, http.cookiejar, time, sys, secrets, os, importlib.util
base='http://127.0.0.1:3000'; root=pathlib.Path.cwd()
values={}
for line in (root/'.env').read_text().splitlines():
    if line.startswith(('LOGINID=','LOGINPW=')):
        k,v=line.split('=',1); values[k]=v
jar=http.cookiejar.CookieJar(); op=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar),urllib.request.ProxyHandler({}))
def request(path, body=None, csrf=None, method=None, extra=None, expected=200):
    headers={'Origin':base,'Content-Type':'application/json','Accept-Language':'ko'}
    if csrf: headers['X-CSRF-Token']=csrf
    headers.update(extra or {})
    req=urllib.request.Request(base+path, data=None if body is None else json.dumps(body).encode(), headers=headers, method=method)
    try:
        response=op.open(req,timeout=20)
    except urllib.error.HTTPError as e: response=e
    with response as r:
        assert r.code in (expected if isinstance(expected,tuple) else (expected,)), f'HTTP policy check: expected {expected}, got {r.code}'
        return json.load(r)
health=request('/healthz'); assert health['ok'] and health['packageBuild']==json.loads((root/'public/version.json').read_text())['buildId']
request('/api/novels?offset=0&limit=10',expected=401)
initial_language=request('/api/public/site-language-default')['language']
assert initial_language in ('ko','en','site:ja'),initial_language
request('/api/admin/site-language-default',{'language':'ko'},method='PUT',expected=401)
request('/api/login',{'id':values['LOGINID'],'pw':values['LOGINPW']},extra={'Origin':'https://untrusted.invalid'},expected=403)
assert not list(jar),'Cross-origin login set a session'
login=request('/api/login',{'id':values['LOGINID'],'pw':values['LOGINPW']})
assert login['success'] and login['sessionKind']=='owner' and any(c.name=='session_token' for c in jar),'Owner session missing'
marker=pathlib.Path(sys.argv[1]); credential=marker.with_suffix('.password')
if not marker.exists():
    seed='en' if '# TXT Reader template language: en' in (root/'.env').read_text() else 'ko'
    assert initial_language==seed,(initial_language,seed)
    request('/api/admin/site-language-default',{'language':'site:ja'},csrf=login['csrfToken'],method='PUT')
else: assert initial_language=='site:ja'
anonymous=urllib.request.build_opener(urllib.request.ProxyHandler({}))
with anonymous.open(base+'/api/public/site-language-default?dictionary=1',timeout=20) as response:
    public_language=json.load(response)
    assert 'no-store' in response.headers.get('Cache-Control','')
assert public_language['language']=='site:ja' and public_language['pack']['id']=='ja' and public_language['pack']['map']['입장하기']
assert set(public_language)=={'ok','language','pack'} and set(public_language['pack'])=={'id','name','enabled','map','updatedAt'}
request('/api/admin/site-language-default',{'language':'site:missing-fixture'},csrf=login['csrfToken'],method='PUT',expected=400)
print('HTTP_SERVER_DEFAULT_LANGUAGE_OK')
public=(root/'server/public-edition.json').is_file()
providers=request('/api/metadata/providers')['providers']
if public:
    if not marker.exists():
        assert providers==[], 'Public baseline ships presets'
        definition={'id':'ci-fixture','name':'CI synthetic provider','searchUrlTemplate':'https://books.example.com/search?q={query}','detailUrlTemplate':'https://books.example.com/book/{id}','selectors':{'searchResult':'a.result','searchTitle':'.title','searchLink':':scope','detailTitle':'h1'},'enabled':False}
        saved=request('/api/metadata/providers/custom',definition,csrf=login['csrfToken'],expected=201)
        assert saved['ok'] and saved['provider']['id']=='custom-ci-fixture'
    else:
        assert [p['id'] for p in providers]==['custom-ci-fixture'], 'Custom provider lost or built-in presets introduced during update'
    print('HTTP_PUBLIC_CUSTOM_PROVIDER_PERSISTENCE_OK')
else:
    preset_ids=sorted(p['id'] for p in providers if str(p['id']).startswith('builtin-'))
    assert preset_ids, 'Private provider presets missing'
    preset_marker=marker.with_suffix('.presets.json')
    if marker.exists(): assert json.loads(preset_marker.read_text())==preset_ids, 'Private preset inventory changed'
    else: preset_marker.write_text(json.dumps(preset_ids))
    print('HTTP_PRIVATE_PRESETS_PRESERVED')
if not marker.exists():
    pw=secrets.token_hex(24); credential.write_text(pw)
    created=request('/api/admin/users',{'username':'ci-reader','password':pw,'libraryAccess':{'mode':'all'}},csrf=login['csrfToken'],expected=201)
    assert created['ok'] and created['user']['id']=='ci-reader'
    denied_pw=secrets.token_hex(24); credential.with_suffix('.denied').write_text(denied_pw)
    denied=request('/api/admin/users',{'username':'ci-denied','password':denied_pw,'libraryAccess':{'mode':'none'}},csrf=login['csrfToken'],expected=201)
    assert denied['ok'] and denied['user']['id']=='ci-denied'
else: pw=credential.read_text()
owner_csrf=login['csrfToken']
jar.clear()
reader=request('/api/login',{'id':'ci-reader','pw':pw})
assert reader['success'] and reader['sessionKind']=='user' and reader['userId']=='ci-reader'
request('/api/admin/users',expected=403)
request('/api/admin/site-language-default',{'language':'ko'},csrf=reader['csrfToken'],method='PUT',expected=403)
assert request('/api/public/site-language-default')['language']=='site:ja'
request('/api/admin/users/ci-reader/state/export',expected=403)
request('/api/novels?offset=0&limit=10',extra={'X-Txt-Reader-Session':'wrong-account'},expected=409)
for _ in range(30):
    result=request('/api/novels?offset=0&limit=10')
    if result.get('items'): break
    time.sleep(2)
else: raise RuntimeError('Fixture novel not indexed')
assert result['total']==1 and len(result['items'])==1
novel_id=result['items'][0]['id']
from urllib.parse import quote
content=request('/api/novels/'+quote(novel_id,safe='')+'/content?chunk=1')
assert 'A synthetic novel for automated testing' in content['content'],'Fixture content missing'
progress_path='/api/user-state/progress/'+quote(novel_id,safe='')
request(progress_path,{},method='PATCH',expected=403)
request(progress_path,{},csrf=owner_csrf,method='PATCH',expected=403)
request(progress_path,{},csrf=reader['csrfToken'],method='PATCH',extra={'Sec-Fetch-Site':'cross-site'},expected=403)
if not marker.exists():
    now=int(time.time()*1000); snapshot={'novelId':novel_id,'episodeId':None,'chunk':1,'totalChunks':content['totalChunks'],'ratio':0.5,'documentRatio':0.5,'fileCharIndex':10,'ts':now,'sourceDeviceId':'ci_reader_001','sourceDeviceName':'CI'}
    current=request(progress_path)
    saved=request(progress_path,{'snapshot':snapshot,'syncVersion':current['sharedVersion']+1,'updatedAt':now},csrf=reader['csrfToken'],method='PATCH')
    assert saved['success'] and not saved.get('skipped') and saved['progressSnapshot']['fileCharIndex']==10
progress=request(progress_path)['shared']['progress']['byNovel'][novel_id]
assert progress['fileCharIndex']==10,'Reading position was not preserved'
identity={'id':novel_id,'owner':values['LOGINID'],'reader':reader['userId'],'fileCharIndex':progress['fileCharIndex']}
if marker.exists(): assert json.loads(marker.read_text())==identity,'Identity changed during update'
else: marker.write_text(json.dumps(identity))
print('HTTP_OWNER_CATALOG_CONTENT_OK')
# A second real account has no library access and must not see another reader's progress.
reader_cookies=list(jar);jar.clear()
restricted=request('/api/login',{'id':'ci-denied','pw':credential.with_suffix('.denied').read_text()})
assert restricted['success'] and restricted['userId']=='ci-denied'
assert request('/api/novels?offset=0&limit=10')['total']==0
# Access denial may intentionally mask the work as not found; never accept content.
request('/api/novels/'+quote(novel_id,safe='')+'/content?chunk=1',expected=(403,404))
restricted_progress=request(progress_path)['shared']['progress']
assert novel_id not in restricted_progress.get('byNovel',{}),'Cross-account reading state exposed'
request('/api/admin/users/ci-reader/state/export',expected=403)
jar.clear()
for c in reader_cookies: jar.set_cookie(c)
assert request(progress_path)['shared']['progress']['byNovel'][novel_id]['fileCharIndex']==10
print('HTTP_AUTHORIZATION_NEGATIVE_CHECKS_PASS')
# Only after the second probe: test the exact newly deployed runtime. No production credentials.
if os.environ.get('TXT_READER_SERVICE_OBSERVE')=='1':
    spec=importlib.util.spec_from_file_location('observe_service',sys.argv[2]); mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
    cookie='; '.join(c.name+'='+c.value for c in jar)
    paths={'health':'/healthz','catalog':'/api/novels?offset=0&limit=10','content':'/api/novels/'+quote(novel_id,safe='')+'/content?chunk=1','progress':progress_path}
    def verify(label,data):
        if label=='health': assert data['ok'] and data['instanceId']==health['instanceId']
        if label=='catalog': assert data['total']==1 and data['items'][0]['id']==novel_id
        if label=='content': assert 'A synthetic novel for automated testing' in data['content']
        if label=='progress': assert data['shared']['progress']['byNovel'][novel_id]['fileCharIndex']==10
    report=mod.observe(base,cookie,paths,verify,seconds=int(os.environ.get('TXT_READER_SOAK_SECONDS','30')),sample=mod.docker_sample)
    mod.write_report(report,os.environ.get('TXT_READER_SOAK_REPORT'))
    assert report['pass'],'service observation failed'

PY
TXT_READER_SERVICE_OBSERVE=0 python3 "$work/probe.py" "$work/identity.json" "$ROOT/tools/checks/v1222-service-observation.py"
printf 'preserve this synthetic data\n' > data/.ci-sentinel
cp .env "$work/original.env"
# Test the real updater against the deployment ZIP (not the full development checkout).
# Optional dependency candidate is overlaid only inside this synthetic fixture.
if [[ -n $candidate ]]; then
 python3 "$ROOT/tools/qa-dependency-refresh.py" "$candidate" --overlay "$project" > "$work/candidate-proof.json"
fi
engine_args=(); [[ -z $candidate ]] || engine_args+=(--sharp)
if [[ -n $candidate ]]; then
 MUNLOOM_ROOT="$project" MUNLOOM_BACKUP_DIR="$work/backups" bash tools/update.sh --deploy --regression --plain "${engine_args[@]}"
else
 # Exercise real qualification -> resume without doubling the expensive build.
 original_container=$(docker inspect -f '{{.Id}}' munloom)
 MUNLOOM_ROOT="$project" MUNLOOM_BACKUP_DIR="$work/backups" bash update.sh --build-only --regression --plain
 [[ $(docker inspect -f '{{.Id}}' munloom) == "$original_container" ]]
 [[ $(docker inspect -f '{{.State.Running}}' munloom) == true ]]
 records=("$work/backups"/*/qualified.json)
 [[ ${#records[@]} == 1 && -f ${records[0]} ]]
 saved_id=$(basename "$(dirname "${records[0]}")")
 MUNLOOM_ROOT="$project" MUNLOOM_BACKUP_DIR="$work/backups" bash update.sh --resume="$saved_id" --plain
 [[ $(docker inspect -f '{{.Id}}' munloom) != "$original_container" ]]
 echo REAL_QUALIFIED_RESUME_PASS
fi
[[ $(cat data/.ci-sentinel) == 'preserve this synthetic data' ]]
cmp <(grep -E '^(LOGINID|LOGINPW|SESSION_STORE_SECRET)=' "$work/original.env") <(grep -E '^(LOGINID|LOGINPW|SESSION_STORE_SECRET)=' .env) >/dev/null
TXT_READER_SERVICE_OBSERVE=1 python3 "$work/probe.py" "$work/identity.json" "$ROOT/tools/checks/v1222-service-observation.py"
# Ensure qualified deployment ID is what the caller will publish.
id=$(docker inspect -f '{{.Image}}' munloom)
[[ $id =~ ^sha256:[a-f0-9]{64}$ ]]
if [[ -n $candidate ]]; then
 # Compare actual deployed locks AND installed package versions against the staged candidate.
 read -r root_lock native_lock < <(python3 -c 'import json,sys; p=json.load(open(sys.argv[1])); print(p["candidate_lock_sha256"],p["candidate_native_lock_sha256"])' "$work/candidate-proof.json")
 bash "$ROOT/tools/run-image-fixture.sh" --rm --network none --read-only --mount "type=bind,src=$ROOT/tools/checks/dependency-runtime-identity.js,dst=/qa-identity.js,readonly" --entrypoint node "$id" /qa-identity.js /app "$root_lock" /opt/munloom-image "$native_lock"
 # The pending candidate may not acquire the publishable CI tag.
 python3 - "$work/candidate-proof.json" "$proof_out" "$id" <<'PYPROOF'
import json,pathlib,sys
p=pathlib.Path(sys.argv[2]);data={'status':'REAL_BASELINE_TO_CANDIDATE_PASS','candidate':json.loads(pathlib.Path(sys.argv[1]).read_text()),'image_id':sys.argv[3]}
with p.open('x') as f: json.dump(data,f,indent=2);f.write('\n')
p.chmod(0o644)
PYPROOF
else
 docker tag "$id" munloom-ci-qualified:local
fi
printf 'REAL_INSTALL_UPDATE_PASS image=%s\n' "$id"
