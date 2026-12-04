#!/usr/bin/env python3
"""Guided first-run configuration. Does not install packages or start Docker."""
import argparse
import configparser
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from start import HERE, read_env, validate


def publish(root, staging):
    # Exclusive publication: never overwrite an existing file or directory.
    env, secrets = root/'.env', root/'secrets'
    if env.exists() or env.is_symlink() or secrets.exists() or secrets.is_symlink():
        raise ValueError('Existing configuration; use the manual update procedure')
    secrets.mkdir(mode=0o700)
    linked=[]
    try:
        for name in ('rclone.conf','htpasswd'):
            target=secrets/name
            os.link(staging/name,target,follow_symlinks=False)
            linked.append(target)
        os.link(staging/'.env',env,follow_symlinks=False)
    except BaseException:
        for target in linked:
            target.unlink()
        secrets.rmdir()
        raise


def configure(root, args):
    if os.geteuid()==0 or os.getegid()==0:
        raise ValueError('Run setup as the dedicated non-root Gateway account')
    if not re.fullmatch(r'[A-Za-z0-9_.-]{1,64}',args.user):
        raise ValueError('Invalid Gateway username')
    if any((root/p).exists() or (root/p).is_symlink() for p in ('.env','secrets')):
        raise ValueError('Existing configuration; never overwritten')
    for tool in ('rclone','htpasswd'):
        if not shutil.which(tool): raise ValueError('Install rclone and htpasswd before setup')
    with tempfile.TemporaryDirectory(prefix='.setup-',dir=root) as tmp:
        staging=Path(tmp)
        values={'GATEWAY_UID':str(os.geteuid()),'GATEWAY_GID':str(os.getegid()),'GATEWAY_PORT':str(args.port),'GATEWAY_REMOTE':args.remote,'MUNLOOM_ORIGIN':args.origin,'ALLOW_PLAIN_FTP':str(int(args.allow_plain_ftp)),'GATEWAY_SNAPSHOTS':str(int(args.snapshots))}
        if args.instance: values['GATEWAY_INSTANCE']=args.instance
        env=staging/'.env';env.touch(mode=0o600,exist_ok=False);env.write_text(''.join(f'{k}={v}\n' for k,v in values.items()))
        values=read_env(env)
        # Validate public settings before prompting for credentials, with the
        # real remote/bcrypt settings validated again after both tools finish.
        from start import project_name,snapshot_settings
        project_name(values);snapshot_settings(values)
        subprocess.run(['rclone','config','--config',str(staging/'rclone.conf')],check=True)
        subprocess.run(['htpasswd','-B','-C','12','-c',str(staging/'htpasswd'),args.user],check=True)
        cfg=configparser.ConfigParser(interpolation=None)
        for name in ('rclone.conf','htpasswd'):
            file=staging/name
            if file.is_symlink() or not file.is_file():raise ValueError('Unexpected secret file')
            file.chmod(0o600)
        cfg.read_string((staging/'rclone.conf').read_text())
        validate(values,cfg,(staging/'htpasswd').read_text())
        publish(root,staging)
    print('Configuration saved. Next: python3 -B start.py --check; then python3 -B start.py')
    print('HTTPS reverse proxy and live qualification are still required.')


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--origin',required=True,help='exact HTTPS PWA origin, no path')
    p.add_argument('--remote',required=True,help='named rclone remote and restricted root')
    p.add_argument('--user',default='reader');p.add_argument('--port',type=int,default=18081)
    p.add_argument('--instance');p.add_argument('--allow-plain-ftp',action='store_true');p.add_argument('--snapshots',action='store_true')
    try:configure(HERE,p.parse_args());return 0
    except (OSError,ValueError,KeyError,configparser.Error,subprocess.CalledProcessError,KeyboardInterrupt):
        print('Setup not completed. Check dependencies, configuration, permissions and existing files.',file=sys.stderr);return 2

if __name__=='__main__':sys.exit(main())
