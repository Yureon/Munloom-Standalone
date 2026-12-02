#!/usr/bin/env python3
"""Explicit migration of the standard single-service bind-mount installation.
No live operation unless --apply. Never delete the legacy source or its data.
"""
import argparse, fcntl, hashlib, json, os, pathlib, shutil, signal, subprocess, sys, tempfile, time
P=pathlib.Path
ROOT=P(__file__).resolve().parents[1]
KEYS={'BIND_ADDRESS','DATA_DIR','RUST','INSTALL_SHARP','SHARP_MODULE','TEXT_ENCODING','TEXT_ENCODING_CANDIDATES'}
def need(ok,msg):
    if not ok: raise RuntimeError(msg)
def renamed(k):return 'MUNLOOM_'+k[11:] if k.startswith('TXT_READER_') and k[11:] in KEYS else k
# Explicit local daemon only. Do not inherit shell variables that override .env.
ENV={k:os.environ[k] for k in ('PATH','HOME','LANG','LC_ALL','TERM','HTTP_PROXY','HTTPS_PROXY','NO_PROXY','http_proxy','https_proxy','no_proxy') if k in os.environ}
ENV['DOCKER_HOST']='unix:///var/run/docker.sock'
def run(args,*,cwd=ROOT,timeout=60,capture=True,env=None,allow_missing=False):
    p=subprocess.run([str(x) for x in args],cwd=cwd,env=env or ENV,timeout=timeout,stdout=subprocess.PIPE if capture else None,stderr=subprocess.PIPE if capture else None,text=True)
    if p.returncode:
        if allow_missing and p.returncode==1 and ('No such object' in (p.stderr or '') or 'No such container' in (p.stderr or '')):return None
        # Do not disclose config interpolation or secrets from stderr.
        raise RuntimeError(f'{args[0]} {args[1] if len(args)>1 else ""} failed (exit {p.returncode})')
    return p.stdout if capture else ''
def inspect(name):
    result=run(['docker','container','inspect',name],allow_missing=True)
    return json.loads(result)[0] if result is not None else None
def config(root,envfile):
    spec=root/'docker-compose.yml'
    if envfile!=root/'.env':
        # --env-file controls interpolation, NOT the service env_file entry.
        # Preview with an explicit private path without writing the target .env.
        body=spec.read_text();needle='      - .env\n';need(body.count(needle)==1,'Nonstandard env_file in target Compose')
        spec=envfile.parent/'preview-compose.yml';spec.write_text(body.replace(needle,'      - '+json.dumps(str(envfile))+'\n',1))
    return json.loads(run(['docker','compose','--env-file',envfile,'--project-directory',root,'-f',spec,'config','--format','json'],cwd=root))
def compose(root,*args):return ['docker','compose','--env-file',root/'.env','--project-directory',root,'-f',root/'docker-compose.yml',*args]
def regular(p):return p.is_file() and not p.is_symlink()
def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def mapped_env(e):return {renamed(k):v for k,v in e.items()}
def mounts(v,root):
    result={}
    for m in v.get('volumes',[]):
        target=m.get('target');source=m.get('source');need(m.get('type')=='bind' and target in ('/app/data','/library','/trash') and target not in result and source,'Nonstandard bind mount; manual migration required')
        if target=='/app/data':need(P(source).resolve()==root/'data' and not m.get('read_only',False),'Unexpected data bind');source='DATA'
        else:need(P(source).is_absolute() and P(source).is_dir(),'Library/trash bind unavailable')
        result[target]=(source, bool(m.get('read_only',False)))
    need('/app/data' in result and '/library' in result,'Missing data/library bind')
    return result
def normalized_ports(v):
    return sorted((str(p.get('host_ip','0.0.0.0')),str(p.get('published')),str(p.get('target')),p.get('protocol','tcp')) for p in v.get('ports',[]))
