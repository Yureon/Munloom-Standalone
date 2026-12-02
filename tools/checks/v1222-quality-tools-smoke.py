#!/usr/bin/env python3
# Local mock transport and temporary Git repository only; no live TXT Reader.
import importlib.util, threading, http.server, json, tempfile, subprocess
from pathlib import Path
r=Path(__file__).resolve().parents[2]
s=importlib.util.spec_from_file_location('obs',r/'tools/checks/v1222-service-observation.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class H(http.server.BaseHTTPRequestHandler):
 def log_message(self,*a):pass
 def do_GET(self):
  if self.headers.get('Cookie')!='session_token=fixture':self.send_error(401);return
  self.send_response(200);self.send_header('Content-Type','application/json');self.end_headers();self.wfile.write(b'{"ok":true}')
server=http.server.ThreadingHTTPServer(('127.0.0.1',3000),H);t=threading.Thread(target=server.serve_forever,daemon=True);t.start()
try:
 def verify(label,data):assert data['ok']
 result=m.observe('http://127.0.0.1:3000','session_token=fixture',{'a':'/a','b':'/b'},verify,seconds=1,workers=2,sample=lambda:{'memoryCurrent':'123'});assert result['pass'] and all(x['count']>0 for x in result['endpoints'].values());print(json.dumps({'fixtureMock':True,'result':result}))
 result=m.observe('http://127.0.0.1:3000','invalid',{'a':'/a'},verify,seconds=1,workers=2);assert not result['pass'] and result['errors'][0]['status']==401;print(json.dumps({'fixtureMock':True,'result':result}))
finally:server.shutdown();server.server_close();t.join()
s=importlib.util.spec_from_file_location('history',r/'tools/scan-git-history.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
with tempfile.TemporaryDirectory() as tmp:
 p=Path(tmp);git=lambda *args:subprocess.check_output(['git','-C',tmp,*args],stderr=subprocess.DEVNULL);git('init','-q');git('config','user.email','fixture@example.invalid');git('config','user.name','fixture');(p/'fixture.txt').write_text('LOGINPW=synthetic-test-value\n');git('add','.');git('commit','-qm','first');(p/'fixture.txt').write_text('clean');git('add','.');git('commit','-qm','second');res=m.scan(p);assert res['flaggedObjects']==1 and 'synthetic-test-value' not in json.dumps(res);print(json.dumps(res))
