import importlib.util,io,tarfile,hashlib,base64,tempfile,pathlib,json,gzip
root=pathlib.Path(__file__).resolve().parents[2]
s=importlib.util.spec_from_file_location('audit', root/'tools/audit-third-party.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
inv,header=m.source_inventory(root);assert inv['npm'] and inv['vendor']['components'] and not inv['metadata_fixtures']
with tempfile.TemporaryDirectory() as t:
 p=pathlib.Path(t); c=p/'cache';c.mkdir(); o=p/'notices';o.mkdir(); b=io.BytesIO()
 with tarfile.open(fileobj=b,mode='w:gz') as f:
  for n,d in [('package/package.json',b'{"name":"demo","version":"1.0.0","license":"MIT"}'),('package/LICENSE',b'Synthetic notice'),('package/../../evil',b'unsafe'),('package/ThirdPartyNotices.txt',b'Synthetic third-party notice')]:
   ti=tarfile.TarInfo(n);ti.size=len(d);f.addfile(ti,io.BytesIO(d))
 data=b.getvalue();url='https://registry.npmjs.org/demo/-/demo-1.0.0.tgz';row={'name':'demo','version':'1.0.0','resolved':url,'integrity':'sha512-'+base64.b64encode(hashlib.sha512(data).digest()).decode()}; cache_file=c/(m.sha(url.encode())+'.tgz');cache_file.write_bytes(data)
 assert m.fetch_tarball(row,c)==data
 r=m.read_notices(data,row,o);assert r['notice_present'] and r['manifest_license']=='MIT' and len(r['notice_files'])==3 and not (p/'evil').exists()
 for wrong in [dict(row,version='2.0.0'),dict(row,name='bad')]:
  try:m.read_notices(data,wrong,o)
  except ValueError:pass
  else:raise AssertionError('identity accepted')
 cache_file.write_bytes(b'corrupt')
 try:m.fetch_tarball(row,c)
 except ValueError:pass
 else:raise AssertionError('bad integrity accepted')
 try:m.fetch_tarball(dict(row,resolved='http://registry.npmjs.org/demo.tgz'),c)
 except ValueError:pass
 else:raise AssertionError('unsafe URL accepted')
print('LICENSE_EVIDENCE_FIXTURE_PASS')