def verify_configs(old,new,oldroot,newroot,container):
    need(set(old['services'])=={'txt_reader'} and set(new['services'])=={'munloom'},'Only standard single-service Compose migration supported')
    a,b=old['services']['txt_reader'],new['services']['munloom']
    need(a.get('container_name')=='txt_reader' and b.get('container_name')=='munloom' and new.get('name')=='munloom' and b.get('image')=='munloom:local','Unexpected project/service/image name')
    need(mounts(a,oldroot)==mounts(b,newroot),'Mount settings changed; manual review required')
    actual={m['Destination']:('DATA' if m['Destination']=='/app/data' and P(m['Source']).resolve()==oldroot/'data' else m['Source'],not m['RW']) for m in container.get('Mounts',[]) if m.get('Type')=='bind'}
    need(all(m.get('Type')=='bind' or (m.get('Type')=='tmpfs' and m.get('Destination')=='/tmp') for m in container.get('Mounts',[])) and actual==mounts(a,oldroot),'Actual container mounts differ from old Compose configuration')
    need(normalized_ports(a)==normalized_ports(b),'Host port/bind changed; manual review required')
    actual_ports=[]
    for target,bindings in (container.get('HostConfig',{}).get('PortBindings') or {}).items():
        number,proto=target.split('/',1)
        for binding in bindings or []:actual_ports.append((binding.get('HostIp') or '0.0.0.0',str(binding['HostPort']),number,proto))
    need(sorted(actual_ports)==normalized_ports(a),'Actual port bindings differ from legacy Compose configuration')
    # Refuse unexpected custom service/network settings instead of overwriting them.
    for k in set(a)|set(b):
        if k in ('name','container_name','image','build','volumes','ports','environment','networks','env_file'):continue
        need(a.get(k)==b.get(k),f'Compose option differs: {k}; manual review required')
    need(set(a.get('networks',{}))<= {'default'} and set(b.get('networks',{}))<= {'default'},'Custom networks require manual migration')
    ae,be=mapped_env(a.get('environment',{})),b.get('environment',{})
    # Image-specific module location is not persisted in the data or .env.
    for k in ae:
        need(ae[k]==be.get(k),f'Environment value differs: {k}; manual review required')
    running_env=mapped_env(dict(x.split('=',1) for x in container.get('Config',{}).get('Env',[]) if '=' in x))
    for k in ('LOGINID','LOGINPW','SESSION_STORE_SECRET','DEPLOYMENT_MODE','URL','APP_ORIGIN','LIBRARY_PATH','MUNLOOM_DATA_DIR'):
        if k in ae:need(str(ae[k])==running_env.get(k),f'Running environment differs: {k}; manual review required')
    need(be.get('MUNLOOM_DATA_DIR','/app/data')=='/app/data','Nonstandard data directory')
    need(be.get('MUNLOOM_SHARP_MODULE','/opt/munloom-image/node_modules/sharp') in ('','/opt/munloom-image/node_modules/sharp'),'Custom Sharp module path requires manual review')
    labels=container.get('Config',{}).get('Labels',{})
    need(labels.get('com.docker.compose.service')=='txt_reader' and labels.get('com.docker.compose.project')==old.get('name') and P(labels.get('com.docker.compose.project.working_dir','/')).resolve()==oldroot,'Legacy container is not owned by the specified Compose installation')
    need(container.get('State',{}).get('Running') is True,'Legacy service must be running before migration')
    return mounts(b,newroot)
def lock(p):
    fd=os.open(p,os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600);fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB);return fd
def record(p,phase,**extra):
    fd=os.open(p,os.O_WRONLY|os.O_CREAT|os.O_TRUNC|os.O_NOFOLLOW,0o600)
    with os.fdopen(fd,'w') as f:json.dump({'phase':phase,**extra},f);f.write('\n');f.flush();os.fsync(f.fileno())
def validate_roots(oldroot,newroot):
    need(os.geteuid()==0,'Run as root');need(newroot==P('/opt/munloom') and oldroot in (P('/opt/txt-reader'),P('/opt/txt_reader')),'Only standard /opt installation paths are supported')
    need(oldroot.resolve()==oldroot and newroot.resolve()==newroot and oldroot.is_dir() and newroot.is_dir(),'Installation roots must be existing real directories')
def acquire_locks():
    locks=[]
    try:
        for path in ('/run/munloom-migration.lock','/run/txt-reader-install.lock','/run/munloom-install.lock'):locks.append(lock(path))
        oldback=P('/opt/txt-reader-backups');oldback.mkdir(mode=0o700,exist_ok=True);locks.append(lock(oldback/'.update.lock'))
        return locks
    except BaseException:
        for fd in locks:os.close(fd)
        raise

