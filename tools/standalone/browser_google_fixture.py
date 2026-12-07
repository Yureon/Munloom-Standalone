"""Isolated same-origin Google SDK fixture; never included in a release build."""
import hashlib
import json
import pathlib
import shutil

SDK_NAME = "google-fixture-sdk.js"
GOOGLE_FIXTURE_URL = 'https://accounts.google.com/gsi/client'
GOOGLE_FIXTURE_SCRIPT = """(() => {
  if(!location.pathname.endsWith('/google-oauth.html'))throw Error('Unexpected fixture document');
  window.google={accounts:{oauth2:{initTokenClient(c){
    if(c.client_id!=='123456-fixture.apps.googleusercontent.com'||c.scope!=='https://www.googleapis.com/auth/drive.file'||c.include_granted_scopes!==false)throw Error('Unexpected fixture OAuth configuration');
    return {requestAccessToken(){c.callback({access_token:'fixture-google-token',token_type:'Bearer',scope:c.scope,expires_in:'3600'});}};
  }}}};
  window.gapi={load(name,opts){if(name!=='picker')throw Error('Unexpected SDK module');opts.callback();}};
  let cb;
  window.google.picker={ViewId:{DOCS:'docs'},Feature:{MULTISELECT_ENABLED:'multi'},Action:{PICKED:'picked',CANCEL:'cancel'},DocsView:class {setIncludeFolders(v){if(!v)throw Error('No folder navigation');return this;}setSelectFolderEnabled(v){if(v)throw Error('Folder selection allowed');return this;}},PickerBuilder:class {addView(){return this;}enableFeature(){return this;}setMaxItems(v){if(v!==16)throw Error('Bad picker limit');return this;}setOAuthToken(v){if(v!=='fixture-google-token')throw Error('Bad picker token');return this;}setDeveloperKey(v){if(v!=='fixture-picker-key-1234567890')throw Error('Bad key');return this;}setAppId(v){if(v!=='123456')throw Error('Bad project');return this;}setOrigin(){return this;}setCallback(v){cb=v;return this;}build(){return {setVisible(v){if(v)cb({action:'picked',docs:[{id:'book'},{id:'book2'}]});},dispose(){}};}}};
  window.__munloomGoogleFixtureInstalled=true;
})();"""



# Registration must be persisted in schema 2's registered partition, not in
# the transient recent partition. Use the exact storage key for this base.
GOOGLE_REGISTERED_READY = """({base, keys})=>{
  const state=JSON.parse(localStorage.getItem('munloom-remote-profiles-v1:'+base)||'null');
  if(state?.schema!==2 || !Array.isArray(state.registered) || !Array.isArray(state.recent))return false;
  if(state.recent.some(r=>r?.registered===true) || state.registered.length!==keys.length)return false;
  const actual=new Set(state.registered.map(r=>r?.key));
  return actual.size===keys.length && keys.every(k=>actual.has(k)) &&
    state.registered.every(r=>r.registered===true && r.at===0 && state.profiles?.some(p=>p.id===r.profileId && p.provider==='google')) &&
    document.querySelector('.standalone-remote-library[open]')?.dataset.remoteBusy==='false';
}"""


def digest(data):
    return hashlib.sha256(data).hexdigest()


