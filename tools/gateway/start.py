#!/usr/bin/env python3
"""Validate administrator configuration before starting the optional service."""
import configparser, os, re, shutil, stat, subprocess, sys
from pathlib import Path
from urllib.parse import urlsplit
HERE = Path(__file__).resolve().parent
KEYS = {'GATEWAY_UID','GATEWAY_GID','GATEWAY_PORT','GATEWAY_REMOTE','MUNLOOM_ORIGIN','ALLOW_PLAIN_FTP','GATEWAY_INSTANCE','GATEWAY_SNAPSHOTS','GATEWAY_SNAPSHOT_FILE_MIB','GATEWAY_SNAPSHOT_TOTAL_MIB','GATEWAY_SNAPSHOT_COUNT','GATEWAY_SNAPSHOT_TTL_SECONDS'}

def read_env(path):
    values = {}
    for line in path.read_text().splitlines():
        if not line.strip() or line.lstrip().startswith('#'): continue
        key, sep, value = line.partition('=')
        if not sep or key not in KEYS or key in values or not value or value != value.strip() or any(c in value for c in '$\"\'\\#\r\n'): raise ValueError('Invalid .env entry; use literal KEY=value')
        values[key] = value
    return values

def project_name(env):
    instance=env.get('GATEWAY_INSTANCE')
    if instance is None:return 'munloom-gateway'
    if not re.fullmatch(r'[a-z0-9][a-z0-9-]{0,31}',instance):raise ValueError('Invalid Gateway instance name')
    if 'GATEWAY_PORT' not in env:raise ValueError('Named instances require an explicit port')
    return 'munloom-gateway-'+instance

def snapshot_settings(env):
    if env.get('GATEWAY_SNAPSHOTS','0') not in ('0','1'): raise ValueError('Invalid snapshot opt-in')
    limits={}
    for key,default,lo,hi in [('GATEWAY_SNAPSHOT_FILE_MIB',256,1,2048),('GATEWAY_SNAPSHOT_TOTAL_MIB',1024,1,8192),('GATEWAY_SNAPSHOT_COUNT',8,1,32),('GATEWAY_SNAPSHOT_TTL_SECONDS',900,60,3600)]:
        value=env.get(key,str(default))
        if not re.fullmatch(r'[0-9]+',value) or not lo<=int(value)<=hi: raise ValueError('Invalid snapshot limit')
        limits[key]=int(value)
    if limits['GATEWAY_SNAPSHOT_TOTAL_MIB']<limits['GATEWAY_SNAPSHOT_FILE_MIB']: raise ValueError('Snapshot total below file limit')
    return env.get('GATEWAY_SNAPSHOTS','0')=='1'

def ensure_snapshot_dir(path, uid, *, create):
    # Never follow symlinks or chmod/chown an existing directory silently.
    if create and not path.exists() and not path.is_symlink():
        if os.geteuid()!=uid: raise ValueError('Prepare snapshot directory as the configured UID')
        try: path.mkdir(mode=0o700)
        except FileExistsError: pass
    info=path.lstat()
    if not stat.S_ISDIR(info.st_mode) or stat.S_IMODE(info.st_mode)!=0o700 or info.st_uid!=uid: raise ValueError('Snapshot mount must be a 0700 directory owned by GATEWAY_UID')

def validate(env, cfg, htpasswd):
    project_name(env)
    snapshot_settings(env)
    u = urlsplit(env['MUNLOOM_ORIGIN'])
    if u.scheme != 'https' or not u.hostname or u.username or u.password or u.path or u.query or u.fragment or '*' in u.netloc or not re.fullmatch(r'[A-Za-z0-9.\-:\[\]]+',u.netloc): raise ValueError('Use an exact HTTPS origin without a path')
    _ = u.port
    for key, lo, hi in [('GATEWAY_UID',1,2147483647),('GATEWAY_GID',1,2147483647),('GATEWAY_PORT',1024,65535)]:
        value=env.get(key,'18081' if key=='GATEWAY_PORT' else '')
        if not re.fullmatch(r'[0-9]+',value) or not lo<=int(value)<=hi: raise ValueError('Invalid non-root ID or port')
    if env.get('ALLOW_PLAIN_FTP','0') not in ('0','1'): raise ValueError('Invalid plain FTP opt-in')
    name,sep,root=env['GATEWAY_REMOTE'].partition(':')
    if not sep or not re.fullmatch(r'[A-Za-z0-9_-]+',name) or not root or any(not p or p in ('.','..') or re.search(r'[\\:\x00-\x1f\x7f]',p) for p in root.split('/')): raise ValueError('Choose a named remote and explicit restricted root')
    if not cfg.has_section(name): raise ValueError('Named remote is not configured')
    remote=cfg[name]; kind=remote.get('type','')
    if kind not in ('smb','ftp') or not remote.get('host') or not remote.get('user') or not remote.get('pass'): raise ValueError('Expected an authenticated SMB or FTP remote')
    if kind=='ftp':
        def flag(key):
            value=remote.get(key,'false').lower()
            if value not in ('true','false'): raise ValueError('Use true/false for FTP TLS flags')
            return value=='true'
        implicit,explicit=flag('tls'),flag('explicit_tls')
        if implicit and explicit or flag('no_check_certificate'): raise ValueError('Invalid or insecure FTP TLS policy')
        if not (implicit or explicit) and env.get('ALLOW_PLAIN_FTP','0')!='1': raise ValueError('Plain FTP disabled; configure FTPS')
    # Use bcrypt only, with one cost; never print credentials or hashes.
    rows=htpasswd.splitlines(); users=set(); costs=set()
    for row in rows:
        user,sep,h=row.partition(':')
        if not sep or not user or user in users or not re.fullmatch(r'\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}',h): raise ValueError('Use htpasswd -B with unique users')
        users.add(user);costs.add(h[4:6])
    if not users or len(costs)!=1 or not 10<=int(next(iter(costs)))<=14: raise ValueError('Use uniform bcrypt cost 10–14')