def migration(oldroot,newroot,apply):
    validate_roots(oldroot,newroot)
    for r in (oldroot,newroot):need(regular(r/'docker-compose.yml'),'Missing regular Compose file')
    need(regular(oldroot/'.env') and (oldroot/'data').is_dir() and not (oldroot/'data').is_symlink(),'Missing legacy .env or data')
    need(not (oldroot/'.install-pending').exists(),'Legacy installation unfinished')
    need(not (oldroot/'docker-compose.override.yml').exists() and not (oldroot/'compose.override.yml').exists(),'Custom Compose override requires manual review')
    for n in ('.env','data','.migration-pending','.migration-state.json','.install-pending'):
        need(not os.path.lexists(newroot/n),f'New installation contains {n}; refuse to overwrite')
    need(not (newroot/'DEPENDENCY_REFRESH_PENDING').exists(),'Unqualified candidate')
    need((oldroot/'server/public-edition.json').is_file()==(newroot/'server/public-edition.json').is_file(),'Public/private edition mismatch')
    for c in ('docker','node','npm','rsync','flock','timeout'):need(shutil.which(c),'Missing host tool: '+c)
    run(['node','-e','const [a,b,c]=process.versions.node.split(".").map(Number);if(a!==24||b<22||(b===22&&c<1))process.exit(1);require("node:sqlite")'])
    old=inspect('txt_reader');need(old is not None,'No legacy container');need(inspect('munloom') is None,'Munloom container already exists')
    old_id=old['Id']; old_digest=digest(oldroot/'.env'); old_compose_digest=digest(oldroot/'docker-compose.yml')
    old_restart=old['HostConfig']['RestartPolicy'];policy=old_restart['Name'];need(policy in ('no','always','unless-stopped','on-failure'),'Unknown legacy restart policy')
    if policy=='on-failure' and old_restart.get('MaximumRetryCount',0):policy+=':'+str(old_restart['MaximumRetryCount'])
    # Preflight only creates private temporary files outside either installation.
    with tempfile.TemporaryDirectory(prefix='munloom-migrate-') as tmp:
        preview=P(tmp)/'env'
        run(['node',newroot/'tools/migrate_env.js','--from',oldroot/'.env','--out',preview],cwd=newroot)
        oldcfg=config(oldroot,oldroot/'.env');newcfg=config(newroot,preview)
        verify_configs(oldcfg,newcfg,oldroot,newroot,old)
        size=int(run(['du','-s','-B1',oldroot/'data']).split()[0]);need(shutil.disk_usage(newroot).free>size+2*1024**3,'Insufficient disk space (legacy data + 2 GiB minimum; build may require more)')
        print('PREFLIGHT_OK: mounts, port, environment, container ownership, available disk; legacy service unchanged.',flush=True)
        if not apply:return
        # Coordinate with both installers and legacy updater. Never remove locks.
        locks=acquire_locks()
        need(digest(oldroot/'.env')==old_digest and digest(oldroot/'docker-compose.yml')==old_compose_digest,'Legacy config changed after preflight')
        need(inspect('munloom') is None and inspect('txt_reader')['Id']==old_id,'Container changed after preflight')
        for n in ('.env','data','.migration-pending','.migration-state.json'):need(not os.path.lexists(newroot/n),'Migration target changed after preflight')
        pending=newroot/'.migration-pending';state=newroot/'.migration-state.json'
        fd=os.open(pending,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600);os.close(fd)
        details={'legacyRoot':str(oldroot),'legacyContainerId':old_id,'legacyRestartPolicy':policy}
        record(state,'preparing',**details)
        old_stopped=False; start_attempted=False
        try:
            fd=os.open(newroot/'.env',os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
            with os.fdopen(fd,'wb') as f:f.write(preview.read_bytes())
            (newroot/'data').mkdir(mode=0o770);os.chown(newroot/'data',1000,0)
            record(state,'building',**details)
            # Existing full build/qualification pipeline, before any downtime.
            run(['bash','update.sh','--build-only','--plain'],cwd=newroot,timeout=14400,capture=False,env={**ENV,'MUNLOOM_MIGRATION_BUILD':'1'})
            need(digest(oldroot/'.env')==old_digest and digest(oldroot/'docker-compose.yml')==old_compose_digest,'Legacy config changed during build')
            current=inspect('txt_reader');need(current and current['Id']==old_id and inspect('munloom') is None,'Container identity changed during build')
            verify_configs(oldcfg,config(newroot,newroot/'.env'),oldroot,newroot,current)
            image=run(['docker','image','inspect','-f','{{.Id}}','munloom:local']).strip();need(image.startswith('sha256:'),'Missing qualified image')
            proof=json.loads((newroot/'frontend-build-receipt.json').read_text());need(proof.get('schema')==1,'Missing verified frontend receipt')
            image_digest=run(['docker','run','--rm','--network','none','--entrypoint','node',image,'-p','require("/app/frontend-build-receipt.json").publicDigest']).strip()
            need(image_digest==proof.get('publicDigest'),'Image receipt differs from verified staged output')
            need(shutil.disk_usage(newroot).free>int(run(['du','-s','-B1',oldroot/'data']).split()[0])+512*1024**2,'Insufficient disk space after build')
            record(state,'stopping-legacy',**details,qualifiedImage=image)
            # Disable automatic restart so a host reboot cannot launch two writers.
            old_stopped=True
            run(['docker','update','--restart=no',old_id]);run(['docker','stop','-t','60',old_id],timeout=100)
            need(inspect(old_id)['State']['Running'] is False,'Legacy stop not confirmed')
            need(inspect(old_id)['State'].get('ExitCode')==0,'Legacy service did not shut down cleanly; review before copying')
            record(state,'copying-data',**details,qualifiedImage=image)
            need(not any((newroot/'data').iterdir()),'New data directory unexpectedly nonempty')
            run(['rsync','-aHAX','--numeric-ids',str(oldroot/'data')+'/',str(newroot/'data')+'/'],timeout=14400)
            diff=run(['rsync','-aHAXn','--numeric-ids','--checksum','--delete','--itemize-changes',str(oldroot/'data')+'/',str(newroot/'data')+'/'],timeout=14400)
            need(not diff.strip(),'Copied data differs; legacy data unchanged')
            need(inspect(old_id)['State']['Running'] is False,'Legacy container restarted unexpectedly')
            need(run(['docker','image','inspect','-f','{{.Id}}','munloom:local']).strip()==image,'Qualified image tag changed')
            record(state,'starting-new',**details,qualifiedImage=image);start_attempted=True
            run(compose(newroot,'up','-d','--no-build','--no-recreate','munloom'),timeout=180)
            new=inspect('munloom');need(new and new['Image']==image,'New container image differs')
            actual={m['Destination']:(m['Source'],m['RW']) for m in new['Mounts'] if m['Type']=='bind'}
            expected=mounts(config(newroot,newroot/'.env')['services']['munloom'],newroot)
            need(all(m.get('Type')=='bind' or (m.get('Type')=='tmpfs' and m.get('Destination')=='/tmp') for m in new['Mounts']) and actual=={k:(str(newroot/'data') if v[0]=='DATA' else v[0],not v[1]) for k,v in expected.items()},'New container mount differs')
            build=json.loads((newroot/'public/version.json').read_text())['buildId']
            for i in range(90):
                try:
                    run(['docker','exec','munloom','node','-e','fetch("http://127.0.0.1:3000/healthz",{signal:AbortSignal.timeout(3000)}).then(async r=>{const j=await r.json();if(!r.ok||!j.ok||j.packageBuild!==process.argv[1])process.exit(1)}).catch(()=>process.exit(1))',build],timeout=8);break
                except (RuntimeError,subprocess.TimeoutExpired):time.sleep(3)
            else:raise RuntimeError('New health check failed')
            need(inspect('munloom')['Image']==image and inspect(old_id)['State']['Running'] is False,'Container identity changed during health check')
            record(state,'complete',**details,qualifiedImage=image);pending.unlink()
            print('MIGRATION_OK: Munloom running. Legacy container stopped with restart disabled; legacy data retained. Never run both.',flush=True)
        except BaseException:
            if start_attempted:
                # New application may already have accepted writes. Do not restart stale legacy data automatically.
                try:run(['docker','stop','-t','60','munloom'],timeout=100)
                except Exception:print('WARNING: Could not confirm new container stopped. Inspect Docker immediately.',file=sys.stderr)
                record(state,'manual-recovery-required',**details)
                print('New service may have written data. Both installations retained; manual reconciliation required.',file=sys.stderr)
            elif old_stopped:
                try:run(['docker','update','--restart='+policy,old_id]);run(['docker','start',old_id],timeout=100);record(state,'legacy-restored',**details)
                except Exception:record(state,'manual-recovery-required',**details);print('Restore legacy restart policy and start manually after checking no new writer.',file=sys.stderr)
            else:record(state,'failed-before-stop',**details)
            raise
        finally:
            for fd in locks:os.close(fd)
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--apply',action='store_true',help='Build, stop old, copy and activate new service');p.add_argument('--from',dest='source',default='/opt/txt-reader',choices=['/opt/txt-reader','/opt/txt_reader']);a=p.parse_args()
    signal.signal(signal.SIGTERM,lambda *_: (_ for _ in ()).throw(KeyboardInterrupt()))
    try:migration(P(a.source),ROOT,a.apply)
    except (Exception,KeyboardInterrupt) as e:print('MIGRATION_FAILED: '+(str(e) if isinstance(e,RuntimeError) else type(e).__name__),file=sys.stderr);return 1
    return 0
if __name__=='__main__':sys.exit(main())