def prepare_google_fixture_site(source, target):
    """Copy a verified build to a separate, temporary OAuth test origin.

    Change only the SDK URL in the popup loader; keep the OAuth protocol,
    UI, CSP and worker implementation. Re-seal static hashes so the test
    also exercises real caching. Never modify the supplied release build.
    """
    source, target = pathlib.Path(source), pathlib.Path(target)
    manifest = json.loads((source / 'standalone-assets.json').read_text())
    files = manifest['files']
    base = manifest['base']
    if target.exists() or source.resolve() in target.resolve().parents:
        raise ValueError('Fixture target must be a new directory outside the build')
    for name, expected in files.items():
        path = pathlib.PurePosixPath(name)
        if path.is_absolute() or '..' in path.parts or digest((source / name).read_bytes()) != expected:
            raise ValueError('Original asset integrity mismatch: ' + name)
    if SDK_NAME in files or (source / SDK_NAME).exists():
        raise ValueError('Fixture SDK must not exist in the original build')
    loader = 'google-oauth-page.mjs'
    original = (source / loader).read_text(encoding='utf-8')
    if original.count('script.src=GOOGLE_GIS;') != 1:
        raise ValueError('Unexpected Google SDK loader')
    if ("export const GOOGLE_GIS='" + GOOGLE_FIXTURE_URL + "';") not in (source / 'google-oauth.mjs').read_text():
        raise ValueError('Unexpected production Google SDK URL')
    here = pathlib.Path(__file__).resolve().parent
    bootstrap_template = (here / 'bootstrap.js').read_text()
    worker_template = (here / 'worker.js').read_text()
    def revision_for(entries):
        return digest(json.dumps(entries, sort_keys=True, separators=(',', ':')).encode() + (here / 'worker.js').read_bytes())[:24]
    def worker(entries, revision):
        return worker_template.replace('__BASE_JSON__', json.dumps(base)).replace('__REVISION_JSON__', json.dumps(revision)).replace('__FILES_JSON__', json.dumps(entries))
    def bootstrap(paths):
        return bootstrap_template.replace('__BASE_JSON__', json.dumps(base)).replace('__FILES_JSON__', json.dumps(sorted(paths) + ['standalone-bootstrap.js', 'sw.js', 'standalone-assets.json']))
    paths = [p.relative_to(source).as_posix() for p in source.rglob('*') if p.is_file() and p.relative_to(source).as_posix() not in ('standalone-bootstrap.js', 'sw.js', 'standalone-assets.json')]
    if revision_for(files) != manifest['revision'] or worker(files, manifest['revision']) != (source / 'sw.js').read_text():
        raise ValueError('Original worker or revision mismatch')
    if bootstrap(paths) != (source / 'standalone-bootstrap.js').read_text():
        raise ValueError('Original bootstrap mismatch')
    shutil.copytree(source, target)
    (target / loader).write_text(original.replace('script.src=GOOGLE_GIS;', "script.src=new URL('./" + SDK_NAME + "',import.meta.url).href;"), encoding='utf-8')
    if 'oauth-config.mjs' in files:
        (target/'oauth-config.mjs').write_text("export function cloudClientId(kind){if(kind==='google')return '123456-fixture.apps.googleusercontent.com';throw Error('Unexpected fixture provider');}\nexport function googlePickerConfig(){return {apiKey:'fixture-picker-key-1234567890',projectNumber:'123456'};}\n")
    (target / SDK_NAME).write_text(GOOGLE_FIXTURE_SCRIPT, encoding='utf-8')
    fixture_bootstrap=bootstrap(paths + [SDK_NAME])
    if 'oauth-config.mjs' in files:
        fixture_bootstrap=fixture_bootstrap.replace('const nativeFetch = window.fetch.bind(window);',"""const realFetch = window.fetch.bind(window);
  const nativeFetch = (input, init) => {const u=new URL(input,location.href);if(u.origin!=='https://www.googleapis.com')return realFetch(input,init);if(new Headers(init?.headers).get('Authorization')!=='Bearer fixture-google-token')throw Error('Missing fixture authorization');if(u.pathname==='/drive/v3/about')return Promise.resolve(Response.json({user:{permissionId:'account-id'}}));if(u.searchParams.get('alt')==='media'&&[403,503].includes(window.__munloomFixtureMediaStatus))return Promise.resolve(new Response('',{status:window.__munloomFixtureMediaStatus}));if(['/drive/v3/files/book','/drive/v3/files/book2'].includes(u.pathname)){const id=u.pathname.split('/').at(-1);return Promise.resolve(u.searchParams.get('alt')==='media'?new Response('test'):Response.json({id,name:id==='book'?'Fixture.txt':'Second.txt',mimeType:'text/plain',size:'4',version:'1',parents:['root-id']}));}throw Error('Unexpected fixture Drive request');};""")
    (target / 'standalone-bootstrap.js').write_text(fixture_bootstrap, encoding='utf-8')
    updated = dict(files)
    for name in (loader, SDK_NAME, 'standalone-bootstrap.js'):
        updated[name] = digest((target / name).read_bytes())
    if 'oauth-config.mjs' in files:updated['oauth-config.mjs']=digest((target/'oauth-config.mjs').read_bytes())
    updated = dict(sorted(updated.items()))
    revision = revision_for(updated)
    (target / 'standalone-assets.json').write_text(json.dumps(dict(manifest, revision=revision, files=updated), indent=2), encoding='utf-8')
    (target / 'sw.js').write_text(worker(updated, revision), encoding='utf-8')
    return dict(manifest, revision=revision, files=updated)


def unexpected_requests(requests, *origins):
    """No external-network exception, including the original Google SDK URL.

    Each origin tuple is (base URL, allowed paths or None). The fixture
    origin is restricted to its generated file allowlist.
    """
    from urllib.parse import urlsplit
    unexpected = []
    for method, url in requests:
        if url.startswith(('blob:', 'data:')):
            continue
        if method not in ('GET', 'HEAD') or '/api/' in url:
            unexpected.append((method, url)); continue
        if not any(url.startswith(prefix) and (allowed is None or urlsplit(url).path[len(urlsplit(prefix).path):] in allowed) for prefix, allowed in origins):
            unexpected.append((method, url))
    return unexpected
