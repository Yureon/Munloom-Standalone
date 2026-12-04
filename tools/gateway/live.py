#!/usr/bin/env python3
"""Disposable real-backend CI qualification. Creates only temporary test data and containers."""
import argparse, base64, hashlib, json, os, secrets, shutil, ssl, subprocess, tempfile, time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import build_opener, HTTPSHandler, ProxyHandler, Request
from probe import FIXTURE_NAME, FIXTURE_BYTES, NoRedirect, probe
from start import read_env, validate, ensure_snapshot_dir
import configparser

HERE=Path(__file__).resolve().parent
ORIGIN='https://munloom-fixture.invalid'
UPSTREAM_PASSWORD='fixture-upstream-only'
RANGE_CHECKS={'Range GET preflight','Range GET wrong origin excluded','Range exact 206 revision and bytes','Stale range rejected','Out-of-bounds range rejected'}

def run(*args, **kwargs):
    return subprocess.run(args, check=True, text=True, **kwargs)

def validate_compose_tmpfs(service):
    # Compose's normalized JSON must retain a single absolute mount with all flags.
    mounts=service.get('tmpfs')
    if not isinstance(mounts,list) or len(mounts)!=1 or not isinstance(mounts[0],str):
        raise ValueError('Gateway requires exactly one /tmp tmpfs mount')
    target,sep,options=mounts[0].partition(':')
    if target!='/tmp' or not sep or sorted(options.split(','))!=sorted(['rw','noexec','nosuid','nodev','size=32m']):
        raise ValueError('Gateway tmpfs security options mismatch')

def validate_edge_boundary(services):
    gateway,edge=services['gateway'],services['edge']
    command=gateway['command']
    if gateway.get('ports') or gateway.get('network_mode')=='host' or '--read-only' not in command or any(x.startswith('--allow-origin') for x in command):
        raise ValueError('rclone must remain private, authenticated and read-only')
    ports=edge.get('ports',[])
    if len(ports)!=1 or ports[0].get('host_ip')!='127.0.0.1' or int(ports[0].get('target',0))!=8080:
        raise ValueError('Only the policy edge may publish its loopback port')

def validate_snapshot_boundary(services, directory):
    edge=services['edge'];gateway=services['gateway']
    mounts=[m for m in edge.get('volumes',[]) if m.get('target')=='/snapshots']
    if len(mounts)!=1 or mounts[0].get('type')!='bind' or Path(mounts[0].get('source','')).resolve()!=directory.resolve() or mounts[0].get('read_only') or mounts[0].get('bind',{}).get('create_host_path',False) is not False or not edge.get('read_only') or any(m.get('target')=='/snapshots' or m.get('source')==str(directory) for m in gateway.get('volumes',[])) or str(edge.get('environment',{}).get('EDGE_SNAPSHOTS'))!='1':
        raise ValueError('Snapshot mount boundary mismatch')


