#!/usr/bin/env python3
"""Isolated migration policy fixture. No Docker daemon or /opt writes."""
import copy, importlib.util, json, os, pathlib, subprocess, tempfile
from unittest.mock import patch
P=pathlib.Path
ROOT=P(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location('migration',ROOT/'tools/migrate-munloom.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

def scenario(case):
 with tempfile.TemporaryDirectory(prefix='munloom-migration-fixture-') as t:
  base=P(t); old=base/'txt-reader'; new=base/'munloom'; lib=base/'library'; old.mkdir();new.mkdir();lib.mkdir();(old/'data').mkdir();(old/'data/book').write_bytes(b'original data');(old/'.env').write_text('TXT_READER_DATA_DIR=/app/data\nTXT_READER_INSTALL_SHARP=1\nLOGINPW=private-fixture\n');(old/'docker-compose.yml').write_text('old');(new/'docker-compose.yml').write_text('new');(new/'public').mkdir();(new/'public/version.json').write_text('{"buildId":"rebuild-v1222"}');
  def cfg(root,legacy):
   service='txt_reader' if legacy else 'munloom';prefix='TXT_READER_' if legacy else 'MUNLOOM_';env={prefix+'DATA_DIR':'/app/data',prefix+'INSTALL_SHARP':'1','LOGINPW':'private-fixture'}
   return {'name':'txt-reader' if legacy else 'munloom','services':{service:{'container_name':service,'image':'old:local' if legacy else 'munloom:local','build':{'context':str(root)},'environment':env,'networks':{'default':None},'ports':[{'target':3000,'published':'3000','host_ip':'127.0.0.1','protocol':'tcp'}],'volumes':[{'type':'bind','source':str(root/'data'),'target':'/app/data'},{'type':'bind','source':str(lib),'target':'/library','read_only':True}],'restart':'unless-stopped'}}}
  oc,nc=cfg(old,True),cfg(new,False)
  def cont(root,legacy):
   return {'Id':'old-id' if legacy else 'new-id','Image':'sha256:qualified','State':{'Running':True,'ExitCode':0},'Config':{'Env':['LOGINPW=private-fixture',('TXT_READER_' if legacy else 'MUNLOOM_')+'DATA_DIR=/app/data'],'Labels':{'com.docker.compose.service':'txt_reader','com.docker.compose.project':'txt-reader','com.docker.compose.project.working_dir':str(old)}},'HostConfig':{'RestartPolicy':{'Name':'unless-stopped','MaximumRetryCount':0},'PortBindings':{'3000/tcp':[{'HostIp':'127.0.0.1','HostPort':'3000'}]}},'Mounts':[{'Type':'bind','Source':str(root/'data'),'Destination':'/app/data','RW':True},{'Type':'bind','Source':str(lib),'Destination':'/library','RW':False}]}
  legacy=cont(old,True); fresh=None; events=[]
  if case=='mount-mismatch':nc['services']['munloom']['volumes'][1]['read_only']=False
  if case=='port-mismatch':legacy['HostConfig']['PortBindings']['3000/tcp'][0]['HostPort']='3001'
  if case=='env-mismatch':nc['services']['munloom']['environment']['LOGINPW']='different'
  if case=='target-exists':(new/'.env').write_text('do not overwrite')
  def inspect(name):return copy.deepcopy(legacy if name in ('txt_reader','old-id') else fresh)
  def config(root,envfile):return copy.deepcopy(oc if root==old else nc)
  realrun=m.run
  def run(args,**kwargs):
   nonlocal fresh
   a=list(map(str,args));events.append(a[:3]);
   if a[0]=='node':
    if '--out' in a:P(a[a.index('--out')+1]).write_text('MUNLOOM_DATA_DIR=/app/data\nMUNLOOM_INSTALL_SHARP=1\nLOGINPW=private-fixture\n')
    return ''
   if a[0]=='du':return '1024\tdata\n'
   if a[0]=='bash':
    assert legacy['State']['Running']
    if case=='build-fail':raise RuntimeError('fixture build fail')
    (new/'frontend-build-receipt.json').write_text('{"schema":1,"publicDigest":"fixture"}');return ''
   if a[0]=='rsync':
    if case=='copy-fail':raise RuntimeError('fixture copy fail')
    return realrun(args,**kwargs)
   if a[:2]==['docker','image']:return 'sha256:qualified\n'
   if a[:2]==['docker','run']:return 'fixture\n'
   if a[:2]==['docker','update']:
    legacy['HostConfig']['RestartPolicy']['Name']=a[2].split('=',1)[1];return ''
   if a[:2]==['docker','stop']:
    if a[-1]=='old-id':legacy['State']['Running']=False
    elif fresh:fresh['State']['Running']=False
    return ''
   if a[:2]==['docker','start']:legacy['State']['Running']=True;return ''
   if a[:2]==['docker','compose'] and 'up' in a:
    assert not legacy['State']['Running'];fresh=cont(new,False);return ''
   if a[:2]==['docker','exec']:
    if case=='health-fail':raise RuntimeError('fixture health fail')
    return ''
   raise AssertionError(a)
  # Patch only host dependencies/root policy for a temporary tree, never call real Docker.
  with patch.object(m,'validate_roots',lambda *_:None),patch.object(m,'acquire_locks',lambda:[]),patch.object(m,'inspect',inspect),patch.object(m,'config',config),patch.object(m,'run',run),patch.object(m.shutil,'which',lambda _:True),patch.object(m.time,'sleep',lambda _:None),patch.object(m.os,'chown',lambda *_:None):
   try:m.migration(old,new,case!='preflight');ok=True
   except RuntimeError:ok=False
  assert (old/'data/book').read_bytes()==b'original data';assert 'TXT_READER_DATA_DIR' in (old/'.env').read_text()
  if case=='success':assert ok and fresh['State']['Running'] and not legacy['State']['Running'] and legacy['HostConfig']['RestartPolicy']['Name']=='no' and (new/'data/book').read_bytes()==b'original data' and not (new/'.migration-pending').exists()
  elif case=='preflight':assert ok and legacy['State']['Running'] and not (new/'.env').exists() and not fresh
  else:
   assert not ok
   if case=='health-fail':assert not legacy['State']['Running'] and not fresh['State']['Running'] and json.loads((new/'.migration-state.json').read_text())['phase']=='manual-recovery-required'
   else:assert legacy['State']['Running'] and not fresh
   if case=='copy-fail':assert legacy['HostConfig']['RestartPolicy']['Name']=='unless-stopped'
   if case=='target-exists':assert (new/'.env').read_text()=='do not overwrite'
  print(json.dumps({'scenario':case,'pass':True,'mockDocker':True,'realTemporaryFiles':True}))
for c in ('preflight','mount-mismatch','port-mismatch','env-mismatch','target-exists','build-fail','copy-fail','health-fail','success'):scenario(c)
