#!/usr/bin/env python3
"""Validate administrator configuration before starting the optional service."""
import configparser, os, re, subprocess, sys
from pathlib import Path
from urllib.parse import urlsplit
HERE = Path(__file__).resolve().parent
KEYS = {'GATEWAY_UID','GATEWAY_GID','GATEWAY_PORT','GATEWAY_REMOTE','MUNLOOM_ORIGIN','ALLOW_PLAIN_FTP'}

def read_env(path):
    values = {}
    for line in path.read_text().splitlines():
        if not line.strip() or line.lstrip().startswith('#'): continue
        key, sep, value = line.partition('=')
        if not sep or key not in KEYS or key in values or not value or value != value.strip() or any(c in value for c in '$\"\'\\#\r\n'): raise ValueError('Invalid .env entry; use literal KEY=value')
        values[key] = value
    return values

def validate(env, cfg, htpasswd):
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
    if sys.argv[1:]: return 2
    # Explicit environment wins over the caller's inherited Compose settings.
    env={k:v for k,v in os.environ.items() if k not in KEYS and not k.startswith(('COMPOSE_','RCLONE_'))};env.update(values)
    return subprocess.run(['docker','compose','--env-file',str(HERE/'.env'),'-f',str(HERE/'compose.yaml'),'-p','munloom-gateway','up','-d','--build'],cwd=HERE,env=env,check=False).returncode
if __name__=='__main__':sys.exit(main())