def create_fixture_htpasswd(path,password):
    # File mode avoids the extra empty stdout line emitted by htpasswd -n.
    # The private fixture directory and stdin keep credentials out of argv/logs.
    run('htpasswd','-iBc','-C','10',str(path),'reader',input=password+'\n',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    path.chmod(0o600)

def qualify_snapshot(request, url, auth, other_auth, fixture, file):
    endpoint=url+'.munloom-snapshot/v1/leases'
    file_url=url+quote(FIXTURE_NAME,safe='')
    status,headers,_=request('HEAD',file_url,auth)
    tag=headers.get('etag','')
    data=json.dumps({'path':FIXTURE_NAME,'size':len(FIXTURE_BYTES),'etag':tag}).encode()
    create_headers={**auth,'Content-Type':'application/json'}
    results={}
    status,headers,_=request('OPTIONS',endpoint,{'Origin':ORIGIN,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization, content-type'})
    results['snapshot create preflight']=status==204 and headers.get('access-control-allow-methods')=='POST' and headers.get('access-control-allow-origin')==ORIGIN
    results['snapshot anonymous create rejected']=request('POST',endpoint,{'Origin':ORIGIN,'Content-Type':'application/json'},data)[0]==401
    results['snapshot wrong credentials rejected']=request('POST',endpoint,{**create_headers,'Authorization':'Basic '+base64.b64encode(b'reader:invalid').decode()},data)[0]==401
    status,headers,body=request('POST',endpoint,create_headers,data)
    results['snapshot created']=status==201
    if status!=201: return results
    lease=json.loads(body);target=endpoint+'/'+lease['id'];etag=lease['etag'];expected='"sha256-'+hashlib.sha256(FIXTURE_BYTES).hexdigest()+'"'
    results['snapshot content identity']=etag==expected and lease['size']==len(FIXTURE_BYTES) and 'no-store' in headers.get('cache-control','')
    results['snapshot renewal advertised']=lease.get('renewable') is True
    status_url=url+'.munloom-snapshot/v1/status'
    range_headers={**auth,'Range':'bytes=0-3','If-Match':etag}
    try:
        status,headers,body=request('GET',status_url,auth)
        results['snapshot own status']=status==200 and json.loads(body).get('active')==1 and json.loads(body).get('bytes')==len(FIXTURE_BYTES) and 'no-store' in headers.get('cache-control','')
        status,_,body=request('GET',status_url,other_auth)
        results['snapshot status isolation']=status==200 and json.loads(body).get('active')==0 and json.loads(body).get('bytes')==0
        results['snapshot anonymous status rejected']=request('GET',status_url,{'Origin':ORIGIN})[0]==401
        results['snapshot other user rejected']=request('GET',target,{**range_headers,**other_auth})[0]==404 and request('DELETE',target,other_auth)[0]==404
        results['snapshot stale ETag rejected']=request('GET',target,{**range_headers,'If-Match':tag})[0]==412
        results['snapshot wrong origin rejected']=request('GET',target,{**range_headers,'Origin':'https://wrong-origin.invalid'})[0]==403
        results['snapshot ordinary PUT rejected']=request('PUT',target,auth,b'no')[0]==405
        st=file.stat();replacement=b'X'+FIXTURE_BYTES[1:]
        try:
            file.write_bytes(replacement);os.utime(file,ns=(st.st_atime_ns,st.st_mtime_ns))
            status,headers,body=request('GET',target,range_headers)
            results['snapshot expiry header']=status==206 and bool(headers.get('x-munloom-snapshot-expires')) and 'x-munloom-snapshot-expires' in headers.get('access-control-expose-headers','').lower()
            results['snapshot immutable range']=status==206 and body==FIXTURE_BYTES[:4] and headers.get('etag')==etag and headers.get('content-range')==f'bytes 0-3/{len(FIXTURE_BYTES)}' and 'no-store' in headers.get('cache-control','')
        finally:file.write_bytes(FIXTURE_BYTES);os.utime(file,ns=(st.st_atime_ns,st.st_mtime_ns))
    finally:
        results['snapshot explicit release']=request('DELETE',target,auth)[0]==204
    results['snapshot released lease rejected']=request('GET',target,range_headers)[0]==404
    results['snapshot no upstream file mutation']=file.read_bytes()==FIXTURE_BYTES and sorted(p.name for p in fixture.iterdir())==[FIXTURE_NAME]
    return results


def certs(directory):
    def openssl(*args):run('openssl',*args,cwd=directory,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    openssl('req','-x509','-newkey','rsa:2048','-nodes','-days','2','-subj','/CN=Munloom CI CA','-addext','basicConstraints=critical,CA:TRUE','-addext','keyUsage=critical,keyCertSign,cRLSign','-keyout','ca.key','-out','ca.pem')
    openssl('req','-newkey','rsa:2048','-nodes','-subj','/CN=localhost','-keyout','key.pem','-out','leaf.csr')
    (directory/'leaf.ext').write_text('basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:localhost,DNS:upstream,IP:127.0.0.1\n')
    openssl('x509','-req','-in','leaf.csr','-CA','ca.pem','-CAkey','ca.key','-CAcreateserial','-days','2','-out','cert.pem','-extfile','leaf.ext')
    for name in ('ca.key','leaf.csr','leaf.ext','ca.srl'):(directory/name).unlink(missing_ok=True)

def requester(cafile):
    opener=build_opener(ProxyHandler({}),NoRedirect(),HTTPSHandler(context=ssl.create_default_context(cafile=str(cafile))))
    def request(method,url,headers,body=None):
        try:response=opener.open(Request(url,headers=headers,data=body,method=method),timeout=12)
        except HTTPError as e:response=e
        with response:
            data=response.read(4*1024**2+1)
            if len(data)>4*1024**2:raise ValueError('Response exceeds fixture limit')
            return response.code,{k.lower():v for k,v in response.headers.items()},data
    return request

def qualify(mode,port,report):
    if os.getuid()==0:raise RuntimeError('Use a non-root Docker-capable account')
    project='munloom-ci-'+secrets.token_hex(5)
    result={'backend':mode,'core':{},'diagnostics':{},'rangeEnabled':False,'completed':False,'corePassed':False}
    with tempfile.TemporaryDirectory(prefix=project+'-') as tmp:
        root=Path(tmp);fixture=root/'data'/'novels';fixture.mkdir(parents=True);(root/'data').chmod(0o755);fixture.chmod(0o755)
        file=fixture/FIXTURE_NAME;file.write_bytes(FIXTURE_BYTES);file.chmod(0o644)
        # A sibling file must not appear in the published restricted root.
        (root/'data'/'outside.txt').write_text('outside')
        secret=root/'secrets';secret.mkdir(mode=0o700);certs(secret)
        # Only the upstream CI service receives the leaf key/cert, not gateway credentials.
        tls=root/'tls';tls.mkdir(mode=0o700)
        for name in ('cert.pem','key.pem'):shutil.copy2(secret/name,tls/name)
        image='rclone/rclone:1.75.2';password=secrets.token_urlsafe(24)
        env={k:v for k,v in os.environ.items() if not k.startswith(('COMPOSE_','RCLONE_','GATEWAY_','MUNLOOM_ORIGIN','ALLOW_PLAIN_FTP'))}
        run('docker','pull',image,env=env)
        obscure=run('docker','run','--rm',image,'obscure',UPSTREAM_PASSWORD,capture_output=True,env=env).stdout.strip()
        kind='smb' if mode=='smb' else 'ftp'
        config=f'[library]\ntype = {kind}\nhost = upstream\nuser = fixture\npass = {obscure}\n'
        if kind=='ftp':config+=f'port = 2121\nexplicit_tls = {str(mode=="ftps").lower()}\n'
        (secret/'rclone.conf').write_text(config);(secret/'rclone.conf').chmod(0o600)
        create_fixture_htpasswd(secret/'htpasswd',password)
        other_password=secrets.token_urlsafe(24)
        run('htpasswd','-iB','-C','10',str(secret/'htpasswd'),'other',input=other_password+'\n',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        remote='library:books/novels' if mode=='smb' else 'library:novels'
        values={'GATEWAY_UID':str(os.getuid()),'GATEWAY_GID':str(os.getgid()),'GATEWAY_PORT':str(port),'GATEWAY_REMOTE':remote,'MUNLOOM_ORIGIN':ORIGIN,'ALLOW_PLAIN_FTP':str(int(mode=='ftp')),'GATEWAY_SNAPSHOTS':'1','GATEWAY_SNAPSHOT_FILE_MIB':'1','GATEWAY_SNAPSHOT_TOTAL_MIB':'2','GATEWAY_SNAPSHOT_COUNT':'2','GATEWAY_SNAPSHOT_TTL_SECONDS':'60'}
        (root/'.env').write_text(''.join(f'{k}={v}\n' for k,v in values.items()));(root/'.env').chmod(0o600)
        cfg=configparser.ConfigParser(interpolation=None);cfg.read_string(config);validate(read_env(root/'.env'),cfg,(secret/'htpasswd').read_text())
        shutil.copy2(HERE/'compose.yaml',root/'compose.yaml')
        shutil.copy2(HERE/'compose.snapshot.yaml',root/'compose.snapshot.yaml')
        ensure_snapshot_dir(root/'snapshots',os.getuid(),create=True)
        shutil.copytree(HERE/'edge',root/'edge')
        base=['docker','compose','--env-file',str(root/'.env'),'-p',project,'-f',str(root/'compose.yaml'),'-f',str(root/'compose.snapshot.yaml')]
        services=json.loads(run(*base,'config','--format','json',capture_output=True,env=env).stdout)['services']
        service=services['gateway']
        validate_compose_tmpfs(service)
        validate_edge_boundary(services)
        validate_snapshot_boundary(services,root/'snapshots')
        command=service['command']
        # Test the production service definition, adding a private upstream CA; edge terminates fixture TLS.
        command+=['--ca-cert=/config/rclone/ca.pem']
        override={'services':{'gateway':{'command':command,'depends_on':['upstream']},'edge':{'environment':{'EDGE_TLS_CERT':'/tls/cert.pem','EDGE_TLS_KEY':'/tls/key.pem'},'volumes':[f'{tls}:/tls:ro']},'upstream':{'build':{'context':str(HERE/'fixtures')},'command':[mode],'volumes':[f'{root}/data:/fixtures:ro',f'{tls}:/tls:ro']}}}
        (root/'fixture.json').write_text(json.dumps(override));compose=base+['-f',str(root/'fixture.json')]
        url=f'https://localhost:{port}/';file_url=url+quote(FIXTURE_NAME,safe='');request=requester(secret/'ca.pem')
        auth={'Authorization':'Basic '+base64.b64encode(f'reader:{password}'.encode()).decode(),'Origin':ORIGIN,'Accept-Encoding':'identity'}
        try:
            run(*compose,'up','-d','--build',env=env)
            for attempt in range(25):
                try:
                    if request('GET',file_url,auth)[0]==200:break
                except (OSError,URLError):pass
                time.sleep(2)
            else:raise RuntimeError('Gateway fixture did not become ready')
            def traced_request(method,target,headers,body=None):
                status,response,data=request(method,target,headers,body)
                if method=='OPTIONS' and 'Access-Control-Request-Method' in headers and headers.get('Origin')==ORIGIN:
                    result.setdefault('preflightHttp',[]).append({'method':headers['Access-Control-Request-Method'],'requestedHeaders':headers.get('Access-Control-Request-Headers',''),'status':status,'allowHeaders':response.get('access-control-allow-headers',''),'allowMethods':response.get('access-control-allow-methods','')})
                return status,response,data
            checks=probe(url,ORIGIN,'reader',password,traced_request)
            result['core'].update({k:v for k,v in checks.items() if k not in RANGE_CHECKS})
            # An early PROPFIND failure must not turn into a partial pass.
            result['core']['full protocol checks completed']=len(checks)==21
            result['diagnostics'].update({k:checks.get(k,False) for k in RANGE_CHECKS})
            status,_,_=request('GET',url+'outside.txt',auth);result['core']['sibling not exposed']=status==404
            for method,target,data in [('PUT',url+'mutation.txt',b'no'),('DELETE',file_url,None),('MKCOL',url+'new-folder',None),('COPY',file_url,None),('MOVE',file_url,None),('PROPPATCH',file_url,None),('LOCK',file_url,None),('UNLOCK',file_url,None),('POST',file_url,b'no'),('PATCH',file_url,b'no')]:
                status,_,_=request(method,target,auth,data);result['core'][method+' rejected']=status==405
                result.setdefault('httpStatus',{})[method]=status
            for method in ('PUT','DELETE','PROPPATCH'):
                status,headers,_=request('OPTIONS',url,{'Origin':ORIGIN,'Access-Control-Request-Method':method,'Access-Control-Request-Headers':'authorization'})
                result['core'][method+' preflight rejected']=status==403 and 'access-control-allow-methods' not in headers
            status,headers,_=request('GET',file_url,{**auth,'Origin':'https://wrong-origin.invalid'})
            result['core']['wrong origin GET rejected']=status==403 and 'access-control-allow-origin' not in headers
            result['core']['fixture unchanged after mutation attempts']=file.is_file() and file.read_bytes()==FIXTURE_BYTES and sorted(p.name for p in fixture.iterdir())==[FIXTURE_NAME]
            if result['core']['fixture unchanged after mutation attempts']:
                before=request('HEAD',file_url,auth)[1].get('etag');st=file.stat();replacement=b'X'+FIXTURE_BYTES[1:]
                original_status,_,original_bytes=request('GET',file_url,auth)
                try:
                    file.write_bytes(replacement);os.utime(file,ns=(st.st_atime_ns,st.st_mtime_ns))
                    status,headers,data=request('GET',file_url,auth)
                    result['diagnostics']['same-size same-mtime replacement visible']=status==200 and data==replacement
                    result['diagnostics']['full-read SHA-256 distinguishes same-size same-mtime replacement']=(original_status==200 and original_bytes==FIXTURE_BYTES and status==200 and data==replacement and hashlib.sha256(original_bytes).digest()!=hashlib.sha256(data).digest())
                    result['diagnostics']['same-size same-mtime ETag changed']=bool(before and headers.get('etag') and before!=headers['etag'])
                    result['diagnostics']['old If-Match rejected after replacement']=bool(before and request('GET',file_url,{**auth,'If-Match':before})[0]==412)
                finally:file.write_bytes(FIXTURE_BYTES);os.utime(file,ns=(st.st_atime_ns,st.st_mtime_ns))
            other_auth={**auth,'Authorization':'Basic '+base64.b64encode(f'other:{other_password}'.encode()).decode()}
            result['core'].update(qualify_snapshot(request,url,auth,other_auth,fixture,file))
            # Recovery is a diagnostic: real upstream timing is not equivalent to a browser timeout.
            run(*compose,'stop','upstream',env=env)
            try:
                try:result['diagnostics']['upstream stop rejects fresh full GET']=request('GET',file_url,auth)[0]!=200
                except (OSError,URLError):result['diagnostics']['upstream stop rejects fresh full GET']=True
            finally:run(*compose,'start','upstream',env=env)
            result['diagnostics']['recovered after upstream restart']=False
            for _ in range(10):
                try:
                    status,_,data=request('GET',file_url,auth)
                    if status==200 and data==FIXTURE_BYTES:result['diagnostics']['recovered after upstream restart']=True;break
                except (OSError,URLError):pass
                time.sleep(2)
            if not result['diagnostics']['recovered after upstream restart']:
                # Distinguish a stale rclone connection from a failed upstream fixture.
                run(*compose,'restart','gateway',env=env)
                result['diagnostics']['recovered after gateway restart']=False
                for _ in range(10):
                    try:
                        status,_,data=request('GET',file_url,auth)
                        if status==200 and data==FIXTURE_BYTES:result['diagnostics']['recovered after gateway restart']=True;break
                    except (OSError,URLError):pass
                    time.sleep(2)
            result['completed']=True
            result['corePassed']=bool(result['core']) and all(result['core'].values())
        except Exception as error:
            result['error']=type(error).__name__
            raise
        finally:
            try:run(*compose,'down','--volumes','--remove-orphans',env=env)
            except Exception as error:
                result['cleanupError']=type(error).__name__;result['corePassed']=False
                raise
            finally:report.write_text(json.dumps(result,indent=2,sort_keys=True)+'\n')
    return result['corePassed']

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('backend',choices=['smb','ftp','ftps']);p.add_argument('--port',type=int,default=18081);p.add_argument('--report',type=Path,required=True);a=p.parse_args()
    if not 1024<=a.port<=65535:p.error('Invalid port')
    report=a.report.resolve()
    # Preserve an explicit failed result even for setup or startup failures.
    try:return 0 if qualify(a.backend,a.port,report) else 1
    except Exception as error:
        if not report.exists():report.write_text(json.dumps({'backend':a.backend,'core':{},'rangeEnabled':False,'completed':False,'corePassed':False,'error':type(error).__name__},indent=2)+'\n')
        raise
if __name__=='__main__':raise SystemExit(main())
