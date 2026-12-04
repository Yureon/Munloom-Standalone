"""Local TLS harness checks; no Docker/backend availability assumed."""
import shutil, ssl, tempfile, threading, unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from live import certs, requester

@unittest.skipUnless(shutil.which('openssl'),'openssl unavailable')
class TLSHarness(unittest.TestCase):
    def test_verified_https_and_no_redirect(self):
        class Handler(BaseHTTPRequestHandler):
            def log_message(self,*args):pass
            def do_GET(self):
                if self.path=='/redirect':
                    self.send_response(302);self.send_header('Location','/ok');self.end_headers();return
                self.send_response(200);self.end_headers();self.wfile.write(b'fixture')
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);certs(root)
            self.assertEqual({p.name for p in root.iterdir()},{'ca.pem','cert.pem','key.pem'})
            server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
            ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);ctx.load_cert_chain(root/'cert.pem',root/'key.pem');server.socket=ctx.wrap_socket(server.socket,server_side=True)
            t=threading.Thread(target=server.serve_forever,daemon=True);t.start()
            try:
                get=requester(root/'ca.pem');url=f'https://127.0.0.1:{server.server_port}'
                self.assertEqual(get('GET',url+'/ok',{})[::2],(200,b'fixture'))
                self.assertEqual(get('GET',url+'/redirect',{})[0],302)
            finally:server.shutdown();server.server_close();t.join()