def main():
    try:
        values=read_env(HERE/'.env'); cfg=configparser.ConfigParser(interpolation=None);cfg.read_string((HERE/'secrets/rclone.conf').read_text());validate(values,cfg,(HERE/'secrets/htpasswd').read_text())
    except (OSError,ValueError,KeyError,configparser.Error):
        print('Gateway configuration rejected. Check .env, remote root, TLS and bcrypt credentials; see README.md.',file=sys.stderr);return 2
    if sys.argv[1:]==['--check']: print('Gateway configuration accepted (not a live qualification)');return 0
    if sys.argv[1:] not in ([],['--check-compose'],['--status']): return 2
    return compose_start(values, check_only=sys.argv[1:]==['--check-compose'], status_only=sys.argv[1:]==['--status'])

def compose_start(values, *, check_only=False, status_only=False):
    # Explicit environment wins over inherited Compose settings.
    env={k:v for k,v in os.environ.items() if k not in KEYS and not k.startswith(('COMPOSE_','RCLONE_'))};env.update(values)
    cmd=['docker','compose','--env-file',str(HERE/'.env'),'-f',str(HERE/'compose.yaml')]
    if snapshot_settings(values):
        try: ensure_snapshot_dir(HERE/'snapshots',int(values['GATEWAY_UID']),create=not (check_only or status_only))
        except (OSError,ValueError,KeyError):
            print('Snapshot mount rejected. Prepare snapshots/ with mode 0700 owned by GATEWAY_UID.',file=sys.stderr);return 2
        cmd+=['-f',str(HERE/'compose.snapshot.yaml')]
    cmd+=['-p',project_name(values)]
    # Quiet prevents expanded configuration from being printed. No service is
    # started unless the actual installed Compose accepts this configuration.
    try:
        status=subprocess.run(cmd+['config','--quiet'],cwd=HERE,env=env,check=False).returncode
        if status: return status
        if status_only:
            print('Instance:',project_name(values),'| loopback port:',values.get('GATEWAY_PORT','18081'),flush=True)
            print('Snapshot API configured:', 'enabled' if snapshot_settings(values) else 'disabled',flush=True)
            if snapshot_settings(values):
                usage=shutil.disk_usage(HERE/'snapshots')
                print('Snapshot filesystem free MiB:',usage.free//(1<<20),'| total MiB:',usage.total//(1<<20),flush=True)
                print('Configured limits: file MiB',values.get('GATEWAY_SNAPSHOT_FILE_MIB','256'),'| total MiB',values.get('GATEWAY_SNAPSHOT_TOTAL_MIB','1024'),'| count',values.get('GATEWAY_SNAPSHOT_COUNT','8'),'| idle TTL seconds',values.get('GATEWAY_SNAPSHOT_TTL_SECONDS','900'),flush=True)
                print('Filesystem values are not live lease reservations; idle expiry is renewed on valid reads, maximum 8h.',flush=True)
            return subprocess.run(cmd+['ps','-a'],cwd=HERE,env=env,check=False).returncode
        if check_only:
            print('Gateway Compose configuration accepted (no containers started)');return 0
        return subprocess.run(cmd+['up','-d','--build'],cwd=HERE,env=env,check=False).returncode
    except OSError:
        print('Docker Compose unavailable.',file=sys.stderr);return 2
if __name__=='__main__':sys.exit(main())
