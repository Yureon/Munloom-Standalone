"""Real source HTML/CSS/JS, isolated HTTP fixture; not a production API test."""
import http.server, threading, pathlib, json, os, re
from playwright.sync_api import sync_playwright, expect
ROOT=pathlib.Path(__file__).resolve().parents[2]; PUB=ROOT/'public'
state={'enabled':False,'puts':0,'deletes':0}; notice={'title':'Fixture notice','body':'Existing notice','enabled':True}
image=(PUB/'icon/icon-192.png').read_bytes()
login=(PUB/'login.html').read_text(); login=re.sub(r'<script\b[^>]*>.*?</script>',lambda m:m[0] if '/scripts/login.js?' in m[0] else '',login,flags=re.S);login=re.sub(r'<link\b[^>]*https?://[^>]*>','',login)
owner=(PUB/'admin/users.html').read_text().split('<section class="admin-section" data-admin-section="notice" hidden>',1)[1].split('</section>',1)[0]
fixture='<!doctype html><html lang="ko"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles/admin-users.css"><body><section class="admin-section" data-admin-section="notice">'+owner+'</section><script src="/scripts/admin/core.js"></script><script src="/scripts/admin/site-notice.js"></script></body></html>'
class Handler(http.server.SimpleHTTPRequestHandler):
 def __init__(self,*a,**kw):super().__init__(*a,directory=str(PUB),**kw)
 def log_message(self,*a):pass
 def send_bytes(self,b,ct='application/json',status=200):
  self.send_response(status);self.send_header('Content-Type',ct);self.send_header('Cache-Control','no-store');self.send_header('Content-Length',str(len(b)));self.end_headers();self.wfile.write(b)
 def j(self,v):self.send_bytes(json.dumps(v).encode())
 def do_GET(self):
  p=self.path.split('?',1)[0]
  if p=='/login.html':return self.send_bytes(login.encode(),'text/html; charset=utf-8')
  if p=='/owner-fixture':return self.send_bytes(fixture.encode(),'text/html; charset=utf-8')
  if p=='/api/site-notice':return self.j({'notice':notice,'background':{'enabled':state['enabled']}})
  if p=='/api/admin/site-notice':return self.j({'notice':notice})
  if p=='/api/admin/login-background':return self.j({'enabled':state['enabled']})
  if p=='/api/csrf':return self.j({'csrfToken':'fixture-token'})
  if p=='/api/login-background':return self.send_bytes(image if state['enabled'] else b'', 'image/png',200 if state['enabled'] else 404)
  if p.startswith('/asset-revisions/'):self.path='/'+p.split('/',3)[3]
  super().do_GET()
 def do_PUT(self):
  assert self.path=='/api/admin/login-background' and self.headers['X-CSRF-Token']=='fixture-token' and self.headers['Content-Type']=='application/octet-stream'
  assert self.rfile.read(int(self.headers['Content-Length']))==image
  state.update(enabled=True,puts=state['puts']+1);self.j({'enabled':True})
 def do_DELETE(self):
  assert self.path=='/api/admin/login-background' and self.headers['X-CSRF-Token']=='fixture-token'
  state.update(enabled=False,deletes=state['deletes']+1);self.j({'enabled':False})
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler);threading.Thread(target=server.serve_forever,daemon=True).start();url=f'http://127.0.0.1:{server.server_port}'
try:
 with sync_playwright() as pw:
  engine=os.environ.get('TXT_READER_QA_BROWSER','chromium');opts={'headless':True};exe=os.environ.get('TXT_READER_BROWSER_EXECUTABLE');
  if engine=='chromium':opts['args']=['--no-sandbox','--disable-dev-shm-usage']
  if exe:opts['executable_path']=exe
  browser=getattr(pw,engine).launch(**opts);errors=[]
  for width,height in [(390,844),(1440,1000)]:
   page=browser.new_page(viewport={'width':width,'height':height});page.set_default_timeout(8000);page.on('pageerror',lambda e:errors.append(str(e)))
   page.goto(url+'/login.html',wait_until='domcontentloaded');expect(page.locator('#login-site-notice')).to_be_visible();expect(page.locator('#login-background')).to_be_hidden();assert page.locator('#login-site-notice-body').inner_text()==notice['body'];assert page.evaluate('getComputedStyle(document.documentElement).getPropertyValue("--accent").trim()')=='#8ea6de';assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');
   if width==390 and os.environ.get('QA_SCREENSHOT_DIR'):page.screenshot(path=os.path.join(os.environ['QA_SCREENSHOT_DIR'],'login-mobile.png'),animations='disabled')
   page.goto(url+'/owner-fixture');expect(page.locator('#site-notice-title')).to_have_value(notice['title']);expect(page.locator('#login-background-file')).to_be_enabled();expect(page.locator('#login-background-reset')).to_be_disabled();page.locator('#login-background-file').set_input_files({'name':'fixture.png','mimeType':'image/png','buffer':image});expect(page.locator('#login-background-preview')).to_be_visible();page.locator('#login-background-form button[type=submit]').click();expect(page.locator('#login-background-reset')).to_be_enabled();assert state['enabled'];expect(page.locator('#site-notice-body')).to_have_value(notice['body']);
   page.goto(url+'/login.html',wait_until='domcontentloaded');expect(page.locator('#login-background')).to_be_visible();assert page.locator('#login-background').evaluate('(el)=>el.complete&&el.naturalWidth>0');assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');
   page.goto(url+'/owner-fixture');expect(page.locator('#login-background-reset')).to_be_enabled();page.locator('#login-background-reset').click();expect(page.locator('#login-background-preview')).to_be_hidden();expect(page.locator('#login-background-reset')).to_be_disabled();page.goto(url+'/login.html',wait_until='domcontentloaded');expect(page.locator('#login-site-notice')).to_be_visible();expect(page.locator('#login-background')).to_be_hidden();page.close()
  assert state['puts']==state['deletes']==2 and not errors,errors
  browser.close();print(json.dumps({'pass':'munloom-login-ux-browser','browser':engine,'viewports':2,'uploadReset':2,'noticePreserved':True,'fixtureOnly':True}))
finally:server.shutdown();server.server_close()
